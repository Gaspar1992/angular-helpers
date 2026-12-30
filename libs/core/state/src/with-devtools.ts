import {
  assertInInjectionContext,
  DestroyRef,
  effect,
  inject,
  type Injector,
  PLATFORM_ID,
  runInInjectionContext,
} from '@angular/core';
import { isPlainRecord } from './deep-signal';
import { getState } from './get-state';
import { replaceState } from './replace-state';
import { STATE_SOURCE, type WritableStateSource } from './signal-state';

/**
 * Message emitted by the Redux DevTools browser extension when the user
 * triggers time-travel or state control actions.
 */
export interface ReduxDevtoolsMessage {
  readonly type: string;
  readonly payload?: {
    readonly type?: string;
    readonly actionId?: number;
    readonly index?: number;
  };
  readonly state?: string;
}

/**
 * Minimal structural contract for a Redux DevTools extension connection instance.
 */
export interface ReduxDevtoolsConnection {
  init(state: unknown): void;
  send(action: string | { readonly type: string }, state: unknown): void;
  subscribe(listener: (message: ReduxDevtoolsMessage) => void): (() => void) | void;
  unsubscribe?(): void;
}

/**
 * Minimal structural contract for `window.__REDUX_DEVTOOLS_EXTENSION__`.
 */
export interface ReduxDevtoolsExtension {
  connect(options?: { readonly name?: string }): ReduxDevtoolsConnection;
}

/**
 * Configuration options for `withDevtools`.
 */
export interface DevtoolsOptions<T extends object> {
  /** Display name for this state container in Redux DevTools. */
  readonly name: string;
  /**
   * Whether the DevTools bridge is active. Defaults to `true`.
   * Pass `isDevMode()` to disable automatically in production builds.
   */
  readonly enabled?: boolean;
  /**
   * Optional sanitizer applied to state snapshots before sending them to Redux DevTools.
   *
   * Note: Time-travel actions (`JUMP_TO_STATE`, `JUMP_TO_ACTION`, `ROLLBACK`) replace
   * the entire state with the snapshot stored in DevTools. If `stateSanitizer` strips
   * or omits fields, those stripped fields will be omitted when time-traveling back
   * to a sanitized snapshot.
   */
  readonly stateSanitizer?: (state: T) => unknown;
  /**
   * Optional action label (or factory receiving the next state) displayed in the DevTools log.
   * Defaults to `'State Update'`.
   */
  readonly actionName?: string | ((state: T) => string);
  /**
   * Optional Angular `Injector` when calling `withDevtools` outside an injection context.
   */
  readonly injector?: Injector;
}

/**
 * Handle returned by `withDevtools` for manual snapshot reporting and cleanup.
 */
export interface DevtoolsRef {
  /** Manually sends the current state snapshot to Redux DevTools under an optional action label. */
  readonly send: (actionName?: string) => void;
  /** Disconnects from Redux DevTools and stops the tracking effect. */
  readonly destroy: () => void;
}

interface GlobalWithReduxDevtools {
  readonly __REDUX_DEVTOOLS_EXTENSION__?: ReduxDevtoolsExtension;
}

const NOOP_DEVTOOLS_REF: DevtoolsRef = {
  send: () => {},
  destroy: () => {},
};

function isBrowserEnvironment(platformId: unknown): boolean {
  if (platformId !== null && platformId !== undefined) {
    return platformId === 'browser';
  }
  return typeof window !== 'undefined' && typeof document !== 'undefined';
}

function getReduxDevtoolsExtension(): ReduxDevtoolsExtension | null {
  const extension = (globalThis as unknown as GlobalWithReduxDevtools).__REDUX_DEVTOOLS_EXTENSION__;
  if (!extension || typeof extension.connect !== 'function') {
    return null;
  }
  return extension;
}

function parseDevtoolsState<T extends object>(raw: string | undefined): T | null {
  if (typeof raw !== 'string') {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return isPlainRecord(parsed) ? (parsed as T) : null;
  } catch {
    return null;
  }
}

/**
 * Connects a `SignalState` (or any `WritableStateSource`) to the browser Redux DevTools
 * extension for live state inspection and time-travel debugging.
 *
 * - Syncs state updates via an Angular `effect()` with optional `stateSanitizer` and `actionName`.
 * - Handles `JUMP_TO_STATE`, `JUMP_TO_ACTION`, `RESET`, `COMMIT`, and `ROLLBACK` messages
 *   by replacing the full state snapshot without echoing time-traveled snapshots back to DevTools.
 * - Cleans up automatically on `DestroyRef` destroy or via `DevtoolsRef.destroy()`.
 * - Safe no-op during SSR, when `enabled` is `false`, or when the extension is not installed.
 *
 * @example
 * ```ts
 * @Injectable({ providedIn: 'root' })
 * export class TasksStore {
 *   readonly state = signalState({ items: [] as string[] });
 *   readonly devtools = withDevtools(this.state, {
 *     name: 'TasksStore',
 *     enabled: isDevMode(),
 *   });
 * }
 * ```
 */
export function withDevtools<T extends object>(
  state: WritableStateSource<T>,
  options: DevtoolsOptions<T>,
): DevtoolsRef {
  const { name, enabled = true, stateSanitizer, actionName, injector } = options;

  if (!injector) {
    assertInInjectionContext(withDevtools);
  }

  if (!enabled) {
    return NOOP_DEVTOOLS_REF;
  }

  const executeInContext = <R>(fn: () => R): R =>
    injector ? runInInjectionContext(injector, fn) : fn();

  const platformId = executeInContext(() => inject(PLATFORM_ID, { optional: true }));
  if (!isBrowserEnvironment(platformId)) {
    return NOOP_DEVTOOLS_REF;
  }

  const extension = getReduxDevtoolsExtension();
  if (!extension) {
    return NOOP_DEVTOOLS_REF;
  }

  const connection = extension.connect({ name });
  if (!connection) {
    return NOOP_DEVTOOLS_REF;
  }

  const sanitize = (snapshot: T): unknown => (stateSanitizer ? stateSanitizer(snapshot) : snapshot);

  const initialState = getState(state);
  let lastSeenState = initialState;
  let destroyed = false;

  connection.init(sanitize(initialState));

  const applyTimeTravelState = (nextState: T): void => {
    replaceState(state, nextState);
    lastSeenState = getState(state);
  };

  const unsubscribe = connection.subscribe((message: ReduxDevtoolsMessage) => {
    if (destroyed || message.type !== 'DISPATCH') {
      return;
    }

    const payloadType = message.payload?.type;
    if (payloadType === 'JUMP_TO_STATE' || payloadType === 'JUMP_TO_ACTION') {
      const parsed = parseDevtoolsState<T>(message.state);
      if (parsed) {
        applyTimeTravelState(parsed);
      }
      return;
    }

    if (payloadType === 'RESET') {
      applyTimeTravelState(initialState);
      connection.init(sanitize(lastSeenState));
      return;
    }

    if (payloadType === 'COMMIT') {
      connection.init(sanitize(getState(state)));
      return;
    }

    if (payloadType === 'ROLLBACK') {
      const parsed = parseDevtoolsState<T>(message.state);
      if (parsed) {
        applyTimeTravelState(parsed);
        connection.init(sanitize(lastSeenState));
      }
    }
  });

  const resolveActionLabel = (snapshot: T, override?: string): string => {
    if (override !== undefined) {
      return override;
    }
    if (typeof actionName === 'function') {
      return actionName(snapshot);
    }
    return actionName ?? 'State Update';
  };

  const effectRef = executeInContext(() =>
    effect(
      () => {
        const currentState = state[STATE_SOURCE]();
        if (destroyed || Object.is(currentState, lastSeenState)) {
          return;
        }
        lastSeenState = currentState;
        connection.send({ type: resolveActionLabel(currentState) }, sanitize(currentState));
      },
      { injector },
    ),
  );

  const destroy = (): void => {
    if (destroyed) {
      return;
    }
    destroyed = true;
    effectRef.destroy();
    if (typeof unsubscribe === 'function') {
      unsubscribe();
    } else {
      connection.unsubscribe?.();
    }
  };

  const destroyRef = executeInContext(() => inject(DestroyRef, { optional: true }));
  destroyRef?.onDestroy(destroy);

  return {
    send: (label?: string): void => {
      if (destroyed) {
        return;
      }
      const currentState = getState(state);
      lastSeenState = currentState;
      connection.send({ type: resolveActionLabel(currentState, label) }, sanitize(currentState));
    },
    destroy,
  };
}
