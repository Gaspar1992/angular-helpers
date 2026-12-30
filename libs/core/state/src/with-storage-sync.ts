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
} from '@angular/core';
import { isPlainRecord } from './deep-signal';
import { getState } from './get-state';
import { patchState } from './patch-state';
import { replaceState } from './replace-state';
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
  /**
   * Optional subscription hook for external changes (multi-tab synchronization).
   * Passes `undefined` when the key is deleted or storage is cleared.
   * Returns an unsubscribe function.
   */
  onChange?(key: string, callback: (value: unknown) => void): () => void;
}

/**
 * Operation kind reported to `onError` callbacks.
 */
export type StorageSyncOperation = 'read' | 'write' | 'clear' | 'migrate';

/**
 * Post-hydration callback optionally returned by `onRehydrateStorage`.
 * Invoked with `(state, undefined)` when hydration settles without errors,
 * or `(undefined, error)` when reading, migrating, or merging fails.
 */
export type RehydrateStorageListener<T extends object> = (state?: T, error?: unknown) => void;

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
   * Optional schema version number for persisted payloads.
   * When configured, stored payloads are wrapped in a `{ state, version }` envelope and
   * legacy unversioned plain-object payloads are treated as version `0`.
   * When omitted, raw plain-object serialization is used unchanged.
   */
  readonly version?: number;
  /**
   * Optional synchronous migration function invoked when the stored payload version
   * is older than the configured `version`.
   */
  readonly migrate?: (persistedState: unknown, version: number) => Partial<T>;
  /**
   * Optional custom merge function combining the hydrated payload with the current
   * in-memory state. Replaces the default shallow `patchState` merge during hydration.
   * Pass `deepMergeState` to preserve nested default properties.
   */
  readonly merge?: (persistedState: unknown, currentState: T) => T;
  /**
   * When `true`, skips automatic hydration during initialization.
   * Call `sync.hydrate()` manually when ready to hydrate.
   */
  readonly skipHydration?: boolean;
  /**
   * Optional lifecycle hook invoked before hydration begins.
   * May return a listener invoked with `(state, error)` once hydration settles.
   */
  readonly onRehydrateStorage?: (state: T) => RehydrateStorageListener<T> | void;
  /**
   * Optional error handler invoked when storage read, write, clear,
   * serialization, deserialization, or migration fails.
   */
  readonly onError?: (error: unknown, operation: StorageSyncOperation) => void;
  /**
   * Whether to synchronize state updates from other browser tabs.
   *
   * Defaults to `true` in browser environments: attaches a `window` `storage`
   * listener when the resolved backend is `window.localStorage`, or subscribes
   * to `StateStorageTransport.onChange` when implemented.
   * Always disabled under SSR.
   */
  readonly crossTabSync?: boolean;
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
  'storage' | 'migrate'
> {
  /**
   * Async storage adapter, `StateStorageTransport`, or lazy factory returning one.
   * Ignored during SSR.
   */
  readonly storage:
    | AsyncStateStorageAdapter
    | StateStorageTransport
    | (() => AsyncStateStorageAdapter | StateStorageTransport | null | undefined);
  /**
   * Optional synchronous or asynchronous migration function invoked when the stored
   * payload version is older than the configured `version`.
   */
  readonly migrate?: (persistedState: unknown, version: number) => Partial<T> | Promise<Partial<T>>;
}

/**
 * Handle returned by `withStorageSync` for synchronous storage adapters.
 */
export interface StorageSyncRef {
  /** Readonly signal indicating whether hydration has completed. Always `false` under SSR. */
  readonly isHydrated: Signal<boolean>;
  /** Re-hydrates state from storage. Returns `true` if a valid payload was loaded. */
  readonly hydrate: () => boolean;
  /** Persists the current state to storage immediately. Returns `true` if write succeeded. */
  readonly persist: () => boolean;
  /** Removes the persisted key from storage (if the adapter implements `removeItem`). */
  readonly clear: () => void;
  /** Stops the automatic persistence effect and detaches any cross-tab sync listeners. */
  readonly destroy: () => void;
}

/**
 * Handle returned by `withAsyncStorageSync` (and the deprecated async overload of
 * `withStorageSync`) for asynchronous storage adapters and transports.
 */
export interface AsyncStorageSyncRef {
  /** Readonly signal indicating whether async hydration has completed. Always `false` under SSR. */
  readonly isHydrated: Signal<boolean>;
  /** Re-hydrates state from async storage. Resolves to `true` if a valid payload was loaded. */
  readonly hydrate: () => Promise<boolean>;
  /** Persists the current state to async storage immediately. Resolves to `true` if write succeeded. */
  readonly persist: () => Promise<boolean>;
  /** Removes the persisted key from async storage. */
  readonly clear: () => Promise<void>;
  /** Stops the automatic persistence effect, detaches cross-tab sync listeners, and cancels pending hydration updates. */
  readonly destroy: () => void;
}

type VersionedEnvelope = {
  readonly state: Record<string, unknown>;
  readonly version: number;
};

type CustomSerializedVersionedEnvelope = {
  readonly __ahVersion: number;
  readonly data: string;
};

interface StorageBackendResolution {
  readonly backend: AnyStorageBackend | null;
  readonly failed: boolean;
  readonly error?: unknown;
}

type ParseResult =
  | { readonly ok: true; readonly value: null }
  | {
      readonly ok: true;
      readonly value: Record<string, unknown>;
      readonly persistedVersion?: number;
    }
  | { readonly ok: false; readonly error: unknown };

interface CommitResult {
  readonly applied: boolean;
  readonly stale: boolean;
  readonly error?: unknown;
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

function isLocalStorageBackend(backend: AnyStorageBackend | null): backend is Storage {
  if (!backend || typeof window === 'undefined') {
    return false;
  }
  try {
    return backend === window.localStorage;
  } catch {
    return false;
  }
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

function isVersionedEnvelope(value: Record<string, unknown>): value is VersionedEnvelope {
  const keys = Object.keys(value);
  return (
    keys.length === 2 &&
    typeof value['version'] === 'number' &&
    Number.isFinite(value['version']) &&
    isPlainRecord(value['state'])
  );
}

function isCustomSerializedVersionedEnvelope(
  value: unknown,
): value is CustomSerializedVersionedEnvelope {
  if (!isPlainRecord(value)) {
    return false;
  }
  const keys = Object.keys(value);
  return (
    keys.length === 2 &&
    typeof value['__ahVersion'] === 'number' &&
    Number.isFinite(value['__ahVersion']) &&
    typeof value['data'] === 'string'
  );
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
  operation: StorageSyncOperation,
): StorageBackendResolution {
  try {
    if (typeof storageOption === 'function') {
      return { backend: storageOption() ?? null, failed: false };
    }
    if (storageOption) {
      return { backend: storageOption, failed: false };
    }
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return { backend: globalThis.localStorage ?? null, failed: false };
    }
    return { backend: null, failed: false };
  } catch (error) {
    onError?.(error, operation);
    return { backend: null, failed: true, error };
  }
}

const NOOP_IS_HYDRATED: Signal<boolean> = signal(false).asReadonly();

const NOOP_SYNC_REF: StorageSyncRef = {
  isHydrated: NOOP_IS_HYDRATED,
  hydrate: () => false,
  persist: () => false,
  clear: () => {},
  destroy: () => {},
};

const NOOP_ASYNC_SYNC_REF: AsyncStorageSyncRef = {
  isHydrated: NOOP_IS_HYDRATED,
  hydrate: () => Promise.resolve(false),
  persist: () => Promise.resolve(false),
  clear: () => Promise.resolve(),
  destroy: () => {},
};

/**
 * Hydrates a `SignalState` from a storage adapter on initialization and automatically
 * persists subsequent state updates via an Angular `effect()`.
 *
 * Supports synchronous `StateStorageAdapter` (`localStorage`, `sessionStorage`),
 * optional versioned schema migrations (`version`, `migrate`), custom state merging
 * (`merge`, `deepMergeState`), deferred hydration (`skipHydration`), lifecycle hooks
 * (`onRehydrateStorage`), and a reactive `isHydrated` signal.
 *
 * For asynchronous `AsyncStateStorageAdapter`, `StateStorageTransport`, or lazy async
 * storage factories, prefer `withAsyncStorageSync` for deterministic Promise semantics
 * under both browser and SSR platforms.
 *
 * Safe under SSR: when running on the server, storage is never touched and a no-op
 * sync ref is returned with `isHydrated()` permanently `false`.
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
 * Supports synchronous or asynchronous `migrate` functions, custom `merge` (or
 * `deepMergeState`), `skipHydration`, `onRehydrateStorage`, and a reactive `isHydrated`
 * signal to gate UI rendering until async hydration settles.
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
    version,
    migrate,
    merge,
    skipHydration = false,
    onRehydrateStorage,
    onError,
    crossTabSync = true,
    injector,
  } = options;

  const hasVersion = version !== undefined;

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
  let externalSyncToken = 0;
  let lastSeenState = getState(state);
  let crossTabCleanup: (() => void) | null = null;
  let initialBackendResolution: StorageBackendResolution | null = null;
  const hydratedSignal = signal(false);

  const cleanupCrossTabSync = (): void => {
    const cleanup = crossTabCleanup;
    crossTabCleanup = null;
    if (cleanup) {
      try {
        cleanup();
      } catch {
        // Ignore teardown errors from external unsubscribe callbacks
      }
    }
  };

  const destroyRef = executeInContext(() => inject(DestroyRef, { optional: true }));
  destroyRef?.onDestroy(() => {
    destroyed = true;
    cleanupCrossTabSync();
  });

  const invokePostRehydrationCallback = (
    callback: RehydrateStorageListener<T> | void,
    hydratedState: T | undefined,
    error: unknown,
  ): void => {
    if (!callback) {
      return;
    }
    try {
      callback(hydratedState, error);
    } catch (callbackError) {
      onError?.(callbackError, 'read');
    }
  };

  const parseStoredPayload = (raw: unknown, allowPlainObject: boolean): ParseResult => {
    if (raw === null || raw === undefined) {
      return { ok: true, value: null };
    }

    if (hasVersion && customDeserialize) {
      if (typeof raw !== 'string') {
        return {
          ok: false,
          error: new TypeError(
            `Stored value for key "${key}" did not deserialize to a plain object.`,
          ),
        };
      }

      let rawPayload = raw;
      let persistedVersion = 0;
      try {
        const outerEnvelope: unknown = JSON.parse(raw);
        if (isCustomSerializedVersionedEnvelope(outerEnvelope)) {
          rawPayload = outerEnvelope.data;
          persistedVersion = outerEnvelope.__ahVersion;
        }
      } catch {
        // Legacy non-JSON custom-serialized payload — pass raw string directly as version 0.
      }

      let parsed: unknown;
      try {
        parsed = customDeserialize(rawPayload);
      } catch (error) {
        return { ok: false, error };
      }

      if (!isPlainRecord(parsed)) {
        return {
          ok: false,
          error: new TypeError(
            `Stored value for key "${key}" did not deserialize to a plain object.`,
          ),
        };
      }

      return { ok: true, value: parsed, persistedVersion };
    }

    let parsed: unknown;
    if (typeof raw === 'string') {
      try {
        parsed = customDeserialize ? customDeserialize(raw) : (JSON.parse(raw) as unknown);
      } catch (error) {
        return { ok: false, error };
      }
    } else if (allowPlainObject && !customDeserialize && isPlainRecord(raw)) {
      parsed = raw;
    } else {
      return {
        ok: false,
        error: new TypeError(
          `Stored value for key "${key}" did not deserialize to a plain object.`,
        ),
      };
    }

    if (!isPlainRecord(parsed)) {
      return {
        ok: false,
        error: new TypeError(
          `Stored value for key "${key}" did not deserialize to a plain object.`,
        ),
      };
    }

    return { ok: true, value: parsed };
  };

  const applyStatePayload = (
    payload: Record<string, unknown>,
    baseState: T,
    updateSerialized: boolean,
    raw: unknown,
  ): { readonly ok: true } | { readonly ok: false; readonly error: unknown } => {
    if (merge) {
      let nextState: T;
      try {
        nextState = merge(payload, baseState);
      } catch (error) {
        onError?.(error, 'read');
        return { ok: false, error };
      }
      if (typeof nextState !== 'object' || nextState === null) {
        const error = new TypeError(
          `Custom merge function for key "${key}" must return an object.`,
        );
        onError?.(error, 'read');
        return { ok: false, error };
      }
      replaceState(state, nextState);
    } else {
      patchState(state, payload as Partial<T>);
    }

    lastSeenState = getState(state);
    try {
      lastPersistedPayload = select ? select(lastSeenState) : lastSeenState;
    } catch {
      lastPersistedPayload = null;
    }

    if (!updateSerialized) {
      lastSerialized = null;
      return { ok: true };
    }

    if (lastPersistedPayload !== null) {
      try {
        if (customSerialize) {
          const serializedState = customSerialize(lastPersistedPayload);
          lastSerialized = hasVersion
            ? JSON.stringify({ __ahVersion: version, data: serializedState })
            : serializedState;
        } else {
          const dataToSerialize: unknown = hasVersion
            ? { state: lastPersistedPayload, version }
            : lastPersistedPayload;
          lastSerialized = JSON.stringify(dataToSerialize);
        }
      } catch {
        lastSerialized = typeof raw === 'string' ? raw : null;
      }
    } else {
      lastSerialized = typeof raw === 'string' ? raw : null;
    }
    return { ok: true };
  };

  const commitHydratedState = (
    hydratedPayload: Record<string, unknown>,
    stateBeforeHydrate: T,
    token: number,
  ): CommitResult => {
    if (destroyed || token !== hydrationToken) {
      return { applied: false, stale: true };
    }
    if (!Object.is(getState(state), stateBeforeHydrate)) {
      return { applied: false, stale: false };
    }

    const result = applyStatePayload(hydratedPayload, stateBeforeHydrate, false, null);
    if (!result.ok) {
      return { applied: false, stale: false, error: result.error };
    }
    return { applied: true, stale: false };
  };

  const processVersionedPayload = <R>(
    parsedValue: Record<string, unknown>,
    hooks: {
      readonly isStale: () => boolean;
      readonly onCommit: (payload: Record<string, unknown>, migrated: boolean) => R | Promise<R>;
      readonly onError: (error: unknown) => R;
      readonly onStale: () => R;
    },
    overridePersistedVersion?: number,
  ): R | Promise<R> => {
    if (!hasVersion) {
      return hooks.onCommit(parsedValue, false);
    }

    let persistedVersion: number;
    let persistedState: Record<string, unknown>;
    if (overridePersistedVersion !== undefined) {
      persistedVersion = overridePersistedVersion;
      persistedState = parsedValue;
    } else {
      const isEnvelope = isVersionedEnvelope(parsedValue);
      persistedVersion = isEnvelope ? parsedValue.version : 0;
      persistedState = isEnvelope ? parsedValue.state : parsedValue;
    }

    if (persistedVersion > version) {
      const error = new Error(
        `Stored state version (${persistedVersion}) for key "${key}" is newer than configured version (${version}).`,
      );
      onError?.(error, 'migrate');
      return hooks.onError(error);
    }

    if (persistedVersion === version) {
      return hooks.onCommit(persistedState, false);
    }

    if (!migrate) {
      const error = new Error(
        `Stored state version (${persistedVersion}) for key "${key}" requires a migrate function to upgrade to version ${version}.`,
      );
      onError?.(error, 'migrate');
      return hooks.onError(error);
    }

    const finalizeMigrated = (migratedValue: unknown): R | Promise<R> => {
      if (hooks.isStale()) {
        return hooks.onStale();
      }
      if (!isPlainRecord(migratedValue)) {
        const error = new TypeError(`Migrated state for key "${key}" must be a plain object.`);
        onError?.(error, 'migrate');
        return hooks.onError(error);
      }
      return hooks.onCommit(migratedValue, true);
    };

    let migratedOrPromise: unknown;
    try {
      migratedOrPromise = migrate(persistedState, persistedVersion);
    } catch (error) {
      onError?.(error, 'migrate');
      return hooks.onError(error);
    }

    if (isPromiseLike(migratedOrPromise)) {
      if (!isAsyncMode) {
        const error = new TypeError(
          `Async migrate function for key "${key}" is only supported with withAsyncStorageSync.`,
        );
        onError?.(error, 'migrate');
        return hooks.onError(error);
      }

      return Promise.resolve(migratedOrPromise)
        .then((migratedValue) => finalizeMigrated(migratedValue))
        .catch((error: unknown) => {
          if (!hooks.isStale()) {
            onError?.(error, 'migrate');
            return hooks.onError(error);
          }
          return hooks.onStale();
        });
    }

    return finalizeMigrated(migratedOrPromise);
  };

  const applyExternalPayload = (raw: unknown, allowPlainObject: boolean): void => {
    if (destroyed) {
      return;
    }

    const token = ++externalSyncToken;

    if (raw === null || raw === undefined) {
      lastSerialized = null;
      lastPersistedPayload = null;
      return;
    }

    const parsedResult = parseStoredPayload(raw, allowPlainObject);
    if (!parsedResult.ok) {
      onError?.(parsedResult.error, 'read');
      return;
    }
    if (parsedResult.value === null) {
      return;
    }

    void processVersionedPayload<void>(
      parsedResult.value,
      {
        isStale: () => destroyed || token !== externalSyncToken,
        onCommit: (payload) => {
          if (!destroyed && token === externalSyncToken) {
            applyStatePayload(payload, getState(state), true, raw);
          }
        },
        onError: () => undefined,
        onStale: () => undefined,
      },
      parsedResult.persistedVersion,
    );
  };

  const writeState = (currentState: T, force: boolean): boolean | Promise<boolean> => {
    const { backend } = resolveStorageBackend(storage, onError, 'write');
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

    const dataToSerialize: unknown = hasVersion ? { state: payload, version } : payload;

    if (isStorageTransport(backend) && !customSerialize) {
      isAsyncMode = true;
      try {
        return Promise.resolve(backend.write(key, dataToSerialize))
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
      if (customSerialize) {
        const serializedState = customSerialize(payload);
        serialized = hasVersion
          ? JSON.stringify({ __ahVersion: version, data: serializedState })
          : serializedState;
      } else {
        serialized = JSON.stringify(dataToSerialize);
      }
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
      const dataToWrite: unknown = customSerialize ? serialized : dataToSerialize;
      try {
        return Promise.resolve(backend.write(key, dataToWrite))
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

  const applyHydratedPayload = (
    raw: unknown,
    allowPlainObject: boolean,
    stateBeforeHydrate: T,
    token: number,
    postRehydrationCallback: RehydrateStorageListener<T> | void,
  ): boolean | Promise<boolean> => {
    const finishHydration = (applied: boolean, error?: unknown): boolean => {
      if (destroyed || token !== hydrationToken) {
        return false;
      }
      hydratedSignal.set(true);
      if (error !== undefined) {
        invokePostRehydrationCallback(postRehydrationCallback, undefined, error);
      } else {
        invokePostRehydrationCallback(postRehydrationCallback, getState(state), undefined);
      }
      return applied;
    };

    if (destroyed || token !== hydrationToken) {
      return false;
    }
    if (!Object.is(getState(state), stateBeforeHydrate)) {
      return finishHydration(false);
    }

    const parsedResult = parseStoredPayload(raw, allowPlainObject);
    if (!parsedResult.ok) {
      onError?.(parsedResult.error, 'read');
      return finishHydration(false, parsedResult.error);
    }
    if (!parsedResult.value) {
      return finishHydration(false);
    }

    return processVersionedPayload<boolean>(
      parsedResult.value,
      {
        isStale: () => destroyed || token !== hydrationToken,
        onCommit: (payload, migrated) => {
          if (!Object.is(getState(state), stateBeforeHydrate)) {
            return finishHydration(false);
          }
          const committed = commitHydratedState(payload, stateBeforeHydrate, token);
          if (committed.stale) {
            return false;
          }
          if (committed.error !== undefined) {
            return finishHydration(false, committed.error);
          }
          if (migrated) {
            const writeResult = writeState(getState(state), true);
            if (isPromiseLike<boolean>(writeResult)) {
              return Promise.resolve(writeResult).then(() => finishHydration(true));
            }
            return finishHydration(true);
          }
          return finishHydration(committed.applied);
        },
        onError: (error) => finishHydration(false, error),
        onStale: () => false,
      },
      parsedResult.persistedVersion,
    );
  };

  const hydrate = (): boolean | Promise<boolean> => {
    if (destroyed) {
      return isAsyncMode ? Promise.resolve(false) : false;
    }

    const token = ++hydrationToken;
    ++externalSyncToken;
    const stateBeforeHydrate = getState(state);
    hydratedSignal.set(false);
    let postRehydrationCallback: RehydrateStorageListener<T> | void;
    try {
      postRehydrationCallback = onRehydrateStorage?.(stateBeforeHydrate);
    } catch (error) {
      onError?.(error, 'read');
      if (!destroyed && token === hydrationToken) {
        hydratedSignal.set(true);
      }
      return isAsyncMode ? Promise.resolve(false) : false;
    }

    const resolution = resolveStorageBackend(storage, onError, 'read');
    if (initialBackendResolution === null) {
      initialBackendResolution = resolution;
    }
    const { backend, failed, error: backendError } = resolution;
    if (!backend) {
      if (!destroyed && token === hydrationToken) {
        hydratedSignal.set(true);
        if (failed) {
          invokePostRehydrationCallback(postRehydrationCallback, undefined, backendError);
        } else {
          invokePostRehydrationCallback(postRehydrationCallback, getState(state), undefined);
        }
      }
      return isAsyncMode ? Promise.resolve(false) : false;
    }

    if (isStorageTransport(backend)) {
      isAsyncMode = true;
      try {
        return Promise.resolve(backend.read(key))
          .then((raw) =>
            applyHydratedPayload(raw, true, stateBeforeHydrate, token, postRehydrationCallback),
          )
          .catch((error: unknown) => {
            if (!destroyed && token === hydrationToken) {
              onError?.(error, 'read');
              hydratedSignal.set(true);
              invokePostRehydrationCallback(postRehydrationCallback, undefined, error);
            }
            return false;
          });
      } catch (error) {
        if (!destroyed && token === hydrationToken) {
          onError?.(error, 'read');
          hydratedSignal.set(true);
          invokePostRehydrationCallback(postRehydrationCallback, undefined, error);
        }
        return Promise.resolve(false);
      }
    }

    try {
      const rawOrPromise = backend.getItem(key);
      if (isPromiseLike<string | null>(rawOrPromise)) {
        isAsyncMode = true;
        return Promise.resolve(rawOrPromise)
          .then((raw) =>
            applyHydratedPayload(raw, false, stateBeforeHydrate, token, postRehydrationCallback),
          )
          .catch((error: unknown) => {
            if (!destroyed && token === hydrationToken) {
              onError?.(error, 'read');
              hydratedSignal.set(true);
              invokePostRehydrationCallback(postRehydrationCallback, undefined, error);
            }
            return false;
          });
      }

      const appliedOrPromise = applyHydratedPayload(
        rawOrPromise,
        false,
        stateBeforeHydrate,
        token,
        postRehydrationCallback,
      );
      return isAsyncMode ? Promise.resolve(appliedOrPromise) : (appliedOrPromise as boolean);
    } catch (error) {
      if (!destroyed && token === hydrationToken) {
        onError?.(error, 'read');
        hydratedSignal.set(true);
        invokePostRehydrationCallback(postRehydrationCallback, undefined, error);
      }
      return isAsyncMode ? Promise.resolve(false) : false;
    }
  };

  const persist = (): boolean | Promise<boolean> => writeState(getState(state), true);

  const clear = (): void | Promise<void> => {
    const { backend } = resolveStorageBackend(storage, onError, 'clear');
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

  const setupCrossTabSync = (): void => {
    if (!crossTabSync || destroyed) {
      return;
    }

    const resolution = initialBackendResolution ?? resolveStorageBackend(storage, onError, 'read');
    const { backend } = resolution;
    if (!backend) {
      return;
    }

    if (isStorageTransport(backend) && typeof backend.onChange === 'function') {
      isAsyncMode = true;
      try {
        const unsubscribe = backend.onChange(key, (value: unknown) => {
          applyExternalPayload(value, true);
        });
        if (typeof unsubscribe === 'function') {
          crossTabCleanup = unsubscribe;
        }
      } catch (error) {
        onError?.(error, 'read');
      }
      return;
    }

    if (isLocalStorageBackend(backend) && typeof window !== 'undefined') {
      const expectedStorage = backend;
      const handleStorageEvent = (event: StorageEvent): void => {
        if (event.storageArea !== null && event.storageArea !== expectedStorage) {
          return;
        }
        if (event.key !== null && event.key !== key) {
          return;
        }
        const raw = event.key === null ? null : event.newValue;
        applyExternalPayload(raw, false);
      };
      window.addEventListener('storage', handleStorageEvent);
      crossTabCleanup = () => {
        window.removeEventListener('storage', handleStorageEvent);
      };
    }
  };

  if (!skipHydration) {
    void hydrate();
  }

  setupCrossTabSync();

  lastSeenState = getState(state);

  const effectRef = executeInContext(() =>
    effect(
      () => {
        const currentState = state[STATE_SOURCE]();
        const hydrated = hydratedSignal();
        if (!skipHydration && !hydrated) {
          return;
        }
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
    isHydrated: hydratedSignal.asReadonly(),
    hydrate,
    persist,
    clear,
    destroy: () => {
      destroyed = true;
      cleanupCrossTabSync();
      effectRef.destroy();
    },
  } as StorageSyncRef | AsyncStorageSyncRef;
}
