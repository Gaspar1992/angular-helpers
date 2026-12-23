import { isPlatformBrowser } from '@angular/common';
import {
  inject,
  signal,
  effect,
  untracked,
  DestroyRef,
  PLATFORM_ID,
  type Signal,
} from '@angular/core';
import { assertInjector } from '@angular-helpers/core';
import type { StorageSignalOptions as WorkerStorageSignalOptions } from '@angular-helpers/storage/worker';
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
import type { StorageSignalOptions, StorageSignal } from '../interfaces/storage.types';

function deepEqual(
  a: unknown,
  b: unknown,
  seen?: WeakMap<object, object | WeakSet<object>>,
): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
    return false;
  }

  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && Object.is(a.getTime(), b.getTime());
  }

  const aIsArray = Array.isArray(a);
  if (aIsArray !== Array.isArray(b)) {
    return false;
  }

  if (!aIsArray && Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) {
    return false;
  }

  const visited = seen ?? new WeakMap<object, object | WeakSet<object>>();
  const tracked = visited.get(a);
  if (tracked !== undefined) {
    if (tracked === b) {
      return true;
    }
    if (tracked instanceof WeakSet) {
      if (tracked.has(b)) {
        return true;
      }
      tracked.add(b);
    } else {
      visited.set(a, new WeakSet([tracked, b]));
    }
  } else {
    visited.set(a, b);
  }

  if (a instanceof Set || b instanceof Set) {
    if (!(a instanceof Set && b instanceof Set) || a.size !== b.size) return false;
    for (const item of a) {
      if (!b.has(item)) return false;
    }
    return true;
  }

  if (a instanceof Map || b instanceof Map) {
    if (!(a instanceof Map && b instanceof Map) || a.size !== b.size) return false;
    for (const [k, v] of a) {
      if (!b.has(k) || !deepEqual(v, b.get(k), visited)) return false;
    }
    return true;
  }

  if (aIsArray) {
    const arrA = a as unknown[];
    const arrB = b as unknown[];
    if (arrA.length !== arrB.length) return false;
    for (let i = 0; i < arrA.length; i++) {
      if (!deepEqual(arrA[i], arrB[i], visited)) return false;
    }
    return true;
  }

  const objA = a as Record<string, unknown>;
  const objB = b as Record<string, unknown>;
  const keysA = Object.keys(objA);
  const keysB = Object.keys(objB);
  if (keysA.length !== keysB.length) return false;

  for (let i = 0; i < keysA.length; i++) {
    const key = keysA[i];
    if (!Object.prototype.hasOwnProperty.call(objB, key)) return false;
    if (!deepEqual(objA[key], objB[key], visited)) return false;
  }

  return true;
}

function safeEqual<T>(a: T, b: T): boolean {
  return deepEqual(a, b);
}

/**
 * Injects a Signal that automatically synchronizes with a storage medium (L2).
 * Accepts either a static `string` key or a reactive `Signal<string>` key.
 *
 * @param key Unique storage key or Signal emitting the active storage key.
 * @param defaultValue Initial default value.
 * @param options Storage options (type, encryption, synchronization). Defaults to `{ storageType: 'local', serializer: 'json' }`.
 * @returns A `StorageSignal<T>` that allows reading/writing data directly and querying metadata.
 */
export function injectStorageSignal<T>(
  key: string | Signal<string>,
  defaultValue: T,
  options: StorageSignalOptions<T> = {},
): StorageSignal<T> {
  const { injector, ...storageOptions } = options;

  return assertInjector(injectStorageSignal, injector, () => {
    const resolvedOptions: WorkerStorageSignalOptions<T> = {
      storageType: 'local',
      serializer: 'json',
      ...storageOptions,
    };
    const transportOptions = toTransportOptions(resolvedOptions);
    const isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
    const crossTabEnabled = shouldEnableCrossTabSync(
      resolvedOptions.storageType,
      resolvedOptions.crossTabSync,
      isBrowser,
    );
    const isAsync =
      resolvedOptions.storageType === 'indexeddb' || resolvedOptions.storageType === 'cacheapi';

    const dataSignal = signal<T>(defaultValue, {
      equal: safeEqual,
    });
    const loadingSignal = signal<boolean>(isAsync);
    const errorSignal = signal<Error | null>(null);
    let writeGeneration = 0;

    // Extract original signal method immediately to prevent TDZ and duplicate writes on initial load
    const originalSet = dataSignal.set.bind(dataSignal);

    const transport = resolveStorageTransport();
    const logger = resolveStorageLogger();
    const resolveKey = (): string =>
      applyStorageKeyPrefix(
        typeof key === 'function' ? untracked(key) : key,
        resolvedOptions.prefix,
      );

    const handleIncomingChange = (targetKey: string, rawValue: unknown): void => {
      const result = resolveIncomingStorageValue(rawValue, defaultValue, resolvedOptions, () => {
        const driftError = new Error(
          `[injectStorageSignal] Schema drift detected for key: ${targetKey}. Cross-tab data failed validation.`,
        );
        logger.warn(driftError.message);
        errorSignal.set(driftError);
      });
      if (result.valid) {
        errorSignal.set(null);
      }
      originalSet(result.value);
    };

    const loadKey = (rawKey: string): void => {
      const currentKey = applyStorageKeyPrefix(rawKey, resolvedOptions.prefix);
      const loadGeneration = ++writeGeneration;
      if (isAsync) {
        loadingSignal.set(true);
      }

      transport
        .read<unknown>(currentKey, transportOptions)
        .then((raw) => {
          if (writeGeneration !== loadGeneration) {
            loadingSignal.set(false);
            return;
          }
          if (raw !== undefined) {
            const value = decodeFromTransport<T>(raw, resolvedOptions.serializer);
            if (resolvedOptions.validator && !resolvedOptions.validator(value)) {
              const driftError = new Error(
                `[injectStorageSignal] Schema drift detected for key: ${currentKey}. Data failed validation.`,
              );
              logger.warn(driftError.message);
              errorSignal.set(driftError);
              originalSet(defaultValue);
              transport
                .write(
                  currentKey,
                  encodeForTransport(defaultValue, resolvedOptions.serializer),
                  transportOptions,
                )
                .catch((err) =>
                  logger.error(
                    `[injectStorageSignal] Error repairing storage key: ${currentKey}`,
                    err,
                  ),
                );
            } else {
              errorSignal.set(null);
              originalSet(applyMergeDefaults(value, defaultValue, resolvedOptions.mergeDefaults));
            }
          } else {
            originalSet(defaultValue);
          }
          loadingSignal.set(false);
        })
        .catch((error) => {
          if (writeGeneration !== loadGeneration) {
            return;
          }
          errorSignal.set(error instanceof Error ? error : new Error(String(error)));
          loadingSignal.set(false);
        });
    };

    if (typeof key === 'function') {
      effect((onCleanup) => {
        const currentRawKey = key();
        const currentKey = applyStorageKeyPrefix(currentRawKey, resolvedOptions.prefix);
        loadKey(currentRawKey);
        if (crossTabEnabled && transport.onChange) {
          const unsubscribe = transport.onChange<unknown>(
            currentKey,
            (newValue) => handleIncomingChange(currentKey, newValue),
            transportOptions,
          );
          onCleanup(() => unsubscribe());
        }
      });
    } else {
      const prefixedKey = applyStorageKeyPrefix(key, resolvedOptions.prefix);
      loadKey(key);
      if (crossTabEnabled && transport.onChange) {
        const unsubscribe = transport.onChange<unknown>(
          prefixedKey,
          (newValue) => handleIncomingChange(prefixedKey, newValue),
          transportOptions,
        );
        inject(DestroyRef).onDestroy(() => unsubscribe());
      }
    }

    const persist = (targetKey: string, newData: T, generation: number) => {
      const encoded = encodeForTransport(newData, resolvedOptions.serializer);
      transport.write(targetKey, encoded, transportOptions).catch((err) => {
        logger.error(`[injectStorageSignal] Error writing key: ${targetKey}`, err);
        if (writeGeneration === generation) {
          errorSignal.set(err instanceof Error ? err : new Error(String(err)));
        }
      });
    };

    const remove = async (): Promise<void> => {
      const targetKey = resolveKey();
      const generation = ++writeGeneration;
      errorSignal.set(null);
      originalSet(defaultValue);
      try {
        await transport.delete(targetKey, transportOptions);
      } catch (err) {
        logger.error(`[injectStorageSignal] Error deleting key: ${targetKey}`, err);
        if (writeGeneration === generation) {
          errorSignal.set(err instanceof Error ? err : new Error(String(err)));
        }
      }
    };

    const customSignal = dataSignal as unknown as StorageSignal<T>;

    customSignal.set = (newValue: T) => {
      if (resolvedOptions.removeOnNull && (newValue === null || newValue === undefined)) {
        void remove();
        return;
      }
      const current = untracked(dataSignal);
      const generation = ++writeGeneration;
      errorSignal.set(null);
      if (safeEqual(current, newValue)) {
        return;
      }
      originalSet(newValue);
      persist(resolveKey(), newValue, generation);
    };

    customSignal.update = (updater: (value: T) => T) => {
      const current = untracked(dataSignal);
      const next = updater(current);
      if (resolvedOptions.removeOnNull && (next === null || next === undefined)) {
        void remove();
        return;
      }
      const generation = ++writeGeneration;
      errorSignal.set(null);
      if (safeEqual(current, next)) {
        return;
      }
      originalSet(next);
      persist(resolveKey(), next, generation);
    };

    customSignal.remove = remove;
    customSignal.reset = remove;

    // Expose metadata as read-only Signals
    (customSignal as { loading: Signal<boolean> }).loading = loadingSignal.asReadonly();
    (customSignal as { error: Signal<Error | null> }).error = errorSignal.asReadonly();

    return customSignal;
  });
}
