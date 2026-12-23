import { isPlatformBrowser, isPlatformServer } from '@angular/common';
import {
  assertInInjectionContext,
  computed,
  DestroyRef,
  effect,
  inject,
  linkedSignal,
  makeStateKey,
  PLATFORM_ID,
  resource,
  signal,
  TransferState,
  type ResourceRef,
  type ResourceStatus,
  type Signal,
} from '@angular/core';
import { resolveStorageTransport } from '../utils/resolve-transport';
import { resolveStorageLogger } from '../tokens/storage.tokens';
import {
  applyMergeDefaults,
  applyStorageKeyPrefix,
  decodeFromTransport,
  encodeForTransport,
  resolveIncomingStorageValue,
  shouldEnableCrossTabSync,
  toTransportOptions,
} from '../utils/storage-codec';
import type { StorageTransport } from '../services/storage-transport';
import type { StorageSignalOptions } from '../interfaces/storage.types';

export interface StorageResourceOptions<T, R = unknown> {
  /**
   * Unique storage key, or a function resolving the key from the current request/params value.
   */
  key: string | ((request: R) => string);

  /**
   * Optional reactive request parameter function (passed to Angular Resource).
   */
  request?: () => R;

  /**
   * Optional reactive params parameter function (Angular 21/22 alias for request).
   */
  params?: () => R;

  /**
   * Initial default value if both storage and remote loader have no data.
   */
  defaultValue?: T;

  /**
   * Storage transport type override ('local' | 'session' | 'indexeddb' | 'cacheapi' | 'memory').
   */
  storageType?: 'local' | 'session' | 'indexeddb' | 'cacheapi' | 'memory';

  /**
   * Storage transport options (encryption, serializer, crossTabSync, validator).
   */
  storageOptions?: Partial<StorageSignalOptions<T>>;

  /**
   * Optional custom transport driver override.
   */
  transport?: StorageTransport;

  /**
   * Fetching / caching strategy:
   * - 'cache-first': Read from local storage first; if missing, call loader and persist.
   * - 'stale-while-revalidate': Instant hydration from local storage; executes loader in background to update and persist fresh data.
   * - 'network-first': Call loader first; fallback to storage if loader fails.
   * Default: 'cache-first' (or 'stale-while-revalidate' if loader is provided).
   */
  strategy?: 'cache-first' | 'stale-while-revalidate' | 'network-first';

  /**
   * Remote async loader function to fetch fresh data.
   */
  loader?: (params: { request: R; abortSignal: AbortSignal }) => Promise<T>;

  /**
   * Enable Angular `TransferState` serialization on SSR and hydration in the browser.
   * When enabled, values resolved by `loader` on the server are serialized into `TransferState`
   * and hydrated on the client without re-running `loader`, then persisted to the active transport.
   * Default: `false`.
   */
  transferState?: boolean;
}

export interface StorageResourceRef<T> {
  /**
   * Reactive Signal of the current value.
   * Linked to the underlying resource, with immediate optimistic updates on write.
   */
  readonly value: Signal<T | undefined>;

  /**
   * Status of the underlying Resource ('idle' | 'loading' | 'resolved' | 'error').
   */
  readonly status: Signal<ResourceStatus>;

  /**
   * Boolean signal indicating whether loading or revalidating is in progress.
   */
  readonly isLoading: Signal<boolean>;

  /**
   * Signal exposing any error that occurred during resource loading or persisting.
   */
  readonly error: Signal<Error | null>;

  /**
   * Direct access to the underlying Angular ResourceRef.
   */
  readonly resource: ResourceRef<T | undefined>;

  /**
   * Optimistically updates the value and persists to storage asynchronously.
   * Automatically rolls back to the previous value if writing fails.
   */
  set(value: T | undefined): Promise<void>;

  /**
   * Optimistically updates via an updater function and persists with automatic rollback on error.
   */
  update(updater: (current: T | undefined) => T | undefined): Promise<void>;

  /**
   * Deletes the stored key via the active transport and resets the value to `defaultValue`.
   * Rolls back to the previous value if deletion fails.
   */
  remove(): Promise<void>;

  /**
   * Alias for `remove()`: deletes the stored key and resets the value to `defaultValue`.
   */
  reset(): Promise<void>;

  /**
   * Re-triggers the resource loader.
   */
  reload(): boolean;
}

const TRANSFER_STATE_PREFIX = 'storage-resource:';

/**
 * Creates a reactive Resource connected to a storage driver with optimistic updates,
 * automatic rollback, SSR memory fallback, and optional Stale-While-Revalidate caching.
 */
export function storageResource<T, R = void>(
  options: StorageResourceOptions<T, R>,
): StorageResourceRef<T> {
  assertInInjectionContext(storageResource);

  const activeTransport = resolveStorageTransport({
    transport: options.transport,
    ssrInMemory: true,
  });
  const logger = resolveStorageLogger();
  const useTransferState = options.transferState === true;
  const transferState = useTransferState ? inject(TransferState, { optional: true }) : null;
  const platformId = inject(PLATFORM_ID);
  const isServer = isPlatformServer(platformId);
  const isBrowser = isPlatformBrowser(platformId);

  const writeTransferState = (resolvedKey: string, value: T | undefined): void => {
    if (!transferState || !isServer || value === undefined) {
      return;
    }
    try {
      const serialized = JSON.stringify(value);
      if (serialized === undefined) {
        return;
      }
      transferState.set(makeStateKey<T>(`${TRANSFER_STATE_PREFIX}${resolvedKey}`), value);
    } catch (err) {
      logger.warn(
        `[storageResource] Skipping TransferState write for non-serializable key: ${resolvedKey}`,
        err,
      );
    }
  };

  const { injector: _ignoredInjector, ...restStorageOptions } = options.storageOptions ?? {};
  const storageOpts: StorageSignalOptions<T> = {
    storageType: options.storageType ?? 'local',
    serializer: restStorageOptions.serializer ?? 'json',
    ...restStorageOptions,
  };
  const transportOpts = toTransportOptions(storageOpts);
  const crossTabEnabled = shouldEnableCrossTabSync(
    storageOpts.storageType,
    storageOpts.crossTabSync,
    isBrowser,
  );
  const strategy = options.strategy ?? (options.loader ? 'stale-while-revalidate' : 'cache-first');
  const persistingError = signal<Error | null>(null);
  const revalidatedValue = signal<T | undefined>(undefined);

  const requestFn = options.params ?? options.request;

  const resolvePrefixedKey = (req: R): string => {
    const rawKey = typeof options.key === 'function' ? options.key(req) : options.key;
    return applyStorageKeyPrefix(rawKey, storageOpts.prefix);
  };

  const readFromTransport = async (resolvedKey: string): Promise<T | undefined> => {
    const raw = await activeTransport.read<unknown>(resolvedKey, transportOpts);
    if (raw === undefined) {
      return undefined;
    }
    return decodeFromTransport<T>(raw, storageOpts.serializer);
  };

  const writeToTransport = (resolvedKey: string, value: T | undefined): Promise<void> => {
    const encoded =
      value === undefined ? undefined : encodeForTransport(value, storageOpts.serializer);
    return activeTransport.write(resolvedKey, encoded, transportOpts);
  };

  const res = resource<T | undefined, R>({
    params: requestFn,
    loader: async (loaderContext: any) => {
      revalidatedValue.set(undefined);
      const currentReq: R =
        loaderContext?.params ??
        loaderContext?.request ??
        (requestFn ? requestFn() : (undefined as unknown as R));
      const abortSignal = loaderContext?.abortSignal as AbortSignal;

      const resolvedKey = resolvePrefixedKey(currentReq);

      if (transferState && isBrowser) {
        const stateKey = makeStateKey<T>(`${TRANSFER_STATE_PREFIX}${resolvedKey}`);
        if (transferState.hasKey(stateKey)) {
          const hydrated = transferState.get<T | undefined>(stateKey, undefined);
          transferState.remove(stateKey);
          if (hydrated !== undefined) {
            if (!abortSignal?.aborted) {
              try {
                await writeToTransport(resolvedKey, hydrated);
              } catch (err) {
                logger.warn(
                  `[storageResource] Failed to persist hydrated TransferState value for key: ${resolvedKey}`,
                  err,
                );
              }
            }
            return hydrated;
          }
        }
      }

      if (options.loader && strategy === 'network-first') {
        try {
          const remote = await options.loader({ request: currentReq, abortSignal });
          if (!abortSignal?.aborted) {
            writeTransferState(resolvedKey, remote);
            void writeToTransport(resolvedKey, remote).catch((err) => {
              logger.warn(
                `[storageResource] Background persistence failed for key: ${resolvedKey}`,
                err,
              );
            });
          }
          return remote;
        } catch (netErr) {
          let cached: T | undefined;
          try {
            cached = await readFromTransport(resolvedKey);
          } catch {
            throw netErr;
          }
          if (cached !== undefined) {
            return applyMergeDefaults(cached, options.defaultValue as T, storageOpts.mergeDefaults);
          }
          throw netErr;
        }
      }

      const cached = await readFromTransport(resolvedKey);

      if (options.loader) {
        if (strategy === 'stale-while-revalidate' && cached !== undefined) {
          // Instant hydration from cache; revalidate in background
          options
            .loader({ request: currentReq, abortSignal })
            .then(async (fresh) => {
              if (abortSignal?.aborted) return;
              writeTransferState(resolvedKey, fresh);
              await writeToTransport(resolvedKey, fresh);
              revalidatedValue.set(fresh);
            })
            .catch((err) => {
              logger.warn(
                `[storageResource] Background revalidation failed for key: ${resolvedKey}`,
                err,
              );
            });
          return applyMergeDefaults(cached, options.defaultValue as T, storageOpts.mergeDefaults);
        }

        // Cache-first (or SWR without cache hit): call loader
        if (cached !== undefined) {
          return applyMergeDefaults(cached, options.defaultValue as T, storageOpts.mergeDefaults);
        }

        const fresh = await options.loader({ request: currentReq, abortSignal });
        if (!abortSignal?.aborted) {
          writeTransferState(resolvedKey, fresh);
        }
        await writeToTransport(resolvedKey, fresh);
        return fresh;
      }

      // Pure storage resource without remote loader
      if (cached !== undefined) {
        if (storageOpts.validator && !storageOpts.validator(cached)) {
          // Auto-repair schema drift
          await writeToTransport(resolvedKey, options.defaultValue);
          return options.defaultValue;
        }
        return applyMergeDefaults(cached, options.defaultValue as T, storageOpts.mergeDefaults);
      }

      return options.defaultValue;
    },
  });

  // Optimistic updates backed by linkedSignal
  const optimisticValue = linkedSignal<T | undefined>(() => revalidatedValue() ?? res.value());

  const remove = async (): Promise<void> => {
    const previous = optimisticValue();
    optimisticValue.set(options.defaultValue);
    persistingError.set(null);

    const currentReq = requestFn ? requestFn() : (undefined as unknown as R);
    const resolvedKey = resolvePrefixedKey(currentReq);

    try {
      await activeTransport.delete(resolvedKey, transportOpts);
    } catch (err) {
      optimisticValue.set(previous);
      const errorObj = err instanceof Error ? err : new Error(String(err));
      persistingError.set(errorObj);
      throw errorObj;
    }
  };

  const set = async (newValue: T | undefined): Promise<void> => {
    if (storageOpts.removeOnNull && (newValue === null || newValue === undefined)) {
      await remove();
      return;
    }

    const previous = optimisticValue();
    optimisticValue.set(newValue);
    persistingError.set(null);

    const currentReq = requestFn ? requestFn() : (undefined as unknown as R);
    const resolvedKey = resolvePrefixedKey(currentReq);

    try {
      await writeToTransport(resolvedKey, newValue);
    } catch (err) {
      // Automatic rollback on persistence failure!
      optimisticValue.set(previous);
      const errorObj = err instanceof Error ? err : new Error(String(err));
      persistingError.set(errorObj);
      throw errorObj;
    }
  };

  const update = async (updater: (current: T | undefined) => T | undefined): Promise<void> => {
    const current = optimisticValue();
    const next = updater(current);
    await set(next);
  };

  // Cross-tab synchronization (reactive to dynamic key functions)
  if (crossTabEnabled && activeTransport.onChange) {
    const destroyRef = inject(DestroyRef);
    let currentUnsub: (() => void) | undefined;
    effect((onCleanup) => {
      const currentReq = requestFn ? requestFn() : (undefined as unknown as R);
      const key = resolvePrefixedKey(currentReq);
      currentUnsub?.();
      currentUnsub = activeTransport.onChange!<unknown>(
        key,
        (remoteVal) => {
          const result = resolveIncomingStorageValue(
            remoteVal,
            options.defaultValue as T,
            storageOpts,
            () => {
              logger.warn(
                `[storageResource] Schema drift detected for key: ${key}. Cross-tab data failed validation.`,
              );
            },
          );
          optimisticValue.set(result.value);
        },
        transportOpts,
      );
      onCleanup(() => {
        currentUnsub?.();
        currentUnsub = undefined;
      });
    });
    destroyRef.onDestroy(() => currentUnsub?.());
  }

  const combinedError = computed<Error | null>(() => {
    const writeErr = persistingError();
    if (writeErr) return writeErr;
    const readErr = res.error();
    if (!readErr) return null;
    return readErr instanceof Error ? readErr : new Error(String(readErr));
  });

  return {
    value: optimisticValue,
    status: res.status,
    isLoading: res.isLoading,
    error: combinedError,
    resource: res,
    set,
    update,
    remove,
    reset: remove,
    reload: () => res.reload(),
  };
}

/**
 * Alias for storageResource following the persistedResource naming convention.
 */
export const persistedResource = storageResource;
