import { isPlatformBrowser, isPlatformServer } from '@angular/common';
import { DestroyRef, effect, inject, PLATFORM_ID, type WritableSignal } from '@angular/core';
import type { StorageSignalOptions as WorkerStorageSignalOptions } from '@angular-helpers/storage/worker';
import { resolveStorageTransport, type ResolveStorageTransportOptions } from './resolve-transport';
import { resolveStorageLogger } from '../tokens/storage.tokens';
import {
  encodeForTransport,
  resolveIncomingStorageValue,
  shouldEnableCrossTabSync,
  toTransportOptions,
} from './storage-codec';
import type { StorageSignalOptions } from '../interfaces/storage.types';

export function resolveStorageContext<T>(
  options: Partial<StorageSignalOptions<T>> = {},
  transportConfig?: ResolveStorageTransportOptions,
) {
  const { injector: _injector, ...storageOptions } = options;
  const resolvedOptions: WorkerStorageSignalOptions<T> = {
    storageType: 'local',
    serializer: 'json',
    ...storageOptions,
  };
  const platformId = inject(PLATFORM_ID);
  const isBrowser = isPlatformBrowser(platformId);

  return {
    resolvedOptions,
    transportOptions: toTransportOptions(resolvedOptions),
    isBrowser,
    isServer: isPlatformServer(platformId),
    crossTabEnabled: shouldEnableCrossTabSync(
      resolvedOptions.storageType,
      resolvedOptions.crossTabSync,
      isBrowser,
    ),
    transport: resolveStorageTransport(transportConfig),
    logger: resolveStorageLogger(),
  };
}

type StorageContext<T> = ReturnType<typeof resolveStorageContext<T>>;

export function bindCrossTabSync<T>(
  ctx: Pick<
    StorageContext<T>,
    'crossTabEnabled' | 'transport' | 'resolvedOptions' | 'transportOptions'
  >,
  options: {
    key: string | (() => string);
    defaultValue: T;
    onValue: (value: T, result: { valid: boolean; deleted: boolean }) => void;
    onDrift: (targetKey: string) => void;
  },
): void {
  const { crossTabEnabled, transport, resolvedOptions, transportOptions } = ctx;
  if (!crossTabEnabled || !transport.onChange) {
    return;
  }

  const handleIncoming = (targetKey: string, rawValue: unknown): void => {
    const result = resolveIncomingStorageValue(
      rawValue,
      options.defaultValue,
      resolvedOptions,
      () => options.onDrift(targetKey),
    );
    options.onValue(result.value, result);
  };

  if (typeof options.key === 'function') {
    const resolveKey = options.key;
    effect((onCleanup) => {
      const currentKey = resolveKey();
      const unsubscribe = transport.onChange!<unknown>(
        currentKey,
        (newValue) => handleIncoming(currentKey, newValue),
        transportOptions,
      );
      onCleanup(() => unsubscribe());
    });
  } else {
    const staticKey = options.key;
    const unsubscribe = transport.onChange<unknown>(
      staticKey,
      (newValue) => handleIncoming(staticKey, newValue),
      transportOptions,
    );
    inject(DestroyRef).onDestroy(() => unsubscribe());
  }
}

export function createGenerationGuardedWriter<T>(
  tag: string,
  ctx: Pick<StorageContext<T>, 'transport' | 'resolvedOptions' | 'transportOptions' | 'logger'>,
  errorSignal: WritableSignal<Error | null>,
) {
  const { transport, resolvedOptions, transportOptions, logger } = ctx;
  let writeGeneration = 0;

  const handleError = (
    action: 'writing' | 'deleting',
    targetKey: string,
    generation: number,
    err: unknown,
  ): void => {
    logger.error(`[${tag}] Error ${action} key: ${targetKey}`, err);
    if (writeGeneration === generation) {
      errorSignal.set(err instanceof Error ? err : new Error(String(err)));
    }
  };

  return {
    nextGeneration: (): number => ++writeGeneration,
    isCurrentGeneration: (generation: number): boolean => writeGeneration === generation,
    persist: (targetKey: string, value: T | undefined, generation: number): void => {
      const encoded =
        value === undefined ? undefined : encodeForTransport(value, resolvedOptions.serializer);
      transport.write(targetKey, encoded, transportOptions).catch((err) => {
        handleError('writing', targetKey, generation, err);
      });
    },
    deleteKey: async (targetKey: string, generation: number): Promise<void> => {
      try {
        await transport.delete(targetKey, transportOptions);
      } catch (err) {
        handleError('deleting', targetKey, generation, err);
      }
    },
  };
}
