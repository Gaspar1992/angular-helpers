import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  provideStorage,
  withCacheApi,
  withIndexedDB,
  withWebStorage,
} from '@angular-helpers/storage';
import {
  createStorageWorkerHandler,
  IndexedDBTransport,
  type StorageWorkerScope,
  type WorkerStorageRequest,
} from '@angular-helpers/storage/worker';
import { CacheApiTransport } from './cache-api.transport';
import { DefaultStorageTransport } from './default.transport';
import { InMemoryStorageTransport } from './in-memory.transport';
import { LocalStorageTransport } from './local.transport';
import { StorageTransportRouter } from './router.transport';
import { STORAGE_TRANSPORT } from './storage.tokens';
import { WebStorageTransport } from './web-storage.transport';
import { WorkerStorageTransport } from './worker.transport';

interface MockRange {
  lower: string;
  upper: string;
  lowerOpen: boolean;
  upperOpen: boolean;
  includes(key: string): boolean;
}

function createMockIDBKeyRange() {
  const bound = vi.fn(
    (lower: string, upper: string, lowerOpen = false, upperOpen = false): MockRange => ({
      lower,
      upper,
      lowerOpen,
      upperOpen,
      includes(key: string) {
        const aboveLower = lowerOpen ? key > lower : key >= lower;
        const belowUpper = upperOpen ? key < upper : key <= upper;
        return aboveLower && belowUpper;
      },
    }),
  );
  return { bound };
}

function isMockRange(query: unknown): query is MockRange {
  return (
    typeof query === 'object' &&
    query !== null &&
    'includes' in query &&
    typeof (query as MockRange).includes === 'function'
  );
}

function createMockIndexedDB(options?: { disableGetAll?: boolean; disableGetAllKeys?: boolean }) {
  const storeMap = new Map<string, string>();
  const deleteCalls: unknown[] = [];
  const clearCalls: number[] = [];
  const getAllKeysCalls: unknown[] = [];
  const getAllCalls: unknown[] = [];

  const filterKeys = (query?: unknown): string[] => {
    const all = Array.from(storeMap.keys());
    if (isMockRange(query)) {
      return all.filter((k) => query.includes(k));
    }
    return all;
  };

  const filterEntries = (query?: unknown): Array<[string, string]> => {
    const all = Array.from(storeMap.entries());
    if (isMockRange(query)) {
      return all.filter(([k]) => query.includes(k));
    }
    return all;
  };

  const dbHandle: any = {
    name: 'ah_db',
    version: 1,
    objectStoreNames: { contains: vi.fn(() => true) },
    createObjectStore: vi.fn(),
    transaction: vi.fn((_storeName: string, _mode: IDBTransactionMode) => {
      let pending = 0;
      const tx: any = {
        error: null,
        oncomplete: null,
        onerror: null,
        onabort: null,
        objectStore: vi.fn(),
      };
      const done = () => {
        if (pending === 0) {
          tx.oncomplete?.();
        }
      };

      const store: any = {
        get: vi.fn((key: string) => {
          pending++;
          const req: any = { result: undefined, error: null, onsuccess: null, onerror: null };
          setTimeout(() => {
            req.result = storeMap.get(key);
            req.onsuccess?.();
            pending--;
            done();
          }, 0);
          return req;
        }),
        put: vi.fn((val: string, key: string) => {
          pending++;
          const req: any = { error: null, onsuccess: null, onerror: null };
          setTimeout(() => {
            storeMap.set(key, val);
            req.onsuccess?.();
            pending--;
            done();
          }, 0);
          return req;
        }),
        delete: vi.fn((query: string | MockRange) => {
          deleteCalls.push(query);
          pending++;
          const req: any = { error: null, onsuccess: null, onerror: null };
          setTimeout(() => {
            if (isMockRange(query)) {
              for (const k of Array.from(storeMap.keys())) {
                if (query.includes(k)) {
                  storeMap.delete(k);
                }
              }
            } else {
              storeMap.delete(query);
            }
            req.onsuccess?.();
            pending--;
            done();
          }, 0);
          return req;
        }),
        clear: vi.fn(() => {
          clearCalls.push(1);
          pending++;
          const req: any = { error: null, onsuccess: null, onerror: null };
          setTimeout(() => {
            storeMap.clear();
            req.onsuccess?.();
            pending--;
            done();
          }, 0);
          return req;
        }),
        openCursor: vi.fn((query?: unknown) => {
          const items = filterEntries(query);
          let idx = 0;
          pending++;
          const req: any = { result: null, error: null, onsuccess: null, onerror: null };
          const step = () => {
            setTimeout(() => {
              if (idx >= items.length) {
                req.result = null;
                req.onsuccess?.();
                pending--;
                done();
                return;
              }
              const [key, value] = items[idx++];
              req.result = { key, value, continue: step };
              req.onsuccess?.();
            }, 0);
          };
          step();
          return req;
        }),
        openKeyCursor: vi.fn((query?: unknown) => {
          const items = filterKeys(query);
          let idx = 0;
          pending++;
          const req: any = { result: null, error: null, onsuccess: null, onerror: null };
          const step = () => {
            setTimeout(() => {
              if (idx >= items.length) {
                req.result = null;
                req.onsuccess?.();
                pending--;
                done();
                return;
              }
              const key = items[idx++];
              req.result = { key, continue: step };
              req.onsuccess?.();
            }, 0);
          };
          step();
          return req;
        }),
      };

      if (!options?.disableGetAllKeys) {
        store.getAllKeys = vi.fn((query?: unknown) => {
          getAllKeysCalls.push(query);
          pending++;
          const req: any = { result: null, error: null, onsuccess: null, onerror: null };
          setTimeout(() => {
            req.result = filterKeys(query);
            req.onsuccess?.();
            pending--;
            done();
          }, 0);
          return req;
        });
      }

      if (!options?.disableGetAll) {
        store.getAll = vi.fn((query?: unknown) => {
          getAllCalls.push(query);
          pending++;
          const req: any = { result: null, error: null, onsuccess: null, onerror: null };
          setTimeout(() => {
            req.result = filterEntries(query).map(([, v]) => v);
            req.onsuccess?.();
            pending--;
            done();
          }, 0);
          return req;
        });
      }

      tx.objectStore.mockReturnValue(store);
      return tx;
    }),
    close: vi.fn(),
    onversionchange: null,
    onclose: null,
    onerror: null,
  };

  vi.stubGlobal('indexedDB', {
    open: vi.fn(() => {
      const req: any = { result: dbHandle, onsuccess: null, onerror: null, onupgradeneeded: null };
      setTimeout(() => req.onsuccess?.(), 0);
      return req;
    }),
  });

  return { storeMap, deleteCalls, clearCalls, getAllKeysCalls, getAllCalls };
}

function createMockCaches() {
  const cachesByName = new Map<string, Map<string, Response>>();
  const deleteCacheSpy = vi.fn(async (name: string) => cachesByName.delete(name));

  const mockCaches = {
    open: vi.fn(async (name: string) => {
      let entries = cachesByName.get(name);
      if (!entries) {
        entries = new Map();
        cachesByName.set(name, entries);
      }
      return {
        match: vi.fn(async (url: string) => entries!.get(url)?.clone()),
        put: vi.fn(async (url: string, response: Response) => {
          entries!.set(url, response.clone());
        }),
        delete: vi.fn(async (url: string) => entries!.delete(url)),
        keys: vi.fn(async () => Array.from(entries!.keys()).map((url) => ({ url }) as Request)),
      };
    }),
    delete: deleteCacheSpy,
  };

  vi.stubGlobal('caches', mockCaches);
  return { cachesByName, deleteCacheSpy };
}

describe('Scoped transport prefixing', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    TestBed.resetTestingModule();
  });

  describe('DefaultStorageTransport', () => {
    it('scopes clear, keys, values, entries, and clear listeners for localStorage, sessionStorage, and memory', async () => {
      TestBed.configureTestingModule({});
      const transport = TestBed.inject(DefaultStorageTransport);

      for (const storageType of ['local', 'session', 'memory'] as const) {
        await transport.write('drafts:doc1', { title: 'One' }, { storageType });
        await transport.write('drafts:doc2', { title: 'Two' }, { storageType });
        await transport.write('drafts2:doc3', { title: 'Sibling' }, { storageType });
        await transport.write('auth:token', 'secret', { storageType });
        await transport.write('unprefixed', 42, { storageType });

        expect(await transport.keys({ storageType, prefix: 'drafts' })).toEqual(['doc1', 'doc2']);
        expect(await transport.values({ storageType, prefix: 'drafts' })).toEqual([
          { title: 'One' },
          { title: 'Two' },
        ]);
        expect(await transport.entries({ storageType, prefix: 'drafts' })).toEqual([
          ['doc1', { title: 'One' }],
          ['doc2', { title: 'Two' }],
        ]);

        const draftsCb = vi.fn();
        const drafts2Cb = vi.fn();
        const authCb = vi.fn();
        const unsub1 = transport.onChange('drafts:doc1', draftsCb, { storageType });
        const unsub2 = transport.onChange('drafts2:doc3', drafts2Cb, { storageType });
        const unsub3 = transport.onChange('auth:token', authCb, { storageType });

        await transport.clear({ storageType, prefix: 'drafts' });
        await new Promise((r) => setTimeout(r, 0));

        expect(await transport.keys({ storageType, prefix: 'drafts' })).toEqual([]);
        expect(await transport.read('drafts:doc1', { storageType })).toBeUndefined();
        expect(await transport.read('drafts2:doc3', { storageType })).toEqual({ title: 'Sibling' });
        expect(await transport.read('auth:token', { storageType })).toBe('secret');
        expect(await transport.read('unprefixed', { storageType })).toBe(42);

        expect(draftsCb).toHaveBeenCalledTimes(1);
        expect(draftsCb).toHaveBeenCalledWith(undefined);
        expect(drafts2Cb).not.toHaveBeenCalled();
        expect(authCb).not.toHaveBeenCalled();

        unsub1();
        unsub2();
        unsub3();
      }
    });
  });

  describe('WebStorageTransport', () => {
    it('scopes clear, keys, values, entries, and clear listeners without wiping other prefixes', async () => {
      const transport = new WebStorageTransport();

      await transport.write('cart:a', { qty: 1 }, { storageType: 'local' });
      await transport.write('cart:b', { qty: 2 }, { storageType: 'local' });
      await transport.write('cart2:c', { qty: 3 }, { storageType: 'local' });
      await transport.write('auth:user', 'alice', { storageType: 'local' });

      expect(await transport.keys({ storageType: 'local', prefix: 'cart' })).toEqual(['a', 'b']);
      expect(await transport.values({ storageType: 'local', prefix: 'cart' })).toEqual([
        { qty: 1 },
        { qty: 2 },
      ]);
      expect(await transport.entries({ storageType: 'local', prefix: 'cart' })).toEqual([
        ['a', { qty: 1 }],
        ['b', { qty: 2 }],
      ]);

      const cartCb = vi.fn();
      const authCb = vi.fn();
      const unsub1 = transport.onChange('cart:a', cartCb, { storageType: 'local' });
      const unsub2 = transport.onChange('auth:user', authCb, { storageType: 'local' });

      await transport.clear({ storageType: 'local', prefix: 'cart' });

      expect(localStorage.getItem('cart:a')).toBeNull();
      expect(localStorage.getItem('cart:b')).toBeNull();
      expect(localStorage.getItem('cart2:c')).not.toBeNull();
      expect(localStorage.getItem('auth:user')).not.toBeNull();
      expect(cartCb).toHaveBeenCalledTimes(1);
      expect(cartCb).toHaveBeenCalledWith(undefined);
      expect(authCb).not.toHaveBeenCalled();

      unsub1();
      unsub2();
    });
  });

  describe('InMemoryStorageTransport', () => {
    it('scopes clear, keys, values, entries, and listener notifications to prefix', async () => {
      const transport = new InMemoryStorageTransport();

      await transport.write('cache:k1', 10);
      await transport.write('cache:k2', 20);
      await transport.write('cache2:k3', 30);
      await transport.write('other:k4', 40);

      expect(await transport.keys({ prefix: 'cache' })).toEqual(['k1', 'k2']);
      expect(await transport.values({ prefix: 'cache' })).toEqual([10, 20]);
      expect(await transport.entries({ prefix: 'cache' })).toEqual([
        ['k1', 10],
        ['k2', 20],
      ]);

      const cacheCb = vi.fn();
      const otherCb = vi.fn();
      const unsub1 = transport.onChange('cache:k1', cacheCb);
      const unsub2 = transport.onChange('other:k4', otherCb);

      await transport.clear({ prefix: 'cache' });
      await new Promise((r) => setTimeout(r, 0));

      expect(await transport.keys({ prefix: 'cache' })).toEqual([]);
      expect(await transport.keys()).toEqual(['cache2:k3', 'other:k4']);
      expect(cacheCb).toHaveBeenCalledTimes(1);
      expect(cacheCb).toHaveBeenCalledWith(undefined);
      expect(otherCb).not.toHaveBeenCalled();

      unsub1();
      unsub2();
    });
  });

  describe('CacheApiTransport', () => {
    it('scopes clear, keys, values, and entries without deleting the entire cache', async () => {
      const { deleteCacheSpy } = createMockCaches();
      const transport = new CacheApiTransport();

      await transport.write('api:users', [{ id: 1 }]);
      await transport.write('api:posts', [{ id: 2 }]);
      await transport.write('api2:comments', [{ id: 3 }]);
      await transport.write('auth:session', { ok: true });

      expect(await transport.keys({ prefix: 'api' })).toEqual(['users', 'posts']);
      expect(await transport.values({ prefix: 'api' })).toEqual([[{ id: 1 }], [{ id: 2 }]]);
      expect(await transport.entries({ prefix: 'api' })).toEqual([
        ['users', [{ id: 1 }]],
        ['posts', [{ id: 2 }]],
      ]);

      await transport.clear({ prefix: 'api' });

      expect(deleteCacheSpy).not.toHaveBeenCalled();
      expect(await transport.keys({ prefix: 'api' })).toEqual([]);
      expect(await transport.read('api:users')).toBeUndefined();
      expect(await transport.read('api2:comments')).toEqual([{ id: 3 }]);
      expect(await transport.read('auth:session')).toEqual({ ok: true });
    });
  });

  describe('IndexedDBTransport', () => {
    it('uses IDBKeyRange.bound(prefix:, prefix;, false, true) for scoped clear, keys, values, and entries', async () => {
      const mockRangeApi = createMockIDBKeyRange();
      vi.stubGlobal('IDBKeyRange', mockRangeApi);
      const { storeMap, deleteCalls, clearCalls, getAllKeysCalls, getAllCalls } =
        createMockIndexedDB();

      const transport = new IndexedDBTransport();
      await transport.writeMany([
        ['drafts:a', { v: 1 }],
        ['drafts:b', { v: 2 }],
        ['drafts2:c', { v: 3 }],
        ['auth:token', { v: 4 }],
      ]);

      expect(await transport.keys({ prefix: 'drafts' })).toEqual(['a', 'b']);
      expect(await transport.values({ prefix: 'drafts' })).toEqual([{ v: 1 }, { v: 2 }]);
      expect(await transport.entries({ prefix: 'drafts' })).toEqual([
        ['a', { v: 1 }],
        ['b', { v: 2 }],
      ]);

      expect(mockRangeApi.bound).toHaveBeenCalledWith('drafts:', 'drafts;', false, true);
      expect(getAllKeysCalls.some((q) => isMockRange(q))).toBe(true);
      expect(getAllCalls.some((q) => isMockRange(q))).toBe(true);

      await transport.clear({ prefix: 'drafts' });

      expect(clearCalls).toHaveLength(0);
      expect(deleteCalls.some((q) => isMockRange(q))).toBe(true);
      expect(Array.from(storeMap.keys())).toEqual(['drafts2:c', 'auth:token']);
    });

    it('falls back to cursor filtering when IDBKeyRange and getAll/getAllKeys are unavailable', async () => {
      vi.stubGlobal('IDBKeyRange', undefined);
      const { storeMap, clearCalls } = createMockIndexedDB({
        disableGetAll: true,
        disableGetAllKeys: true,
      });

      const transport = new IndexedDBTransport();
      await transport.writeMany([
        ['ns:1', 'one'],
        ['ns:2', 'two'],
        ['other:3', 'three'],
      ]);

      expect(await transport.keys({ prefix: 'ns' })).toEqual(['1', '2']);
      expect(await transport.values({ prefix: 'ns' })).toEqual(['one', 'two']);
      expect(await transport.entries({ prefix: 'ns' })).toEqual([
        ['1', 'one'],
        ['2', 'two'],
      ]);

      await transport.clear({ prefix: 'ns' });

      expect(clearCalls).toHaveLength(0);
      expect(Array.from(storeMap.keys())).toEqual(['other:3']);
    });
  });

  describe('WorkerStorageTransport & createStorageWorkerHandler', () => {
    it('propagates prefix in worker RPC calls and isolates clear listener notifications', async () => {
      const sentMessages: WorkerStorageRequest[] = [];
      const mockWorker: any = {
        postMessage: vi.fn((msg: WorkerStorageRequest) => {
          sentMessages.push(msg);
        }),
        onmessage: null,
        onerror: null,
        terminate: vi.fn(),
      };

      const transport = WorkerStorageTransport.create(() => mockWorker as Worker);
      const draftsCb = vi.fn();
      const authCb = vi.fn();
      const unsub1 = transport.onChange('drafts:doc', draftsCb, { storageType: 'indexeddb' });
      const unsub2 = transport.onChange('auth:token', authCb, { storageType: 'indexeddb' });

      const clearPromise = transport.clear({ storageType: 'indexeddb', prefix: 'drafts' });
      const clearMsg = sentMessages[sentMessages.length - 1];
      expect(clearMsg.type).toBe('clear');
      expect(clearMsg.options?.prefix).toBe('drafts');

      mockWorker.onmessage({ data: { type: 'response', requestId: clearMsg.requestId } });
      await clearPromise;

      expect(draftsCb).toHaveBeenCalledTimes(1);
      expect(draftsCb).toHaveBeenCalledWith(undefined);
      expect(authCb).not.toHaveBeenCalled();

      // Remote clear message from another tab with prefix: 'auth'
      draftsCb.mockClear();
      mockWorker.onmessage({
        data: {
          type: 'clear',
          storageType: 'indexeddb',
          dbName: 'ah_db',
          storeName: 'kv',
          prefix: 'auth',
        },
      });
      expect(draftsCb).not.toHaveBeenCalled();
      expect(authCb).toHaveBeenCalledTimes(1);
      expect(authCb).toHaveBeenCalledWith(undefined);

      // Verify keys/values/entries also forward prefix
      const keysPromise = transport.keys({ storageType: 'indexeddb', prefix: 'drafts' });
      const keysMsg = sentMessages[sentMessages.length - 1];
      expect(keysMsg.options?.prefix).toBe('drafts');
      mockWorker.onmessage({
        data: { type: 'response', requestId: keysMsg.requestId, payload: ['doc'] },
      });
      expect(await keysPromise).toEqual(['doc']);

      unsub1();
      unsub2();
    });

    it('broadcasts and forwards prefix on clear messages in createStorageWorkerHandler', async () => {
      const channelInstances: Array<{
        onmessage: ((e: MessageEvent<any>) => void) | null;
        postMessage: ReturnType<typeof vi.fn>;
        close: ReturnType<typeof vi.fn>;
      }> = [];

      class MockBroadcastChannel {
        onmessage: ((e: MessageEvent<any>) => void) | null = null;
        postMessage = vi.fn();
        close = vi.fn();
        constructor() {
          channelInstances.push(this);
        }
      }
      vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);

      const posted: Array<{ message: unknown }> = [];
      const scope: StorageWorkerScope = {
        onmessage: null,
        postMessage: (message) => posted.push({ message }),
      };

      const backing = new InMemoryStorageTransport();
      await backing.write('drafts:a', 1);
      await backing.write('auth:b', 2);

      const handler = createStorageWorkerHandler({ transport: backing, scope });

      await handler.handleMessage({
        data: {
          type: 'clear',
          requestId: 'req-clear',
          options: { storageType: 'indexeddb', prefix: 'drafts' },
        },
      } as MessageEvent<WorkerStorageRequest>);

      expect(await backing.keys()).toEqual(['auth:b']);
      expect(channelInstances[0]?.postMessage).toHaveBeenCalledWith({
        type: 'clear',
        storageType: 'indexeddb',
        dbName: 'ah_db',
        storeName: 'kv',
        prefix: 'drafts',
      });

      // Incoming remote clear broadcast with prefix
      channelInstances[0]?.onmessage?.({
        data: {
          type: 'clear',
          storageType: 'indexeddb',
          dbName: 'ah_db',
          storeName: 'kv',
          prefix: 'auth',
        },
      } as MessageEvent);

      expect(posted[posted.length - 1]?.message).toEqual({
        type: 'clear',
        storageType: 'indexeddb',
        dbName: 'ah_db',
        storeName: 'kv',
        prefix: 'auth',
      });

      handler.dispose();
    });
  });

  describe('StorageTransportRouter & LocalStorageTransport', () => {
    it('scopes BroadcastChannel clear events and listener notifications in StorageTransportRouter', async () => {
      const channelListeners = new Set<(event: MessageEvent) => void>();
      const postMessage = vi.fn();
      class MockBroadcastChannel {
        postMessage = postMessage;
        close = vi.fn();
        addEventListener(_type: string, fn: (event: MessageEvent) => void) {
          channelListeners.add(fn);
        }
        removeEventListener(_type: string, fn: (event: MessageEvent) => void) {
          channelListeners.delete(fn);
        }
      }
      vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);
      createMockCaches();

      TestBed.configureTestingModule({
        providers: [provideStorage(withWebStorage(), withCacheApi(), withIndexedDB())],
      });

      const router = TestBed.inject(STORAGE_TRANSPORT) as StorageTransportRouter;
      await router.write('checkout:cart', { count: 2 }, { storageType: 'cacheapi' });
      await router.write('auth:user', { id: 1 }, { storageType: 'cacheapi' });

      const checkoutCb = vi.fn();
      const authCb = vi.fn();
      const unsub1 = router.onChange('checkout:cart', checkoutCb, { storageType: 'cacheapi' });
      const unsub2 = router.onChange('auth:user', authCb, { storageType: 'cacheapi' });

      await router.clear({ storageType: 'cacheapi', prefix: 'checkout' });

      expect(await router.keys({ storageType: 'cacheapi', prefix: 'checkout' })).toEqual([]);
      expect(await router.keys({ storageType: 'cacheapi', prefix: 'auth' })).toEqual(['user']);
      expect(checkoutCb).toHaveBeenCalledTimes(1);
      expect(checkoutCb).toHaveBeenCalledWith(undefined);
      expect(authCb).not.toHaveBeenCalled();
      expect(postMessage).toHaveBeenCalledWith({
        type: 'clear',
        storageType: 'cacheapi',
        cacheName: 'ah_cache',
        prefix: 'checkout',
      });

      // Remote BroadcastChannel clear for 'auth' only notifies auth listeners
      checkoutCb.mockClear();
      for (const listener of channelListeners) {
        listener({
          data: {
            type: 'clear',
            storageType: 'cacheapi',
            cacheName: 'ah_cache',
            prefix: 'auth',
          },
        } as MessageEvent);
      }

      expect(checkoutCb).not.toHaveBeenCalled();
      expect(authCb).toHaveBeenCalledTimes(1);
      expect(authCb).toHaveBeenCalledWith(undefined);

      unsub1();
      unsub2();
    });

    it('scopes BroadcastChannel clear events in LocalStorageTransport', async () => {
      const channelListeners = new Set<(event: MessageEvent) => void>();
      const postMessage = vi.fn();
      class MockBroadcastChannel {
        postMessage = postMessage;
        close = vi.fn();
        addEventListener(_type: string, fn: (event: MessageEvent) => void) {
          channelListeners.add(fn);
        }
        removeEventListener(_type: string, fn: (event: MessageEvent) => void) {
          channelListeners.delete(fn);
        }
      }
      vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);
      createMockCaches();

      const legacy = new LocalStorageTransport();
      await legacy.write('nsA:k', 1, { storageType: 'cacheapi' });
      await legacy.write('nsB:k', 2, { storageType: 'cacheapi' });

      const cbA = vi.fn();
      const cbB = vi.fn();
      const unsubA = legacy.onChange('nsA:k', cbA, { storageType: 'cacheapi' });
      const unsubB = legacy.onChange('nsB:k', cbB, { storageType: 'cacheapi' });

      await legacy.clear({ storageType: 'cacheapi', prefix: 'nsA' });

      expect(cbA).toHaveBeenCalledWith(undefined);
      expect(cbB).not.toHaveBeenCalled();
      expect(postMessage).toHaveBeenCalledWith({
        type: 'clear',
        storageType: 'cacheapi',
        cacheName: 'ah_cache',
        prefix: 'nsA',
      });

      unsubA();
      unsubB();
    });
  });
});
