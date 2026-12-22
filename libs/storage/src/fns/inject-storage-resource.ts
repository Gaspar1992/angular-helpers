import {
  inject,
  signal,
  effect,
  untracked,
  DestroyRef,
  resource,
  type Signal,
} from '@angular/core';
import { assertInjector } from '@angular-helpers/core';
import type { StorageSignalOptions as WorkerStorageSignalOptions } from '@angular-helpers/storage/worker';
import { resolveStorageTransport } from '../utils/resolve-transport';
import { resolveStorageLogger } from '../tokens/storage.tokens';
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
    const transport = resolveStorageTransport();
    const logger = resolveStorageLogger();
    const resolveKey = (): string => (typeof key === 'function' ? untracked(key) : key);

    const res = resource<T | undefined, string>({
      params: () => (typeof key === 'function' ? key() : key),
      loader: async ({ params: currentKey }) => {
        const value = await transport.read<T>(currentKey, resolvedOptions);
        if (value !== undefined) {
          if (resolvedOptions.validator && !resolvedOptions.validator(value)) {
            logger.warn(
              `[injectStorageResource] Schema drift detected for key: ${currentKey}. Data failed validation.`,
            );
            await transport.write(currentKey, defaultValue, resolvedOptions);
            return defaultValue;
          }
          return value;
        }
        return defaultValue;
      },
    });

    const writeErrorSignal = signal<Error | null>(null);
    let writeGeneration = 0;

    const persist = (targetKey: string, newData: T | undefined, generation: number) => {
      transport.write(targetKey, newData, resolvedOptions).catch((err) => {
        logger.error(`[injectStorageResource] Error writing key: ${targetKey}`, err);
        if (writeGeneration === generation) {
          writeErrorSignal.set(err instanceof Error ? err : new Error(String(err)));
        }
      });
    };

    const set = (newValue: T | undefined) => {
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
        persist(targetKey, next, generation);
        return next;
      });
    };

    if (resolvedOptions.crossTabSync && transport.onChange) {
      if (typeof key === 'function') {
        effect((onCleanup) => {
          const currentKey = key();
          const unsubscribe = transport.onChange!<T>(currentKey, (newValue) => {
            res.update(() => newValue);
          });
          onCleanup(() => unsubscribe());
        });
      } else {
        const unsubscribe = transport.onChange<T>(key, (newValue) => {
          res.update(() => newValue);
        });
        inject(DestroyRef).onDestroy(() => unsubscribe());
      }
    }

    return { resource: res, set, update, writeError: writeErrorSignal.asReadonly() };
  });
}
