import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  provideStorage,
  withCacheApi,
  withIndexedDB,
  withWebStorage,
  withWorker,
} from '@angular-helpers/storage';
import { IndexedDBTransport, type StorageTransport } from '@angular-helpers/storage/worker';
import { DefaultStorageTransport } from './default.transport';
import { StorageTransportRouter } from './router.transport';
import { STORAGE_TRANSPORT, STORAGE_TRANSPORT_ENTRIES } from './storage.tokens';

describe('StorageTransportRouter cross-tab sync gating and demuxing', () => {
  let channelListeners: Set<(event: MessageEvent) => void>;
  let postMessage: ReturnType<typeof vi.fn>;
  let close: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();

    channelListeners = new Set();
    postMessage = vi.fn();
    close = vi.fn();

    class MockBroadcastChannel {
      postMessage = postMessage;
      close = close;
      addEventListener(_type: string, fn: (event: MessageEvent) => void) {
        channelListeners.add(fn);
      }
      removeEventListener(_type: string, fn: (event: MessageEvent) => void) {
        channelListeners.delete(fn);
      }
    }
    vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    TestBed.resetTestingModule();
  });

  it('uses 1 window listener, 0 channel listeners, 0 getItem calls, 1 JSON.parse, and K callbacks in local mode', async () => {
    const addWindowSpy = vi.spyOn(window, 'addEventListener');
    const removeWindowSpy = vi.spyOn(window, 'removeEventListener');
    const getItemSpy = vi.spyOn(Storage.prototype, 'getItem');
    const parseSpy = vi.spyOn(JSON, 'parse');

    TestBed.configureTestingModule({
      providers: [provideStorage(withWebStorage())],
    });

    const transport = TestBed.inject(STORAGE_TRANSPORT);

    // Local write/delete should not post on BroadcastChannel
    const largePayload = {
      items: Array.from({ length: 500 }, (_, i) => ({
        id: i,
        title: `Item number ${i} with descriptive metadata payload`,
        tags: ['alpha', 'beta', 'gamma'],
        active: i % 2 === 0,
      })),
    };
    const serialized = JSON.stringify(largePayload);

    await transport.write('hot-key', largePayload, { storageType: 'local' });
    await transport.delete('hot-key', { storageType: 'local' });
    expect(postMessage).not.toHaveBeenCalled();

    const unsubs: (() => void)[] = [];
    const callbacks: ReturnType<typeof vi.fn>[] = [];

    for (let i = 0; i < 100; i++) {
      const key = i < 10 ? 'hot-key' : `cold-key-${i}`;
      const cb = vi.fn();
      if (i < 10) callbacks.push(cb);
      const unsub = (
        transport as {
          onChange: (
            k: string,
            fn: (v: unknown) => void,
            opts?: { storageType: 'local' },
          ) => () => void;
        }
      ).onChange(key, cb, { storageType: 'local' });
      unsubs.push(unsub);
    }

    expect(addWindowSpy.mock.calls.filter(([type]) => type === 'storage')).toHaveLength(1);
    expect(channelListeners.size).toBe(0);

    getItemSpy.mockClear();
    parseSpy.mockClear();

    window.dispatchEvent(new StorageEvent('storage', { key: 'hot-key', newValue: serialized }));
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(getItemSpy).not.toHaveBeenCalled();
    expect(parseSpy).toHaveBeenCalledTimes(1);
    for (const cb of callbacks) {
      expect(cb).toHaveBeenCalledTimes(1);
      expect(cb).toHaveBeenCalledWith(largePayload);
    }

    unsubs.forEach((u) => u());
    expect(removeWindowSpy.mock.calls.filter(([type]) => type === 'storage')).toHaveLength(1);
    expect(channelListeners.size).toBe(0);
  });

  it('skips BroadcastChannel posts and listeners for session and memory backends', async () => {
    TestBed.configureTestingModule({
      providers: [provideStorage(withWebStorage())],
    });

    const transport = TestBed.inject(STORAGE_TRANSPORT) as StorageTransportRouter;

    await transport.write('session-k', { s: 1 }, { storageType: 'session' });
    await transport.delete('session-k', { storageType: 'session' });
    await transport.write('memory-k', { m: 2 }, { storageType: 'memory' });
    await transport.delete('memory-k', { storageType: 'memory' });

    expect(postMessage).not.toHaveBeenCalled();

    const unsubSession = transport.onChange('session-k', vi.fn(), { storageType: 'session' });
    const unsubMemory = transport.onChange('memory-k', vi.fn(), { storageType: 'memory' });

    expect(channelListeners.size).toBe(0);

    unsubSession();
    unsubMemory();
  });

  it('skips BroadcastChannel in withWorker() mode for indexeddb and triggers 0 redundant worker read RPCs', async () => {
    const mockWorker = {
      postMessage: vi.fn(),
      onmessage: null as ((event: MessageEvent) => void) | null,
      onerror: null as ((event: ErrorEvent) => void) | null,
      terminate: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [provideStorage(withWorker(() => mockWorker as unknown as Worker))],
    });

    const transport = TestBed.inject(STORAGE_TRANSPORT);

    const writePromise = transport.write('worker-key', { v: 1 }, { storageType: 'indexeddb' });
    const writeReqId = mockWorker.postMessage.mock.calls[0][0].requestId;
    mockWorker.onmessage?.({ data: { type: 'response', requestId: writeReqId } } as MessageEvent);
    await writePromise;

    const deletePromise = transport.delete('worker-key', { storageType: 'indexeddb' });
    const delReqId = mockWorker.postMessage.mock.calls[1][0].requestId;
    mockWorker.onmessage?.({ data: { type: 'response', requestId: delReqId } } as MessageEvent);
    await deletePromise;

    expect(postMessage).not.toHaveBeenCalled();

    const unsubs: (() => void)[] = [];
    const callbacks: ReturnType<typeof vi.fn>[] = [];
    for (let i = 0; i < 100; i++) {
      const key = i < 10 ? 'worker-key' : `worker-other-${i}`;
      const cb = vi.fn();
      if (i < 10) callbacks.push(cb);
      const unsub = transport.onChange?.(key, cb, { storageType: 'indexeddb' });
      if (unsub) unsubs.push(unsub);
    }

    expect(channelListeners.size).toBe(0);
    mockWorker.postMessage.mockClear();

    mockWorker.onmessage?.({
      data: { type: 'change', key: 'worker-key', payload: { v: 2 } },
    } as MessageEvent);
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(mockWorker.postMessage).not.toHaveBeenCalled();
    for (const cb of callbacks) {
      expect(cb).toHaveBeenCalledTimes(1);
      expect(cb).toHaveBeenCalledWith({ v: 2 });
    }

    unsubs.forEach((u) => u());
  });

  it('retains main-thread BroadcastChannel sync for cacheapi when withWorker() uses default indexeddb scope', async () => {
    const cacheStore = new Map<string, Response>();
    const mockCache = {
      match: vi.fn(async (url: string) => cacheStore.get(url)?.clone()),
      put: vi.fn(async (url: string, res: Response) => {
        cacheStore.set(url, res.clone());
      }),
      delete: vi.fn(async (url: string) => cacheStore.delete(url)),
    };
    vi.stubGlobal('caches', { open: vi.fn().mockResolvedValue(mockCache) });

    const mockWorker = {
      postMessage: vi.fn((msg: { requestId: string }) => {
        mockWorker.onmessage?.({
          data: { type: 'response', requestId: msg.requestId },
        } as MessageEvent);
      }),
      onmessage: null as ((event: MessageEvent) => void) | null,
      onerror: null as ((event: ErrorEvent) => void) | null,
      terminate: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        provideStorage(
          withCacheApi(),
          withWorker(() => mockWorker as unknown as Worker),
        ),
      ],
    });

    const transport = TestBed.inject(STORAGE_TRANSPORT) as StorageTransportRouter;

    // IndexedDB write routes to worker and does not post to main-thread BroadcastChannel
    await transport.write('idb-key', { v: 1 }, { storageType: 'indexeddb' });
    expect(mockWorker.postMessage).toHaveBeenCalledTimes(1);
    expect(postMessage).not.toHaveBeenCalled();

    // CacheAPI write runs on main thread and broadcasts on BroadcastChannel
    await transport.write('cache-key', { synced: true }, { storageType: 'cacheapi' });
    expect(mockWorker.postMessage).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenCalledWith({
      type: 'write',
      key: 'cache-key',
      storageType: 'cacheapi',
      cacheName: 'ah_cache',
    });

    const cacheCb = vi.fn();
    const unsub = transport.onChange('cache-key', cacheCb, { storageType: 'cacheapi' });
    expect(channelListeners.size).toBe(1);

    for (const listener of channelListeners) {
      listener({
        data: { type: 'write', key: 'cache-key', storageType: 'cacheapi' },
      } as MessageEvent);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(cacheCb).toHaveBeenCalledWith({ synced: true });

    await transport.delete('cache-key', { storageType: 'cacheapi' });
    expect(postMessage).toHaveBeenCalledWith({
      type: 'delete',
      key: 'cache-key',
      storageType: 'cacheapi',
      cacheName: 'ah_cache',
    });

    unsub();
    expect(channelListeners.size).toBe(0);
  });

  it('uses 1 shared BroadcastChannel listener and 1 coalesced read for main-thread cacheapi', async () => {
    const cacheStore = new Map<string, Response>();
    const mockCache = {
      match: vi.fn(async (url: string) => cacheStore.get(url)?.clone()),
      put: vi.fn(async (url: string, res: Response) => {
        cacheStore.set(url, res.clone());
      }),
      delete: vi.fn(async (url: string) => cacheStore.delete(url)),
    };
    vi.stubGlobal('caches', { open: vi.fn().mockResolvedValue(mockCache) });

    TestBed.configureTestingModule({
      providers: [provideStorage(withCacheApi())],
    });

    const transport = TestBed.inject(STORAGE_TRANSPORT) as StorageTransportRouter;
    await transport.write('cache-hot', { cached: true }, { storageType: 'cacheapi' });
    expect(postMessage).toHaveBeenCalledWith({
      type: 'write',
      key: 'cache-hot',
      storageType: 'cacheapi',
      cacheName: 'ah_cache',
    });

    const unsubs: (() => void)[] = [];
    const callbacks: ReturnType<typeof vi.fn>[] = [];

    for (let i = 0; i < 100; i++) {
      const key = i < 10 ? 'cache-hot' : `cache-cold-${i}`;
      const cb = vi.fn();
      if (i < 10) callbacks.push(cb);
      unsubs.push(transport.onChange(key, cb, { storageType: 'cacheapi' }));
    }

    expect(channelListeners.size).toBe(1);
    mockCache.match.mockClear();

    for (const listener of channelListeners) {
      listener({ data: { type: 'write', key: 'cache-hot' } } as MessageEvent);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(mockCache.match).toHaveBeenCalledTimes(1);
    for (const cb of callbacks) {
      expect(cb).toHaveBeenCalledTimes(1);
      expect(cb).toHaveBeenCalledWith({ cached: true });
    }

    // Delete broadcasts and notifies local subscribers immediately, then remote subscribers with 0 reads
    mockCache.match.mockClear();
    await transport.delete('cache-hot', { storageType: 'cacheapi' });
    expect(postMessage).toHaveBeenCalledWith({
      type: 'delete',
      key: 'cache-hot',
      storageType: 'cacheapi',
      cacheName: 'ah_cache',
    });
    for (const cb of callbacks) {
      expect(cb).toHaveBeenCalledTimes(2);
      expect(cb).toHaveBeenLastCalledWith(undefined);
    }

    for (const listener of channelListeners) {
      listener({ data: { type: 'delete', key: 'cache-hot' } } as MessageEvent);
    }
    expect(mockCache.match).not.toHaveBeenCalled();
    for (const cb of callbacks) {
      expect(cb).toHaveBeenCalledTimes(3);
      expect(cb).toHaveBeenLastCalledWith(undefined);
    }

    // Unsubscribed keys and malformed messages are ignored safely
    for (const listener of channelListeners) {
      listener({ data: null } as MessageEvent);
      listener({ data: { type: 'write', key: 'unknown-key' } } as MessageEvent);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(mockCache.match).not.toHaveBeenCalled();

    unsubs.forEach((u) => u());
    expect(channelListeners.size).toBe(0);
  });

  it('uses 1 shared BroadcastChannel listener and 1 coalesced read for main-thread indexeddb', async () => {
    const idbWriteSpy = vi
      .spyOn(IndexedDBTransport.prototype, 'write')
      .mockResolvedValue(undefined);
    const idbDeleteSpy = vi
      .spyOn(IndexedDBTransport.prototype, 'delete')
      .mockResolvedValue(undefined);
    const idbReadSpy = vi
      .spyOn(IndexedDBTransport.prototype, 'read')
      .mockResolvedValue({ idbSynced: true });

    TestBed.configureTestingModule({
      providers: [provideStorage(withIndexedDB())],
    });

    const transport = TestBed.inject(STORAGE_TRANSPORT) as StorageTransportRouter;
    await transport.write('idb-hot', { idbSynced: true }, { storageType: 'indexeddb' });
    expect(idbWriteSpy).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenCalledWith({
      type: 'write',
      key: 'idb-hot',
      storageType: 'indexeddb',
      dbName: 'ah_db',
      storeName: 'kv',
    });

    const unsubs: (() => void)[] = [];
    const callbacks: ReturnType<typeof vi.fn>[] = [];

    for (let i = 0; i < 100; i++) {
      const key = i < 10 ? 'idb-hot' : `idb-cold-${i}`;
      const cb = vi.fn();
      if (i < 10) callbacks.push(cb);
      unsubs.push(transport.onChange(key, cb, { storageType: 'indexeddb' }));
    }

    expect(channelListeners.size).toBe(1);

    for (const listener of channelListeners) {
      listener({ data: { type: 'write', key: 'idb-hot' } } as MessageEvent);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(idbReadSpy).toHaveBeenCalledTimes(1);
    for (const cb of callbacks) {
      expect(cb).toHaveBeenCalledTimes(1);
      expect(cb).toHaveBeenCalledWith({ idbSynced: true });
    }

    await transport.delete('idb-hot', { storageType: 'indexeddb' });
    expect(idbDeleteSpy).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenCalledWith({
      type: 'delete',
      key: 'idb-hot',
      storageType: 'indexeddb',
      dbName: 'ah_db',
      storeName: 'kv',
    });

    // Destroying injector detaches listener and closes BroadcastChannel
    TestBed.resetTestingModule();
    expect(channelListeners.size).toBe(0);
    expect(close).toHaveBeenCalledTimes(1);

    // Calling unsubs after destroy is safe
    unsubs.forEach((u) => u());
  });

  it('isolates BroadcastChannel updates by storageType when indexeddb and cacheapi share a key', async () => {
    const idbReadSpy = vi
      .spyOn(IndexedDBTransport.prototype, 'read')
      .mockResolvedValue({ source: 'idb' });
    const mockCache = {
      put: vi.fn(async () => undefined),
      match: vi.fn(async () => new Response(JSON.stringify({ source: 'cache' }))),
      delete: vi.fn(async () => true),
    };
    vi.stubGlobal('caches', { open: vi.fn().mockResolvedValue(mockCache) });

    TestBed.configureTestingModule({
      providers: [provideStorage(withIndexedDB(), withCacheApi())],
    });

    const transport = TestBed.inject(STORAGE_TRANSPORT) as StorageTransportRouter;
    const idbCb = vi.fn();
    const cacheCb = vi.fn();

    const unsubIdb = transport.onChange('shared-key', idbCb, { storageType: 'indexeddb' });
    const unsubCache = transport.onChange('shared-key', cacheCb, { storageType: 'cacheapi' });

    for (const listener of channelListeners) {
      listener({
        data: { type: 'write', key: 'shared-key', storageType: 'cacheapi' },
      } as MessageEvent);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(idbReadSpy).not.toHaveBeenCalled();
    expect(idbCb).not.toHaveBeenCalled();
    expect(mockCache.match).toHaveBeenCalledTimes(1);
    expect(cacheCb).toHaveBeenCalledWith({ source: 'cache' });

    for (const listener of channelListeners) {
      listener({
        data: { type: 'delete', key: 'shared-key', storageType: 'indexeddb' },
      } as MessageEvent);
    }
    expect(idbCb).toHaveBeenCalledWith(undefined);
    expect(cacheCb).toHaveBeenCalledTimes(1);

    unsubIdb();
    unsubCache();
  });

  it('notifies same-tab subscribers on write and delete for indexeddb and cacheapi with storageType isolation and payload cloning', async () => {
    vi.spyOn(IndexedDBTransport.prototype, 'write').mockResolvedValue(undefined);
    vi.spyOn(IndexedDBTransport.prototype, 'delete').mockResolvedValue(undefined);
    const cacheStore = new Map<string, Response>();
    const mockCache = {
      match: vi.fn(async (url: string) => cacheStore.get(url)?.clone()),
      put: vi.fn(async (url: string, res: Response) => {
        cacheStore.set(url, res.clone());
      }),
      delete: vi.fn(async (url: string) => cacheStore.delete(url)),
    };
    vi.stubGlobal('caches', { open: vi.fn().mockResolvedValue(mockCache) });

    TestBed.configureTestingModule({
      providers: [provideStorage(withIndexedDB(), withCacheApi())],
    });

    const transport = TestBed.inject(STORAGE_TRANSPORT) as StorageTransportRouter;
    const idbReceived1: Array<{ nested: { v: number } } | undefined> = [];
    const idbReceived2: Array<{ nested: { v: number } } | undefined> = [];
    const throwingIdb = vi.fn(() => {
      throw new Error('idb listener error');
    });
    const cacheCb = vi.fn();

    const unsubIdb1 = transport.onChange<{ nested: { v: number } }>(
      'same-tab-shared',
      (val) => {
        if (val) {
          val.nested.v = 999;
        }
        idbReceived1.push(val);
      },
      { storageType: 'indexeddb' },
    );
    const unsubIdbThrow = transport.onChange('same-tab-shared', throwingIdb, {
      storageType: 'indexeddb',
    });
    const unsubIdb2 = transport.onChange<{ nested: { v: number } }>(
      'same-tab-shared',
      (val) => idbReceived2.push(val),
      { storageType: 'indexeddb' },
    );
    const unsubCache = transport.onChange('same-tab-shared', cacheCb, {
      storageType: 'cacheapi',
    });

    const payload = { nested: { v: 1 } };
    await transport.write('same-tab-shared', payload, { storageType: 'indexeddb' });

    expect(throwingIdb).toHaveBeenCalledTimes(1);
    expect(idbReceived2).toEqual([{ nested: { v: 1 } }]);
    expect(payload.nested.v).toBe(1);
    expect(cacheCb).not.toHaveBeenCalled();

    await transport.write('same-tab-shared', { nested: { v: 2 } }, { storageType: 'cacheapi' });
    expect(cacheCb).toHaveBeenCalledTimes(1);
    expect(cacheCb).toHaveBeenCalledWith({ nested: { v: 2 } });
    expect(idbReceived2).toHaveLength(1);

    await transport.delete('same-tab-shared', { storageType: 'indexeddb' });
    expect(idbReceived2).toEqual([{ nested: { v: 1 } }, undefined]);
    expect(cacheCb).toHaveBeenCalledTimes(1);

    await transport.delete('same-tab-shared', { storageType: 'cacheapi' });
    expect(cacheCb).toHaveBeenCalledTimes(2);
    expect(cacheCb).toHaveBeenLastCalledWith(undefined);

    unsubIdb1();
    unsubIdbThrow();
    unsubIdb2();
    unsubCache();
  });

  it('isolates BroadcastChannel sync by dbName, storeName, and cacheName while matching defaults', async () => {
    const idbData = new Map<string, unknown>([
      ['ah_db:kv', { ns: 'default' }],
      ['tenant-a:kv', { ns: 'tenant-a' }],
      ['ah_db:prefs', { ns: 'prefs' }],
    ]);
    vi.spyOn(IndexedDBTransport.prototype, 'write').mockResolvedValue(undefined);
    vi.spyOn(IndexedDBTransport.prototype, 'delete').mockResolvedValue(undefined);
    const idbReadSpy = vi
      .spyOn(IndexedDBTransport.prototype, 'read')
      .mockImplementation(async (_key, opts) => {
        const db = opts?.dbName ?? 'ah_db';
        const store = opts?.storeName ?? 'kv';
        return idbData.get(`${db}:${store}`);
      });

    const cacheStores = new Map<string, Map<string, Response>>();
    vi.stubGlobal('caches', {
      open: vi.fn(async (cacheName: string) => {
        let store = cacheStores.get(cacheName);
        if (!store) {
          store = new Map();
          cacheStores.set(cacheName, store);
        }
        return {
          match: vi.fn(async (url: string) => store.get(url)?.clone()),
          put: vi.fn(async (url: string, res: Response) => {
            store.set(url, res.clone());
          }),
          delete: vi.fn(async (url: string) => store.delete(url)),
        };
      }),
    });

    TestBed.configureTestingModule({
      providers: [provideStorage(withIndexedDB(), withCacheApi())],
    });

    const transport = TestBed.inject(STORAGE_TRANSPORT) as StorageTransportRouter;

    await transport.write(
      'shared',
      { ns: 'tenant-a' },
      { storageType: 'indexeddb', dbName: 'tenant-a', storeName: 'kv' },
    );
    expect(postMessage).toHaveBeenLastCalledWith({
      type: 'write',
      key: 'shared',
      storageType: 'indexeddb',
      dbName: 'tenant-a',
      storeName: 'kv',
    });

    await transport.write(
      'shared',
      { ns: 'cache-v2' },
      { storageType: 'cacheapi', cacheName: 'v2-cache' },
    );
    expect(postMessage).toHaveBeenLastCalledWith({
      type: 'write',
      key: 'shared',
      storageType: 'cacheapi',
      cacheName: 'v2-cache',
    });

    const defaultIdbCb = vi.fn();
    const explicitDefaultIdbCb = vi.fn();
    const tenantACb = vi.fn();
    const prefsStoreCb = vi.fn();
    const defaultCacheCb = vi.fn();
    const v2CacheCb = vi.fn();

    const unsubs = [
      transport.onChange('shared', defaultIdbCb, { storageType: 'indexeddb' }),
      transport.onChange('shared', explicitDefaultIdbCb, {
        storageType: 'indexeddb',
        dbName: 'ah_db',
        storeName: 'kv',
      }),
      transport.onChange('shared', tenantACb, {
        storageType: 'indexeddb',
        dbName: 'tenant-a',
      }),
      transport.onChange('shared', prefsStoreCb, {
        storageType: 'indexeddb',
        storeName: 'prefs',
      }),
      transport.onChange('shared', defaultCacheCb, { storageType: 'cacheapi' }),
      transport.onChange('shared', v2CacheCb, {
        storageType: 'cacheapi',
        cacheName: 'v2-cache',
      }),
    ];

    idbReadSpy.mockClear();

    // Default IndexedDB write notifies both implicit and explicit default listeners with 1 read
    for (const listener of channelListeners) {
      listener({
        data: {
          type: 'write',
          key: 'shared',
          storageType: 'indexeddb',
          dbName: 'ah_db',
          storeName: 'kv',
        },
      } as MessageEvent);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(idbReadSpy).toHaveBeenCalledTimes(1);
    expect(defaultIdbCb).toHaveBeenCalledWith({ ns: 'default' });
    expect(explicitDefaultIdbCb).toHaveBeenCalledWith({ ns: 'default' });
    expect(tenantACb).not.toHaveBeenCalled();
    expect(prefsStoreCb).not.toHaveBeenCalled();
    expect(defaultCacheCb).not.toHaveBeenCalled();
    expect(v2CacheCb).not.toHaveBeenCalled();

    // Custom dbName delete only notifies tenantA listener
    for (const listener of channelListeners) {
      listener({
        data: {
          type: 'delete',
          key: 'shared',
          storageType: 'indexeddb',
          dbName: 'tenant-a',
          storeName: 'kv',
        },
      } as MessageEvent);
    }
    expect(tenantACb).toHaveBeenCalledWith(undefined);
    expect(defaultIdbCb).toHaveBeenCalledTimes(1);
    expect(prefsStoreCb).not.toHaveBeenCalled();

    // Custom cacheName write only notifies v2Cache listener
    for (const listener of channelListeners) {
      listener({
        data: {
          type: 'write',
          key: 'shared',
          storageType: 'cacheapi',
          cacheName: 'v2-cache',
        },
      } as MessageEvent);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(v2CacheCb).toHaveBeenCalledWith({ ns: 'cache-v2' });
    expect(defaultCacheCb).not.toHaveBeenCalled();

    unsubs.forEach((u) => u());
  });

  it('groups BroadcastChannel write reads by encrypt, serializer, and passphrase options', async () => {
    const idbReadSpy = vi
      .spyOn(IndexedDBTransport.prototype, 'read')
      .mockImplementation(async (_key, opts) => ({
        encrypted: Boolean(opts?.encrypt),
        serializer: opts?.serializer ?? 'json',
        passphrase: opts?.passphrase ?? null,
      }));

    TestBed.configureTestingModule({
      providers: [provideStorage(withIndexedDB())],
    });

    const transport = TestBed.inject(STORAGE_TRANSPORT) as StorageTransportRouter;
    // Stub assertCapabilities so we can test grouping across encrypt/serializer/passphrase without configuring crypto/toon
    vi.spyOn(
      transport as unknown as { assertCapabilities: () => void },
      'assertCapabilities',
    ).mockImplementation(() => {});

    const plainCb1 = vi.fn();
    const plainCb2 = vi.fn();
    const toonCb = vi.fn();
    const encPass1Cb = vi.fn();
    const encPass2Cb = vi.fn();

    const unsubs = [
      transport.onChange('mixed-key', plainCb1, { storageType: 'indexeddb' }),
      transport.onChange('mixed-key', plainCb2, { storageType: 'indexeddb' }),
      transport.onChange('mixed-key', toonCb, { storageType: 'indexeddb', serializer: 'toon' }),
      transport.onChange('mixed-key', encPass1Cb, {
        storageType: 'indexeddb',
        encrypt: true,
        passphrase: 'p1',
      }),
      transport.onChange('mixed-key', encPass2Cb, {
        storageType: 'indexeddb',
        encrypt: true,
        passphrase: 'p2',
      }),
    ];

    for (const listener of channelListeners) {
      listener({
        data: {
          type: 'write',
          key: 'mixed-key',
          storageType: 'indexeddb',
          dbName: 'ah_db',
          storeName: 'kv',
        },
      } as MessageEvent);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));

    // 4 distinct decode groups (plainCb1 & plainCb2 share 1 coalesced read)
    expect(idbReadSpy).toHaveBeenCalledTimes(4);
    expect(plainCb1).toHaveBeenCalledWith({
      encrypted: false,
      serializer: 'json',
      passphrase: null,
    });
    expect(plainCb2).toHaveBeenCalledWith({
      encrypted: false,
      serializer: 'json',
      passphrase: null,
    });
    expect(toonCb).toHaveBeenCalledWith({
      encrypted: false,
      serializer: 'toon',
      passphrase: null,
    });
    expect(encPass1Cb).toHaveBeenCalledWith({
      encrypted: true,
      serializer: 'json',
      passphrase: 'p1',
    });
    expect(encPass2Cb).toHaveBeenCalledWith({
      encrypted: true,
      serializer: 'json',
      passphrase: 'p2',
    });

    unsubs.forEach((u) => u());
  });

  it('suppresses same-origin same-tab broadcast echoes without cloning and strips origin from BroadcastChannel payloads', async () => {
    vi.spyOn(IndexedDBTransport.prototype, 'write').mockResolvedValue(undefined);
    vi.spyOn(IndexedDBTransport.prototype, 'delete').mockResolvedValue(undefined);

    TestBed.configureTestingModule({
      providers: [provideStorage(withIndexedDB())],
    });

    const transport = TestBed.inject(STORAGE_TRANSPORT) as StorageTransportRouter;
    const writerCb = vi.fn();
    const siblingCb = vi.fn();
    const untaggedCb = vi.fn();

    const unsubWriter = transport.onChange('router-origin', writerCb, {
      storageType: 'indexeddb',
      origin: 'store-a',
    });

    const cloneSpy = vi.spyOn(globalThis, 'structuredClone');
    await transport.write(
      'router-origin',
      { id: 1 },
      { storageType: 'indexeddb', origin: 'store-a' },
    );
    expect(writerCb).not.toHaveBeenCalled();
    expect(cloneSpy).not.toHaveBeenCalled();
    expect(postMessage).toHaveBeenLastCalledWith({
      type: 'write',
      key: 'router-origin',
      storageType: 'indexeddb',
      dbName: 'ah_db',
      storeName: 'kv',
    });
    expect(postMessage.mock.lastCall?.[0]).not.toHaveProperty('origin');
    cloneSpy.mockRestore();

    const unsubSibling = transport.onChange('router-origin', siblingCb, {
      storageType: 'indexeddb',
      origin: 'store-b',
    });
    const unsubUntagged = transport.onChange('router-origin', untaggedCb, {
      storageType: 'indexeddb',
    });

    await transport.write(
      'router-origin',
      { id: 2 },
      { storageType: 'indexeddb', origin: 'store-a' },
    );
    expect(writerCb).not.toHaveBeenCalled();
    expect(siblingCb).toHaveBeenCalledWith({ id: 2 });
    expect(untaggedCb).toHaveBeenCalledWith({ id: 2 });

    await transport.delete('router-origin', { storageType: 'indexeddb', origin: 'store-a' });
    expect(writerCb).not.toHaveBeenCalled();
    expect(siblingCb).toHaveBeenLastCalledWith(undefined);
    expect(untaggedCb).toHaveBeenLastCalledWith(undefined);
    expect(postMessage.mock.lastCall?.[0]).not.toHaveProperty('origin');

    unsubWriter();
    unsubSibling();
    unsubUntagged();
  });

  it('supports batch and key-listing operations with namespace-scoped BroadcastChannel clear sync', async () => {
    const idbWriteMany = vi
      .spyOn(IndexedDBTransport.prototype, 'writeMany')
      .mockResolvedValue(undefined);
    const idbDeleteMany = vi
      .spyOn(IndexedDBTransport.prototype, 'deleteMany')
      .mockResolvedValue(undefined);
    const idbClear = vi.spyOn(IndexedDBTransport.prototype, 'clear').mockResolvedValue(undefined);
    const idbReadMany = vi
      .spyOn(IndexedDBTransport.prototype, 'readMany')
      .mockResolvedValue([{ v: 1 }, { v: 2 }]);
    const idbKeys = vi.spyOn(IndexedDBTransport.prototype, 'keys').mockResolvedValue(['k1', 'k2']);
    const idbValues = vi
      .spyOn(IndexedDBTransport.prototype, 'values')
      .mockResolvedValue([{ v: 1 }, { v: 2 }]);
    const idbEntries = vi.spyOn(IndexedDBTransport.prototype, 'entries').mockResolvedValue([
      ['k1', { v: 1 }],
      ['k2', { v: 2 }],
    ]);

    TestBed.configureTestingModule({
      providers: [provideStorage(withIndexedDB())],
    });

    const transport = TestBed.inject(STORAGE_TRANSPORT) as StorageTransportRouter;
    const nsA = { storageType: 'indexeddb' as const, dbName: 'db-a', storeName: 's1' };
    const nsB = { storageType: 'indexeddb' as const, dbName: 'db-b', storeName: 's1' };

    const cbA1 = vi.fn();
    const cbA2 = vi.fn();
    const cbB1 = vi.fn();
    const unsubA1 = transport.onChange('k1', cbA1, nsA);
    const unsubA2 = transport.onChange('k2', cbA2, nsA);
    const unsubB1 = transport.onChange('k1', cbB1, nsB);

    await transport.writeMany(
      [
        ['k1', { v: 1 }],
        ['k2', { v: 2 }],
      ],
      nsA,
    );
    expect(idbWriteMany).toHaveBeenCalledTimes(1);
    expect(cbA1).toHaveBeenCalledWith({ v: 1 });
    expect(cbA2).toHaveBeenCalledWith({ v: 2 });
    expect(cbB1).not.toHaveBeenCalled();

    expect(await transport.readMany(['k1', 'k2'], nsA)).toEqual([{ v: 1 }, { v: 2 }]);
    expect(idbReadMany).toHaveBeenCalledTimes(1);
    expect(await transport.keys(nsA)).toEqual(['k1', 'k2']);
    expect(idbKeys).toHaveBeenCalledTimes(1);
    expect(await transport.values(nsA)).toEqual([{ v: 1 }, { v: 2 }]);
    expect(idbValues).toHaveBeenCalledTimes(1);
    expect(await transport.entries(nsA)).toEqual([
      ['k1', { v: 1 }],
      ['k2', { v: 2 }],
    ]);
    expect(idbEntries).toHaveBeenCalledTimes(1);

    await transport.deleteMany(['k1', 'k2'], nsA);
    expect(idbDeleteMany).toHaveBeenCalledTimes(1);
    expect(cbA1).toHaveBeenLastCalledWith(undefined);
    expect(cbA2).toHaveBeenLastCalledWith(undefined);
    expect(cbB1).not.toHaveBeenCalled();

    await transport.clear(nsA);
    expect(idbClear).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenLastCalledWith({
      type: 'clear',
      storageType: 'indexeddb',
      dbName: 'db-a',
      storeName: 's1',
    });
    expect(cbA1).toHaveBeenCalledTimes(3);
    expect(cbA2).toHaveBeenCalledTimes(3);
    expect(cbB1).not.toHaveBeenCalled();

    // Cross-tab clear for db-b must only notify db-b listeners
    for (const listener of channelListeners) {
      listener({
        data: { type: 'clear', storageType: 'indexeddb', dbName: 'db-b', storeName: 's1' },
      } as MessageEvent);
    }
    expect(cbB1).toHaveBeenCalledTimes(1);
    expect(cbB1).toHaveBeenCalledWith(undefined);
    expect(cbA1).toHaveBeenCalledTimes(3);

    unsubA1();
    unsubA2();
    unsubB1();
  });

  it('falls back to single-key calls for custom transports without batch methods and throws descriptive errors for unsupported enumeration/clear', async () => {
    const backing = new Map<string, unknown>();
    const customTransport: StorageTransport = {
      read: vi.fn(async <T>(key: string) => backing.get(key) as T | undefined),
      write: vi.fn(async <T>(key: string, data: T) => {
        backing.set(key, data);
      }),
      delete: vi.fn(async (key: string) => {
        backing.delete(key);
      }),
    };

    TestBed.configureTestingModule({
      providers: [
        {
          provide: STORAGE_TRANSPORT_ENTRIES,
          useValue: { types: ['local'], transport: customTransport },
          multi: true,
        },
        { provide: STORAGE_TRANSPORT, useClass: StorageTransportRouter },
      ],
    });

    const router = TestBed.inject(STORAGE_TRANSPORT) as StorageTransportRouter;

    await router.writeMany([
      ['a', 1],
      ['b', 2],
    ]);
    expect(customTransport.write).toHaveBeenCalledTimes(2);

    expect(await router.readMany<number>(['a', 'b', 'c'])).toEqual([1, 2, undefined]);
    expect(customTransport.read).toHaveBeenCalledTimes(3);

    await router.deleteMany(['a', 'b']);
    expect(customTransport.delete).toHaveBeenCalledTimes(2);

    await expect(router.clear()).rejects.toThrow(/does not support clear\(\)/);
    await expect(router.keys()).rejects.toThrow(/does not support keys\(\)/);
    await expect(router.values()).rejects.toThrow(/does not support values\(\)/);
    await expect(router.entries()).rejects.toThrow(/does not support entries\(\)/);
  });

  it('implements batch, clear, and enumeration methods on DefaultStorageTransport', async () => {
    localStorage.clear();
    sessionStorage.clear();

    TestBed.configureTestingModule({});
    const defaultTransport = TestBed.inject(DefaultStorageTransport);

    const localCb = vi.fn();
    const sessionCb = vi.fn();
    const unsubLocal = defaultTransport.onChange('k1', localCb, { storageType: 'local' });
    const unsubSession = defaultTransport.onChange('k1', sessionCb, { storageType: 'session' });

    await defaultTransport.writeMany([
      ['k1', { n: 1 }],
      ['k2', { n: 2 }],
    ]);
    expect(localCb).toHaveBeenCalledWith({ n: 1 });
    expect(sessionCb).not.toHaveBeenCalled();

    expect(await defaultTransport.readMany<{ n: number }>(['k1', 'k2', 'missing'])).toEqual([
      { n: 1 },
      { n: 2 },
      undefined,
    ]);
    expect(await defaultTransport.keys()).toEqual(expect.arrayContaining(['k1', 'k2']));
    expect(await defaultTransport.values<{ n: number }>()).toEqual(
      expect.arrayContaining([{ n: 1 }, { n: 2 }]),
    );
    expect(await defaultTransport.entries<{ n: number }>()).toEqual(
      expect.arrayContaining([
        ['k1', { n: 1 }],
        ['k2', { n: 2 }],
      ]),
    );

    await defaultTransport.deleteMany(['k2']);
    expect(await defaultTransport.keys()).toEqual(['k1']);

    await defaultTransport.clear();
    expect(await defaultTransport.keys()).toEqual([]);
    expect(localCb).toHaveBeenLastCalledWith(undefined);
    expect(sessionCb).not.toHaveBeenCalled();

    // Memory mode
    await defaultTransport.writeMany([['m1', 'hello']], { storageType: 'memory' });
    expect(await defaultTransport.readMany<string>(['m1'], { storageType: 'memory' })).toEqual([
      'hello',
    ]);
    expect(await defaultTransport.keys({ storageType: 'memory' })).toEqual(['m1']);
    await defaultTransport.clear({ storageType: 'memory' });
    expect(await defaultTransport.keys({ storageType: 'memory' })).toEqual([]);

    unsubLocal();
    unsubSession();
  });

  it('posts 1 deduplicated BroadcastChannel message for writeMany/deleteMany, skips empty batches, and never leaks values or origin', async () => {
    vi.spyOn(IndexedDBTransport.prototype, 'writeMany').mockResolvedValue(undefined);
    vi.spyOn(IndexedDBTransport.prototype, 'deleteMany').mockResolvedValue(undefined);

    TestBed.configureTestingModule({
      providers: [provideStorage(withIndexedDB())],
    });

    const transport = TestBed.inject(STORAGE_TRANSPORT) as StorageTransportRouter;
    const opts = {
      storageType: 'indexeddb' as const,
      dbName: 'batch-db',
      storeName: 'items',
      origin: 'writer-1',
    };

    // Empty batches must not post
    await transport.writeMany([], opts);
    await transport.deleteMany([], opts);
    expect(postMessage).not.toHaveBeenCalled();

    // writeMany posts 1 key-only deduplicated message
    await transport.writeMany(
      [
        ['k1', { secret: 'value-1' }],
        ['k2', { secret: 'value-2' }],
        ['k1', { secret: 'value-1-updated' }],
      ],
      opts,
    );
    expect(postMessage).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenLastCalledWith({
      type: 'writeMany',
      keys: ['k1', 'k2'],
      storageType: 'indexeddb',
      dbName: 'batch-db',
      storeName: 'items',
    });
    expect(postMessage.mock.lastCall?.[0]).not.toHaveProperty('origin');
    expect(postMessage.mock.lastCall?.[0]).not.toHaveProperty('payload');

    // deleteMany posts 1 deduplicated message
    await transport.deleteMany(['k2', 'k1', 'k2'], opts);
    expect(postMessage).toHaveBeenCalledTimes(2);
    expect(postMessage).toHaveBeenLastCalledWith({
      type: 'deleteMany',
      keys: ['k2', 'k1'],
      storageType: 'indexeddb',
      dbName: 'batch-db',
      storeName: 'items',
    });
    expect(postMessage.mock.lastCall?.[0]).not.toHaveProperty('origin');
  });

  it('batches incoming writeMany broadcasts into 1 readMany per distinct getBroadcastGroupKey group, handles deleteMany with 0 reads, and guards mid-read unsubscriptions', async () => {
    let resolveDelayedRead!: (values: unknown[]) => void;
    const idbReadManySpy = vi
      .spyOn(IndexedDBTransport.prototype, 'readMany')
      .mockImplementation(async (keys, opts) => {
        if (opts?.dbName === 'delayed-db') {
          return new Promise<unknown[]>((resolve) => {
            resolveDelayedRead = resolve;
          });
        }
        return keys.map((k) => ({
          key: k,
          nested: { count: 1 },
          dbName: opts?.dbName ?? 'ah_db',
          storeName: opts?.storeName ?? 'kv',
          encrypt: Boolean(opts?.encrypt),
          passphrase: opts?.passphrase ?? null,
          serializer: opts?.serializer ?? 'json',
        }));
      });
    const idbReadSpy = vi.spyOn(IndexedDBTransport.prototype, 'read');

    const cacheStore = new Map<string, Map<string, Response>>();
    vi.stubGlobal('caches', {
      open: vi.fn(async (cacheName: string) => {
        let store = cacheStore.get(cacheName);
        if (!store) {
          store = new Map();
          cacheStore.set(cacheName, store);
        }
        return {
          match: vi.fn(async (url: string) => store.get(url)?.clone()),
          put: vi.fn(async (url: string, res: Response) => {
            store.set(url, res.clone());
          }),
          delete: vi.fn(async (url: string) => store.delete(url)),
        };
      }),
    });

    TestBed.configureTestingModule({
      providers: [provideStorage(withIndexedDB(), withCacheApi())],
    });

    const transport = TestBed.inject(STORAGE_TRANSPORT) as StorageTransportRouter;
    vi.spyOn(
      transport as unknown as { assertCapabilities: () => void },
      'assertCapabilities',
    ).mockImplementation(() => {});

    // Subscribers in default IndexedDB namespace across 3 decode groups (plain, toon, encrypted)
    const plainK1Received: Array<{ key: string; nested: { count: number } } | undefined> = [];
    const plainK1Mutator = vi.fn((val: { key: string; nested: { count: number } } | undefined) => {
      if (val) val.nested.count = 999;
    });
    const throwingCb = vi.fn(() => {
      throw new Error('subscriber failure');
    });
    const plainK2Cb = vi.fn();
    const toonK1Cb = vi.fn();
    const encK1Cb = vi.fn();
    const otherDbCb = vi.fn();
    const cacheV1Cb = vi.fn();
    const cacheV2Cb = vi.fn();

    const unsubs = [
      transport.onChange<{ key: string; nested: { count: number } }>('k1', plainK1Mutator, {
        storageType: 'indexeddb',
      }),
      transport.onChange('k1', throwingCb, { storageType: 'indexeddb' }),
      transport.onChange<{ key: string; nested: { count: number } }>(
        'k1',
        (val) => plainK1Received.push(val),
        { storageType: 'indexeddb' },
      ),
      transport.onChange('k2', plainK2Cb, { storageType: 'indexeddb' }),
      transport.onChange('k1', toonK1Cb, { storageType: 'indexeddb', serializer: 'toon' }),
      transport.onChange('k1', encK1Cb, {
        storageType: 'indexeddb',
        encrypt: true,
        passphrase: 'secret-1',
      }),
      transport.onChange('k1', otherDbCb, { storageType: 'indexeddb', dbName: 'other-db' }),
      transport.onChange('k1', cacheV1Cb, { storageType: 'cacheapi', cacheName: 'v1' }),
      transport.onChange('k1', cacheV2Cb, { storageType: 'cacheapi', cacheName: 'v2' }),
    ];

    // Incoming writeMany includes subscribed keys (k1, k2), duplicate k1, and unsubscribed k3
    for (const listener of channelListeners) {
      listener({
        data: {
          type: 'writeMany',
          keys: ['k1', 'k2', 'k3', 'k1'],
          storageType: 'indexeddb',
          dbName: 'ah_db',
          storeName: 'kv',
        },
      } as MessageEvent);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));

    // 3 distinct decode groups (plain [k1, k2], toon [k1], enc [k1]), 0 single-key reads
    expect(idbReadManySpy).toHaveBeenCalledTimes(3);
    expect(idbReadManySpy).toHaveBeenCalledWith(['k1', 'k2'], expect.any(Object));
    expect(idbReadSpy).not.toHaveBeenCalled();

    // Subscriber isolation & error catching
    expect(plainK1Mutator).toHaveBeenCalledTimes(1);
    expect(throwingCb).toHaveBeenCalledTimes(1);
    expect(plainK1Received).toHaveLength(1);
    expect(plainK1Received[0]?.nested.count).toBe(1);
    expect(plainK2Cb).toHaveBeenCalledWith(expect.objectContaining({ key: 'k2' }));
    expect(toonK1Cb).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'k1', serializer: 'toon' }),
    );
    expect(encK1Cb).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'k1', encrypt: true, passphrase: 'secret-1' }),
    );
    expect(otherDbCb).not.toHaveBeenCalled();
    expect(cacheV1Cb).not.toHaveBeenCalled();

    // CacheAPI writeMany with namespace isolation
    await transport.writeMany([['k1', { from: 'cache-v1' }]], {
      storageType: 'cacheapi',
      cacheName: 'v1',
    });
    expect(postMessage).toHaveBeenLastCalledWith({
      type: 'writeMany',
      keys: ['k1'],
      storageType: 'cacheapi',
      cacheName: 'v1',
    });
    cacheV1Cb.mockClear();
    for (const listener of channelListeners) {
      listener({
        data: {
          type: 'writeMany',
          keys: ['k1'],
          storageType: 'cacheapi',
          cacheName: 'v1',
        },
      } as MessageEvent);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(cacheV1Cb).toHaveBeenCalledWith({ from: 'cache-v1' });
    expect(cacheV2Cb).not.toHaveBeenCalled();

    // deleteMany notifies matching subscribers with undefined and performs 0 storage reads
    idbReadManySpy.mockClear();
    idbReadSpy.mockClear();
    for (const listener of channelListeners) {
      listener({
        data: {
          type: 'deleteMany',
          keys: ['k1', 'k2', 'unsubscribed', 'k1'],
          storageType: 'indexeddb',
          dbName: 'ah_db',
          storeName: 'kv',
        },
      } as MessageEvent);
    }
    expect(idbReadManySpy).not.toHaveBeenCalled();
    expect(idbReadSpy).not.toHaveBeenCalled();
    expect(plainK1Received[plainK1Received.length - 1]).toBeUndefined();
    expect(plainK2Cb).toHaveBeenLastCalledWith(undefined);
    expect(otherDbCb).not.toHaveBeenCalled();

    // Mid-read unsubscription guard
    const unsubbedDuringReadCb = vi.fn();
    const stillActiveCb = vi.fn();
    const unsubDelayed1 = transport.onChange('d1', unsubbedDuringReadCb, {
      storageType: 'indexeddb',
      dbName: 'delayed-db',
    });
    const unsubDelayed2 = transport.onChange('d2', stillActiveCb, {
      storageType: 'indexeddb',
      dbName: 'delayed-db',
    });
    for (const listener of channelListeners) {
      listener({
        data: {
          type: 'writeMany',
          keys: ['d1', 'd2'],
          storageType: 'indexeddb',
          dbName: 'delayed-db',
          storeName: 'kv',
        },
      } as MessageEvent);
    }
    unsubDelayed1();
    resolveDelayedRead([{ id: 1 }, { id: 2 }]);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(unsubbedDuringReadCb).not.toHaveBeenCalled();
    expect(stillActiveCb).toHaveBeenCalledWith({ id: 2 });

    unsubDelayed2();
    unsubs.forEach((u) => u());
  });

  it('executes fallback readMany, writeMany, and deleteMany concurrently across distinct keys while serializing duplicate-key writes', async () => {
    const store = new Map<string, unknown>();
    let readInFlight = 0;
    let maxReadInFlight = 0;
    let writeInFlight = 0;
    let maxWriteInFlight = 0;
    let deleteInFlight = 0;
    let maxDeleteInFlight = 0;
    const dupWriteOrder: unknown[] = [];

    const customTransport: StorageTransport = {
      read: vi.fn(async <T>(key: string) => {
        readInFlight++;
        maxReadInFlight = Math.max(maxReadInFlight, readInFlight);
        const delayMs = key === 'a' ? 20 : 5;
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

    TestBed.configureTestingModule({
      providers: [
        {
          provide: STORAGE_TRANSPORT_ENTRIES,
          useValue: { types: ['local'], transport: customTransport },
          multi: true,
        },
        { provide: STORAGE_TRANSPORT, useClass: StorageTransportRouter },
      ],
    });

    const router = TestBed.inject(STORAGE_TRANSPORT) as StorageTransportRouter;

    await router.writeMany(
      [
        ['dup', 'first'],
        ['a', 1],
        ['b', 2],
        ['dup', 'second'],
      ],
      { storageType: 'local' },
    );
    expect(maxWriteInFlight).toBe(3);
    expect(dupWriteOrder).toEqual(['first', 'second']);
    expect(store.get('dup')).toBe('second');

    const values = await router.readMany(['a', 'b', 'dup', 'missing'], { storageType: 'local' });
    expect(values).toEqual([1, 2, 'second', undefined]);
    expect(maxReadInFlight).toBe(4);

    await router.deleteMany(['a', 'b', 'dup'], { storageType: 'local' });
    expect(maxDeleteInFlight).toBe(3);
    expect(store.size).toBe(0);
  });

  it('delegates update() to active transport, notifies local broadcast listeners, and posts a BroadcastChannel write message', async () => {
    let persisted: number | undefined;
    const idbUpdateSpy = vi
      .spyOn(IndexedDBTransport.prototype, 'update')
      .mockImplementation(async (_key, updater) => {
        persisted = updater(persisted as never) as unknown as number;
        return persisted as never;
      });

    TestBed.configureTestingModule({
      providers: [provideStorage(withIndexedDB())],
    });

    const router = TestBed.inject(STORAGE_TRANSPORT) as StorageTransportRouter;
    const opts = {
      storageType: 'indexeddb' as const,
      dbName: 'router-db',
      storeName: 'counters',
    };
    const siblingCb = vi.fn();
    const writerCb = vi.fn();
    const unsubSibling = router.onChange<number>('hits', siblingCb, { ...opts, origin: 'tab-b' });
    const unsubWriter = router.onChange<number>('hits', writerCb, { ...opts, origin: 'tab-a' });

    const next = await router.update<number>('hits', (n = 0) => n + 1, {
      ...opts,
      origin: 'tab-a',
    });

    expect(next).toBe(1);
    expect(idbUpdateSpy).toHaveBeenCalledTimes(1);
    expect(writerCb).not.toHaveBeenCalled();
    expect(siblingCb).toHaveBeenCalledTimes(1);
    expect(siblingCb).toHaveBeenCalledWith(1);
    expect(postMessage).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenLastCalledWith({
      type: 'write',
      key: 'hits',
      storageType: 'indexeddb',
      dbName: 'router-db',
      storeName: 'counters',
    });
    expect(postMessage.mock.lastCall?.[0]).not.toHaveProperty('origin');

    // Throwing updater does not notify listeners or post BroadcastChannel messages
    await expect(
      router.update<number>(
        'hits',
        () => {
          throw new Error('router updater failed');
        },
        { ...opts, origin: 'tab-a' },
      ),
    ).rejects.toThrow('router updater failed');
    expect(siblingCb).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenCalledTimes(1);

    unsubSibling();
    unsubWriter();
  });

  it('falls back to per-key serialized read/write for update() on custom transports without update()', async () => {
    const store = new Map<string, unknown>();
    const minimalTransport: StorageTransport = {
      read: vi.fn(async <T>(key: string) => {
        await new Promise((resolve) => setTimeout(resolve, 2));
        return store.get(key) as T | undefined;
      }),
      write: vi.fn(async <T>(key: string, data: T) => {
        await new Promise((resolve) => setTimeout(resolve, 2));
        store.set(key, data);
      }),
      delete: vi.fn(async (key: string) => {
        store.delete(key);
      }),
    };

    TestBed.configureTestingModule({
      providers: [
        {
          provide: STORAGE_TRANSPORT_ENTRIES,
          multi: true,
          useValue: { types: ['local'], transport: minimalTransport },
        },
        { provide: STORAGE_TRANSPORT, useClass: StorageTransportRouter },
      ],
    });

    const router = TestBed.inject(STORAGE_TRANSPORT) as StorageTransportRouter;
    const results = await Promise.all(
      Array.from({ length: 6 }, () =>
        router.update<number>('custom-hits', (n = 0) => n + 1, { storageType: 'local' }),
      ),
    );

    expect(results).toEqual([1, 2, 3, 4, 5, 6]);
    expect(store.get('custom-hits')).toBe(6);
  });
});
