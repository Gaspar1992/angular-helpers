import { isPlatformBrowser } from '@angular/common';
import {
  inject,
  signal,
  effect,
  untracked,
  DestroyRef,
  PLATFORM_ID,
  resource,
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
import type { StorageSignalOptions, StorageResource } from '../interfaces/storage.types';

/**
 * Injects a Resource that automatically synchronizes with a storage medium (L2).
 * Accepts either a static `string` key or a reactive `Signal<string>` key.
 *
 * @param key Unique storage key or Signal emitting the active storage key.
 * @param defaultValue Initial default value.
 * @param options Storage options (type, encryption, synchronization). Defaults to `{ storageType: 'local', serializer: 'json' }`.
 * @returns A `StorageResource<T>` that allows reading/writing data and querying metadata.
 */
export function injectStorageResource<T>(
  key: string | Signal<string>,
  defaultValue: T,
  options: StorageSignalOptions<T> = {},
): StorageResource<T> {
  const { injector, ...storageOptions } = options;

  return assertInjector(injectStorageResource, injector, () => {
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
    const transport = resolveStorageTransport();
    const logger = resolveStorageLogger();
    const resolveKey = (): string =>
      applyStorageKeyPrefix(
        typeof key === 'function' ? untracked(key) : key,
        resolvedOptions.prefix,
      );

    const res = resource<T | undefined, string>({
      params: () =>
        applyStorageKeyPrefix(typeof key === 'function' ? key() : key, resolvedOptions.prefix),
      loader: async ({ params: currentKey }) => {
        const raw = await transport.read<unknown>(currentKey, transportOptions);
        if (raw !== undefined) {
          const value = decodeFromTransport<T>(raw, resolvedOptions.serializer);
          if (resolvedOptions.validator && !resolvedOptions.validator(value)) {
            logger.warn(
              `[injectStorageResource] Schema drift detected for key: ${currentKey}. Data failed validation.`,
            );
            await transport.write(
              currentKey,
              encodeForTransport(defaultValue, resolvedOptions.serializer),
              transportOptions,
            );
            return defaultValue;
          }
          return applyMergeDefaults(value, defaultValue, resolvedOptions.mergeDefaults);
        }
        return defaultValue;
      },
    });

    const writeErrorSignal = signal<Error | null>(null);
    let writeGeneration = 0;

    const persist = (targetKey: string, newData: T | undefined, generation: number) => {
      const encoded =
        newData === undefined ? undefined : encodeForTransport(newData, resolvedOptions.serializer);
      transport.write(targetKey, encoded, transportOptions).catch((err) => {
        logger.error(`[injectStorageResource] Error writing key: ${targetKey}`, err);
        if (writeGeneration === generation) {
          writeErrorSignal.set(err instanceof Error ? err : new Error(String(err)));
        }
      });
    };

    const remove = async (): Promise<void> => {
      const targetKey = resolveKey();
      const generation = ++writeGeneration;
      writeErrorSignal.set(null);
      res.update(() => defaultValue);
      try {
        await transport.delete(targetKey, transportOptions);
      } catch (err) {
        logger.error(`[injectStorageResource] Error deleting key: ${targetKey}`, err);
        if (writeGeneration === generation) {
          writeErrorSignal.set(err instanceof Error ? err : new Error(String(err)));
        }
      }
    };

    const set = (newValue: T | undefined) => {
      if (resolvedOptions.removeOnNull && (newValue === null || newValue === undefined)) {
        void remove();
        return;
      }
      const generation = ++writeGeneration;
      writeErrorSignal.set(null);
      persist(resolveKey(), newValue, generation);
      res.update(() => newValue);
    };

    const update = (updater: (current: T | undefined) => T | undefined) => {
      const generation = ++writeGeneration;
      const targetKey = resolveKey();
      writeErrorSignal.set(null);
      res.update((current) => {
        const next = updater(current);
        if (resolvedOptions.removeOnNull && (next === null || next === undefined)) {
          transport.delete(targetKey, transportOptions).catch((err) => {
            logger.error(`[injectStorageResource] Error deleting key: ${targetKey}`, err);
            if (writeGeneration === generation) {
              writeErrorSignal.set(err instanceof Error ? err : new Error(String(err)));
            }
          });
          return defaultValue;
        }
        persist(targetKey, next, generation);
        return next;
      });
    };

    const handleIncomingChange = (targetKey: string, rawValue: unknown): void => {
      const result = resolveIncomingStorageValue(rawValue, defaultValue, resolvedOptions, () => {
        logger.warn(
          `[injectStorageResource] Schema drift detected for key: ${targetKey}. Cross-tab data failed validation.`,
        );
      });
      res.update(() => result.value);
    };

    if (crossTabEnabled && transport.onChange) {
      if (typeof key === 'function') {
        effect((onCleanup) => {
          const currentKey = applyStorageKeyPrefix(key(), resolvedOptions.prefix);
          const unsubscribe = transport.onChange!<unknown>(
            currentKey,
            (newValue) => handleIncomingChange(currentKey, newValue),
            transportOptions,
          );
          onCleanup(() => unsubscribe());
        });
      } else {
        const prefixedKey = applyStorageKeyPrefix(key, resolvedOptions.prefix);
        const unsubscribe = transport.onChange<unknown>(
          prefixedKey,
          (newValue) => handleIncomingChange(prefixedKey, newValue),
          transportOptions,
        );
        inject(DestroyRef).onDestroy(() => unsubscribe());
      }
    }

    return {
      resource: res,
      set,
      update,
      remove,
      reset: remove,
      writeError: writeErrorSignal.asReadonly(),
    };
  });
}
