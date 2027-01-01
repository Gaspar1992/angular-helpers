import {
  assertInInjectionContext,
  DestroyRef,
  effect,
  inject,
  type Injector,
  PLATFORM_ID,
  runInInjectionContext,
  signal,
  type Signal,
  TransferState,
} from '@angular/core';
import { ɵreadTransferState, ɵwriteTransferState } from '@angular-helpers/core';
import { isPlainRecord } from './deep-signal';
import { getState } from './get-state';
import { patchState } from './patch-state';
import { replaceState } from './replace-state';
import { STATE_SOURCE, type WritableStateSource } from './signal-state';

/**
 * Configuration options for `withTransferState`.
 */
export interface TransferStateSyncOptions<T extends object, TSerialized = Partial<T>> {
  /** Unique `TransferState` key under which the state snapshot is transferred. */
  readonly key: string;
  /**
   * Optional selector to transfer only a subset of the state object.
   * Defaults to transferring the full state object.
   */
  readonly select?: (state: T) => Partial<T>;
  /**
   * Optional custom merge function combining the hydrated payload with the current
   * in-memory state. Replaces the default shallow `patchState` merge during hydration.
   * Pass `deepMergeState` to preserve nested default properties.
   */
  readonly merge?: (hydratedState: unknown, currentState: T) => T;
  /**
   * Whether to remove the key from `TransferState` after hydrating in the browser.
   * Default: `true`.
   */
  readonly removeOnRead?: boolean;
  /** Custom serializer invoked on the server before storing into `TransferState`. */
  readonly serialize?: (state: Partial<T>) => TSerialized;
  /** Custom deserializer invoked in the browser after reading from `TransferState`. */
  readonly deserialize?: (raw: TSerialized) => Partial<T>;
  /**
   * Optional Angular `Injector` when calling `withTransferState` outside an injection context.
   */
  readonly injector?: Injector;
}

/**
 * Handle returned by `withTransferState`.
 */
export interface TransferStateRef {
  /** Readonly signal indicating whether state was hydrated from `TransferState` in the browser. */
  readonly isHydrated: Signal<boolean>;
  /** Manually serializes and writes the current state (or selected slice) to `TransferState` on the server. */
  readonly serialize: () => boolean;
  /** Manually hydrates state from `TransferState` in the browser. */
  readonly hydrate: () => boolean;
  /** Stops automatic server-side synchronization (`effect()`). */
  readonly destroy: () => void;
}

function isServerEnvironment(platformId: unknown): boolean {
  return platformId === 'server';
}

function isBrowserEnvironment(platformId: unknown): boolean {
  if (platformId !== null && platformId !== undefined) {
    return platformId === 'browser';
  }
  return typeof window !== 'undefined' && typeof document !== 'undefined';
}

function isShallowEqualRecord(prev: unknown, next: unknown): boolean {
  if (Object.is(prev, next)) {
    return true;
  }
  if (!isPlainRecord(prev) || !isPlainRecord(next)) {
    return false;
  }
  const prevKeys = Object.keys(prev);
  const nextKeys = Object.keys(next);
  if (prevKeys.length !== nextKeys.length) {
    return false;
  }
  for (const key of prevKeys) {
    if (!Object.prototype.hasOwnProperty.call(next, key) || !Object.is(prev[key], next[key])) {
      return false;
    }
  }
  return true;
}

/**
 * Transfers selected `signalState` slices from SSR to the browser via Angular `TransferState`.
 *
 * - On the server: writes the current state (or `select(state)` slice) into `TransferState`
 *   immediately and keeps it synchronized whenever `patchState` updates the store.
 * - In the browser: hydrates the store synchronously during initialization before
 *   `withStorageSync` reconciles client storage, and removes the consumed key by default.
 * - Falls back safely without throwing when `TransferState` is absent or serialization fails.
 *
 * @example
 * ```ts
 * @Injectable({ providedIn: 'root' })
 * export class AppStore {
 *   readonly state = signalState({ user: null as User | null, theme: 'light' });
 *   readonly transfer = withTransferState(this.state, {
 *     key: 'app:state',
 *     select: (s) => ({ user: s.user }),
 *   });
 *   readonly storage = withStorageSync(this.state, {
 *     key: 'app:prefs',
 *     select: (s) => ({ theme: s.theme }),
 *   });
 * }
 * ```
 */
export function withTransferState<T extends object, TSerialized = Partial<T>>(
  state: WritableStateSource<T>,
  keyOrOptions: string | TransferStateSyncOptions<T, TSerialized>,
): TransferStateRef {
  const options: TransferStateSyncOptions<T, TSerialized> =
    typeof keyOrOptions === 'string' ? { key: keyOrOptions } : keyOrOptions;

  const {
    key,
    select,
    merge,
    removeOnRead = true,
    serialize: customSerialize,
    deserialize: customDeserialize,
    injector,
  } = options;

  if (!injector) {
    assertInInjectionContext(withTransferState);
  }

  const executeInContext = <R>(fn: () => R): R =>
    injector ? runInInjectionContext(injector, fn) : fn();

  const platformId = executeInContext(() => inject(PLATFORM_ID, { optional: true }));
  const transferState = executeInContext(() => inject(TransferState, { optional: true }));
  const isServer = isServerEnvironment(platformId);
  const isBrowser = isBrowserEnvironment(platformId);

  const hydratedSignal = signal(false);
  let destroyed = false;
  let hasSyncedRootState = false;
  let lastSyncedRootState: T | undefined;
  let hasLastWrittenSlice = false;
  let lastWrittenSlice: Partial<T> | undefined;

  const writeSnapshot = (current: T, skipIfUnchanged: boolean): boolean => {
    if (destroyed || !isServer || !transferState) {
      return false;
    }

    let payload: Partial<T>;
    try {
      payload = select ? select(current) : current;
    } catch {
      return false;
    }

    if (skipIfUnchanged && hasLastWrittenSlice && isShallowEqualRecord(lastWrittenSlice, payload)) {
      return false;
    }

    const written = ɵwriteTransferState<Partial<T>, TSerialized>(transferState, key, payload, {
      serialize: customSerialize,
    });
    if (written) {
      hasLastWrittenSlice = true;
      lastWrittenSlice = payload;
    }
    return written;
  };

  const serializeCurrentState = (): boolean => {
    if (destroyed || !isServer || !transferState) {
      return false;
    }
    const current = getState(state);
    hasSyncedRootState = true;
    lastSyncedRootState = current;
    return writeSnapshot(current, false);
  };

  const hydrateFromTransferState = (): boolean => {
    if (destroyed || !isBrowser || !transferState) {
      return false;
    }

    const result = ɵreadTransferState<Partial<T>, TSerialized>(transferState, key, {
      removeOnRead,
      deserialize: customDeserialize,
    });

    if (!result.hit || !isPlainRecord(result.value)) {
      return false;
    }

    if (merge) {
      let nextState: T;
      try {
        nextState = merge(result.value, getState(state));
      } catch {
        return false;
      }
      if (!isPlainRecord(nextState)) {
        return false;
      }
      replaceState(state, nextState);
    } else {
      patchState(state, result.value);
    }

    hydratedSignal.set(true);
    return true;
  };

  let effectRef: { destroy: () => void } | null = null;

  const destroy = (): void => {
    destroyed = true;
    if (effectRef) {
      const ref = effectRef;
      effectRef = null;
      ref.destroy();
    }
  };

  const destroyRef = executeInContext(() => inject(DestroyRef, { optional: true }));
  destroyRef?.onDestroy(destroy);

  if (isServer && transferState) {
    serializeCurrentState();

    effectRef = executeInContext(() =>
      effect(() => {
        // Track state updates on the server so TransferState stays in sync after patchState
        const current = state[STATE_SOURCE]();
        if (hasSyncedRootState && Object.is(current, lastSyncedRootState)) {
          return;
        }
        hasSyncedRootState = true;
        lastSyncedRootState = current;
        writeSnapshot(current, true);
      }),
    );
  } else if (isBrowser && transferState) {
    hydrateFromTransferState();
  }

  return {
    isHydrated: hydratedSignal.asReadonly(),
    serialize: serializeCurrentState,
    hydrate: hydrateFromTransferState,
    destroy,
  };
}
