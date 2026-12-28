import { isPlatformBrowser, isPlatformServer } from '@angular/common';
import { DestroyRef, effect, inject, PLATFORM_ID, type WritableSignal } from '@angular/core';
import type { StorageSignalOptions as WorkerStorageSignalOptions } from '@angular-helpers/storage/worker';
import { resolveStorageTransport, type ResolveStorageTransportOptions } from './resolve-transport';
import { resolveStorageLogger } from '../tokens/storage.tokens';
import {
  encodeForTransport,
  resolveStoragePayloadSyncOrAsync,
  shouldEnableCrossTabSync,
  toTransportOptions,
  type ResolvedStoragePayload,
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
  > & { logger?: StorageContext<T>['logger'] },
  options: {
    key: string | (() => string);
    defaultValue: T;
    tag?: string;
    onValue: (value: T, result: { value: T; valid: boolean; deleted: boolean }) => void;
    onDrift: (targetKey: string) => void;
    onError?: (targetKey: string, error: Error) => void;
  },
): void {
  const { crossTabEnabled, transport, resolvedOptions, transportOptions } = ctx;
  if (!crossTabEnabled || !transport.onChange) {
    return;
  }

  let incomingSeq = 0;

  const applyResolved = (
    targetKey: string,
    result: ResolvedStoragePayload<T>,
    isActive: () => boolean,
  ): void => {
    if (!isActive()) {
      return;
    }

    if (result.expired) {
      void transport.delete(targetKey, transportOptions).catch((err) => {
        ctx.logger?.warn(
          `[${options.tag ?? 'storage'}] Error deleting expired key: ${targetKey}`,
          err,
        );
      });
      options.onValue(result.value, {
        value: result.value,
        valid: true,
        deleted: true,
      });
      return;
    }

    if (!result.valid) {
      if (result.error && !result.schemaDrift && options.onError) {
        options.onError(targetKey, result.error);
      } else {
        options.onDrift(targetKey);
      }
      options.onValue(result.value, {
        value: result.value,
        valid: false,
        deleted: false,
      });
      return;
    }

    if (result.migrated) {
      const encoded = encodeForTransport(result.value, resolvedOptions.serializer, resolvedOptions);
      void transport.write(targetKey, encoded, transportOptions).catch((err) => {
        ctx.logger?.warn(
          `[${options.tag ?? 'storage'}] Error persisting migrated key: ${targetKey}`,
          err,
        );
      });
    }

    options.onValue(result.value, {
      value: result.value,
      valid: result.valid,
      deleted: result.deleted,
    });
  };

  const handleIncoming = (targetKey: string, rawValue: unknown, isActive: () => boolean): void => {
    const seq = ++incomingSeq;
    const resolved = resolveStoragePayloadSyncOrAsync(
      rawValue,
      options.defaultValue,
      resolvedOptions,
      { key: targetKey, tag: options.tag },
    );

    if (resolved instanceof Promise) {
      void resolved.then((asyncResult) => {
        if (!isActive() || seq !== incomingSeq) {
          return;
        }
        applyResolved(targetKey, asyncResult, isActive);
      });
      return;
    }

    applyResolved(targetKey, resolved, isActive);
  };

  if (typeof options.key === 'function') {
    const resolveKey = options.key;
    effect((onCleanup) => {
      let active = true;
      const currentKey = resolveKey();
      const unsubscribe = transport.onChange!<unknown>(
        currentKey,
        (newValue) => handleIncoming(currentKey, newValue, () => active),
        transportOptions,
      );
      onCleanup(() => {
        active = false;
        unsubscribe();
      });
    });
  } else {
    let active = true;
    const staticKey = options.key;
    const unsubscribe = transport.onChange<unknown>(
      staticKey,
      (newValue) => handleIncoming(staticKey, newValue, () => active),
      transportOptions,
    );
    inject(DestroyRef).onDestroy(() => {
      active = false;
      unsubscribe();
    });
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
        value === undefined
          ? undefined
          : encodeForTransport(value, resolvedOptions.serializer, resolvedOptions);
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
