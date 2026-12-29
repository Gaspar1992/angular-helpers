import {
  assertInInjectionContext,
  computed,
  inject,
  linkedSignal,
  makeStateKey,
  resource,
  signal,
  TransferState,
  type ResourceLoaderParams,
  type ResourceRef,
  type ResourceStatus,
  type Signal,
} from '@angular/core';
import {
  applyStorageKeyPrefix,
  encodeForTransport,
  resolveStoragePayload,
} from '../utils/storage-codec';
import { bindCrossTabSync, resolveStorageContext } from '../utils/storage-primitive-helpers';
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

  const ctx = resolveStorageContext(
    { storageType: options.storageType ?? 'local', ...options.storageOptions },
    { transport: options.transport, ssrInMemory: true },
  );
  const {
    resolvedOptions: storageOpts,
    transportOptions: transportOpts,
    isBrowser,
    isServer,
    transport: activeTransport,
    logger,
  } = ctx;
  const useTransferState = options.transferState === true;
  const transferState = useTransferState ? inject(TransferState, { optional: true }) : null;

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

  const strategy = options.strategy ?? (options.loader ? 'stale-while-revalidate' : 'cache-first');
  const persistingError = signal<Error | null>(null);
  const codecError = signal<Error | null>(null);
  const revalidatedValue = signal<T | undefined>(undefined);

  const requestFn = options.params ?? options.request;

  const resolvePrefixedKey = (req: R): string => {
    const rawKey = typeof options.key === 'function' ? options.key(req) : options.key;
    return applyStorageKeyPrefix(rawKey, storageOpts.prefix);
  };

  const writeToTransport = (resolvedKey: string, value: T | undefined): Promise<void> => {
    const encoded =
      value === undefined
        ? undefined
        : encodeForTransport(value, storageOpts.serializer, storageOpts);
    return activeTransport.write(resolvedKey, encoded, transportOpts);
  };

  const readFromTransport = async (
    resolvedKey: string,
    autoRepairDrift: boolean,
    abortSignal?: AbortSignal,
  ): Promise<{ hit: boolean; value: T | undefined }> => {
    const raw = await activeTransport.read<unknown>(resolvedKey, transportOpts);
    if (abortSignal?.aborted) {
      return { hit: false, value: undefined };
    }
    if (raw === undefined) {
      codecError.set(null);
      return { hit: false, value: undefined };
    }
    const result = await resolveStoragePayload(raw, options.defaultValue as T, storageOpts, {
      key: resolvedKey,
      tag: 'storageResource',
    });
    if (abortSignal?.aborted) {
      return { hit: false, value: undefined };
    }
    if (result.expired) {
      codecError.set(null);
      await activeTransport.delete(resolvedKey, transportOpts).catch((err) => {
        logger.warn(`[storageResource] Error deleting expired key: ${resolvedKey}`, err);
      });
      return { hit: false, value: undefined };
    }
    if (!result.valid) {
      if (result.error) {
        logger.warn(result.error.message);
        if (!result.schemaDrift) {
          codecError.set(result.error);
        }
      }
      if (result.schemaDrift && autoRepairDrift) {
        await writeToTransport(resolvedKey, options.defaultValue).catch((err) => {
          logger.warn(`[storageResource] Error repairing drifted key: ${resolvedKey}`, err);
        });
      }
      return { hit: false, value: undefined };
    }
    codecError.set(null);
    if (result.migrated) {
      await writeToTransport(resolvedKey, result.value).catch((err) => {
        logger.warn(`[storageResource] Error persisting migrated key: ${resolvedKey}`, err);
      });
    }
    return { hit: true, value: result.value };
  };

  const persistInBackground = (
    resolvedKey: string,
    value: T | undefined,
    abortSignal?: AbortSignal,
  ): void => {
    if (abortSignal?.aborted) {
      return;
    }
    void writeToTransport(resolvedKey, value).catch((err) => {
      logger.warn(`[storageResource] Background persistence failed for key: ${resolvedKey}`, err);
    });
  };

  const res = resource<T | undefined, R>({
    params: requestFn,
    loader: async ({ params: currentReq, abortSignal }: ResourceLoaderParams<R>) => {
      revalidatedValue.set(undefined);
      codecError.set(null);

      const resolvedKey = resolvePrefixedKey(currentReq);

      if (transferState && isBrowser) {
        const stateKey = makeStateKey<T>(`${TRANSFER_STATE_PREFIX}${resolvedKey}`);
        if (transferState.hasKey(stateKey)) {
          const hydrated = transferState.get<T | undefined>(stateKey, undefined);
          transferState.remove(stateKey);
          if (hydrated !== undefined) {
            persistInBackground(resolvedKey, hydrated, abortSignal);
            return hydrated;
          }
        }
      }

      if (options.loader && strategy === 'network-first') {
        try {
          const remote = await options.loader({ request: currentReq, abortSignal });
          if (!abortSignal?.aborted) {
            writeTransferState(resolvedKey, remote);
            persistInBackground(resolvedKey, remote, abortSignal);
          }
          return remote;
        } catch (netErr) {
          let cached: { hit: boolean; value: T | undefined };
          try {
            cached = await readFromTransport(resolvedKey, false, abortSignal);
          } catch {
            throw netErr;
          }
          if (cached.hit) {
            return cached.value;
          }
          throw netErr;
        }
      }

      const cached = await readFromTransport(resolvedKey, !options.loader, abortSignal);
      if (abortSignal?.aborted) {
        return undefined;
      }

      if (options.loader) {
        if (strategy === 'stale-while-revalidate' && cached.hit) {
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
          return cached.value;
        }

        // Cache-first (or SWR without cache hit): call loader
        if (cached.hit) {
          return cached.value;
        }

        const fresh = await options.loader({ request: currentReq, abortSignal });
        if (!abortSignal?.aborted) {
          codecError.set(null);
          writeTransferState(resolvedKey, fresh);
          persistInBackground(resolvedKey, fresh, abortSignal);
        }
        return fresh;
      }

      // Pure storage resource without remote loader
      if (cached.hit) {
        return cached.value;
      }

      return options.defaultValue;
    },
  });

  // Optimistic updates backed by linkedSignal
  const optimisticValue = linkedSignal<T | undefined>(
    () => revalidatedValue() ?? (res.hasValue() ? res.value() : undefined),
  );

  const remove = async (): Promise<void> => {
    const previous = optimisticValue();
    optimisticValue.set(options.defaultValue);
    persistingError.set(null);
    codecError.set(null);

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
    codecError.set(null);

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
  bindCrossTabSync(ctx, {
    key:
      typeof options.key === 'function'
        ? () => resolvePrefixedKey(requestFn ? requestFn() : (undefined as unknown as R))
        : resolvePrefixedKey(undefined as unknown as R),
    defaultValue: options.defaultValue as T,
    tag: 'storageResource',
    onValue: (value, result) => {
      if (result.valid) {
        codecError.set(null);
      }
      optimisticValue.set(value);
    },
    onDrift: (targetKey) =>
      logger.warn(
        `[storageResource] Schema drift detected for key: ${targetKey}. Cross-tab data failed validation.`,
      ),
    onError: (_targetKey, err) => {
      logger.warn(err.message);
      codecError.set(err);
    },
  });

  const combinedError = computed<Error | null>(() => {
    const writeErr = persistingError();
    if (writeErr) return writeErr;
    const decodeErr = codecError();
    if (decodeErr) return decodeErr;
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
