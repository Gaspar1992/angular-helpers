import {
  assertInInjectionContext,
  effect,
  inject,
  type Injector,
  PLATFORM_ID,
  runInInjectionContext,
  untracked,
} from '@angular/core';
import { isPlainRecord } from './deep-signal';
import { patchState } from './patch-state';
import { STATE_SOURCE, type WritableStateSource } from './signal-state';

/**
 * Minimal, dependency-free synchronous storage adapter interface.
 * Natively satisfied by `window.localStorage` and `window.sessionStorage`.
 */
export interface StateStorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

/**
 * Configuration options for `withStorageSync`.
 */
export interface StorageSyncOptions<T extends object> {
  /** Storage key under which the serialized state is persisted. */
  readonly key: string;
  /**
   * Storage adapter or lazy factory returning a storage adapter.
   * Defaults to `globalThis.localStorage` in browser environments.
   * Ignored during SSR.
   */
  readonly storage?: StateStorageAdapter | (() => StateStorageAdapter | null | undefined);
  /** Custom serializer. Defaults to `JSON.stringify`. */
  readonly serialize?: (state: Partial<T>) => string;
  /** Custom deserializer. Defaults to `JSON.parse`. */
  readonly deserialize?: (raw: string) => Partial<T>;
  /**
   * Optional selector to persist only a subset of the state object.
   * Defaults to persisting the full state object.
   */
  readonly select?: (state: T) => Partial<T>;
  /**
   * Optional error handler invoked when storage read, write, clear,
   * serialization, or deserialization fails.
   */
  readonly onError?: (error: unknown, operation: 'read' | 'write' | 'clear') => void;
  /**
   * Optional Angular `Injector` when calling `withStorageSync` outside an injection context.
   */
  readonly injector?: Injector;
}

/**
 * Handle returned by `withStorageSync` for manual hydration, persistence, cleanup, and teardown.
 */
export interface StorageSyncRef {
  /** Re-hydrates state from storage. Returns `true` if a valid payload was loaded. */
  readonly hydrate: () => boolean;
  /** Persists the current state to storage immediately. Returns `true` if write succeeded. */
  readonly persist: () => boolean;
  /** Removes the persisted key from storage (if the adapter implements `removeItem`). */
  readonly clear: () => void;
  /** Stops the automatic persistence effect. */
  readonly destroy: () => void;
}

function isBrowserEnvironment(platformId: unknown): boolean {
  if (platformId !== null && platformId !== undefined) {
    return platformId === 'browser';
  }
  return typeof window !== 'undefined' && typeof document !== 'undefined';
}

function resolveStorageAdapter<T extends object>(
  storageOption: StorageSyncOptions<T>['storage'],
  onError: StorageSyncOptions<T>['onError'],
  operation: 'read' | 'write' | 'clear',
): StateStorageAdapter | null {
  try {
    if (typeof storageOption === 'function') {
      return storageOption() ?? null;
    }
    if (storageOption) {
      return storageOption;
    }
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return globalThis.localStorage ?? null;
    }
    return null;
  } catch (error) {
    onError?.(error, operation);
    return null;
  }
}

const NOOP_SYNC_REF: StorageSyncRef = {
  hydrate: () => false,
  persist: () => false,
  clear: () => {},
  destroy: () => {},
};

/**
 * Hydrates a `SignalState` from a storage adapter on initialization and automatically
 * persists subsequent state updates via an Angular `effect()`.
 *
 * Safe under SSR: when running on the server, storage is never touched and a no-op
 * `StorageSyncRef` is returned.
 *
 * @example
 * ```ts
 * @Injectable({ providedIn: 'root' })
 * export class PreferencesService {
 *   readonly state = signalState({ theme: 'light', pageSize: 25 });
 *   readonly sync = withStorageSync(this.state, { key: 'app:prefs' });
 * }
 * ```
 */
export function withStorageSync<T extends object>(
  state: WritableStateSource<T>,
  options: StorageSyncOptions<T>,
): StorageSyncRef {
  const {
    key,
    storage,
    serialize = (value) => JSON.stringify(value),
    deserialize = (raw) => JSON.parse(raw) as Partial<T>,
    select,
    onError,
    injector,
  } = options;

  if (!injector) {
    assertInInjectionContext(withStorageSync);
  }

  const executeInContext = <R>(fn: () => R): R =>
    injector ? runInInjectionContext(injector, fn) : fn();

  const platformId = executeInContext(() => inject(PLATFORM_ID, { optional: true }));

  if (!isBrowserEnvironment(platformId)) {
    return NOOP_SYNC_REF;
  }

  let lastSerialized: string | null = null;

  const hydrate = (): boolean => {
    const adapter = resolveStorageAdapter(storage, onError, 'read');
    if (!adapter) {
      return false;
    }

    try {
      const raw = adapter.getItem(key);
      if (raw === null || raw === undefined) {
        return false;
      }

      const parsed = deserialize(raw);
      if (!isPlainRecord(parsed)) {
        onError?.(
          new TypeError(`Stored value for key "${key}" did not deserialize to a plain object.`),
          'read',
        );
        return false;
      }

      patchState(state, parsed as Partial<T>);
      return true;
    } catch (error) {
      onError?.(error, 'read');
      return false;
    }
  };

  const writeState = (currentState: T, force: boolean): boolean => {
    const adapter = resolveStorageAdapter(storage, onError, 'write');
    if (!adapter) {
      return false;
    }

    try {
      const payload = select ? select(currentState) : currentState;
      const serialized = serialize(payload);
      if (!force && serialized === lastSerialized) {
        return true;
      }
      adapter.setItem(key, serialized);
      lastSerialized = serialized;
      return true;
    } catch (error) {
      onError?.(error, 'write');
      return false;
    }
  };

  const persist = (): boolean => writeState(untracked(state[STATE_SOURCE]), true);

  const clear = (): void => {
    const adapter = resolveStorageAdapter(storage, onError, 'clear');
    if (!adapter?.removeItem) {
      return;
    }

    try {
      adapter.removeItem(key);
      lastSerialized = null;
    } catch (error) {
      onError?.(error, 'clear');
    }
  };

  hydrate();

  let lastSeenState = untracked(state[STATE_SOURCE]);

  const effectRef = executeInContext(() =>
    effect(
      () => {
        const currentState = state[STATE_SOURCE]();
        if (Object.is(currentState, lastSeenState)) {
          return;
        }
        lastSeenState = currentState;
        writeState(currentState, false);
      },
      { injector },
    ),
  );

  return {
    hydrate,
    persist,
    clear,
    destroy: () => effectRef.destroy(),
  };
}
