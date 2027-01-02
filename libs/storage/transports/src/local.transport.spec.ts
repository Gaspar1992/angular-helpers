import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { LocalStorageTransport } from './local.transport';
import { SECURE_STORAGE_PASSPHRASE, STORAGE_WORKER_FACTORY } from './storage.tokens';

describe('LocalStorageTransport', () => {
  beforeEach(() => {
    if (typeof localStorage !== 'undefined' && typeof localStorage.clear === 'function') {
      localStorage.clear();
    }
    if (typeof sessionStorage !== 'undefined' && typeof sessionStorage.clear === 'function') {
      sessionStorage.clear();
    }
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should throw when encryption is enabled without SECURE_STORAGE_PASSPHRASE or options.passphrase', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});

    const transport = TestBed.inject(LocalStorageTransport);
    await expect(transport.write('warn-key', 'secret', { encrypt: true })).rejects.toThrow(
      'Encryption is enabled, but no custom passphrase was provided',
    );
    await expect(transport.read('warn-key', { encrypt: true })).rejects.toThrow(
      'Encryption is enabled, but no custom passphrase was provided',
    );
  });

  it('should allow configuring a custom encryption passphrase', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: SECURE_STORAGE_PASSPHRASE, useValue: 'my-custom-secret-passphrase' }],
    });
    const transport = TestBed.inject(LocalStorageTransport);
    expect((transport as any).secretPassphrase).toBe('my-custom-secret-passphrase');

    await transport.write('custom-pass-key', 'val', { encrypt: true });
    expect(await transport.read('custom-pass-key', { encrypt: true })).toBe('val');
  });

  it('should read and write in a stateless way with variable options', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: SECURE_STORAGE_PASSPHRASE, useValue: 'test-passphrase-123' }],
    });
    const transport = TestBed.inject(LocalStorageTransport);

    // Write an encrypted value
    await transport.write(
      'confidential',
      { topSecret: true },
      { storageType: 'local', serializer: 'json', encrypt: true },
    );
    // Write another value without encryption
    await transport.write(
      'public',
      { topSecret: false },
      { storageType: 'local', serializer: 'json', encrypt: false },
    );

    // Read encrypted value
    const conf = await transport.read<any>('confidential', {
      storageType: 'local',
      serializer: 'json',
      encrypt: true,
    });
    expect(conf).toEqual({ topSecret: true });

    // Read public value
    const pub = await transport.read<any>('public', {
      storageType: 'local',
      serializer: 'json',
      encrypt: false,
    });
    expect(pub).toEqual({ topSecret: false });

    // Verify raw values
    const rawConf = localStorage.getItem('confidential');
    expect(rawConf).toBeDefined();
    expect(rawConf).not.toContain('topSecret');

    const rawPub = localStorage.getItem('public');
    expect(rawPub).toContain('"topSecret":false');
  });

  it('should delete keys from web storage and memory', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const transport = TestBed.inject(LocalStorageTransport);

    await transport.write('delete-me', 'exists');
    await transport.delete('delete-me');
    expect(await transport.read('delete-me')).toBeUndefined();

    // Memory storage deletion
    await transport.write('mem-del', 'exists', { storageType: 'memory' });
    await transport.delete('mem-del', { storageType: 'memory' });
    expect(await transport.read('mem-del', { storageType: 'memory' })).toBeUndefined();
  });

  it('should route requests correctly to the in-memory transport when storageType: memory is set', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const transport = TestBed.inject(LocalStorageTransport);

    await transport.write(
      'memKey',
      { role: 'tester' },
      { storageType: 'memory', serializer: 'json' },
    );
    const result = await transport.read<any>('memKey', {
      storageType: 'memory',
      serializer: 'json',
    });
    expect(result).toEqual({ role: 'tester' });

    expect(localStorage.getItem('memKey')).toBeNull();
  });

  it('should route requests to cacheapi and indexeddb transports in browser mode', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const transport = TestBed.inject(LocalStorageTransport);

    // CacheAPI routing
    const cacheSpy = vi.spyOn((transport as any).cacheApi, 'write').mockResolvedValue(undefined);
    await transport.write('cache-item', { a: 1 }, { storageType: 'cacheapi' });
    expect(cacheSpy).toHaveBeenCalledWith('cache-item', { a: 1 }, expect.any(Object));

    // IndexedDB routing
    const idbSpy = vi.spyOn((transport as any).indexedDB, 'write').mockResolvedValue(undefined);
    await transport.write('idb-item', { b: 2 }, { storageType: 'indexeddb' });
    expect(idbSpy).toHaveBeenCalledWith('idb-item', { b: 2 }, expect.any(Object));
  });

  it('should fallback to in-memory transport in SSR mode', async () => {
    TestBed.resetTestingModule();
    // Simulate instantiation outside browser
    const ssrTransport = new LocalStorageTransport();
    (ssrTransport as any).isBrowser = false;
    (ssrTransport as any).storageType = 'memory';

    await ssrTransport.write('ssr-key', { server: true });
    const res = await ssrTransport.read<any>('ssr-key');
    expect(res).toEqual({ server: true });
  });

  it('should integrate with WorkerStorageTransport when STORAGE_WORKER_FACTORY is provided', async () => {
    const mockWorker = {
      postMessage: vi.fn(),
      onmessage: null,
      onerror: null,
    };
    const mockWorkerFactory = () => mockWorker as unknown as Worker;

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: STORAGE_WORKER_FACTORY, useValue: mockWorkerFactory }],
    });

    const transport = TestBed.inject(LocalStorageTransport);
    expect((transport as any).workerTransport).toBeDefined();

    const writePromise = transport.write('worker-key', { worker: true });
    // Expect worker.postMessage to have been called
    expect(mockWorker.postMessage).toHaveBeenCalled();

    // Respond to write message
    const requestId = mockWorker.postMessage.mock.calls[0][0].requestId;
    mockWorker.onmessage?.({ data: { type: 'response', requestId } } as any);
    await writePromise;

    // Test delete through worker
    const deletePromise = transport.delete('worker-key');
    const delRequestId = mockWorker.postMessage.mock.calls[1][0].requestId;
    mockWorker.onmessage?.({ data: { type: 'response', requestId: delRequestId } } as any);
    await deletePromise;
  });

  it('should support multi-tab synchronization via onChange and BroadcastChannel', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const transport = TestBed.inject(LocalStorageTransport);

    const callback = vi.fn();
    const unsub = transport.onChange('broadcast-key', callback);

    await transport.write('broadcast-key', 'broadcast-val');
    // Allow promises to resolve
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(typeof unsub).toBe('function');
    unsub();
  });

  it('should gate BroadcastChannel off for local, session, and memory modes and demux window storage events', async () => {
    const channelListeners = new Set<(event: MessageEvent) => void>();
    const postMessage = vi.fn();
    const close = vi.fn();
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

    const addWindowSpy = vi.spyOn(window, 'addEventListener');
    const removeWindowSpy = vi.spyOn(window, 'removeEventListener');
    const getItemSpy = vi.spyOn(Storage.prototype, 'getItem');
    const parseSpy = vi.spyOn(JSON, 'parse');

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const transport = TestBed.inject(LocalStorageTransport);

    // Local writes/deletes do not post on BroadcastChannel
    await transport.write('local-k', { a: 1 }, { storageType: 'local' });
    await transport.delete('local-k', { storageType: 'local' });
    // Session and memory writes/deletes do not post on BroadcastChannel
    await transport.write('session-k', { b: 2 }, { storageType: 'session' });
    await transport.delete('session-k', { storageType: 'session' });
    await transport.write('memory-k', { c: 3 }, { storageType: 'memory' });
    await transport.delete('memory-k', { storageType: 'memory' });
    expect(postMessage).not.toHaveBeenCalled();

    const unsubs: (() => void)[] = [];
    const callbacks: ReturnType<typeof vi.fn>[] = [];
    for (let i = 0; i < 100; i++) {
      const key = i < 10 ? 'hot-local' : `cold-local-${i}`;
      const cb = vi.fn();
      if (i < 10) callbacks.push(cb);
      unsubs.push(transport.onChange(key, cb, { storageType: 'local' }));
    }

    // Also subscribe to session and memory without attaching BroadcastChannel listeners
    unsubs.push(transport.onChange('session-k', vi.fn(), { storageType: 'session' }));
    unsubs.push(transport.onChange('memory-k', vi.fn(), { storageType: 'memory' }));

    expect(addWindowSpy.mock.calls.filter(([type]) => type === 'storage')).toHaveLength(1);
    expect(channelListeners.size).toBe(0);

    getItemSpy.mockClear();
    parseSpy.mockClear();

    const payload = { items: Array.from({ length: 50 }, (_, idx) => ({ idx })) };
    window.dispatchEvent(
      new StorageEvent('storage', { key: 'hot-local', newValue: JSON.stringify(payload) }),
    );
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(getItemSpy).not.toHaveBeenCalled();
    expect(parseSpy).toHaveBeenCalledTimes(1);
    for (const cb of callbacks) {
      expect(cb).toHaveBeenCalledTimes(1);
      expect(cb).toHaveBeenCalledWith(payload);
    }

    unsubs.forEach((u) => u());
    expect(removeWindowSpy.mock.calls.filter(([type]) => type === 'storage')).toHaveLength(1);

    addWindowSpy.mockRestore();
    removeWindowSpy.mockRestore();
    getItemSpy.mockRestore();
    parseSpy.mockRestore();
  });

  it('should skip BroadcastChannel in worker mode and deliver K callbacks with 0 redundant worker read RPCs', async () => {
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

    const mockWorker = {
      postMessage: vi.fn(),
      onmessage: null as ((event: MessageEvent) => void) | null,
      onerror: null as ((event: ErrorEvent) => void) | null,
      terminate: vi.fn(),
    };

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: STORAGE_WORKER_FACTORY, useValue: () => mockWorker as unknown as Worker },
      ],
    });
    const transport = TestBed.inject(LocalStorageTransport);

    const writePromise = transport.write('worker-hot', { synced: true });
    const reqId = mockWorker.postMessage.mock.calls[0][0].requestId;
    mockWorker.onmessage?.({ data: { type: 'response', requestId: reqId } } as MessageEvent);
    await writePromise;

    expect(postMessage).not.toHaveBeenCalled();

    const unsubs: (() => void)[] = [];
    const callbacks: ReturnType<typeof vi.fn>[] = [];
    for (let i = 0; i < 100; i++) {
      const key = i < 10 ? 'worker-hot' : `worker-cold-${i}`;
      const cb = vi.fn();
      if (i < 10) callbacks.push(cb);
      unsubs.push(transport.onChange(key, cb));
    }

    expect(channelListeners.size).toBe(0);
    mockWorker.postMessage.mockClear();

    mockWorker.onmessage?.({
      data: { type: 'change', key: 'worker-hot', payload: { synced: true } },
    } as MessageEvent);
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(mockWorker.postMessage).not.toHaveBeenCalled();
    for (const cb of callbacks) {
      expect(cb).toHaveBeenCalledTimes(1);
      expect(cb).toHaveBeenCalledWith({ synced: true });
    }

    unsubs.forEach((u) => u());
  });

  it('should coalesce BroadcastChannel reads to 1 per write and 1 shared listener for indexeddb and cacheapi', async () => {
    const channelListeners = new Set<(event: MessageEvent) => void>();
    const postMessage = vi.fn();
    const close = vi.fn();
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

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const transport = TestBed.inject(LocalStorageTransport);

    const idbWriteSpy = vi
      .spyOn((transport as any).indexedDB, 'write')
      .mockResolvedValue(undefined);
    const idbDeleteSpy = vi
      .spyOn((transport as any).indexedDB, 'delete')
      .mockResolvedValue(undefined);
    const idbReadSpy = vi
      .spyOn((transport as any).indexedDB, 'read')
      .mockResolvedValue({ idbValue: 99 });

    await transport.write('idb-sync', { idbValue: 99 }, { storageType: 'indexeddb' });
    expect(idbWriteSpy).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenCalledWith({
      type: 'write',
      key: 'idb-sync',
      storageType: 'indexeddb',
      dbName: 'ah_db',
      storeName: 'kv',
    });

    const unsubs: (() => void)[] = [];
    const callbacks: ReturnType<typeof vi.fn>[] = [];
    for (let i = 0; i < 100; i++) {
      const key = i < 10 ? 'idb-sync' : `idb-other-${i}`;
      const cb = vi.fn();
      if (i < 10) callbacks.push(cb);
      unsubs.push(transport.onChange(key, cb, { storageType: 'indexeddb' }));
    }

    expect(channelListeners.size).toBe(1);

    for (const listener of channelListeners) {
      listener({ data: { type: 'write', key: 'idb-sync' } } as MessageEvent);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(idbReadSpy).toHaveBeenCalledTimes(1);
    for (const cb of callbacks) {
      expect(cb).toHaveBeenCalledTimes(1);
      expect(cb).toHaveBeenCalledWith({ idbValue: 99 });
    }

    await transport.delete('idb-sync', { storageType: 'indexeddb' });
    expect(idbDeleteSpy).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenCalledWith({
      type: 'delete',
      key: 'idb-sync',
      storageType: 'indexeddb',
      dbName: 'ah_db',
      storeName: 'kv',
    });
    for (const cb of callbacks) {
      expect(cb).toHaveBeenCalledTimes(2);
      expect(cb).toHaveBeenLastCalledWith(undefined);
    }

    for (const listener of channelListeners) {
      listener({ data: { type: 'delete', key: 'idb-sync' } } as MessageEvent);
    }
    for (const cb of callbacks) {
      expect(cb).toHaveBeenCalledTimes(3);
      expect(cb).toHaveBeenLastCalledWith(undefined);
    }

    unsubs.forEach((u) => u());
    expect(channelListeners.size).toBe(0);

    TestBed.resetTestingModule();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('should notify same-tab subscribers on write and delete for indexeddb with payload cloning', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const transport = TestBed.inject(LocalStorageTransport);

    vi.spyOn((transport as any).indexedDB, 'write').mockResolvedValue(undefined);
    vi.spyOn((transport as any).indexedDB, 'delete').mockResolvedValue(undefined);

    const received1: Array<{ count: number } | undefined> = [];
    const received2: Array<{ count: number } | undefined> = [];
    const unsub1 = transport.onChange<{ count: number }>(
      'local-idb-same-tab',
      (val) => {
        if (val) val.count = 999;
        received1.push(val);
      },
      { storageType: 'indexeddb' },
    );
    const unsub2 = transport.onChange<{ count: number }>(
      'local-idb-same-tab',
      (val) => received2.push(val),
      { storageType: 'indexeddb' },
    );

    await transport.write('local-idb-same-tab', { count: 7 }, { storageType: 'indexeddb' });
    expect(received2).toEqual([{ count: 7 }]);

    await transport.delete('local-idb-same-tab', { storageType: 'indexeddb' });
    expect(received2).toEqual([{ count: 7 }, undefined]);

    unsub1();
    unsub2();
  });

  it('should isolate BroadcastChannel sync by dbName, storeName, cacheName, and decode options', async () => {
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

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const transport = TestBed.inject(LocalStorageTransport);

    vi.spyOn((transport as any).indexedDB, 'write').mockResolvedValue(undefined);
    vi.spyOn((transport as any).cacheApi, 'write').mockResolvedValue(undefined);
    const idbReadSpy = vi
      .spyOn((transport as any).indexedDB, 'read')
      .mockImplementation(async (_key: unknown, opts: any) => ({
        dbName: opts?.dbName,
        storeName: opts?.storeName,
        encrypt: Boolean(opts?.encrypt),
        passphrase: opts?.passphrase ?? null,
        serializer: opts?.serializer ?? 'json',
      }));
    const cacheReadSpy = vi
      .spyOn((transport as any).cacheApi, 'read')
      .mockImplementation(async (_key: unknown, opts: any) => ({
        cacheName: opts?.cacheName,
      }));

    await transport.write(
      'ns-key',
      { v: 1 },
      { storageType: 'indexeddb', dbName: 'db-a', storeName: 'store-a' },
    );
    expect(postMessage).toHaveBeenLastCalledWith({
      type: 'write',
      key: 'ns-key',
      storageType: 'indexeddb',
      dbName: 'db-a',
      storeName: 'store-a',
    });

    await transport.write('ns-key', { v: 2 }, { storageType: 'cacheapi', cacheName: 'cache-a' });
    expect(postMessage).toHaveBeenLastCalledWith({
      type: 'write',
      key: 'ns-key',
      storageType: 'cacheapi',
      cacheName: 'cache-a',
    });

    const dbAPlain1 = vi.fn();
    const dbAPlain2 = vi.fn();
    const dbAEnc = vi.fn();
    const dbB = vi.fn();
    const cacheA = vi.fn();
    const cacheB = vi.fn();

    const unsubs = [
      transport.onChange('ns-key', dbAPlain1, {
        storageType: 'indexeddb',
        dbName: 'db-a',
        storeName: 'store-a',
      }),
      transport.onChange('ns-key', dbAPlain2, {
        storageType: 'indexeddb',
        dbName: 'db-a',
        storeName: 'store-a',
      }),
      transport.onChange('ns-key', dbAEnc, {
        storageType: 'indexeddb',
        dbName: 'db-a',
        storeName: 'store-a',
        encrypt: true,
        passphrase: 'secret-passphrase-1',
      }),
      transport.onChange('ns-key', dbB, {
        storageType: 'indexeddb',
        dbName: 'db-b',
        storeName: 'store-a',
      }),
      transport.onChange('ns-key', cacheA, { storageType: 'cacheapi', cacheName: 'cache-a' }),
      transport.onChange('ns-key', cacheB, { storageType: 'cacheapi', cacheName: 'cache-b' }),
    ];

    for (const listener of channelListeners) {
      listener({
        data: {
          type: 'write',
          key: 'ns-key',
          storageType: 'indexeddb',
          dbName: 'db-a',
          storeName: 'store-a',
        },
      } as MessageEvent);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));

    // 2 decode groups in db-a:store-a (plain coalesced + encrypted), 0 reads for db-b or cache
    expect(idbReadSpy).toHaveBeenCalledTimes(2);
    expect(cacheReadSpy).not.toHaveBeenCalled();
    expect(dbAPlain1).toHaveBeenCalledWith({
      dbName: 'db-a',
      storeName: 'store-a',
      encrypt: false,
      passphrase: null,
      serializer: 'json',
    });
    expect(dbAPlain2).toHaveBeenCalledWith({
      dbName: 'db-a',
      storeName: 'store-a',
      encrypt: false,
      passphrase: null,
      serializer: 'json',
    });
    expect(dbAEnc).toHaveBeenCalledWith({
      dbName: 'db-a',
      storeName: 'store-a',
      encrypt: true,
      passphrase: 'secret-passphrase-1',
      serializer: 'json',
    });
    expect(dbB).not.toHaveBeenCalled();
    expect(cacheA).not.toHaveBeenCalled();
    expect(cacheB).not.toHaveBeenCalled();

    // Cache API write only notifies cache-a
    for (const listener of channelListeners) {
      listener({
        data: {
          type: 'write',
          key: 'ns-key',
          storageType: 'cacheapi',
          cacheName: 'cache-a',
        },
      } as MessageEvent);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(cacheReadSpy).toHaveBeenCalledTimes(1);
    expect(cacheA).toHaveBeenCalledWith({ cacheName: 'cache-a' });
    expect(cacheB).not.toHaveBeenCalled();

    // Cache API delete only notifies cache-b
    for (const listener of channelListeners) {
      listener({
        data: {
          type: 'delete',
          key: 'ns-key',
          storageType: 'cacheapi',
          cacheName: 'cache-b',
        },
      } as MessageEvent);
    }
    expect(cacheB).toHaveBeenCalledWith(undefined);
    expect(cacheA).toHaveBeenCalledTimes(1);

    unsubs.forEach((u) => u());
  });

  it('should suppress same-origin same-tab broadcast echoes and omit origin from BroadcastChannel messages', async () => {
    const postMessage = vi.fn();
    class MockBroadcastChannel {
      postMessage = postMessage;
      close = vi.fn();
      addEventListener = vi.fn();
      removeEventListener = vi.fn();
    }
    vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const transport = TestBed.inject(LocalStorageTransport);

    vi.spyOn((transport as any).indexedDB, 'write').mockResolvedValue(undefined);
    vi.spyOn((transport as any).indexedDB, 'delete').mockResolvedValue(undefined);

    const writerCb = vi.fn();
    const siblingCb = vi.fn();
    const unsubWriter = transport.onChange('local-origin-key', writerCb, {
      storageType: 'indexeddb',
      origin: 'store-a',
    });
    const unsubSibling = transport.onChange('local-origin-key', siblingCb, {
      storageType: 'indexeddb',
      origin: 'store-b',
    });

    await transport.write(
      'local-origin-key',
      { count: 1 },
      { storageType: 'indexeddb', origin: 'store-a' },
    );
    expect(writerCb).not.toHaveBeenCalled();
    expect(siblingCb).toHaveBeenCalledWith({ count: 1 });
    expect(postMessage).toHaveBeenLastCalledWith({
      type: 'write',
      key: 'local-origin-key',
      storageType: 'indexeddb',
      dbName: 'ah_db',
      storeName: 'kv',
    });
    expect(postMessage.mock.lastCall?.[0]).not.toHaveProperty('origin');

    await transport.delete('local-origin-key', { storageType: 'indexeddb', origin: 'store-a' });
    expect(writerCb).not.toHaveBeenCalled();
    expect(siblingCb).toHaveBeenLastCalledWith(undefined);
    expect(postMessage.mock.lastCall?.[0]).not.toHaveProperty('origin');

    unsubWriter();
    unsubSibling();
  });

  it('should support readMany, writeMany, deleteMany, clear, keys, values, and entries with BroadcastChannel clear sync', async () => {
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

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const transport = TestBed.inject(LocalStorageTransport);

    vi.spyOn((transport as any).indexedDB, 'writeMany').mockResolvedValue(undefined);
    vi.spyOn((transport as any).indexedDB, 'readMany').mockResolvedValue(['v1', 'v2']);
    vi.spyOn((transport as any).indexedDB, 'deleteMany').mockResolvedValue(undefined);
    vi.spyOn((transport as any).indexedDB, 'clear').mockResolvedValue(undefined);
    vi.spyOn((transport as any).indexedDB, 'keys').mockResolvedValue(['k1', 'k2']);
    vi.spyOn((transport as any).indexedDB, 'values').mockResolvedValue(['v1', 'v2']);
    vi.spyOn((transport as any).indexedDB, 'entries').mockResolvedValue([
      ['k1', 'v1'],
      ['k2', 'v2'],
    ]);

    const opts = { storageType: 'indexeddb' as const, dbName: 'app-db', storeName: 'users' };
    const otherOpts = { storageType: 'indexeddb' as const, dbName: 'other-db', storeName: 'users' };
    const cb = vi.fn();
    const otherCb = vi.fn();
    const unsub = transport.onChange('k1', cb, opts);
    const unsubOther = transport.onChange('k1', otherCb, otherOpts);

    await transport.writeMany(
      [
        ['k1', 'v1'],
        ['k2', 'v2'],
      ],
      opts,
    );
    expect(cb).toHaveBeenCalledWith('v1');
    expect(otherCb).not.toHaveBeenCalled();

    expect(await transport.readMany(['k1', 'k2'], opts)).toEqual(['v1', 'v2']);
    expect(await transport.keys(opts)).toEqual(['k1', 'k2']);
    expect(await transport.values(opts)).toEqual(['v1', 'v2']);
    expect(await transport.entries(opts)).toEqual([
      ['k1', 'v1'],
      ['k2', 'v2'],
    ]);

    await transport.deleteMany(['k1', 'k2'], opts);
    expect(cb).toHaveBeenLastCalledWith(undefined);

    await transport.clear(opts);
    expect(postMessage).toHaveBeenLastCalledWith({
      type: 'clear',
      storageType: 'indexeddb',
      dbName: 'app-db',
      storeName: 'users',
    });
    expect(cb).toHaveBeenCalledTimes(3);
    expect(otherCb).not.toHaveBeenCalled();

    for (const listener of channelListeners) {
      listener({
        data: { type: 'clear', storageType: 'indexeddb', dbName: 'other-db', storeName: 'users' },
      } as MessageEvent);
    }
    expect(otherCb).toHaveBeenCalledTimes(1);
    expect(otherCb).toHaveBeenCalledWith(undefined);

    unsub();
    unsubOther();
  });

  it('should post 1 deduplicated BroadcastChannel message for writeMany/deleteMany, batch incoming readMany per group, and guard mid-read unsubscriptions', async () => {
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

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const transport = TestBed.inject(LocalStorageTransport);

    vi.spyOn((transport as any).indexedDB, 'writeMany').mockResolvedValue(undefined);
    vi.spyOn((transport as any).indexedDB, 'deleteMany').mockResolvedValue(undefined);
    let resolveDelayed!: (vals: unknown[]) => void;
    const idbReadManySpy = vi
      .spyOn((transport as any).indexedDB, 'readMany')
      .mockImplementation(async (keys: readonly string[], opts: any) => {
        if (opts?.dbName === 'delayed-db') {
          return new Promise<unknown[]>((resolve) => {
            resolveDelayed = resolve;
          });
        }
        return keys.map((k) => ({
          key: k,
          nested: { n: 1 },
          encrypt: Boolean(opts?.encrypt),
          passphrase: opts?.passphrase ?? null,
          serializer: opts?.serializer ?? 'json',
        }));
      });
    const idbReadSpy = vi.spyOn((transport as any).indexedDB, 'read');
    const cacheReadManySpy = vi
      .spyOn((transport as any).cacheApi, 'readMany')
      .mockImplementation(async (keys: readonly string[], opts: any) =>
        keys.map((k) => ({ key: k, cacheName: opts?.cacheName })),
      );

    const opts = { storageType: 'indexeddb' as const, dbName: 'batch-db', storeName: 's1' };

    // Empty batches do not post
    await transport.writeMany([], opts);
    await transport.deleteMany([], opts);
    expect(postMessage).not.toHaveBeenCalled();

    // Non-empty writeMany posts 1 deduplicated key-only message
    await transport.writeMany(
      [
        ['k1', { v: 1 }],
        ['k2', { v: 2 }],
        ['k1', { v: 3 }],
      ],
      opts,
    );
    expect(postMessage).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenLastCalledWith({
      type: 'writeMany',
      keys: ['k1', 'k2'],
      storageType: 'indexeddb',
      dbName: 'batch-db',
      storeName: 's1',
    });

    // Non-empty deleteMany posts 1 deduplicated message
    await transport.deleteMany(['k2', 'k1', 'k2'], opts);
    expect(postMessage).toHaveBeenCalledTimes(2);
    expect(postMessage).toHaveBeenLastCalledWith({
      type: 'deleteMany',
      keys: ['k2', 'k1'],
      storageType: 'indexeddb',
      dbName: 'batch-db',
      storeName: 's1',
    });

    // Incoming writeMany batches into 1 readMany per decode group
    const plainK1Received: Array<{ key: string; nested: { n: number } } | undefined> = [];
    const plainK1Mutator = vi.fn((val: { key: string; nested: { n: number } } | undefined) => {
      if (val) val.nested.n = 999;
    });
    const plainK2Cb = vi.fn();
    const encK1Cb = vi.fn();
    const cacheACb = vi.fn();
    const cacheBCb = vi.fn();

    const unsubs = [
      transport.onChange<{ key: string; nested: { n: number } }>('k1', plainK1Mutator, opts),
      transport.onChange<{ key: string; nested: { n: number } }>(
        'k1',
        (v) => plainK1Received.push(v),
        opts,
      ),
      transport.onChange('k2', plainK2Cb, opts),
      transport.onChange('k1', encK1Cb, { ...opts, encrypt: true, passphrase: 'p1' }),
      transport.onChange('k1', cacheACb, { storageType: 'cacheapi', cacheName: 'c1' }),
      transport.onChange('k1', cacheBCb, { storageType: 'cacheapi', cacheName: 'c2' }),
    ];

    for (const listener of channelListeners) {
      listener({
        data: {
          type: 'writeMany',
          keys: ['k1', 'k2', 'ignored'],
          storageType: 'indexeddb',
          dbName: 'batch-db',
          storeName: 's1',
        },
      } as MessageEvent);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(idbReadManySpy).toHaveBeenCalledTimes(2);
    expect(idbReadManySpy).toHaveBeenCalledWith(['k1', 'k2'], expect.any(Object));
    expect(idbReadSpy).not.toHaveBeenCalled();
    expect(plainK1Received[0]?.nested.n).toBe(1);
    expect(plainK2Cb).toHaveBeenCalledWith(expect.objectContaining({ key: 'k2' }));
    expect(encK1Cb).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'k1', encrypt: true, passphrase: 'p1' }),
    );
    expect(cacheACb).not.toHaveBeenCalled();

    // CacheAPI writeMany
    for (const listener of channelListeners) {
      listener({
        data: {
          type: 'writeMany',
          keys: ['k1'],
          storageType: 'cacheapi',
          cacheName: 'c1',
        },
      } as MessageEvent);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(cacheReadManySpy).toHaveBeenCalledTimes(1);
    expect(cacheACb).toHaveBeenCalledWith({ key: 'k1', cacheName: 'c1' });
    expect(cacheBCb).not.toHaveBeenCalled();

    // Incoming deleteMany performs 0 reads
    idbReadManySpy.mockClear();
    for (const listener of channelListeners) {
      listener({
        data: {
          type: 'deleteMany',
          keys: ['k1', 'k2'],
          storageType: 'indexeddb',
          dbName: 'batch-db',
          storeName: 's1',
        },
      } as MessageEvent);
    }
    expect(idbReadManySpy).not.toHaveBeenCalled();
    expect(idbReadSpy).not.toHaveBeenCalled();
    expect(plainK1Received[plainK1Received.length - 1]).toBeUndefined();
    expect(plainK2Cb).toHaveBeenLastCalledWith(undefined);

    // Mid-read unsubscription guard
    const unsubbedCb = vi.fn();
    const activeCb = vi.fn();
    const unsubD1 = transport.onChange('d1', unsubbedCb, {
      storageType: 'indexeddb',
      dbName: 'delayed-db',
    });
    const unsubD2 = transport.onChange('d2', activeCb, {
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
    unsubD1();
    resolveDelayed([{ ok: 1 }, { ok: 2 }]);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(unsubbedCb).not.toHaveBeenCalled();
    expect(activeCb).toHaveBeenCalledWith({ ok: 2 });

    unsubD2();
    unsubs.forEach((u) => u());
  });

  it('should run fallback readMany, writeMany, and deleteMany concurrently while serializing duplicate-key writes', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const transport = TestBed.inject(LocalStorageTransport);

    const store = new Map<string, unknown>();
    let readInFlight = 0;
    let maxReadInFlight = 0;
    let writeInFlight = 0;
    let maxWriteInFlight = 0;
    let deleteInFlight = 0;
    let maxDeleteInFlight = 0;
    const dupWriteOrder: unknown[] = [];

    const minimalTransport = {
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

    vi.spyOn(transport as any, 'resolveTransport').mockReturnValue(minimalTransport);

    await transport.writeMany(
      [
        ['dup', 'first'],
        ['a', 1],
        ['b', 2],
        ['dup', 'second'],
      ],
      { storageType: 'memory' },
    );
    expect(maxWriteInFlight).toBe(3);
    expect(dupWriteOrder).toEqual(['first', 'second']);
    expect(store.get('dup')).toBe('second');

    const values = await transport.readMany(['a', 'b', 'dup', 'missing'], {
      storageType: 'memory',
    });
    expect(values).toEqual([1, 2, 'second', undefined]);
    expect(maxReadInFlight).toBe(4);

    await transport.deleteMany(['a', 'b', 'dup'], { storageType: 'memory' });
    expect(maxDeleteInFlight).toBe(3);
    expect(store.size).toBe(0);
  });

  it('should delegate update() to the active transport, notify local broadcast listeners, and post a BroadcastChannel write message', async () => {
    const postMessage = vi.fn();
    class MockBroadcastChannel {
      postMessage = postMessage;
      close = vi.fn();
      addEventListener = vi.fn();
      removeEventListener = vi.fn();
    }
    vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const transport = TestBed.inject(LocalStorageTransport);

    let persisted: number | undefined;
    const idbUpdateSpy = vi
      .spyOn((transport as any).indexedDB, 'update')
      .mockImplementation(
        async (_key: string, updater: (current: number | undefined) => number) => {
          persisted = updater(persisted);
          return persisted;
        },
      );

    const opts = {
      storageType: 'indexeddb' as const,
      dbName: 'local-db',
      storeName: 'counters',
    };
    const writerCb = vi.fn();
    const siblingCb = vi.fn();
    const unsubWriter = transport.onChange<number>('hits', writerCb, { ...opts, origin: 'a' });
    const unsubSibling = transport.onChange<number>('hits', siblingCb, { ...opts, origin: 'b' });

    const next = await transport.update<number>('hits', (n = 0) => n + 1, {
      ...opts,
      origin: 'a',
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
      dbName: 'local-db',
      storeName: 'counters',
    });

    await expect(
      transport.update<number>(
        'hits',
        () => {
          throw new Error('local updater failed');
        },
        { ...opts, origin: 'a' },
      ),
    ).rejects.toThrow('local updater failed');
    expect(siblingCb).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenCalledTimes(1);

    unsubWriter();
    unsubSibling();
  });
});
