import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  attachStorageWorker,
  createStorageWorkerHandler,
  type StorageWorkerScope,
  type StorageWorkerTransportLike,
} from './create-storage-worker-handler';
import type { WorkerStorageRequest } from './interfaces/worker-storage.types';
import { decrypt, encrypt } from './utils/crypto.utils';

describe('createStorageWorkerHandler', () => {
  let posted: Array<{ message: unknown; transfer?: Transferable[] }>;
  let scope: StorageWorkerScope;
  let originalBroadcastChannel: typeof BroadcastChannel | undefined;

  beforeEach(() => {
    posted = [];
    scope = {
      onmessage: null,
      postMessage: (message, transfer) => {
        posted.push({ message, transfer });
      },
    };
    originalBroadcastChannel = globalThis.BroadcastChannel;
  });

  afterEach(() => {
    if (originalBroadcastChannel) {
      vi.stubGlobal('BroadcastChannel', originalBroadcastChannel);
    } else {
      vi.unstubAllGlobals();
    }
    vi.restoreAllMocks();
  });

  it('handles init, read (with transferables), write, and delete with BroadcastChannel sync', async () => {
    const channelInstances: Array<{
      onmessage: ((e: MessageEvent<{ key: string; payload: unknown }>) => void) | null;
      postMessage: ReturnType<typeof vi.fn>;
      close: ReturnType<typeof vi.fn>;
    }> = [];

    class MockBroadcastChannel {
      onmessage: ((e: MessageEvent<{ key: string; payload: unknown }>) => void) | null = null;
      postMessage = vi.fn();
      close = vi.fn();
      constructor(public name: string) {
        channelInstances.push(this);
      }
    }

    vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);

    const buffer = new ArrayBuffer(8);
    const transport: StorageWorkerTransportLike = {
      setPassphrase: vi.fn(),
      read: vi.fn().mockResolvedValue({ data: buffer }),
      write: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(undefined),
    };

    const handler = attachStorageWorker({
      transport,
      scope,
      resolveOptions: (opts) => ({ ...opts, dbName: 'custom-db' }),
    });

    expect(scope.onmessage).toBe(handler.handleMessage);

    await handler.handleMessage({
      data: { type: 'init', requestId: 'r-init', payload: { passphrase: 'secret' } },
    } as MessageEvent<WorkerStorageRequest>);

    expect(transport.setPassphrase).toHaveBeenCalledWith('secret');
    expect(posted[0]?.message).toEqual({ type: 'response', requestId: 'r-init' });

    await handler.handleMessage({
      data: { type: 'read', requestId: 'r-read', key: 'k1' },
    } as MessageEvent<WorkerStorageRequest>);

    expect(transport.read).toHaveBeenCalledWith('k1', { dbName: 'custom-db' });
    expect(posted[1]?.message).toEqual({
      type: 'response',
      requestId: 'r-read',
      payload: { data: buffer },
    });
    expect(posted[1]?.transfer).toContain(buffer);

    await handler.handleMessage({
      data: { type: 'write', requestId: 'r-write', key: 'k1', payload: 'val' },
    } as MessageEvent<WorkerStorageRequest>);

    expect(transport.write).toHaveBeenCalledWith('k1', 'val', { dbName: 'custom-db' });
    expect(channelInstances[0]?.postMessage).toHaveBeenCalledWith({
      key: 'k1',
      payload: 'val',
      dbName: 'custom-db',
      storeName: 'kv',
    });

    await handler.handleMessage({
      data: { type: 'write', requestId: 'r-write-null', key: 'k-null', payload: null },
    } as MessageEvent<WorkerStorageRequest>);

    expect(transport.write).toHaveBeenCalledWith('k-null', null, { dbName: 'custom-db' });
    expect(channelInstances[0]?.postMessage).toHaveBeenCalledWith({
      key: 'k-null',
      payload: null,
      dbName: 'custom-db',
      storeName: 'kv',
    });

    await handler.handleMessage({
      data: { type: 'delete', requestId: 'r-del', key: 'k1' },
    } as MessageEvent<WorkerStorageRequest>);

    expect(transport.delete).toHaveBeenCalledWith('k1', { dbName: 'custom-db' });
    expect(channelInstances[0]?.postMessage).toHaveBeenCalledWith({
      key: 'k1',
      payload: undefined,
      dbName: 'custom-db',
      storeName: 'kv',
    });

    const incomingBuf = new ArrayBuffer(4);
    channelInstances[0]?.onmessage?.({
      data: { key: 'ext', payload: incomingBuf },
    } as MessageEvent<{ key: string; payload: unknown }>);

    expect(posted[posted.length - 1]).toEqual({
      message: { type: 'change', key: 'ext', payload: incomingBuf },
      transfer: [incomingBuf],
    });

    handler.dispose();
    expect(channelInstances[0]?.close).toHaveBeenCalledTimes(1);
    expect(scope.onmessage).toBeNull();
  });

  it('falls back to a Null Object sync channel when BroadcastChannel is unavailable', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);

    const transport: StorageWorkerTransportLike = {
      read: vi.fn(),
      write: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn(),
    };

    const handler = createStorageWorkerHandler({ transport, scope });

    await expect(
      handler.handleMessage({
        data: { type: 'write', requestId: 'r-1', key: 'k1', payload: 'ok' },
      } as MessageEvent<WorkerStorageRequest>),
    ).resolves.toBeUndefined();

    expect(posted).toContainEqual({
      message: { type: 'response', requestId: 'r-1' },
      transfer: undefined,
    });

    handler.dispose();
  });

  it('posts error messages for unknown actions and non-Error throws', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);

    const transport: StorageWorkerTransportLike = {
      read: vi.fn().mockRejectedValue('string failure'),
      write: vi.fn(),
      delete: vi.fn(),
    };

    const handler = createStorageWorkerHandler({ transport, scope });

    await handler.handleMessage({
      data: { type: 'bogus' as WorkerStorageRequest['type'], requestId: 'r-unknown' },
    } as MessageEvent<WorkerStorageRequest>);

    expect(posted[0]?.message).toEqual({
      type: 'error',
      requestId: 'r-unknown',
      error: '[StorageWorker] Unknown worker action: bogus',
    });

    await handler.handleMessage({
      data: { type: 'read', requestId: 'r-str', key: 'k1' },
    } as MessageEvent<WorkerStorageRequest>);

    expect(posted[1]?.message).toEqual({
      type: 'error',
      requestId: 'r-str',
      error: 'string failure',
    });
  });

  it('fails fast when encrypt is true without a passphrase (no hardcoded default passphrase)', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);

    const mockDB = {
      objectStoreNames: { contains: vi.fn().mockReturnValue(true) },
      transaction: vi.fn().mockReturnValue({
        objectStore: vi.fn().mockReturnValue({
          get: vi.fn(() => {
            const req: { result: string; onsuccess: (() => void) | null } = {
              result: 'encrypted-blob',
              onsuccess: null,
            };
            setTimeout(() => req.onsuccess?.(), 0);
            return req;
          }),
        }),
      }),
      close: vi.fn(),
    };

    vi.stubGlobal('indexedDB', {
      open: vi.fn(() => {
        const req: { result: typeof mockDB; onsuccess: (() => void) | null } = {
          result: mockDB,
          onsuccess: null,
        };
        setTimeout(() => req.onsuccess?.(), 0);
        return req;
      }),
    });

    const handler = createStorageWorkerHandler({
      scope,
      crypto: { encrypt, decrypt },
    });

    await handler.handleMessage({
      data: {
        type: 'write',
        requestId: 'r-enc-write',
        key: 'secret-key',
        payload: { token: 'abc' },
        options: { encrypt: true },
      },
    } as MessageEvent<WorkerStorageRequest>);

    expect(posted[0]?.message).toEqual({
      type: 'error',
      requestId: 'r-enc-write',
      error: 'Encryption passphrase not provided',
    });

    await handler.handleMessage({
      data: {
        type: 'read',
        requestId: 'r-enc-read',
        key: 'secret-key',
        options: { encrypt: true },
      },
    } as MessageEvent<WorkerStorageRequest>);

    expect(posted[1]?.message).toEqual({
      type: 'response',
      requestId: 'r-enc-read',
      payload: undefined,
    });
  });

  it('forwards custom crypto and serializer strategies to the default IndexedDBTransport', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);

    const store = new Map<string, string>();
    const mockDB = {
      objectStoreNames: { contains: vi.fn().mockReturnValue(true) },
      transaction: vi.fn().mockReturnValue({
        objectStore: vi.fn().mockReturnValue({
          put: vi.fn((val: string, key: string) => {
            const req: { onsuccess: (() => void) | null } = { onsuccess: null };
            setTimeout(() => {
              store.set(key, val);
              req.onsuccess?.();
            }, 0);
            return req;
          }),
          get: vi.fn((key: string) => {
            const req: { result: string | undefined; onsuccess: (() => void) | null } = {
              result: store.get(key),
              onsuccess: null,
            };
            setTimeout(() => req.onsuccess?.(), 0);
            return req;
          }),
        }),
      }),
      close: vi.fn(),
    };

    vi.stubGlobal('indexedDB', {
      open: vi.fn(() => {
        const req: { result: typeof mockDB; onsuccess: (() => void) | null } = {
          result: mockDB,
          onsuccess: null,
        };
        setTimeout(() => req.onsuccess?.(), 0);
        return req;
      }),
    });

    const customCrypto = {
      encrypt: vi.fn(async (text: string, passphrase: string) => `w(${passphrase}):${text}`),
      decrypt: vi.fn(async (encoded: string, passphrase: string) =>
        encoded.replace(`w(${passphrase}):`, ''),
      ),
    };
    const customSerializer = {
      name: 'custom-worker-ser',
      serialize: vi.fn(<T>(data: T) => `ser:${JSON.stringify(data)}`),
      deserialize: vi.fn(<T>(text: string) => JSON.parse(text.replace(/^ser:/, '')) as T),
    };

    const handler = createStorageWorkerHandler({
      scope,
      crypto: customCrypto,
      serializers: [customSerializer],
    });

    await handler.handleMessage({
      data: {
        type: 'write',
        requestId: 'r-custom-w',
        key: 'k1',
        payload: { count: 99 },
        options: { encrypt: true, passphrase: 'pw', serializer: 'custom-worker-ser' },
      },
    } as MessageEvent<WorkerStorageRequest>);

    expect(posted[0]?.message).toEqual({ type: 'response', requestId: 'r-custom-w' });
    expect(store.get('k1')).toBe('w(pw):ser:{"count":99}');

    await handler.handleMessage({
      data: {
        type: 'read',
        requestId: 'r-custom-r',
        key: 'k1',
        options: { encrypt: true, passphrase: 'pw', serializer: 'custom-worker-ser' },
      },
    } as MessageEvent<WorkerStorageRequest>);

    expect(posted[1]?.message).toEqual({
      type: 'response',
      requestId: 'r-custom-r',
      payload: { count: 99 },
    });
    expect(customCrypto.encrypt).toHaveBeenCalledTimes(1);
    expect(customCrypto.decrypt).toHaveBeenCalledTimes(1);
    expect(customSerializer.serialize).toHaveBeenCalledTimes(1);
    expect(customSerializer.deserialize).toHaveBeenCalledTimes(1);
  });

  it('normalizes and forwards IndexedDB and Cache API namespace metadata across BroadcastChannel', async () => {
    const channelInstances: Array<{
      onmessage: ((e: MessageEvent<Record<string, unknown>>) => void) | null;
      postMessage: ReturnType<typeof vi.fn>;
      close: ReturnType<typeof vi.fn>;
    }> = [];

    class MockBroadcastChannel {
      onmessage: ((e: MessageEvent<Record<string, unknown>>) => void) | null = null;
      postMessage = vi.fn();
      close = vi.fn();
      constructor(public name: string) {
        channelInstances.push(this);
      }
    }

    vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);

    const transport: StorageWorkerTransportLike = {
      read: vi.fn(),
      write: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(undefined),
    };

    const handler = createStorageWorkerHandler({ transport, scope });

    // IndexedDB with default namespace
    await handler.handleMessage({
      data: {
        type: 'write',
        requestId: 'r-idb-default',
        key: 'shared',
        payload: { a: 1 },
        options: { storageType: 'indexeddb' },
      },
    } as MessageEvent<WorkerStorageRequest>);

    expect(channelInstances[0]?.postMessage).toHaveBeenLastCalledWith({
      key: 'shared',
      payload: { a: 1 },
      storageType: 'indexeddb',
      dbName: 'ah_db',
      storeName: 'kv',
    });

    // IndexedDB with custom dbName and storeName on delete
    await handler.handleMessage({
      data: {
        type: 'delete',
        requestId: 'r-idb-custom',
        key: 'shared',
        options: { storageType: 'indexeddb', dbName: 'tenant-a', storeName: 'prefs' },
      },
    } as MessageEvent<WorkerStorageRequest>);

    expect(channelInstances[0]?.postMessage).toHaveBeenLastCalledWith({
      key: 'shared',
      payload: undefined,
      storageType: 'indexeddb',
      dbName: 'tenant-a',
      storeName: 'prefs',
    });

    // Cache API with default and custom cacheName
    await handler.handleMessage({
      data: {
        type: 'write',
        requestId: 'r-cache-default',
        key: 'shared',
        payload: { b: 2 },
        options: { storageType: 'cacheapi' },
      },
    } as MessageEvent<WorkerStorageRequest>);

    expect(channelInstances[0]?.postMessage).toHaveBeenLastCalledWith({
      key: 'shared',
      payload: { b: 2 },
      storageType: 'cacheapi',
      cacheName: 'ah_cache',
    });

    await handler.handleMessage({
      data: {
        type: 'delete',
        requestId: 'r-cache-custom',
        key: 'shared',
        options: { storageType: 'cacheapi', cacheName: 'v2-cache' },
      },
    } as MessageEvent<WorkerStorageRequest>);

    expect(channelInstances[0]?.postMessage).toHaveBeenLastCalledWith({
      key: 'shared',
      payload: undefined,
      storageType: 'cacheapi',
      cacheName: 'v2-cache',
    });

    // Incoming BroadcastChannel message forwards namespace metadata to main thread
    channelInstances[0]?.onmessage?.({
      data: {
        key: 'shared',
        payload: { synced: true },
        storageType: 'indexeddb',
        dbName: 'tenant-a',
        storeName: 'prefs',
      },
    } as MessageEvent<Record<string, unknown>>);

    expect(posted[posted.length - 1]?.message).toEqual({
      type: 'change',
      key: 'shared',
      payload: { synced: true },
      storageType: 'indexeddb',
      dbName: 'tenant-a',
      storeName: 'prefs',
    });

    channelInstances[0]?.onmessage?.({
      data: {
        key: 'shared',
        payload: { cached: true },
        storageType: 'cacheapi',
        cacheName: 'v2-cache',
      },
    } as MessageEvent<Record<string, unknown>>);

    expect(posted[posted.length - 1]?.message).toEqual({
      type: 'change',
      key: 'shared',
      payload: { cached: true },
      storageType: 'cacheapi',
      cacheName: 'v2-cache',
    });

    handler.dispose();
  });

  it('handles readMany, writeMany, deleteMany, clear, keys, values, and entries with BroadcastChannel sync and transferables', async () => {
    const channelInstances: Array<{
      onmessage: ((e: MessageEvent<Record<string, unknown>>) => void) | null;
      postMessage: ReturnType<typeof vi.fn>;
      close: ReturnType<typeof vi.fn>;
    }> = [];

    class MockBroadcastChannel {
      onmessage: ((e: MessageEvent<Record<string, unknown>>) => void) | null = null;
      postMessage = vi.fn();
      close = vi.fn();
      constructor(public name: string) {
        channelInstances.push(this);
      }
    }

    vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);

    const readBuf = new ArrayBuffer(4);
    const valBuf = new ArrayBuffer(6);
    const entryBuf = new ArrayBuffer(8);
    const transport: StorageWorkerTransportLike = {
      read: vi.fn(),
      write: vi.fn(),
      delete: vi.fn(),
      readMany: vi.fn().mockResolvedValue([{ buf: readBuf }, undefined]),
      writeMany: vi.fn().mockResolvedValue(undefined),
      deleteMany: vi.fn().mockResolvedValue(undefined),
      clear: vi.fn().mockResolvedValue(undefined),
      keys: vi.fn().mockResolvedValue(['a', 'b']),
      values: vi.fn().mockResolvedValue([{ buf: valBuf }]),
      entries: vi.fn().mockResolvedValue([['a', { buf: entryBuf }]]),
    };

    const handler = createStorageWorkerHandler({ transport, scope });
    const opts = { storageType: 'indexeddb' as const, dbName: 'tenant-1', storeName: 'items' };

    await handler.handleMessage({
      data: { type: 'readMany', requestId: 'r-rm', keys: ['a', 'missing'], options: opts },
    } as MessageEvent<WorkerStorageRequest>);
    expect(transport.readMany).toHaveBeenCalledWith(['a', 'missing'], opts);
    expect(posted[0]?.message).toEqual({
      type: 'response',
      requestId: 'r-rm',
      payload: [{ buf: readBuf }, undefined],
    });
    expect(posted[0]?.transfer).toContain(readBuf);

    await handler.handleMessage({
      data: {
        type: 'writeMany',
        requestId: 'r-wm',
        payload: [
          ['a', 1],
          ['b', 2],
        ],
        options: opts,
      },
    } as MessageEvent<WorkerStorageRequest>);
    expect(transport.writeMany).toHaveBeenCalledWith(
      [
        ['a', 1],
        ['b', 2],
      ],
      opts,
    );
    expect(channelInstances[0]?.postMessage).toHaveBeenCalledTimes(1);
    expect(channelInstances[0]?.postMessage).toHaveBeenLastCalledWith({
      type: 'changeMany',
      changes: [
        { key: 'a', payload: 1 },
        { key: 'b', payload: 2 },
      ],
      storageType: 'indexeddb',
      dbName: 'tenant-1',
      storeName: 'items',
    });

    await handler.handleMessage({
      data: { type: 'deleteMany', requestId: 'r-dm', keys: ['a', 'b'], options: opts },
    } as MessageEvent<WorkerStorageRequest>);
    expect(transport.deleteMany).toHaveBeenCalledWith(['a', 'b'], opts);
    expect(channelInstances[0]?.postMessage).toHaveBeenCalledTimes(2);
    expect(channelInstances[0]?.postMessage).toHaveBeenLastCalledWith({
      type: 'changeMany',
      changes: [
        { key: 'a', payload: undefined },
        { key: 'b', payload: undefined },
      ],
      storageType: 'indexeddb',
      dbName: 'tenant-1',
      storeName: 'items',
    });

    await handler.handleMessage({
      data: { type: 'clear', requestId: 'r-clr', options: opts },
    } as MessageEvent<WorkerStorageRequest>);
    expect(transport.clear).toHaveBeenCalledWith(opts);
    expect(channelInstances[0]?.postMessage).toHaveBeenLastCalledWith({
      type: 'clear',
      storageType: 'indexeddb',
      dbName: 'tenant-1',
      storeName: 'items',
    });

    // Incoming BroadcastChannel clear forwards namespace metadata to main thread
    channelInstances[0]?.onmessage?.({
      data: {
        type: 'clear',
        storageType: 'indexeddb',
        dbName: 'tenant-1',
        storeName: 'items',
      },
    } as MessageEvent<Record<string, unknown>>);
    expect(posted[posted.length - 1]?.message).toEqual({
      type: 'clear',
      storageType: 'indexeddb',
      dbName: 'tenant-1',
      storeName: 'items',
    });

    await handler.handleMessage({
      data: { type: 'keys', requestId: 'r-keys', options: opts },
    } as MessageEvent<WorkerStorageRequest>);
    expect(posted[posted.length - 1]?.message).toEqual({
      type: 'response',
      requestId: 'r-keys',
      payload: ['a', 'b'],
    });

    await handler.handleMessage({
      data: { type: 'values', requestId: 'r-vals', options: opts },
    } as MessageEvent<WorkerStorageRequest>);
    expect(posted[posted.length - 1]?.transfer).toContain(valBuf);

    await handler.handleMessage({
      data: { type: 'entries', requestId: 'r-ents', options: opts },
    } as MessageEvent<WorkerStorageRequest>);
    expect(posted[posted.length - 1]?.transfer).toContain(entryBuf);

    handler.dispose();
  });

  it('falls back to single-key loops for readMany/writeMany/deleteMany and errors descriptively on unsupported clear/keys/values/entries', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);

    const store = new Map<string, unknown>();
    const minimalTransport: StorageWorkerTransportLike = {
      read: vi.fn(async (k: string) => store.get(k) as any),
      write: vi.fn(async (k: string, v: unknown) => {
        store.set(k, v);
      }),
      delete: vi.fn(async (k: string) => {
        store.delete(k);
      }),
    };

    const handler = createStorageWorkerHandler({ transport: minimalTransport, scope });

    await handler.handleMessage({
      data: {
        type: 'writeMany',
        requestId: 'r-fb-wm',
        payload: [
          ['k1', 'v1'],
          ['k2', 'v2'],
        ],
      },
    } as MessageEvent<WorkerStorageRequest>);
    expect(minimalTransport.write).toHaveBeenCalledTimes(2);

    await handler.handleMessage({
      data: { type: 'readMany', requestId: 'r-fb-rm', keys: ['k1', 'k2', 'k3'] },
    } as MessageEvent<WorkerStorageRequest>);
    expect(posted[posted.length - 1]?.message).toEqual({
      type: 'response',
      requestId: 'r-fb-rm',
      payload: ['v1', 'v2', undefined],
    });

    await handler.handleMessage({
      data: { type: 'deleteMany', requestId: 'r-fb-dm', keys: ['k1', 'k2'] },
    } as MessageEvent<WorkerStorageRequest>);
    expect(minimalTransport.delete).toHaveBeenCalledTimes(2);

    for (const action of ['clear', 'keys', 'values', 'entries'] as const) {
      await handler.handleMessage({
        data: { type: action, requestId: `r-err-${action}` },
      } as MessageEvent<WorkerStorageRequest>);
      expect(posted[posted.length - 1]?.message).toEqual({
        type: 'error',
        requestId: `r-err-${action}`,
        error: `[StorageWorker] Configured transport does not support ${action}().`,
      });
    }

    handler.dispose();
  });

  it('forwards incoming changeMany in 1 postMessage with transferables, skips empty batches, and warns on BroadcastChannel postMessage failure', async () => {
    const channelInstances: Array<{
      onmessage: ((e: MessageEvent<Record<string, unknown>>) => void) | null;
      postMessage: ReturnType<typeof vi.fn>;
      close: ReturnType<typeof vi.fn>;
    }> = [];

    class MockBroadcastChannel {
      onmessage: ((e: MessageEvent<Record<string, unknown>>) => void) | null = null;
      postMessage = vi.fn();
      close = vi.fn();
      constructor(public name: string) {
        channelInstances.push(this);
      }
    }

    vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);

    const onWarn = vi.fn();
    const transport: StorageWorkerTransportLike = {
      read: vi.fn(),
      write: vi.fn(),
      delete: vi.fn(),
      writeMany: vi.fn().mockResolvedValue(undefined),
      deleteMany: vi.fn().mockResolvedValue(undefined),
    };

    const handler = createStorageWorkerHandler({ transport, scope, onWarn });

    // Empty writeMany / deleteMany skip BroadcastChannel.postMessage
    await handler.handleMessage({
      data: { type: 'writeMany', requestId: 'r-empty-wm', payload: [] },
    } as MessageEvent<WorkerStorageRequest>);
    await handler.handleMessage({
      data: { type: 'deleteMany', requestId: 'r-empty-dm', keys: [] },
    } as MessageEvent<WorkerStorageRequest>);
    expect(channelInstances[0]?.postMessage).not.toHaveBeenCalled();

    // Incoming changeMany forwards in 1 scope.postMessage with all transferables
    const buf1 = new ArrayBuffer(4);
    const buf2 = new ArrayBuffer(8);
    const beforeCount = posted.length;
    channelInstances[0]?.onmessage?.({
      data: {
        type: 'changeMany',
        changes: [
          { key: 'k1', payload: { data: buf1 } },
          { key: 'k2', payload: { data: buf2 } },
        ],
        storageType: 'indexeddb',
        dbName: 'db-x',
        storeName: 's-x',
      },
    } as MessageEvent<Record<string, unknown>>);

    expect(posted.length).toBe(beforeCount + 1);
    expect(posted[posted.length - 1]?.message).toEqual({
      type: 'changeMany',
      changes: [
        { key: 'k1', payload: { data: buf1 } },
        { key: 'k2', payload: { data: buf2 } },
      ],
      storageType: 'indexeddb',
      dbName: 'db-x',
      storeName: 's-x',
    });
    expect(posted[posted.length - 1]?.transfer).toEqual([buf1, buf2]);

    // BroadcastChannel.postMessage failure on large batch logs via onWarn without failing RPC
    const postErr = new Error('DataCloneError');
    channelInstances[0]?.postMessage.mockImplementationOnce(() => {
      throw postErr;
    });
    await handler.handleMessage({
      data: {
        type: 'writeMany',
        requestId: 'r-warn-wm',
        payload: [['big', { size: 100 }]],
      },
    } as MessageEvent<WorkerStorageRequest>);
    expect(onWarn).toHaveBeenCalledWith(
      '[StorageWorker] Multi-tab BroadcastChannel failed to send message:',
      postErr,
    );

    handler.dispose();
  });

  it('dispatches fallback readMany, writeMany, and deleteMany concurrently across distinct keys while serializing duplicate keys', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);

    const store = new Map<string, unknown>();
    let readInFlight = 0;
    let maxReadInFlight = 0;
    const readPending: Array<{ key: string; resolve: () => void }> = [];

    let writeInFlight = 0;
    let maxWriteInFlight = 0;
    const activeWriteForKey = new Map<string, number>();
    const writePending: Array<{ key: string; data: unknown; resolve: () => void }> = [];

    let deleteInFlight = 0;
    let maxDeleteInFlight = 0;
    const deletePending: Array<{ key: string; resolve: () => void }> = [];

    const minimalTransport: StorageWorkerTransportLike = {
      read: vi.fn(
        <T>(key: string) =>
          new Promise<T | undefined>((resolve) => {
            readInFlight++;
            maxReadInFlight = Math.max(maxReadInFlight, readInFlight);
            readPending.push({
              key,
              resolve: () => {
                readInFlight--;
                resolve(store.get(key) as T | undefined);
              },
            });
          }),
      ),
      write: vi.fn(
        <T>(key: string, data: T) =>
          new Promise<void>((resolve) => {
            const active = (activeWriteForKey.get(key) ?? 0) + 1;
            expect(active).toBe(1);
            activeWriteForKey.set(key, active);
            writeInFlight++;
            maxWriteInFlight = Math.max(maxWriteInFlight, writeInFlight);
            writePending.push({
              key,
              data,
              resolve: () => {
                store.set(key, data);
                writeInFlight--;
                activeWriteForKey.set(key, (activeWriteForKey.get(key) ?? 1) - 1);
                resolve();
              },
            });
          }),
      ),
      delete: vi.fn(
        (key: string) =>
          new Promise<void>((resolve) => {
            deleteInFlight++;
            maxDeleteInFlight = Math.max(maxDeleteInFlight, deleteInFlight);
            deletePending.push({
              key,
              resolve: () => {
                store.delete(key);
                deleteInFlight--;
                resolve();
              },
            });
          }),
      ),
    };

    const handler = createStorageWorkerHandler({ transport: minimalTransport, scope });

    // writeMany fallback
    const writePromise = handler.handleMessage({
      data: {
        type: 'writeMany',
        requestId: 'r-wm-concurrent',
        payload: [
          ['dup', 'first'],
          ['other', 'only'],
          ['dup', 'second'],
        ],
      },
    } as MessageEvent<WorkerStorageRequest>);

    await vi.waitFor(() => expect(writePending).toHaveLength(2));
    expect(maxWriteInFlight).toBe(2);
    writePending[1].resolve();
    await Promise.resolve();
    expect(writePending).toHaveLength(2);

    writePending[0].resolve();
    await vi.waitFor(() => expect(writePending).toHaveLength(3));
    expect(writePending[2].data).toBe('second');
    writePending[2].resolve();
    await writePromise;
    expect(store.get('dup')).toBe('second');
    expect(store.get('other')).toBe('only');

    // readMany fallback
    const readPromise = handler.handleMessage({
      data: {
        type: 'readMany',
        requestId: 'r-rm-concurrent',
        keys: ['dup', 'other'],
      },
    } as MessageEvent<WorkerStorageRequest>);

    await vi.waitFor(() => expect(readPending).toHaveLength(2));
    expect(maxReadInFlight).toBe(2);
    readPending[1].resolve();
    readPending[0].resolve();
    await readPromise;
    expect(posted[posted.length - 1]?.message).toEqual({
      type: 'response',
      requestId: 'r-rm-concurrent',
      payload: ['second', 'only'],
    });

    // deleteMany fallback
    const deletePromise = handler.handleMessage({
      data: {
        type: 'deleteMany',
        requestId: 'r-dm-concurrent',
        keys: ['dup', 'other'],
      },
    } as MessageEvent<WorkerStorageRequest>);

    await vi.waitFor(() => expect(deletePending).toHaveLength(2));
    expect(maxDeleteInFlight).toBe(2);
    deletePending[1].resolve();
    deletePending[0].resolve();
    await deletePromise;
    expect(store.size).toBe(0);

    handler.dispose();
  });
});
