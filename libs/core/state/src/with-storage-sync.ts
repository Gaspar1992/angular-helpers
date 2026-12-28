import {
  assertInInjectionContext,
  DestroyRef,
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
 * Minimal, dependency-free asynchronous storage adapter interface.
 */
export interface AsyncStateStorageAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem?(key: string): Promise<void>;
}

/**
 * Structural contract matching `@angular-helpers/storage`'s `StorageTransport`
 * without introducing a package dependency from `@angular-helpers/core`.
 */
export interface StateStorageTransport {
  read(key: string): Promise<unknown>;
  write(key: string, data: unknown): Promise<void>;
  delete?(key: string): Promise<void>;
}

type AnyStorageBackend = StateStorageAdapter | AsyncStateStorageAdapter | StateStorageTransport;

/**
 * Configuration options for `withStorageSync` with synchronous storage adapters.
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
 * Configuration options for `withAsyncStorageSync` (and the deprecated async overload
 * of `withStorageSync`) with asynchronous storage adapters or `StorageTransport` instances.
 */
export interface AsyncStorageSyncOptions<T extends object> extends Omit<
  StorageSyncOptions<T>,
  'storage'
> {
  /**
   * Async storage adapter, `StateStorageTransport`, or lazy factory returning one.
   * Ignored during SSR.
   */
  readonly storage:
    | AsyncStateStorageAdapter
    | StateStorageTransport
    | (() => AsyncStateStorageAdapter | StateStorageTransport | null | undefined);
}

/**
 * Handle returned by `withStorageSync` for synchronous storage adapters.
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

/**
 * Handle returned by `withAsyncStorageSync` (and the deprecated async overload of
 * `withStorageSync`) for asynchronous storage adapters and transports.
 */
export interface AsyncStorageSyncRef {
  /** Re-hydrates state from async storage. Resolves to `true` if a valid payload was loaded. */
  readonly hydrate: () => Promise<boolean>;
  /** Persists the current state to async storage immediately. Resolves to `true` if write succeeded. */
  readonly persist: () => Promise<boolean>;
  /** Removes the persisted key from async storage. */
  readonly clear: () => Promise<void>;
  /** Stops the automatic persistence effect and cancels pending hydration updates. */
  readonly destroy: () => void;
}

function isBrowserEnvironment(platformId: unknown): boolean {
  if (platformId !== null && platformId !== undefined) {
    return platformId === 'browser';
  }
  return typeof window !== 'undefined' && typeof document !== 'undefined';
}

function isPromiseLike<T = unknown>(value: unknown): value is PromiseLike<T> {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    typeof (value as PromiseLike<T>).then === 'function'
  );
}

function isStorageTransport(value: unknown): value is StateStorageTransport {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as StateStorageTransport).read === 'function' &&
    typeof (value as StateStorageTransport).write === 'function'
  );
}

function isLikelyAsyncStorage(value: unknown): boolean {
  if (isStorageTransport(value)) {
    return true;
  }
  if (typeof value === 'object' && value !== null) {
    const adapter = value as Partial<AsyncStateStorageAdapter>;
    return (
      adapter.getItem?.constructor?.name === 'AsyncFunction' ||
      adapter.setItem?.constructor?.name === 'AsyncFunction'
    );
  }
  return false;
}

const MAX_EQUALITY_DEPTH = 64;

function arePayloadsEqual(
  a: unknown,
  b: unknown,
  depth = 0,
  seenA?: WeakSet<object>,
  seenB?: WeakSet<object>,
): boolean {
  if (Object.is(a, b)) {
    return true;
  }

  if (
    depth >= MAX_EQUALITY_DEPTH ||
    typeof a !== 'object' ||
    a === null ||
    typeof b !== 'object' ||
    b === null
  ) {
    return false;
  }

  if (seenA?.has(a) || seenB?.has(b)) {
    return false;
  }

  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false;
    }

    const nextSeenA = seenA ?? new WeakSet<object>();
    const nextSeenB = seenB ?? new WeakSet<object>();
    nextSeenA.add(a);
    nextSeenB.add(b);
    try {
      for (let i = 0; i < a.length; i++) {
        if (!arePayloadsEqual(a[i], b[i], depth + 1, nextSeenA, nextSeenB)) {
          return false;
        }
      }
      return true;
    } finally {
      nextSeenA.delete(a);
      nextSeenB.delete(b);
    }
  }

  if (!isPlainRecord(a) || !isPlainRecord(b)) {
    return false;
  }

  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) {
    return false;
  }

  let hasNestedDifference = false;
  for (let i = 0; i < keysA.length; i++) {
    const key = keysA[i];
    if (!Object.prototype.hasOwnProperty.call(b, key)) {
      return false;
    }
    if (!Object.is(a[key], b[key])) {
      hasNestedDifference = true;
    }
  }

  if (!hasNestedDifference) {
    return true;
  }

  const nextSeenA = seenA ?? new WeakSet<object>();
  const nextSeenB = seenB ?? new WeakSet<object>();
  nextSeenA.add(a);
  nextSeenB.add(b);
  try {
    for (let i = 0; i < keysA.length; i++) {
      const key = keysA[i];
      if (!arePayloadsEqual(a[key], b[key], depth + 1, nextSeenA, nextSeenB)) {
        return false;
      }
    }
    return true;
  } finally {
    nextSeenA.delete(a);
    nextSeenB.delete(b);
  }
}

function resolveStorageBackend<T extends object>(
  storageOption: StorageSyncOptions<T>['storage'] | AsyncStorageSyncOptions<T>['storage'],
  onError: StorageSyncOptions<T>['onError'],
  operation: 'read' | 'write' | 'clear',
): AnyStorageBackend | null {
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

const NOOP_ASYNC_SYNC_REF: AsyncStorageSyncRef = {
  hydrate: () => Promise.resolve(false),
  persist: () => Promise.resolve(false),
  clear: () => Promise.resolve(),
  destroy: () => {},
};

/**
 * Hydrates a `SignalState` from a storage adapter on initialization and automatically
 * persists subsequent state updates via an Angular `effect()`.
 *
 * Supports synchronous `StateStorageAdapter` (`localStorage`, `sessionStorage`).
 * For asynchronous `AsyncStateStorageAdapter`, `StateStorageTransport`, or lazy async
 * storage factories, prefer `withAsyncStorageSync` for deterministic Promise semantics
 * under both browser and SSR platforms.
 *
 * Safe under SSR: when running on the server, storage is never touched and a no-op
 * sync ref is returned.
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
): StorageSyncRef;
/**
 * @deprecated Use `withAsyncStorageSync` instead. Calling `withStorageSync` with
 * asynchronous adapters cannot reliably detect lazy async factories or plain Promise
 * adapters during SSR.
 */
export function withStorageSync<T extends object>(
  state: WritableStateSource<T>,
  options: AsyncStorageSyncOptions<T>,
): AsyncStorageSyncRef;
export function withStorageSync<T extends object>(
  state: WritableStateSource<T>,
  options: StorageSyncOptions<T> | AsyncStorageSyncOptions<T>,
): StorageSyncRef | AsyncStorageSyncRef {
  return createStorageSync(state, options, false, withStorageSync);
}

/**
 * Hydrates a `SignalState` from an asynchronous storage adapter, `StateStorageTransport`,
 * or lazy async storage factory on initialization and automatically persists subsequent
 * state updates via an Angular `effect()`.
 *
 * Always returns an `AsyncStorageSyncRef` whose `hydrate()`, `persist()`, and `clear()`
 * methods return Promises — including under SSR (where lazy storage factories are never
 * invoked and `NOOP_ASYNC_SYNC_REF` is returned) and when adapters return `null` or throw
 * synchronously in the browser.
 *
 * @example
 * ```ts
 * @Injectable({ providedIn: 'root' })
 * export class PreferencesService {
 *   readonly state = signalState({ theme: 'light', pageSize: 25 });
 *   readonly sync = withAsyncStorageSync(this.state, {
 *     key: 'app:prefs',
 *     storage: () => this.asyncStorage,
 *   });
 * }
 * ```
 */
export function withAsyncStorageSync<T extends object>(
  state: WritableStateSource<T>,
  options: AsyncStorageSyncOptions<T>,
): AsyncStorageSyncRef {
  return createStorageSync(state, options, true, withAsyncStorageSync) as AsyncStorageSyncRef;
}

function createStorageSync<T extends object>(
  state: WritableStateSource<T>,
  options: StorageSyncOptions<T> | AsyncStorageSyncOptions<T>,
  forceAsync: boolean,
  callerFn: (...args: never[]) => unknown,
): StorageSyncRef | AsyncStorageSyncRef {
  const {
    key,
    storage,
    serialize: customSerialize,
    deserialize: customDeserialize,
    select,
    onError,
    injector,
  } = options;

  const serialize = customSerialize ?? ((value: Partial<T>) => JSON.stringify(value));
  const deserialize = customDeserialize ?? ((raw: string) => JSON.parse(raw) as Partial<T>);

  if (!injector) {
    assertInInjectionContext(callerFn);
  }

  const executeInContext = <R>(fn: () => R): R =>
    injector ? runInInjectionContext(injector, fn) : fn();

  const platformId = executeInContext(() => inject(PLATFORM_ID, { optional: true }));

  if (!isBrowserEnvironment(platformId)) {
    return forceAsync || isLikelyAsyncStorage(storage) ? NOOP_ASYNC_SYNC_REF : NOOP_SYNC_REF;
  }

  let destroyed = false;
  let isAsyncMode = forceAsync || isLikelyAsyncStorage(storage);
  let lastSerialized: string | null = null;
  let lastPersistedPayload: Partial<T> | null = null;
  let hydrationToken = 0;
  let lastSeenState = untracked(state[STATE_SOURCE]);

  const destroyRef = executeInContext(() => inject(DestroyRef, { optional: true }));
  destroyRef?.onDestroy(() => {
    destroyed = true;
  });

  const parseStoredPayload = (raw: unknown, allowPlainObject: boolean): Partial<T> | null => {
    if (raw === null || raw === undefined) {
      return null;
    }

    let parsed: unknown;
    if (typeof raw === 'string') {
      parsed = deserialize(raw);
    } else if (allowPlainObject && !customDeserialize && isPlainRecord(raw)) {
      parsed = raw;
    } else {
      onError?.(
        new TypeError(`Stored value for key "${key}" did not deserialize to a plain object.`),
        'read',
      );
      return null;
    }

    if (!isPlainRecord(parsed)) {
      onError?.(
        new TypeError(`Stored value for key "${key}" did not deserialize to a plain object.`),
        'read',
      );
      return null;
    }

    return parsed as Partial<T>;
  };

  const applyHydratedPayload = (
    raw: unknown,
    allowPlainObject: boolean,
    stateBeforeHydrate: T,
    token: number,
  ): boolean => {
    if (destroyed || token !== hydrationToken) {
      return false;
    }
    if (!Object.is(untracked(state[STATE_SOURCE]), stateBeforeHydrate)) {
      return false;
    }

    const parsed = parseStoredPayload(raw, allowPlainObject);
    if (!parsed) {
      return false;
    }

    patchState(state, parsed);
    lastSeenState = untracked(state[STATE_SOURCE]);
    lastSerialized = null;
    try {
      lastPersistedPayload = select ? select(lastSeenState) : lastSeenState;
    } catch {
      lastPersistedPayload = null;
    }
    return true;
  };

  const hydrate = (): boolean | Promise<boolean> => {
    if (destroyed) {
      return isAsyncMode ? Promise.resolve(false) : false;
    }

    const backend = resolveStorageBackend(storage, onError, 'read');
    if (!backend) {
      return isAsyncMode ? Promise.resolve(false) : false;
    }

    const token = ++hydrationToken;
    const stateBeforeHydrate = untracked(state[STATE_SOURCE]);

    if (isStorageTransport(backend)) {
      isAsyncMode = true;
      try {
        return Promise.resolve(backend.read(key))
          .then((raw) => applyHydratedPayload(raw, true, stateBeforeHydrate, token))
          .catch((error: unknown) => {
            if (!destroyed) {
              onError?.(error, 'read');
            }
            return false;
          });
      } catch (error) {
        if (!destroyed) {
          onError?.(error, 'read');
        }
        return Promise.resolve(false);
      }
    }

    try {
      const rawOrPromise = backend.getItem(key);
      if (isPromiseLike<string | null>(rawOrPromise)) {
        isAsyncMode = true;
        return Promise.resolve(rawOrPromise)
          .then((raw) => applyHydratedPayload(raw, false, stateBeforeHydrate, token))
          .catch((error: unknown) => {
            if (!destroyed) {
              onError?.(error, 'read');
            }
            return false;
          });
      }

      const applied = applyHydratedPayload(rawOrPromise, false, stateBeforeHydrate, token);
      return isAsyncMode ? Promise.resolve(applied) : applied;
    } catch (error) {
      onError?.(error, 'read');
      return isAsyncMode ? Promise.resolve(false) : false;
    }
  };

  const writeState = (currentState: T, force: boolean): boolean | Promise<boolean> => {
    const backend = resolveStorageBackend(storage, onError, 'write');
    if (!backend) {
      return isAsyncMode ? Promise.resolve(false) : false;
    }

    let payload: Partial<T>;
    try {
      payload = select ? select(currentState) : currentState;
    } catch (error) {
      onError?.(error, 'write');
      return isAsyncMode ? Promise.resolve(false) : false;
    }

    if (
      !force &&
      lastPersistedPayload !== null &&
      arePayloadsEqual(payload, lastPersistedPayload)
    ) {
      return isAsyncMode ? Promise.resolve(true) : true;
    }

    if (isStorageTransport(backend) && !customSerialize) {
      isAsyncMode = true;
      try {
        return Promise.resolve(backend.write(key, payload))
          .then(() => {
            lastPersistedPayload = payload;
            return true;
          })
          .catch((error: unknown) => {
            onError?.(error, 'write');
            return false;
          });
      } catch (error) {
        onError?.(error, 'write');
        return Promise.resolve(false);
      }
    }

    let serialized: string;
    try {
      serialized = serialize(payload);
    } catch (error) {
      onError?.(error, 'write');
      return isAsyncMode ? Promise.resolve(false) : false;
    }

    if (!force && serialized === lastSerialized) {
      lastPersistedPayload = payload;
      return isAsyncMode ? Promise.resolve(true) : true;
    }

    if (isStorageTransport(backend)) {
      isAsyncMode = true;
      try {
        return Promise.resolve(backend.write(key, serialized))
          .then(() => {
            lastSerialized = serialized;
            lastPersistedPayload = payload;
            return true;
          })
          .catch((error: unknown) => {
            onError?.(error, 'write');
            return false;
          });
      } catch (error) {
        onError?.(error, 'write');
        return Promise.resolve(false);
      }
    }

    try {
      const result = backend.setItem(key, serialized);
      if (isPromiseLike<void>(result)) {
        isAsyncMode = true;
        return Promise.resolve(result)
          .then(() => {
            lastSerialized = serialized;
            lastPersistedPayload = payload;
            return true;
          })
          .catch((error: unknown) => {
            onError?.(error, 'write');
            return false;
          });
      }

      lastSerialized = serialized;
      lastPersistedPayload = payload;
      return isAsyncMode ? Promise.resolve(true) : true;
    } catch (error) {
      onError?.(error, 'write');
      return isAsyncMode ? Promise.resolve(false) : false;
    }
  };

  const persist = (): boolean | Promise<boolean> =>
    writeState(untracked(state[STATE_SOURCE]), true);

  const clear = (): void | Promise<void> => {
    const backend = resolveStorageBackend(storage, onError, 'clear');
    if (!backend) {
      return isAsyncMode ? Promise.resolve() : undefined;
    }

    if (isStorageTransport(backend)) {
      isAsyncMode = true;
      if (!backend.delete) {
        return Promise.resolve();
      }
      try {
        return Promise.resolve(backend.delete(key))
          .then(() => {
            lastSerialized = null;
            lastPersistedPayload = null;
          })
          .catch((error: unknown) => {
            onError?.(error, 'clear');
          });
      } catch (error) {
        onError?.(error, 'clear');
        return Promise.resolve();
      }
    }

    if (!backend.removeItem) {
      return isAsyncMode ? Promise.resolve() : undefined;
    }

    try {
      const result = backend.removeItem(key);
      if (isPromiseLike<void>(result)) {
        isAsyncMode = true;
        return Promise.resolve(result)
          .then(() => {
            lastSerialized = null;
            lastPersistedPayload = null;
          })
          .catch((error: unknown) => {
            onError?.(error, 'clear');
          });
      }

      lastSerialized = null;
      lastPersistedPayload = null;
      return isAsyncMode ? Promise.resolve() : undefined;
    } catch (error) {
      onError?.(error, 'clear');
      return isAsyncMode ? Promise.resolve() : undefined;
    }
  };

  void hydrate();

  lastSeenState = untracked(state[STATE_SOURCE]);

  const effectRef = executeInContext(() =>
    effect(
      () => {
        const currentState = state[STATE_SOURCE]();
        if (Object.is(currentState, lastSeenState)) {
          return;
        }
        lastSeenState = currentState;
        void writeState(currentState, false);
      },
      { injector },
    ),
  );

  return {
    hydrate,
    persist,
    clear,
    destroy: () => {
      destroyed = true;
      effectRef.destroy();
    },
  } as StorageSyncRef | AsyncStorageSyncRef;
}
