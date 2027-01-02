import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  attachStorageWorker,
  createStorageWorkerHandler,
  type StorageWorkerScope,
  type StorageWorkerTransportLike,
} from './create-storage-worker-handler';
import type { WorkerStorageRequest } from './interfaces/worker-storage.types';
import { decrypt, encrypt } from './utils/crypto.utils';
import { withWorkerCrypto, withWorkerSerializer, withWorkerToon } from './worker-features';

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

  it('executes fallback readMany, writeMany, and deleteMany concurrently while serializing duplicate-key writes', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);

    const store = new Map<string, unknown>();
    let readInFlight = 0;
    let maxReadInFlight = 0;
    let writeInFlight = 0;
    let maxWriteInFlight = 0;
    let deleteInFlight = 0;
    let maxDeleteInFlight = 0;
    const dupWriteOrder: unknown[] = [];

    const transport: StorageWorkerTransportLike = {
      read: vi.fn(async <T>(key: string) => {
        readInFlight++;
        maxReadInFlight = Math.max(maxReadInFlight, readInFlight);
        const delayMs = key === 'k1' ? 20 : 5;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        readInFlight--;
        return store.get(key) as T | undefined;
      }),
      write: vi.fn(async <T>(key: string, data: T) => {
        writeInFlight++;
        maxWriteInFlight = Math.max(maxWriteInFlight, writeInFlight);
        const delayMs = key === 'dup' && data === 'first' ? 20 : 5;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        writeInFlight--;
        if (key === 'dup') {
          dupWriteOrder.push(data);
        }
        store.set(key, data);
      }),
      delete: vi.fn(async (key: string) => {
        deleteInFlight++;
        maxDeleteInFlight = Math.max(maxDeleteInFlight, deleteInFlight);
        await new Promise((resolve) => setTimeout(resolve, 10));
        deleteInFlight--;
        store.delete(key);
      }),
    };

    const handler = createStorageWorkerHandler({ transport, scope });

    await handler.handleMessage({
      data: {
        type: 'writeMany',
        requestId: 'r-wm',
        payload: [
          ['dup', 'first'],
          ['k1', 1],
          ['k2', 2],
          ['dup', 'second'],
        ],
      },
    } as MessageEvent<WorkerStorageRequest>);

    expect(maxWriteInFlight).toBe(3);
    expect(dupWriteOrder).toEqual(['first', 'second']);
    expect(store.get('dup')).toBe('second');

    await handler.handleMessage({
      data: {
        type: 'readMany',
        requestId: 'r-rm',
        keys: ['k1', 'k2', 'dup', 'missing'],
      },
    } as MessageEvent<WorkerStorageRequest>);

    expect(maxReadInFlight).toBe(4);
    expect(posted[posted.length - 1]?.message).toEqual({
      type: 'response',
      requestId: 'r-rm',
      payload: [1, 2, 'second', undefined],
    });

    await handler.handleMessage({
      data: {
        type: 'deleteMany',
        requestId: 'r-dm',
        keys: ['k1', 'k2', 'dup'],
      },
    } as MessageEvent<WorkerStorageRequest>);

    expect(maxDeleteInFlight).toBe(3);
    expect(store.size).toBe(0);

    handler.dispose();
  });

  describe('composable worker features and diagnostics', () => {
    function stubInMemoryIndexedDB(): Map<string, string> {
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

      return store;
    }

    it('handles encrypted and TOON read/write operations with attachStorageWorker(withWorkerCrypto(), withWorkerToon())', async () => {
      vi.stubGlobal('BroadcastChannel', undefined);
      const store = stubInMemoryIndexedDB();

      const globalPosted: Array<{ message: unknown; transfer?: Transferable[] }> = [];
      const origOnMessage = (globalThis as unknown as StorageWorkerScope).onmessage;
      const origPostMessage = (globalThis as unknown as StorageWorkerScope).postMessage;

      try {
        (globalThis as unknown as StorageWorkerScope).postMessage = (message, transfer) => {
          globalPosted.push({ message, transfer });
        };

        const handler = attachStorageWorker(withWorkerCrypto(), withWorkerToon());
        expect((globalThis as unknown as StorageWorkerScope).onmessage).toBe(handler.handleMessage);

        await handler.handleMessage({
          data: {
            type: 'write',
            requestId: 'r-enc-toon-w',
            key: 'profile',
            payload: { user: 'Ada', roles: ['admin', 'editor'] },
            options: { encrypt: true, passphrase: 'worker-secret-passphrase', serializer: 'toon' },
          },
        } as MessageEvent<WorkerStorageRequest>);

        expect(globalPosted[0]?.message).toEqual({
          type: 'response',
          requestId: 'r-enc-toon-w',
        });
        const storedRaw = store.get('profile');
        expect(typeof storedRaw).toBe('string');
        expect(storedRaw).not.toContain('Ada');

        await handler.handleMessage({
          data: {
            type: 'read',
            requestId: 'r-enc-toon-r',
            key: 'profile',
            options: { encrypt: true, passphrase: 'worker-secret-passphrase', serializer: 'toon' },
          },
        } as MessageEvent<WorkerStorageRequest>);

        expect(globalPosted[1]?.message).toEqual({
          type: 'response',
          requestId: 'r-enc-toon-r',
          payload: { user: 'Ada', roles: ['admin', 'editor'] },
        });

        handler.dispose();
        expect((globalThis as unknown as StorageWorkerScope).onmessage).toBeNull();
      } finally {
        (globalThis as unknown as StorageWorkerScope).onmessage = origOnMessage;
        (globalThis as unknown as StorageWorkerScope).postMessage = origPostMessage;
      }
    });

    it('rejects encrypt: true, serializer: "toon", and unregistered serializers on bare attachStorageWorker() with worker-specific diagnostics', async () => {
      vi.stubGlobal('BroadcastChannel', undefined);
      stubInMemoryIndexedDB();

      const handler = attachStorageWorker({ scope });

      await handler.handleMessage({
        data: {
          type: 'write',
          requestId: 'r-no-crypto-w',
          key: 'k1',
          payload: { secret: true },
          options: { encrypt: true, passphrase: 'pw' },
        },
      } as MessageEvent<WorkerStorageRequest>);

      expect(posted[0]?.message).toEqual({
        type: 'error',
        requestId: 'r-no-crypto-w',
        error:
          '[IndexedDBTransport] Encryption requested (encrypt: true), but withWorkerCrypto() was not provided in attachStorageWorker(...).',
      });

      await handler.handleMessage({
        data: {
          type: 'read',
          requestId: 'r-no-crypto-r',
          key: 'k1',
          options: { encrypt: true, passphrase: 'pw' },
        },
      } as MessageEvent<WorkerStorageRequest>);

      expect(posted[1]?.message).toEqual({
        type: 'error',
        requestId: 'r-no-crypto-r',
        error:
          '[IndexedDBTransport] Encryption requested (encrypt: true), but withWorkerCrypto() was not provided in attachStorageWorker(...).',
      });

      await handler.handleMessage({
        data: {
          type: 'write',
          requestId: 'r-no-toon-w',
          key: 'k2',
          payload: { compact: true },
          options: { serializer: 'toon' },
        },
      } as MessageEvent<WorkerStorageRequest>);

      expect(posted[2]?.message).toEqual({
        type: 'error',
        requestId: 'r-no-toon-w',
        error:
          '[IndexedDBTransport] TOON serializer requested (serializer: "toon"), but withWorkerToon() was not provided in attachStorageWorker(...).',
      });

      await handler.handleMessage({
        data: {
          type: 'read',
          requestId: 'r-no-custom-r',
          key: 'k3',
          options: { serializer: 'superjson' },
        },
      } as MessageEvent<WorkerStorageRequest>);

      expect(posted[3]?.message).toEqual({
        type: 'error',
        requestId: 'r-no-custom-r',
        error:
          '[IndexedDBTransport] Serializer "superjson" is not registered. Provide withWorkerSerializer(...) in attachStorageWorker(...).',
      });

      handler.dispose();
    });

    it('supports withWorkerSerializer() and combining StorageWorkerHandlerOptions with StorageWorkerFeature arguments', async () => {
      vi.stubGlobal('BroadcastChannel', undefined);
      const store = stubInMemoryIndexedDB();

      const customSerializer = {
        name: 'custom-yaml',
        serialize: vi.fn(<T>(data: T) => `yaml:${JSON.stringify(data)}`),
        deserialize: vi.fn(<T>(text: string) => JSON.parse(text.replace(/^yaml:/, '')) as T),
      };

      const handler = attachStorageWorker(
        {
          scope,
          resolveOptions: (opts) => ({ ...opts, dbName: 'combined-db' }),
        },
        withWorkerCrypto(),
        withWorkerToon(),
        withWorkerSerializer(customSerializer),
      );

      await handler.handleMessage({
        data: {
          type: 'write',
          requestId: 'r-comb-custom-w',
          key: 'doc',
          payload: { title: 'Spec' },
          options: { serializer: 'custom-yaml' },
        },
      } as MessageEvent<WorkerStorageRequest>);

      expect(store.get('doc')).toBe('yaml:{"title":"Spec"}');

      await handler.handleMessage({
        data: {
          type: 'read',
          requestId: 'r-comb-custom-r',
          key: 'doc',
          options: { serializer: 'custom-yaml' },
        },
      } as MessageEvent<WorkerStorageRequest>);

      expect(posted[1]?.message).toEqual({
        type: 'response',
        requestId: 'r-comb-custom-r',
        payload: { title: 'Spec' },
      });

      await handler.handleMessage({
        data: {
          type: 'write',
          requestId: 'r-comb-enc-w',
          key: 'secret-doc',
          payload: { classified: 42 },
          options: { encrypt: true, passphrase: 'pw', serializer: 'toon' },
        },
      } as MessageEvent<WorkerStorageRequest>);

      await handler.handleMessage({
        data: {
          type: 'read',
          requestId: 'r-comb-enc-r',
          key: 'secret-doc',
          options: { encrypt: true, passphrase: 'pw', serializer: 'toon' },
        },
      } as MessageEvent<WorkerStorageRequest>);

      expect(posted[3]?.message).toEqual({
        type: 'response',
        requestId: 'r-comb-enc-r',
        payload: { classified: 42 },
      });

      handler.dispose();
    });
  });
});
