import { Injectable, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideUniversalBrowserMocks } from '@angular-helpers/core';
import { provideStorage } from './providers';
import {
  withCacheApi,
  withCrypto,
  withIndexedDB,
  withToon,
  withWebStorage,
  withWorker,
} from './features';
import {
  SECURE_STORAGE_PASSPHRASE,
  STORAGE_CRYPTO,
  STORAGE_LOGGER,
  STORAGE_SERIALIZERS,
  STORAGE_TRANSPORT,
  STORAGE_TRANSPORT_ENTRIES,
  STORAGE_WORKER_TRANSPORT,
  STORAGE_WORKER_TYPES,
  type StorageLogger,
} from './tokens/storage.tokens';
import { STORAGE_WORKER_FACTORY } from './tokens/worker.tokens';
import {
  DefaultStorageTransport,
  InMemoryStorageTransport,
} from '@angular-helpers/storage/transports';
import type { StorageTransport } from './services/storage-transport';

@Injectable()
class CustomClassTransport implements StorageTransport {
  read = vi.fn().mockResolvedValue(undefined);
  write = vi.fn().mockResolvedValue(undefined);
  delete = vi.fn().mockResolvedValue(undefined);
}

describe('provideStorage', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    TestBed.resetTestingModule();
  });

  it('provides empty environment providers when called without config', () => {
    TestBed.configureTestingModule({
      providers: [provideStorage()],
    });

    expect(TestBed.inject(SECURE_STORAGE_PASSPHRASE)).toBe(
      'angular-helpers-secure-storage-passphrase',
    );
    expect(TestBed.inject(STORAGE_TRANSPORT, null, { optional: true })).toBeNull();
  });

  it('registers custom passphrase, workerFactory, and transport instance', () => {
    const workerFactory = () => ({}) as Worker;
    const customTransport = new InMemoryStorageTransport();

    TestBed.configureTestingModule({
      providers: [
        provideStorage({
          passphrase: 'custom-secret-passphrase',
          workerFactory,
          transport: customTransport,
        }),
      ],
    });

    expect(TestBed.inject(SECURE_STORAGE_PASSPHRASE)).toBe('custom-secret-passphrase');
    expect(TestBed.inject(STORAGE_WORKER_FACTORY)).toBe(workerFactory);
    expect(TestBed.inject(STORAGE_TRANSPORT)).toBe(customTransport);
  });

  it('registers a transport class via useClass', () => {
    TestBed.configureTestingModule({
      providers: [
        provideStorage({
          transport: CustomClassTransport,
        }),
      ],
    });

    expect(TestBed.inject(STORAGE_TRANSPORT)).toBeInstanceOf(CustomClassTransport);
  });

  it('registers a custom STORAGE_LOGGER when provided', () => {
    const customLogger: StorageLogger = { warn: vi.fn(), error: vi.fn() };
    TestBed.configureTestingModule({
      providers: [provideStorage({ logger: customLogger })],
    });

    expect(TestBed.inject(STORAGE_LOGGER)).toBe(customLogger);
  });

  describe('composable with*() features', () => {
    it('registers withIndexedDB(), withWebStorage(), withCrypto(), and withToon()', async () => {
      TestBed.configureTestingModule({
        providers: [
          provideStorage(
            withIndexedDB(),
            withWebStorage(),
            withCrypto('strong-app-passphrase'),
            withToon(),
          ),
        ],
      });

      const transport = TestBed.inject(STORAGE_TRANSPORT);
      expect(transport).toBeTruthy();
      expect(TestBed.inject(STORAGE_CRYPTO)).toBeTruthy();
      expect(TestBed.inject(STORAGE_SERIALIZERS).some((s) => s.name === 'toon')).toBe(true);
      expect(TestBed.inject(STORAGE_TRANSPORT_ENTRIES).length).toBe(2);

      // Plain Web Storage write & read
      await transport.write('plain-key', { hello: 'world' }, { storageType: 'local' });
      expect(await transport.read('plain-key', { storageType: 'local' })).toEqual({
        hello: 'world',
      });

      // Encrypted Web Storage write & read
      await transport.write(
        'enc-key',
        { secret: 'classified' },
        { storageType: 'local', encrypt: true },
      );
      expect(localStorage.getItem('enc-key')).not.toContain('classified');
      expect(await transport.read('enc-key', { storageType: 'local', encrypt: true })).toEqual({
        secret: 'classified',
      });

      // TOON serialized Web Storage write & read
      await transport.write(
        'toon-key',
        { items: [1, 2, 3] },
        { storageType: 'local', serializer: 'toon' },
      );
      expect(
        await transport.read('toon-key', { storageType: 'local', serializer: 'toon' }),
      ).toEqual({ items: [1, 2, 3] });

      // Delete
      await transport.delete('plain-key', { storageType: 'local' });
      expect(await transport.read('plain-key', { storageType: 'local' })).toBeUndefined();
    });

    it('registers withCacheApi() and delegates cacheapi operations', async () => {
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

      const transport = TestBed.inject(STORAGE_TRANSPORT);
      await transport.write('cache-k', { v: 42 }, { storageType: 'cacheapi' });
      expect(await transport.read('cache-k', { storageType: 'cacheapi' })).toEqual({ v: 42 });
    });

    it('registers withWorker() and delegates indexeddb read, write, delete, and onChange to WorkerStorageTransport without withIndexedDB()', async () => {
      const mockWorker = {
        postMessage: vi.fn(),
        onmessage: null as any,
        onerror: null as any,
        terminate: vi.fn(),
      };
      const factory = () => mockWorker as unknown as Worker;

      TestBed.configureTestingModule({
        providers: [provideStorage(withWorker(factory))],
      });

      expect(TestBed.inject(STORAGE_WORKER_FACTORY)).toBe(factory);
      expect(TestBed.inject(STORAGE_WORKER_TRANSPORT)).toBeTruthy();
      expect(TestBed.inject(STORAGE_WORKER_TYPES)).toEqual(['indexeddb']);

      const transport = TestBed.inject(STORAGE_TRANSPORT);

      // Write via worker
      const writePromise = transport.write('w-key', { ok: true }, { storageType: 'indexeddb' });
      expect(mockWorker.postMessage).toHaveBeenCalled();
      const writeReqId = mockWorker.postMessage.mock.calls[0][0].requestId;
      mockWorker.onmessage?.({ data: { type: 'response', requestId: writeReqId } });
      await writePromise;

      // Read via worker
      const readPromise = transport.read<{ ok: boolean }>('w-key', { storageType: 'indexeddb' });
      const readReqId = mockWorker.postMessage.mock.calls[1][0].requestId;
      mockWorker.onmessage?.({
        data: { type: 'response', requestId: readReqId, payload: { ok: true } },
      });
      expect(await readPromise).toEqual({ ok: true });

      // Delete via worker
      const deletePromise = transport.delete('w-key', { storageType: 'indexeddb' });
      const deleteReqId = mockWorker.postMessage.mock.calls[2][0].requestId;
      mockWorker.onmessage?.({ data: { type: 'response', requestId: deleteReqId } });
      await deletePromise;

      // onChange via worker
      const cb = vi.fn();
      const unsub = transport.onChange?.('w-key', cb, { storageType: 'indexeddb' });
      expect(unsub).toBeTypeOf('function');
      unsub?.();
    });

    it('routes indexeddb to worker while keeping local, session, memory, and cacheapi on main-thread transports', async () => {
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
        postMessage: vi.fn((msg: { requestId: string; type: string }) => {
          if (msg.type === 'read') {
            mockWorker.onmessage?.({
              data: { type: 'response', requestId: msg.requestId, payload: { from: 'worker' } },
            });
          } else {
            mockWorker.onmessage?.({ data: { type: 'response', requestId: msg.requestId } });
          }
        }),
        onmessage: null as any,
        onerror: null as any,
        terminate: vi.fn(),
      };
      const factory = () => mockWorker as unknown as Worker;

      TestBed.configureTestingModule({
        providers: [provideStorage(withWebStorage(), withCacheApi(), withWorker(factory))],
      });

      const transport = TestBed.inject(STORAGE_TRANSPORT);

      // local -> main-thread WebStorageTransport
      await transport.write('local-k', { v: 'local' }, { storageType: 'local' });
      expect(await transport.read('local-k', { storageType: 'local' })).toEqual({ v: 'local' });
      expect(localStorage.getItem('local-k')).toContain('local');

      // session -> main-thread WebStorageTransport
      await transport.write('session-k', { v: 'session' }, { storageType: 'session' });
      expect(await transport.read('session-k', { storageType: 'session' })).toEqual({
        v: 'session',
      });
      expect(sessionStorage.getItem('session-k')).toContain('session');

      // memory -> main-thread InMemoryStorageTransport
      await transport.write('mem-k', { v: 'memory' }, { storageType: 'memory' });
      expect(await transport.read('mem-k', { storageType: 'memory' })).toEqual({ v: 'memory' });

      // cacheapi -> main-thread CacheApiTransport
      await transport.write('cache-k', { v: 'cache' }, { storageType: 'cacheapi' });
      expect(await transport.read('cache-k', { storageType: 'cacheapi' })).toEqual({ v: 'cache' });
      expect(mockCache.put).toHaveBeenCalledTimes(1);

      // Worker was NOT touched by local, session, memory, or cacheapi
      expect(mockWorker.postMessage).not.toHaveBeenCalled();

      // indexeddb -> WorkerStorageTransport
      await transport.write('idb-k', { v: 'idb' }, { storageType: 'indexeddb' });
      expect(await transport.read('idb-k', { storageType: 'indexeddb' })).toEqual({
        from: 'worker',
      });
      await transport.delete('idb-k', { storageType: 'indexeddb' });
      expect(mockWorker.postMessage).toHaveBeenCalledTimes(3);
    });

    it('routes both indexeddb and cacheapi to worker when opted in via storageTypes', async () => {
      const mockCache = {
        match: vi.fn(),
        put: vi.fn(),
        delete: vi.fn(),
      };
      vi.stubGlobal('caches', { open: vi.fn().mockResolvedValue(mockCache) });

      const mockWorker = {
        postMessage: vi.fn((msg: { requestId: string; type: string }) => {
          mockWorker.onmessage?.({
            data: {
              type: 'response',
              requestId: msg.requestId,
              payload: msg.type === 'read' ? { workerBacked: true } : undefined,
            },
          });
        }),
        onmessage: null as any,
        onerror: null as any,
        terminate: vi.fn(),
      };
      const factory = () => mockWorker as unknown as Worker;

      // Compile-time guard: main-thread-only backends are rejected by WorkerStorageBackendType
      const _rejectMainThreadBackends = () => {
        // @ts-expect-error localStorage is unavailable in Web Workers
        withWorker(factory, { storageTypes: ['local'] });
        // @ts-expect-error sessionStorage is unavailable in Web Workers
        withWorker(factory, { storageTypes: ['session'] });
        // @ts-expect-error memory storage stays on the main thread
        withWorker(factory, { storageTypes: ['memory'] });
      };
      expect(_rejectMainThreadBackends).toBeTypeOf('function');

      TestBed.configureTestingModule({
        providers: [
          provideStorage(
            withWebStorage(),
            withCacheApi(),
            withWorker(factory, { storageTypes: ['indexeddb', 'cacheapi'] }),
          ),
        ],
      });

      const transport = TestBed.inject(STORAGE_TRANSPORT);

      await transport.write('local-k', 'main', { storageType: 'local' });
      await transport.write('session-k', 'sess', { storageType: 'session' });
      await transport.write('mem-k', 'mem', { storageType: 'memory' });
      expect(mockWorker.postMessage).not.toHaveBeenCalled();

      await transport.write('idb-k', { a: 1 }, { storageType: 'indexeddb' });
      await transport.write('cache-k', { b: 2 }, { storageType: 'cacheapi' });
      expect(await transport.read('cache-k', { storageType: 'cacheapi' })).toEqual({
        workerBacked: true,
      });

      expect(mockCache.put).not.toHaveBeenCalled();
      expect(mockWorker.postMessage).toHaveBeenCalledTimes(3);
    });

    it('falls back to in-memory storage during SSR when withWorker() is registered without withIndexedDB()', async () => {
      const factory = vi.fn(() => ({}) as Worker);
      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          provideUniversalBrowserMocks(),
          provideStorage(withWorker(factory)),
        ],
      });

      const transport = TestBed.inject(STORAGE_TRANSPORT);
      await transport.write('ssr-idb', { server: true }, { storageType: 'indexeddb' });
      expect(await transport.read('ssr-idb', { storageType: 'indexeddb' })).toEqual({
        server: true,
      });
      expect(factory).not.toHaveBeenCalled();
    });

    it('handles memory storageType, BroadcastChannel sync, onChange, and placeholder passphrase errors', async () => {
      const listeners = new Set<(event: MessageEvent) => void>();
      const postMessage = vi.fn();
      const close = vi.fn();
      class MockBroadcastChannel {
        postMessage = postMessage;
        close = close;
        addEventListener(_type: string, fn: (event: MessageEvent) => void) {
          listeners.add(fn);
        }
        removeEventListener(_type: string, fn: (event: MessageEvent) => void) {
          listeners.delete(fn);
        }
      }
      vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);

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
        providers: [provideStorage(withWebStorage(), withCacheApi(), withCrypto())],
      });

      const transport = TestBed.inject(STORAGE_TRANSPORT);

      // Placeholder passphrase error when withCrypto() has no custom passphrase
      await expect(transport.write('k', 'v', { encrypt: true })).rejects.toThrow(
        /no custom passphrase/,
      );

      // Memory storageType read/write/delete (does not post or listen on BroadcastChannel)
      await transport.write('mem-key', { m: 1 }, { storageType: 'memory' });
      expect(await transport.read('mem-key', { storageType: 'memory' })).toEqual({ m: 1 });
      await transport.delete('mem-key', { storageType: 'memory' });
      expect(await transport.read('mem-key', { storageType: 'memory' })).toBeUndefined();
      expect(postMessage).not.toHaveBeenCalled();

      // Local storageType skips BroadcastChannel (handled natively by window 'storage')
      await transport.write('local-sync-key', { count: 1 }, { storageType: 'local' });
      const unsubLocal = transport.onChange?.('local-sync-key', () => {}, {
        storageType: 'local',
      });
      expect(postMessage).not.toHaveBeenCalled();
      expect(listeners.size).toBe(0);
      unsubLocal?.();

      // CacheAPI onChange + BroadcastChannel write & delete events
      await transport.write('sync-key', { count: 7 }, { storageType: 'cacheapi' });
      expect(postMessage).toHaveBeenCalledWith({
        type: 'write',
        key: 'sync-key',
        storageType: 'cacheapi',
        cacheName: 'ah_cache',
      });
      const received: unknown[] = [];
      const unsub = transport.onChange?.('sync-key', (val) => received.push(val), {
        storageType: 'cacheapi',
      });
      expect(listeners.size).toBe(1);

      for (const listener of listeners) {
        listener({ data: { type: 'write', key: 'sync-key' } } as MessageEvent);
      }
      await new Promise((r) => setTimeout(r, 0));
      expect(received).toContainEqual({ count: 7 });

      for (const listener of listeners) {
        listener({ data: { type: 'delete', key: 'sync-key' } } as MessageEvent);
      }
      expect(received).toContain(undefined);

      unsub?.();
      expect(listeners.size).toBe(0);

      TestBed.resetTestingModule();
      expect(close).toHaveBeenCalled();
    });

    it('throws clear runtime errors when encrypt, toon, or unregistered storageType is requested', async () => {
      TestBed.configureTestingModule({
        providers: [provideStorage(withWebStorage())],
      });

      const transport = TestBed.inject(STORAGE_TRANSPORT);

      await expect(transport.write('k', { a: 1 }, { encrypt: true })).rejects.toThrow(
        /withCrypto\(\)/,
      );
      await expect(transport.read('k', { encrypt: true })).rejects.toThrow(/withCrypto\(\)/);
      await expect(transport.write('k', { a: 1 }, { serializer: 'toon' })).rejects.toThrow(
        /withToon\(\)/,
      );
      await expect(transport.read('k', { serializer: 'toon' })).rejects.toThrow(/withToon\(\)/);
      await expect(transport.write('k', { a: 1 }, { storageType: 'indexeddb' })).rejects.toThrow(
        /withIndexedDB\(\)/,
      );
      await expect(transport.write('k', { a: 1 }, { storageType: 'cacheapi' })).rejects.toThrow(
        /withCacheApi\(\)/,
      );
    });

    it('falls back to in-memory storage during SSR without touching browser globals', async () => {
      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          provideUniversalBrowserMocks(),
          provideStorage(withWebStorage()),
        ],
      });

      const transport = TestBed.inject(STORAGE_TRANSPORT);
      await transport.write('ssr-key', { rendered: 'server' }, { storageType: 'local' });
      expect(await transport.read('ssr-key', { storageType: 'local' })).toEqual({
        rendered: 'server',
      });
    });

    it('supports combining StorageConfig with with*() features', () => {
      const customLogger: StorageLogger = { warn: vi.fn(), error: vi.fn() };
      TestBed.configureTestingModule({
        providers: [provideStorage({ logger: customLogger }, withWebStorage())],
      });

      expect(TestBed.inject(STORAGE_LOGGER)).toBe(customLogger);
      expect(TestBed.inject(STORAGE_TRANSPORT)).toBeTruthy();
    });
  });

  describe('DefaultStorageTransport', () => {
    it('supports plain JSON local, session, and memory storage without extra features', async () => {
      TestBed.configureTestingModule({});
      const transport = TestBed.inject(DefaultStorageTransport);

      await transport.write('def-local', { a: 1 }, { storageType: 'local' });
      expect(await transport.read('def-local', { storageType: 'local' })).toEqual({ a: 1 });
      await transport.delete('def-local', { storageType: 'local' });
      expect(await transport.read('def-local', { storageType: 'local' })).toBeUndefined();

      await transport.write('def-session', { b: 2 }, { storageType: 'session' });
      expect(await transport.read('def-session', { storageType: 'session' })).toEqual({ b: 2 });

      await transport.write('def-mem', { c: 3 }, { storageType: 'memory' });
      expect(await transport.read('def-mem', { storageType: 'memory' })).toEqual({ c: 3 });
    });

    it('throws clear runtime errors for encrypt, toon, indexeddb, and cacheapi', async () => {
      TestBed.configureTestingModule({});
      const transport = TestBed.inject(DefaultStorageTransport);

      await expect(transport.write('k', 'v', { encrypt: true })).rejects.toThrow(/withCrypto\(\)/);
      await expect(transport.write('k', 'v', { serializer: 'toon' })).rejects.toThrow(
        /withToon\(\)/,
      );
      await expect(transport.write('k', 'v', { storageType: 'indexeddb' })).rejects.toThrow(
        /withIndexedDB\(\)/,
      );
      await expect(transport.write('k', 'v', { storageType: 'cacheapi' })).rejects.toThrow(
        /withCacheApi\(\)/,
      );
    });

    it('falls back to in-memory storage during SSR', async () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }, provideUniversalBrowserMocks()],
      });

      const transport = TestBed.inject(DefaultStorageTransport);
      const ssrValues: unknown[] = [];
      const unsub = transport.onChange('ssr-def', (v) => ssrValues.push(v));
      await transport.write('ssr-def', { ok: true });
      expect(await transport.read('ssr-def')).toEqual({ ok: true });
      expect(ssrValues).toEqual([{ ok: true }]);
      await transport.delete('ssr-def');
      expect(await transport.read('ssr-def')).toBeUndefined();
      unsub();
    });

    it('handles corrupted JSON, browser storage events, memory onChange, and outside-DI instantiation', async () => {
      const customLogger: StorageLogger = { warn: vi.fn(), error: vi.fn() };
      TestBed.configureTestingModule({
        providers: [{ provide: STORAGE_LOGGER, useValue: customLogger }],
      });

      const transport = TestBed.inject(DefaultStorageTransport);

      // Corrupted JSON logs error and returns undefined
      localStorage.setItem('bad-json', '{not valid json');
      expect(await transport.read('bad-json')).toBeUndefined();
      expect(customLogger.error).toHaveBeenCalled();

      // Browser StorageEvent listener (valid + invalid JSON + unsubscribe)
      const received: unknown[] = [];
      const unsub = transport.onChange('evt-key', (v) => received.push(v));
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'evt-key', newValue: JSON.stringify({ n: 42 }) }),
      );
      window.dispatchEvent(new StorageEvent('storage', { key: 'evt-key', newValue: '{broken' }));
      expect(received).toEqual([{ n: 42 }]);
      unsub();

      // Memory onChange
      const memReceived: unknown[] = [];
      const unsubMem = transport.onChange('mem-evt', (v) => memReceived.push(v), {
        storageType: 'memory',
      });
      await transport.write('mem-evt', { m: 9 }, { storageType: 'memory' });
      expect(memReceived).toEqual([{ m: 9 }]);
      unsubMem();

      // Direct instantiation outside Angular injection context
      const standalone = new DefaultStorageTransport();
      await standalone.write('standalone-k', 'ok');
      expect(await standalone.read('standalone-k')).toBe('ok');
    });

    it('demuxes N subscriptions onto 1 window storage listener and parses once for K subscribers', () => {
      const addSpy = vi.spyOn(window, 'addEventListener');
      const removeSpy = vi.spyOn(window, 'removeEventListener');
      const parseSpy = vi.spyOn(JSON, 'parse');

      TestBed.configureTestingModule({});
      const transport = TestBed.inject(DefaultStorageTransport);

      const unsubs: (() => void)[] = [];
      const callbacks: ReturnType<typeof vi.fn>[] = [];

      for (let i = 0; i < 100; i++) {
        const key = i < 10 ? 'shared-key' : `other-key-${i}`;
        const cb = vi.fn();
        if (i < 10) callbacks.push(cb);
        unsubs.push(transport.onChange(key, cb));
      }

      const storageAdds = addSpy.mock.calls.filter(([type]) => type === 'storage');
      expect(storageAdds).toHaveLength(1);

      parseSpy.mockClear();
      const payload = { updated: true, count: 42 };
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'shared-key', newValue: JSON.stringify(payload) }),
      );

      expect(parseSpy).toHaveBeenCalledTimes(1);
      for (const cb of callbacks) {
        expect(cb).toHaveBeenCalledTimes(1);
        expect(cb).toHaveBeenCalledWith(payload);
      }

      // Unrelated key does not trigger JSON.parse
      parseSpy.mockClear();
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'unsubscribed-key', newValue: JSON.stringify(payload) }),
      );
      expect(parseSpy).not.toHaveBeenCalled();

      // Null newValue is ignored
      window.dispatchEvent(new StorageEvent('storage', { key: 'shared-key', newValue: null }));
      expect(parseSpy).not.toHaveBeenCalled();

      // Unsubscribe all detaches the single window listener
      unsubs.forEach((u) => u());
      const storageRemoves = removeSpy.mock.calls.filter(([type]) => type === 'storage');
      expect(storageRemoves).toHaveLength(1);

      addSpy.mockRestore();
      removeSpy.mockRestore();
      parseSpy.mockRestore();
    });
  });
});
