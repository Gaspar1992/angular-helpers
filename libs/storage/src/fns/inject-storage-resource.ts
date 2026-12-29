import { signal, untracked, resource, type Signal } from '@angular/core';
import { assertInjector } from '@angular-helpers/core';
import {
  applyStorageKeyPrefix,
  encodeForTransport,
  resolveStoragePayload,
} from '../utils/storage-codec';
import {
  bindCrossTabSync,
  createGenerationGuardedWriter,
  resolveStorageContext,
} from '../utils/storage-primitive-helpers';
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
  return assertInjector(injectStorageResource, options.injector, () => {
    const ctx = resolveStorageContext(options);
    const { resolvedOptions, transportOptions, transport, logger } = ctx;
    const resolveKey = (): string =>
      applyStorageKeyPrefix(
        typeof key === 'function' ? untracked(key) : key,
        resolvedOptions.prefix,
      );

    const writeErrorSignal = signal<Error | null>(null);

    const res = resource<T | undefined, string>({
      params: () =>
        applyStorageKeyPrefix(typeof key === 'function' ? key() : key, resolvedOptions.prefix),
      loader: async ({ params: currentKey, abortSignal }) => {
        writeErrorSignal.set(null);
        const raw = await transport.read<unknown>(currentKey, transportOptions);
        if (abortSignal?.aborted) {
          return defaultValue;
        }
        if (raw !== undefined) {
          const result = await resolveStoragePayload(raw, defaultValue, resolvedOptions, {
            key: currentKey,
            tag: 'injectStorageResource',
          });
          if (abortSignal?.aborted) {
            return defaultValue;
          }
          if (result.expired) {
            writeErrorSignal.set(null);
            await transport.delete(currentKey, transportOptions).catch((err) => {
              logger.warn(`[injectStorageResource] Error deleting expired key: ${currentKey}`, err);
            });
            return defaultValue;
          }
          if (!result.valid) {
            const failureError =
              result.error ??
              new Error(
                `[injectStorageResource] Schema drift detected for key: ${currentKey}. Data failed validation.`,
              );
            logger.warn(failureError.message);
            if (result.schemaDrift) {
              await transport
                .write(
                  currentKey,
                  encodeForTransport(defaultValue, resolvedOptions.serializer, resolvedOptions),
                  transportOptions,
                )
                .catch((err) => {
                  logger.warn(
                    `[injectStorageResource] Error repairing drifted key: ${currentKey}`,
                    err,
                  );
                });
            } else {
              writeErrorSignal.set(failureError);
            }
            return defaultValue;
          }
          if (result.migrated) {
            await transport
              .write(
                currentKey,
                encodeForTransport(result.value, resolvedOptions.serializer, resolvedOptions),
                transportOptions,
              )
              .catch((err) => {
                logger.warn(
                  `[injectStorageResource] Error persisting migrated key: ${currentKey}`,
                  err,
                );
              });
          }
          return result.value;
        }
        return defaultValue;
      },
    });

    const writer = createGenerationGuardedWriter('injectStorageResource', ctx, writeErrorSignal);

    const remove = async (): Promise<void> => {
      const targetKey = resolveKey();
      const generation = writer.nextGeneration();
      writeErrorSignal.set(null);
      res.update(() => defaultValue);
      await writer.deleteKey(targetKey, generation);
    };

    const set = (newValue: T | undefined) => {
      if (resolvedOptions.removeOnNull && (newValue === null || newValue === undefined)) {
        void remove();
        return;
      }
      const generation = writer.nextGeneration();
      writeErrorSignal.set(null);
      writer.persist(resolveKey(), newValue, generation);
      res.update(() => newValue);
    };

    const update = (updater: (current: T | undefined) => T | undefined) => {
      const generation = writer.nextGeneration();
      const targetKey = resolveKey();
      writeErrorSignal.set(null);
      res.update((current) => {
        const next = updater(current);
        if (resolvedOptions.removeOnNull && (next === null || next === undefined)) {
          void writer.deleteKey(targetKey, generation);
          return defaultValue;
        }
        writer.persist(targetKey, next, generation);
        return next;
      });
    };

    bindCrossTabSync(ctx, {
      key:
        typeof key === 'function'
          ? () => applyStorageKeyPrefix(key(), resolvedOptions.prefix)
          : applyStorageKeyPrefix(key, resolvedOptions.prefix),
      defaultValue,
      tag: 'injectStorageResource',
      onValue: (value, result) => {
        if (result.valid) {
          writeErrorSignal.set(null);
        }
        res.update(() => value);
      },
      onDrift: (targetKey) =>
        logger.warn(
          `[injectStorageResource] Schema drift detected for key: ${targetKey}. Cross-tab data failed validation.`,
        ),
      onError: (_targetKey, err) => {
        logger.warn(err.message);
        writeErrorSignal.set(err);
      },
    });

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
