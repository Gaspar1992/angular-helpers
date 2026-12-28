import { signal, effect, untracked, type Signal } from '@angular/core';
import { assertInjector } from '@angular-helpers/core';
import {
  applyStorageKeyPrefix,
  encodeForTransport,
  resolveStoragePayloadSyncOrAsync,
  type ResolvedStoragePayload,
} from '../utils/storage-codec';
import {
  bindCrossTabSync,
  createGenerationGuardedWriter,
  resolveStorageContext,
} from '../utils/storage-primitive-helpers';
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
  return assertInjector(injectStorageSignal, options.injector, () => {
    const ctx = resolveStorageContext(options);
    const { resolvedOptions, transportOptions, transport, logger } = ctx;
    const isAsync =
      resolvedOptions.storageType === 'indexeddb' || resolvedOptions.storageType === 'cacheapi';

    const dataSignal = signal<T>(defaultValue, {
      equal: safeEqual,
    });
    const loadingSignal = signal<boolean>(isAsync);
    const errorSignal = signal<Error | null>(null);

    // Extract original signal method immediately to prevent TDZ and duplicate writes on initial load
    const originalSet = dataSignal.set.bind(dataSignal);
    const writer = createGenerationGuardedWriter('injectStorageSignal', ctx, errorSignal);
    const resolveKey = (): string =>
      applyStorageKeyPrefix(
        typeof key === 'function' ? untracked(key) : key,
        resolvedOptions.prefix,
      );

    const loadKey = (rawKey: string): void => {
      const currentKey = applyStorageKeyPrefix(rawKey, resolvedOptions.prefix);
      const loadGeneration = writer.nextGeneration();
      if (isAsync) {
        loadingSignal.set(true);
      }

      const applyLoadResult = (result: ResolvedStoragePayload<T>): void => {
        if (!writer.isCurrentGeneration(loadGeneration)) {
          loadingSignal.set(false);
          return;
        }
        if (result.expired) {
          errorSignal.set(null);
          originalSet(defaultValue);
          transport
            .delete(currentKey, transportOptions)
            .catch((err) =>
              logger.error(
                `[injectStorageSignal] Error deleting expired storage key: ${currentKey}`,
                err,
              ),
            );
        } else if (!result.valid) {
          const failureError =
            result.error ??
            new Error(
              `[injectStorageSignal] Schema drift detected for key: ${currentKey}. Data failed validation.`,
            );
          logger.warn(failureError.message);
          errorSignal.set(failureError);
          originalSet(defaultValue);
          if (result.schemaDrift) {
            transport
              .write(
                currentKey,
                encodeForTransport(defaultValue, resolvedOptions.serializer, resolvedOptions),
                transportOptions,
              )
              .catch((err) =>
                logger.error(
                  `[injectStorageSignal] Error repairing storage key: ${currentKey}`,
                  err,
                ),
              );
          }
        } else {
          errorSignal.set(null);
          originalSet(result.value);
          if (result.migrated) {
            transport
              .write(
                currentKey,
                encodeForTransport(result.value, resolvedOptions.serializer, resolvedOptions),
                transportOptions,
              )
              .catch((err) =>
                logger.error(
                  `[injectStorageSignal] Error persisting migrated storage key: ${currentKey}`,
                  err,
                ),
              );
          }
        }
        loadingSignal.set(false);
      };

      transport
        .read<unknown>(currentKey, transportOptions)
        .then((raw): Promise<void> | void => {
          if (!writer.isCurrentGeneration(loadGeneration)) {
            loadingSignal.set(false);
            return;
          }
          if (raw !== undefined) {
            const resolved = resolveStoragePayloadSyncOrAsync(raw, defaultValue, resolvedOptions, {
              key: currentKey,
              tag: 'injectStorageSignal',
            });
            if (resolved instanceof Promise) {
              return resolved.then(applyLoadResult);
            }
            applyLoadResult(resolved);
            return;
          }
          originalSet(defaultValue);
          loadingSignal.set(false);
          return;
        })
        .catch((error) => {
          if (!writer.isCurrentGeneration(loadGeneration)) {
            return;
          }
          errorSignal.set(error instanceof Error ? error : new Error(String(error)));
          loadingSignal.set(false);
        });
    };

    if (typeof key === 'function') {
      effect(() => {
        loadKey(key());
      });
    } else {
      loadKey(key);
    }

    bindCrossTabSync(ctx, {
      key:
        typeof key === 'function'
          ? () => applyStorageKeyPrefix(key(), resolvedOptions.prefix)
          : applyStorageKeyPrefix(key, resolvedOptions.prefix),
      defaultValue,
      tag: 'injectStorageSignal',
      onValue: (value, result) => {
        if (result.valid) {
          errorSignal.set(null);
        }
        originalSet(value);
      },
      onDrift: (targetKey) => {
        const driftError = new Error(
          `[injectStorageSignal] Schema drift detected for key: ${targetKey}. Cross-tab data failed validation.`,
        );
        logger.warn(driftError.message);
        errorSignal.set(driftError);
      },
      onError: (_targetKey, err) => {
        logger.warn(err.message);
        errorSignal.set(err);
      },
    });

    const remove = async (): Promise<void> => {
      const targetKey = resolveKey();
      const generation = writer.nextGeneration();
      errorSignal.set(null);
      originalSet(defaultValue);
      await writer.deleteKey(targetKey, generation);
    };

    const applyWrite = (next: T, current = untracked(dataSignal)): void => {
      if (resolvedOptions.removeOnNull && (next === null || next === undefined)) {
        void remove();
        return;
      }
      const generation = writer.nextGeneration();
      errorSignal.set(null);
      if (safeEqual(current, next)) {
        return;
      }
      originalSet(next);
      writer.persist(resolveKey(), next, generation);
    };

    const customSignal = dataSignal as unknown as StorageSignal<T>;

    customSignal.set = (newValue: T) => applyWrite(newValue);
    customSignal.update = (updater: (value: T) => T) => {
      const current = untracked(dataSignal);
      applyWrite(updater(current), current);
    };

    customSignal.remove = remove;
    customSignal.reset = remove;

    // Expose metadata as read-only Signals
    (customSignal as { loading: Signal<boolean> }).loading = loadingSignal.asReadonly();
    (customSignal as { error: Signal<Error | null> }).error = errorSignal.asReadonly();

    return customSignal;
  });
}
