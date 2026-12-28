import type { StorageSignalOptions } from './interfaces/storage-options.types';
import type { WorkerStorageRequest } from './interfaces/worker-storage.types';
import type { StorageTransport } from './services/storage-transport';
import { IndexedDBTransport } from './services/transports/indexeddb.transport';
import { detectTransferables } from './utils/detect-transferables';

export type StorageWorkerTransportLike = StorageTransport & {
  setPassphrase?(passphrase: string): void;
};

export interface StorageWorkerScope {
  onmessage: ((event: MessageEvent<WorkerStorageRequest>) => unknown) | null;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
}

export interface StorageWorkerHandlerOptions {
  transport?: StorageWorkerTransportLike;
  channelName?: string;
  resolveOptions?: (options?: WorkerStorageRequest['options']) => StorageSignalOptions | undefined;
  onWarn?: (message: string, error?: unknown) => void;
  scope?: StorageWorkerScope;
}

export interface StorageWorkerHandler {
  handleMessage: (event: MessageEvent<WorkerStorageRequest>) => Promise<void>;
  dispose: () => void;
}

interface SyncChannelLike {
  onmessage: ((event: MessageEvent<{ key: string; payload: unknown }>) => void) | null;
  postMessage: (data: { key: string; payload: unknown }) => void;
  close: () => void;
}

const NOOP_SYNC_CHANNEL: SyncChannelLike = {
  onmessage: null,
  postMessage: () => {},
  close: () => {},
};

const noopWarn = (): void => {};

function createSyncChannel(channelName: string): SyncChannelLike {
  if (typeof BroadcastChannel === 'undefined') {
    return NOOP_SYNC_CHANNEL;
  }
  return new BroadcastChannel(channelName) as unknown as SyncChannelLike;
}

function formatWorkerError(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (typeof error === 'string' && error) {
    return error;
  }
  return 'Unknown Web Worker runtime error';
}

/**
 * Creates a framework-agnostic Web Worker message handler for storage RPC operations
 * and cross-tab BroadcastChannel synchronization.
 */
export function createStorageWorkerHandler(
  handlerOptions?: StorageWorkerHandlerOptions,
): StorageWorkerHandler {
  const transport = handlerOptions?.transport ?? new IndexedDBTransport();
  const channelName = handlerOptions?.channelName ?? 'ah-storage-sync-channel';
  const resolveOptions = handlerOptions?.resolveOptions;
  const onWarn = handlerOptions?.onWarn ?? noopWarn;
  const scope = handlerOptions?.scope ?? (globalThis as unknown as StorageWorkerScope);

  const syncChannel = createSyncChannel(channelName);

  syncChannel.onmessage = (event: MessageEvent<{ key: string; payload: unknown }>) => {
    const transferables = detectTransferables(event.data.payload);
    scope.postMessage(
      {
        type: 'change',
        key: event.data.key,
        payload: event.data.payload,
      },
      transferables,
    );
  };

  const broadcastChange = (key: string, payload: unknown): void => {
    try {
      syncChannel.postMessage({ key, payload });
    } catch (err: unknown) {
      onWarn('[StorageWorker] Multi-tab BroadcastChannel failed to send message:', err);
    }
  };

  const handleMessage = async (event: MessageEvent<WorkerStorageRequest>): Promise<void> => {
    const { type, requestId, key, payload, options } = event.data;

    try {
      if (options?.passphrase) {
        transport.setPassphrase?.(options.passphrase);
      }

      const resolvedOptions = resolveOptions ? resolveOptions(options) : options;

      switch (type) {
        case 'init': {
          const payloadPassphrase =
            typeof payload === 'object' &&
            payload !== null &&
            'passphrase' in payload &&
            typeof (payload as { passphrase?: unknown }).passphrase === 'string'
              ? (payload as { passphrase: string }).passphrase
              : undefined;
          const nextPassphrase = payloadPassphrase ?? options?.passphrase;
          if (nextPassphrase) {
            transport.setPassphrase?.(nextPassphrase);
          }
          scope.postMessage({ type: 'response', requestId });
          break;
        }
        case 'read': {
          const result = await transport.read(key!, resolvedOptions);
          const transferables = detectTransferables(result);
          scope.postMessage({ type: 'response', requestId, payload: result }, transferables);
          break;
        }
        case 'write': {
          await transport.write(key!, payload, resolvedOptions);
          scope.postMessage({ type: 'response', requestId });
          broadcastChange(key!, payload);
          break;
        }
        case 'delete': {
          await transport.delete(key!, resolvedOptions);
          scope.postMessage({ type: 'response', requestId });
          broadcastChange(key!, undefined);
          break;
        }
        default:
          throw new Error(`[StorageWorker] Unknown worker action: ${String(type)}`);
      }
    } catch (error: unknown) {
      scope.postMessage({
        type: 'error',
        requestId,
        error: formatWorkerError(error),
      });
    }
  };

  const dispose = (): void => {
    syncChannel.onmessage = null;
    syncChannel.close();
    if (scope.onmessage === handleMessage) {
      scope.onmessage = null;
    }
  };

  return { handleMessage, dispose };
}

/**
 * Creates a storage worker handler and binds it to the active worker scope's `onmessage`.
 */
export function attachStorageWorker(
  handlerOptions?: StorageWorkerHandlerOptions,
): StorageWorkerHandler {
  const scope = handlerOptions?.scope ?? (globalThis as unknown as StorageWorkerScope);
  const handler = createStorageWorkerHandler({ ...handlerOptions, scope });
  scope.onmessage = handler.handleMessage;
  return handler;
}
