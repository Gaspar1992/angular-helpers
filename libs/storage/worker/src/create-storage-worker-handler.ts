import type {
  StorageCompressionStrategy,
  StorageCryptoStrategy,
  StorageSerializerStrategy,
  StorageSignalOptions,
} from './interfaces/storage-options.types';
import type { WorkerStorageRequest } from './interfaces/worker-storage.types';
import type { StorageTransport } from './services/storage-transport';
import { IndexedDBTransport } from './services/transports/indexeddb.transport';
import { detectTransferables } from './utils/detect-transferables';
import type { StorageWorkerFeature } from './worker-features';

export type StorageWorkerTransportLike = StorageTransport & {
  setPassphrase?(passphrase: string): void;
};

export interface StorageWorkerScope {
  onmessage: ((event: MessageEvent<WorkerStorageRequest>) => unknown) | null;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
}

export interface StorageWorkerHandlerOptions {
  transport?: StorageWorkerTransportLike;
  crypto?: StorageCryptoStrategy;
  serializers?: readonly StorageSerializerStrategy[];
  compression?: StorageCompressionStrategy;
  channelName?: string;
  resolveOptions?: (options?: WorkerStorageRequest['options']) => StorageSignalOptions | undefined;
  onWarn?: (message: string, error?: unknown) => void;
  scope?: StorageWorkerScope;
}

export interface StorageWorkerHandler {
  handleMessage: (event: MessageEvent<WorkerStorageRequest>) => Promise<void>;
  dispose: () => void;
}

const DEFAULT_DB_NAME = 'ah_db';
const DEFAULT_STORE_NAME = 'kv';
const DEFAULT_CACHE_NAME = 'ah_cache';

interface SyncChannelChangeEntry {
  key: string;
  payload?: unknown;
}

interface SyncChannelMessage {
  type?: 'change' | 'changeMany' | 'clear';
  key?: string;
  payload?: unknown;
  changes?: ReadonlyArray<SyncChannelChangeEntry>;
  storageType?: StorageSignalOptions['storageType'];
  dbName?: string;
  storeName?: string;
  cacheName?: string;
  prefix?: string;
}

interface SyncChannelLike {
  onmessage: ((event: MessageEvent<SyncChannelMessage>) => void) | null;
  postMessage: (data: SyncChannelMessage) => void;
  close: () => void;
}

function resolveSyncNamespace(
  options?: StorageSignalOptions,
): Pick<SyncChannelMessage, 'storageType' | 'dbName' | 'storeName' | 'cacheName'> {
  const storageType = options?.storageType;
  if (storageType === 'cacheapi') {
    return {
      storageType,
      cacheName: options?.cacheName ?? DEFAULT_CACHE_NAME,
    };
  }
  if (storageType === 'indexeddb') {
    return {
      storageType,
      dbName: options?.dbName ?? DEFAULT_DB_NAME,
      storeName: options?.storeName ?? DEFAULT_STORE_NAME,
    };
  }
  if (storageType === undefined) {
    if (
      options?.cacheName !== undefined &&
      options.dbName === undefined &&
      options.storeName === undefined
    ) {
      return { cacheName: options.cacheName };
    }
    return {
      dbName: options?.dbName ?? DEFAULT_DB_NAME,
      storeName: options?.storeName ?? DEFAULT_STORE_NAME,
    };
  }
  return {
    storageType,
    ...(options?.dbName !== undefined ? { dbName: options.dbName } : {}),
    ...(options?.storeName !== undefined ? { storeName: options.storeName } : {}),
    ...(options?.cacheName !== undefined ? { cacheName: options.cacheName } : {}),
  };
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

async function runKeyedBatch<Item>(
  items: readonly Item[],
  getKey: (item: Item) => string,
  task: (item: Item) => Promise<void>,
): Promise<void> {
  if (items.length === 0) {
    return;
  }

  const grouped = new Map<string, Item[]>();
  for (const item of items) {
    const key = getKey(item);
    let bucket = grouped.get(key);
    if (!bucket) {
      bucket = [];
      grouped.set(key, bucket);
    }
    bucket.push(item);
  }

  await Promise.all(
    Array.from(grouped.values(), async (bucket) => {
      for (const item of bucket) {
        await task(item);
      }
    }),
  );
}

function isStorageWorkerFeature(value: unknown): value is StorageWorkerFeature {
  if (typeof value !== 'object' || value === null || !('kind' in value)) {
    return false;
  }
  const kind = (value as { kind?: unknown }).kind;
  return kind === 'crypto' || kind === 'toon' || kind === 'serializer';
}

function parseWorkerHandlerArgs(
  args: readonly (StorageWorkerHandlerOptions | StorageWorkerFeature | undefined)[],
): {
  options?: StorageWorkerHandlerOptions;
  features: StorageWorkerFeature[];
} {
  if (args.length > 0 && args[0] !== undefined && !isStorageWorkerFeature(args[0])) {
    return {
      options: args[0] as StorageWorkerHandlerOptions,
      features: args
        .slice(1)
        .filter((arg): arg is StorageWorkerFeature => isStorageWorkerFeature(arg)),
    };
  }

  return {
    options: undefined,
    features: args.filter((arg): arg is StorageWorkerFeature => isStorageWorkerFeature(arg)),
  };
}

function resolveWorkerStrategies(
  handlerOptions: StorageWorkerHandlerOptions | undefined,
  features: readonly StorageWorkerFeature[],
): {
  crypto?: StorageCryptoStrategy;
  serializers?: readonly StorageSerializerStrategy[];
} {
  let crypto = handlerOptions?.crypto;
  const serializersByName = new Map<string, StorageSerializerStrategy>();

  if (handlerOptions?.serializers) {
    for (const strategy of handlerOptions.serializers) {
      serializersByName.set(strategy.name, strategy);
    }
  }

  for (const feature of features) {
    if (feature.crypto !== undefined) {
      crypto = feature.crypto;
    }
    if (feature.serializers) {
      for (const strategy of feature.serializers) {
        serializersByName.set(strategy.name, strategy);
      }
    }
  }

  const serializers =
    serializersByName.size > 0 ? Array.from(serializersByName.values()) : undefined;

  return { crypto, serializers };
}

/**
 * Creates a framework-agnostic Web Worker message handler for storage RPC operations
 * and cross-tab BroadcastChannel synchronization.
 */
export function createStorageWorkerHandler(
  ...features: StorageWorkerFeature[]
): StorageWorkerHandler;
export function createStorageWorkerHandler(
  handlerOptions?: StorageWorkerHandlerOptions,
  ...features: StorageWorkerFeature[]
): StorageWorkerHandler;
export function createStorageWorkerHandler(
  ...args: (StorageWorkerHandlerOptions | StorageWorkerFeature | undefined)[]
): StorageWorkerHandler {
  const { options: handlerOptions, features } = parseWorkerHandlerArgs(args);
  const { crypto, serializers } = resolveWorkerStrategies(handlerOptions, features);
  const transport =
    handlerOptions?.transport ??
    new IndexedDBTransport(undefined, {
      crypto,
      serializers,
      compression: handlerOptions?.compression,
      runtimeContext: 'worker',
    });
  const channelName = handlerOptions?.channelName ?? 'ah-storage-sync-channel';
  const resolveOptions = handlerOptions?.resolveOptions;
  const onWarn = handlerOptions?.onWarn ?? noopWarn;
  const scope = handlerOptions?.scope ?? (globalThis as unknown as StorageWorkerScope);

  const syncChannel = createSyncChannel(channelName);

  syncChannel.onmessage = (event: MessageEvent<SyncChannelMessage>) => {
    const { type, key, payload, changes, storageType, dbName, storeName, cacheName, prefix } =
      event.data;
    const namespaceMeta = {
      ...(storageType !== undefined ? { storageType } : {}),
      ...(dbName !== undefined ? { dbName } : {}),
      ...(storeName !== undefined ? { storeName } : {}),
      ...(cacheName !== undefined ? { cacheName } : {}),
    };

    if (type === 'clear') {
      scope.postMessage({
        type: 'clear',
        ...namespaceMeta,
        ...(prefix ? { prefix } : {}),
      });
      return;
    }

    if (type === 'changeMany' && Array.isArray(changes)) {
      if (changes.length === 0) {
        return;
      }
      const transferables = detectTransferables(changes);
      scope.postMessage(
        {
          type: 'changeMany',
          changes,
          ...namespaceMeta,
        },
        transferables,
      );
      return;
    }

    const transferables = detectTransferables(payload);
    scope.postMessage(
      {
        type: 'change',
        key,
        payload,
        ...namespaceMeta,
      },
      transferables,
    );
  };

  const broadcastChange = (key: string, payload: unknown, options?: StorageSignalOptions): void => {
    try {
      syncChannel.postMessage({
        key,
        payload,
        ...resolveSyncNamespace(options),
      });
    } catch (err: unknown) {
      onWarn('[StorageWorker] Multi-tab BroadcastChannel failed to send message:', err);
    }
  };

  const broadcastChangeMany = (
    changes: ReadonlyArray<SyncChannelChangeEntry>,
    options?: StorageSignalOptions,
  ): void => {
    if (changes.length === 0) {
      return;
    }
    try {
      syncChannel.postMessage({
        type: 'changeMany',
        changes,
        ...resolveSyncNamespace(options),
      });
    } catch (err: unknown) {
      onWarn('[StorageWorker] Multi-tab BroadcastChannel failed to send message:', err);
    }
  };

  const broadcastClear = (options?: StorageSignalOptions): void => {
    try {
      syncChannel.postMessage({
        type: 'clear',
        ...resolveSyncNamespace(options),
        ...(options?.prefix ? { prefix: options.prefix } : {}),
      });
    } catch (err: unknown) {
      onWarn('[StorageWorker] Multi-tab BroadcastChannel failed to send message:', err);
    }
  };

  const handleMessage = async (event: MessageEvent<WorkerStorageRequest>): Promise<void> => {
    const { type, requestId, key, keys, payload, options } = event.data;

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
        case 'readMany': {
          const requestKeys =
            keys ?? (Array.isArray(payload) ? (payload as readonly string[]) : []);
          const result = transport.readMany
            ? await transport.readMany(requestKeys, resolvedOptions)
            : await Promise.all(
                requestKeys.map((entryKey) => transport.read(entryKey, resolvedOptions)),
              );
          const transferables = detectTransferables(result);
          scope.postMessage({ type: 'response', requestId, payload: result }, transferables);
          break;
        }
        case 'write': {
          await transport.write(key!, payload, resolvedOptions);
          scope.postMessage({ type: 'response', requestId });
          broadcastChange(key!, payload, resolvedOptions);
          break;
        }
        case 'writeMany': {
          const entries = (Array.isArray(payload) ? payload : []) as ReadonlyArray<
            readonly [string, unknown]
          >;
          if (transport.writeMany) {
            await transport.writeMany(entries, resolvedOptions);
          } else {
            await runKeyedBatch(
              entries,
              ([entryKey]) => entryKey,
              ([entryKey, entryValue]) => transport.write(entryKey, entryValue, resolvedOptions),
            );
          }
          scope.postMessage({ type: 'response', requestId });
          if (entries.length > 0) {
            broadcastChangeMany(
              entries.map(([entryKey, entryValue]) => ({ key: entryKey, payload: entryValue })),
              resolvedOptions,
            );
          }
          break;
        }
        case 'delete': {
          await transport.delete(key!, resolvedOptions);
          scope.postMessage({ type: 'response', requestId });
          broadcastChange(key!, undefined, resolvedOptions);
          break;
        }
        case 'deleteMany': {
          const requestKeys =
            keys ?? (Array.isArray(payload) ? (payload as readonly string[]) : []);
          if (transport.deleteMany) {
            await transport.deleteMany(requestKeys, resolvedOptions);
          } else {
            await Promise.all(
              requestKeys.map((entryKey) => transport.delete(entryKey, resolvedOptions)),
            );
          }
          scope.postMessage({ type: 'response', requestId });
          if (requestKeys.length > 0) {
            const uniqueKeys = Array.from(new Set(requestKeys));
            broadcastChangeMany(
              uniqueKeys.map((entryKey) => ({ key: entryKey, payload: undefined })),
              resolvedOptions,
            );
          }
          break;
        }
        case 'clear': {
          if (!transport.clear) {
            throw new Error('[StorageWorker] Configured transport does not support clear().');
          }
          await transport.clear(resolvedOptions);
          scope.postMessage({ type: 'response', requestId });
          broadcastClear(resolvedOptions);
          break;
        }
        case 'keys': {
          if (!transport.keys) {
            throw new Error('[StorageWorker] Configured transport does not support keys().');
          }
          const result = await transport.keys(resolvedOptions);
          scope.postMessage({ type: 'response', requestId, payload: result });
          break;
        }
        case 'values': {
          if (!transport.values) {
            throw new Error('[StorageWorker] Configured transport does not support values().');
          }
          const result = await transport.values(resolvedOptions);
          const transferables = detectTransferables(result);
          scope.postMessage({ type: 'response', requestId, payload: result }, transferables);
          break;
        }
        case 'entries': {
          if (!transport.entries) {
            throw new Error('[StorageWorker] Configured transport does not support entries().');
          }
          const result = await transport.entries(resolvedOptions);
          const transferables = detectTransferables(result);
          scope.postMessage({ type: 'response', requestId, payload: result }, transferables);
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
export function attachStorageWorker(...features: StorageWorkerFeature[]): StorageWorkerHandler;
export function attachStorageWorker(
  handlerOptions?: StorageWorkerHandlerOptions,
  ...features: StorageWorkerFeature[]
): StorageWorkerHandler;
export function attachStorageWorker(
  ...args: (StorageWorkerHandlerOptions | StorageWorkerFeature | undefined)[]
): StorageWorkerHandler {
  const { options: handlerOptions, features } = parseWorkerHandlerArgs(args);
  const scope = handlerOptions?.scope ?? (globalThis as unknown as StorageWorkerScope);
  const handler = createStorageWorkerHandler({ ...handlerOptions, scope }, ...features);
  scope.onmessage = handler.handleMessage;
  return handler;
}
