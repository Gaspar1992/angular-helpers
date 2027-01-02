import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { WorkerStorageTransport } from './worker.transport';
import {
  createStorageWorkerHandler,
  type StorageWorkerScope,
  type WorkerStorageRequest,
} from '@angular-helpers/storage/worker';
import { STORAGE_WORKER_FACTORY } from './storage.tokens';

describe('WorkerStorageTransport', () => {
  let mockWorker: any;
  let factory: () => Worker;
  let transport: WorkerStorageTransport;
  let lastMessageSent: any = null;

  beforeEach(() => {
    lastMessageSent = null;

    mockWorker = {
      postMessage: vi.fn((message: WorkerStorageRequest) => {
        lastMessageSent = message;
      }),
      onmessage: null,
      onerror: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      terminate: vi.fn(),
    };

    factory = () => mockWorker as unknown as Worker;
    transport = WorkerStorageTransport.create(factory);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should initialize via Angular injection context with STORAGE_WORKER_FACTORY token', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: STORAGE_WORKER_FACTORY, useValue: factory }],
    });

    const injectedTransport = TestBed.inject(WorkerStorageTransport);
    expect((injectedTransport as any).worker).toBeDefined();
  });

  it('should throw error when read/write/delete called without worker factory', () => {
    const noWorkerTransport = new WorkerStorageTransport();

    expect(() => noWorkerTransport.read('key')).toThrow(
      /STORAGE_WORKER_FACTORY token must be provided/,
    );
    expect(() => noWorkerTransport.write('key', 'val')).toThrow(
      /STORAGE_WORKER_FACTORY token must be provided/,
    );
    expect(() => noWorkerTransport.delete('key')).toThrow(
      /STORAGE_WORKER_FACTORY token must be provided/,
    );
  });

  it('should throw error if worker factory returns null or undefined', () => {
    const nullFactoryTransport = WorkerStorageTransport.create(() => null as any);

    expect(() => nullFactoryTransport.read('key')).toThrow(/Worker environment is not available/);
  });

  it('should send a read message to the worker with a unique ID and resolve on success response', async () => {
    const readPromise = transport.read('user_1', { serializer: 'toon' });

    expect(mockWorker.postMessage).toHaveBeenCalled();
    expect(lastMessageSent).toBeDefined();
    expect(lastMessageSent.type).toBe('read');
    expect(lastMessageSent.key).toBe('user_1');
    expect(lastMessageSent.options.serializer).toBe('toon');
    expect('useToon' in lastMessageSent.options).toBe(false);
    expect(lastMessageSent.requestId).toBeDefined();

    const requestId = lastMessageSent.requestId;
    mockWorker.onmessage({
      data: {
        type: 'response',
        requestId,
        payload: { id: 1, name: 'Gaston' },
      },
    } as MessageEvent);

    const result = await readPromise;
    expect(result).toEqual({ id: 1, name: 'Gaston' });
  });

  it('should reject read promise if worker response contains error', async () => {
    const readPromise = transport.read('user_err');
    const requestId = lastMessageSent.requestId;

    mockWorker.onmessage({
      data: {
        type: 'response',
        requestId,
        error: 'Database is locked',
      },
    } as MessageEvent);

    await expect(readPromise).rejects.toThrow('Database is locked');
  });

  it('should bubble up error message from the worker if action fails', async () => {
    const readPromise = transport.read('user_2');

    const requestId = lastMessageSent.requestId;
    mockWorker.onmessage({
      data: {
        type: 'error',
        requestId,
        error: 'Database connection failed',
      },
    } as MessageEvent);

    await expect(readPromise).rejects.toThrow('Database connection failed');
  });

  it('should bubble up error with fallback message from worker.onerror if message is empty', async () => {
    const readPromise = transport.read('user_3');

    mockWorker.onerror({
      message: '',
    } as ErrorEvent);

    await expect(readPromise).rejects.toThrow('Worker syntax or runtime error');
  });

  it('should support write action and resolve upon success', async () => {
    const writePromise = transport.write('user_4', { role: 'admin' }, { serializer: 'toon' });

    expect(lastMessageSent.type).toBe('write');
    expect(lastMessageSent.key).toBe('user_4');
    expect(lastMessageSent.payload).toEqual({ role: 'admin' });
    expect(lastMessageSent.options.serializer).toBe('toon');
    expect('useToon' in lastMessageSent.options).toBe(false);

    const requestId = lastMessageSent.requestId;
    mockWorker.onmessage({
      data: {
        type: 'response',
        requestId,
      },
    } as MessageEvent);

    await expect(writePromise).resolves.toBeUndefined();
  });

  it('should support delete action and resolve upon success', async () => {
    const deletePromise = transport.delete('user_5');

    expect(lastMessageSent.type).toBe('delete');
    expect(lastMessageSent.key).toBe('user_5');

    const requestId = lastMessageSent.requestId;
    mockWorker.onmessage({
      data: {
        type: 'response',
        requestId,
      },
    } as MessageEvent);

    await expect(deletePromise).resolves.toBeUndefined();
  });

  it('should trigger onChange callbacks when receiving multi-tab change event from the worker', () => {
    const callback1 = vi.fn();
    const callback2 = vi.fn();

    const unsubscribe1 = transport.onChange('theme', callback1);
    const unsubscribe2 = transport.onChange('theme', callback2);

    mockWorker.onmessage({
      data: {
        type: 'change',
        key: 'theme',
        payload: 'cyber-dark',
      },
    } as MessageEvent);

    expect(callback1).toHaveBeenCalledWith('cyber-dark');
    expect(callback2).toHaveBeenCalledWith('cyber-dark');

    unsubscribe1();
    mockWorker.onmessage({
      data: {
        type: 'change',
        key: 'theme',
        payload: 'cyber-light',
      },
    } as MessageEvent);

    expect(callback1).toHaveBeenCalledTimes(1);
    expect(callback2).toHaveBeenCalledWith('cyber-light');

    unsubscribe2();
    // After all unsubscribed, map cleaned up
    expect((transport as any).changeCallbacks.has('theme')).toBe(false);
  });

  it('should fallback to Math.random ID generation if crypto.randomUUID is not defined', async () => {
    const origCrypto = globalThis.crypto;
    Object.defineProperty(globalThis, 'crypto', {
      value: undefined,
      configurable: true,
      writable: true,
    });

    const readPromise = transport.read('math_random_key');
    expect(lastMessageSent.requestId).toBeDefined();

    mockWorker.onmessage({
      data: {
        type: 'response',
        requestId: lastMessageSent.requestId,
        payload: 'ok',
      },
    } as MessageEvent);

    expect(await readPromise).toBe('ok');

    Object.defineProperty(globalThis, 'crypto', {
      value: origCrypto,
      configurable: true,
      writable: true,
    });
  });

  it('should fallback to crypto.getRandomValues when crypto.randomUUID is not defined', async () => {
    const origRandomUUID = globalThis.crypto.randomUUID;
    Object.defineProperty(globalThis.crypto, 'randomUUID', {
      value: undefined,
      configurable: true,
      writable: true,
    });

    try {
      const readPromise = transport.read('random_values_key');
      expect(lastMessageSent.requestId).toMatch(/^[0-9a-f]{32}$/);

      mockWorker.onmessage({
        data: {
          type: 'response',
          requestId: lastMessageSent.requestId,
          payload: 'ok',
        },
      } as MessageEvent);

      expect(await readPromise).toBe('ok');
    } finally {
      Object.defineProperty(globalThis.crypto, 'randomUUID', {
        value: origRandomUUID,
        configurable: true,
        writable: true,
      });
    }
  });

  it('should forward custom passphrase in options when encrypt is enabled', async () => {
    const customTransport = WorkerStorageTransport.create(factory, 'custom-secret-passphrase');
    const writePromise = customTransport.write('sec_key', { token: 'abc' }, { encrypt: true });

    expect(lastMessageSent.options.passphrase).toBe('custom-secret-passphrase');

    mockWorker.onmessage({
      data: {
        type: 'response',
        requestId: lastMessageSent.requestId,
      },
    } as MessageEvent);

    await expect(writePromise).resolves.toBeUndefined();
  });

  it('should strip non-cloneable function hooks from options before calling worker.postMessage', async () => {
    const inlineSerializer = {
      read: (raw: string) => raw,
      write: (val: string) => val,
    };
    const validator = (d: unknown): d is string => typeof d === 'string';
    const mergeDefaults = (s: string, _d: string) => s;
    const migrate = (raw: unknown, _version: number) => String(raw);

    const writePromise = transport.write('fn_key', 'payload', {
      serializer: inlineSerializer,
      validator,
      mergeDefaults,
      prefix: 'app',
      removeOnNull: true,
      ttl: 60_000,
      version: 2,
      migrate,
    });

    expect(() => structuredClone(lastMessageSent)).not.toThrow();
    expect(lastMessageSent.options.serializer).toBe('json');
    expect(lastMessageSent.options.prefix).toBe('app');
    expect('validator' in lastMessageSent.options).toBe(false);
    expect('mergeDefaults' in lastMessageSent.options).toBe(false);
    expect('removeOnNull' in lastMessageSent.options).toBe(false);
    expect('ttl' in lastMessageSent.options).toBe(false);
    expect('version' in lastMessageSent.options).toBe(false);
    expect('migrate' in lastMessageSent.options).toBe(false);

    mockWorker.onmessage({
      data: { type: 'response', requestId: lastMessageSent.requestId },
    } as MessageEvent);
    await expect(writePromise).resolves.toBeUndefined();
  });

  it('should notify same-tab onChange callbacks after write and delete resolve, isolate errors, clone payloads, and skip on failure', async () => {
    const received1: Array<{ count: number } | undefined> = [];
    const received2: Array<{ count: number } | undefined> = [];
    const throwingCb = vi.fn(() => {
      throw new Error('worker subscriber failure');
    });

    const unsub1 = transport.onChange<{ count: number }>('worker_same_tab', (val) => {
      if (val) {
        val.count = 999;
      }
      received1.push(val);
    });
    const unsubThrow = transport.onChange('worker_same_tab', throwingCb);
    const unsub2 = transport.onChange<{ count: number }>('worker_same_tab', (val) =>
      received2.push(val),
    );

    // Notified only after write resolves
    const payload = { count: 10 };
    const writePromise = transport.write('worker_same_tab', payload);
    expect(received2).toHaveLength(0);

    mockWorker.onmessage({
      data: { type: 'response', requestId: lastMessageSent.requestId },
    } as MessageEvent);
    await writePromise;

    expect(throwingCb).toHaveBeenCalledTimes(1);
    expect(received2).toEqual([{ count: 10 }]);
    expect(payload.count).toBe(10);

    // Rejected write must NOT notify listeners
    const failedWrite = transport.write('worker_same_tab', { count: 20 });
    mockWorker.onmessage({
      data: { type: 'error', requestId: lastMessageSent.requestId, error: 'Write failed' },
    } as MessageEvent);
    await expect(failedWrite).rejects.toThrow('Write failed');
    expect(received2).toHaveLength(1);

    // Delete notifies with undefined after resolving
    const deletePromise = transport.delete('worker_same_tab');
    expect(received2).toHaveLength(1);
    mockWorker.onmessage({
      data: { type: 'response', requestId: lastMessageSent.requestId },
    } as MessageEvent);
    await deletePromise;

    expect(received2).toEqual([{ count: 10 }, undefined]);

    unsub1();
    unsubThrow();
    unsub2();
  });

  it('should filter onChange callbacks by storageType, dbName, storeName, and cacheName', () => {
    const defaultIdbCb = vi.fn();
    const explicitDefaultIdbCb = vi.fn();
    const customDbCb = vi.fn();
    const customStoreCb = vi.fn();
    const defaultCacheCb = vi.fn();
    const customCacheCb = vi.fn();

    const unsubs = [
      transport.onChange('shared', defaultIdbCb),
      transport.onChange('shared', explicitDefaultIdbCb, {
        storageType: 'indexeddb',
        dbName: 'ah_db',
        storeName: 'kv',
      }),
      transport.onChange('shared', customDbCb, {
        storageType: 'indexeddb',
        dbName: 'tenant-a',
      }),
      transport.onChange('shared', customStoreCb, {
        storageType: 'indexeddb',
        dbName: 'ah_db',
        storeName: 'prefs',
      }),
      transport.onChange('shared', defaultCacheCb, {
        storageType: 'cacheapi',
      }),
      transport.onChange('shared', customCacheCb, {
        storageType: 'cacheapi',
        cacheName: 'v2-cache',
      }),
    ];

    // Event for default IndexedDB matches both implicit and explicit default subscribers
    mockWorker.onmessage({
      data: {
        type: 'change',
        key: 'shared',
        payload: 'idb-default',
        storageType: 'indexeddb',
        dbName: 'ah_db',
        storeName: 'kv',
      },
    } as MessageEvent);

    expect(defaultIdbCb).toHaveBeenCalledTimes(1);
    expect(defaultIdbCb).toHaveBeenCalledWith('idb-default');
    expect(explicitDefaultIdbCb).toHaveBeenCalledTimes(1);
    expect(explicitDefaultIdbCb).toHaveBeenCalledWith('idb-default');
    expect(customDbCb).not.toHaveBeenCalled();
    expect(customStoreCb).not.toHaveBeenCalled();
    expect(defaultCacheCb).not.toHaveBeenCalled();
    expect(customCacheCb).not.toHaveBeenCalled();

    // Event for custom dbName only notifies matching dbName subscriber
    mockWorker.onmessage({
      data: {
        type: 'change',
        key: 'shared',
        payload: 'tenant-a-val',
        storageType: 'indexeddb',
        dbName: 'tenant-a',
        storeName: 'kv',
      },
    } as MessageEvent);

    expect(customDbCb).toHaveBeenCalledTimes(1);
    expect(customDbCb).toHaveBeenCalledWith('tenant-a-val');
    expect(defaultIdbCb).toHaveBeenCalledTimes(1);
    expect(customStoreCb).not.toHaveBeenCalled();

    // Event for custom storeName only notifies matching storeName subscriber
    mockWorker.onmessage({
      data: {
        type: 'change',
        key: 'shared',
        payload: 'prefs-val',
        storageType: 'indexeddb',
        dbName: 'ah_db',
        storeName: 'prefs',
      },
    } as MessageEvent);

    expect(customStoreCb).toHaveBeenCalledTimes(1);
    expect(customStoreCb).toHaveBeenCalledWith('prefs-val');
    expect(defaultIdbCb).toHaveBeenCalledTimes(1);

    // Event for default Cache API matches implicit default cacheName only
    mockWorker.onmessage({
      data: {
        type: 'change',
        key: 'shared',
        payload: 'cache-default',
        storageType: 'cacheapi',
        cacheName: 'ah_cache',
      },
    } as MessageEvent);

    expect(defaultCacheCb).toHaveBeenCalledTimes(1);
    expect(defaultCacheCb).toHaveBeenCalledWith('cache-default');
    expect(customCacheCb).not.toHaveBeenCalled();
    expect(defaultIdbCb).toHaveBeenCalledTimes(1);

    // Event for custom cacheName matches only custom cacheName subscriber
    mockWorker.onmessage({
      data: {
        type: 'change',
        key: 'shared',
        payload: 'cache-v2',
        storageType: 'cacheapi',
        cacheName: 'v2-cache',
      },
    } as MessageEvent);

    expect(customCacheCb).toHaveBeenCalledTimes(1);
    expect(customCacheCb).toHaveBeenCalledWith('cache-v2');
    expect(defaultCacheCb).toHaveBeenCalledTimes(1);

    // Legacy event omitting namespace fields notifies all subscribers on key
    mockWorker.onmessage({
      data: {
        type: 'change',
        key: 'shared',
        payload: 'legacy-broadcast',
      },
    } as MessageEvent);

    expect(defaultIdbCb).toHaveBeenLastCalledWith('legacy-broadcast');
    expect(explicitDefaultIdbCb).toHaveBeenLastCalledWith('legacy-broadcast');
    expect(customDbCb).toHaveBeenLastCalledWith('legacy-broadcast');
    expect(customStoreCb).toHaveBeenLastCalledWith('legacy-broadcast');
    expect(defaultCacheCb).toHaveBeenLastCalledWith('legacy-broadcast');
    expect(customCacheCb).toHaveBeenLastCalledWith('legacy-broadcast');

    unsubs.forEach((u) => u());
  });

  it('should strip origin before postMessage and suppress same-origin local echoes while delivering sibling and cross-tab changes', async () => {
    mockWorker.postMessage.mockImplementation((msg: any) => {
      setTimeout(() => {
        mockWorker.onmessage({
          data: { type: 'response', requestId: msg.requestId },
        } as MessageEvent);
      }, 0);
    });

    const writerCb = vi.fn();
    const siblingCb = vi.fn();
    const untaggedCb = vi.fn();

    const unsubWriter = transport.onChange('worker-origin', writerCb, {
      storageType: 'indexeddb',
      origin: 'store-a',
    });
    const unsubSibling = transport.onChange('worker-origin', siblingCb, {
      storageType: 'indexeddb',
      origin: 'store-b',
    });
    const unsubUntagged = transport.onChange('worker-origin', untaggedCb, {
      storageType: 'indexeddb',
    });

    await transport.write(
      'worker-origin',
      { v: 1 },
      { storageType: 'indexeddb', origin: 'store-a' },
    );

    const writeMsg = mockWorker.postMessage.mock.calls.at(-1)?.[0];
    expect(writeMsg.options).not.toHaveProperty('origin');
    expect(writerCb).not.toHaveBeenCalled();
    expect(siblingCb).toHaveBeenCalledWith({ v: 1 });
    expect(untaggedCb).toHaveBeenCalledWith({ v: 1 });

    await transport.delete('worker-origin', { storageType: 'indexeddb', origin: 'store-a' });
    const deleteMsg = mockWorker.postMessage.mock.calls.at(-1)?.[0];
    expect(deleteMsg.options).not.toHaveProperty('origin');
    expect(writerCb).not.toHaveBeenCalled();
    expect(siblingCb).toHaveBeenLastCalledWith(undefined);
    expect(untaggedCb).toHaveBeenLastCalledWith(undefined);

    // Cross-tab change message from worker still delivers to all listeners including writer
    mockWorker.onmessage({
      data: {
        type: 'change',
        key: 'worker-origin',
        payload: { v: 2 },
        storageType: 'indexeddb',
      },
    } as MessageEvent);
    expect(writerCb).toHaveBeenCalledWith({ v: 2 });

    unsubWriter();
    unsubSibling();
    unsubUntagged();
  });

  it('should post ArrayBuffer, Uint8Array, and nested binary payloads without a transfer list', async () => {
    const rawBuffer = new Uint8Array([1, 2, 3, 4]).buffer;
    const rawWrite = transport.write('bin_array_buffer', rawBuffer);

    expect(mockWorker.postMessage).toHaveBeenCalledTimes(1);
    expect(mockWorker.postMessage.mock.calls[0]).toHaveLength(1);
    expect(lastMessageSent.payload).toBe(rawBuffer);

    mockWorker.onmessage({
      data: { type: 'response', requestId: lastMessageSent.requestId },
    } as MessageEvent);
    await expect(rawWrite).resolves.toBeUndefined();

    const typedArray = new Uint8Array([5, 6, 7, 8]);
    const typedWrite = transport.write('bin_uint8_array', typedArray);

    expect(mockWorker.postMessage).toHaveBeenCalledTimes(2);
    expect(mockWorker.postMessage.mock.calls[1]).toHaveLength(1);
    expect(lastMessageSent.payload).toBe(typedArray);

    mockWorker.onmessage({
      data: { type: 'response', requestId: lastMessageSent.requestId },
    } as MessageEvent);
    await expect(typedWrite).resolves.toBeUndefined();

    const nestedPayload = {
      label: 'nested',
      raw: new Uint8Array([9, 10]).buffer,
      view: new Uint8Array([11, 12, 13]),
    };
    const nestedWrite = transport.write('bin_nested', nestedPayload);

    expect(mockWorker.postMessage).toHaveBeenCalledTimes(3);
    expect(mockWorker.postMessage.mock.calls[2]).toHaveLength(1);
    expect(lastMessageSent.payload).toBe(nestedPayload);

    mockWorker.onmessage({
      data: { type: 'response', requestId: lastMessageSent.requestId },
    } as MessageEvent);
    await expect(nestedWrite).resolves.toBeUndefined();
  });

  it('should keep caller binary buffers attached with intact bytes under browser structuredClone transfer semantics', async () => {
    const receivedByWorker: WorkerStorageRequest[] = [];
    const transferringWorker: any = {
      postMessage: vi.fn((message: WorkerStorageRequest, transfer?: Transferable[]) => {
        const cloned = structuredClone(message, transfer ? { transfer } : undefined);
        receivedByWorker.push(cloned);
        queueMicrotask(() => {
          transferringWorker.onmessage?.({
            data: { type: 'response', requestId: cloned.requestId },
          } as MessageEvent);
        });
      }),
      onmessage: null,
      onerror: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      terminate: vi.fn(),
    };

    const cloneTransport = WorkerStorageTransport.create(
      () => transferringWorker as unknown as Worker,
    );

    const rawBuffer = new Uint8Array([10, 20, 30, 40]).buffer;
    await cloneTransport.write('raw_buf', rawBuffer);

    expect(rawBuffer.byteLength).toBe(4);
    expect(Array.from(new Uint8Array(rawBuffer))).toEqual([10, 20, 30, 40]);
    expect(Array.from(new Uint8Array(receivedByWorker[0].payload as ArrayBuffer))).toEqual([
      10, 20, 30, 40,
    ]);

    const uint8 = new Uint8Array([42, 43, 44]);
    await cloneTransport.write('typed_buf', uint8);

    expect(uint8.byteLength).toBe(3);
    expect(uint8.buffer.byteLength).toBe(3);
    expect(Array.from(uint8)).toEqual([42, 43, 44]);
    expect(Array.from(receivedByWorker[1].payload as Uint8Array)).toEqual([42, 43, 44]);

    const nested = {
      id: 'blob-1',
      raw: new Uint8Array([1, 3, 5]).buffer,
      view: new Uint8Array([2, 4, 6]),
    };
    await cloneTransport.write('nested_buf', nested);

    expect(nested.raw.byteLength).toBe(3);
    expect(Array.from(new Uint8Array(nested.raw))).toEqual([1, 3, 5]);
    expect(nested.view.byteLength).toBe(3);
    expect(Array.from(nested.view)).toEqual([2, 4, 6]);
    const workerNested = receivedByWorker[2].payload as typeof nested;
    expect(Array.from(new Uint8Array(workerNested.raw))).toEqual([1, 3, 5]);
    expect(Array.from(workerNested.view)).toEqual([2, 4, 6]);
  });

  it('should deliver valid isolated binary clones to same-tab onChange subscribers after write', async () => {
    const transferringWorker: any = {
      postMessage: vi.fn((message: WorkerStorageRequest, transfer?: Transferable[]) => {
        const cloned = structuredClone(message, transfer ? { transfer } : undefined);
        queueMicrotask(() => {
          transferringWorker.onmessage?.({
            data: { type: 'response', requestId: cloned.requestId },
          } as MessageEvent);
        });
      }),
      onmessage: null,
      onerror: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      terminate: vi.fn(),
    };

    const cloneTransport = WorkerStorageTransport.create(
      () => transferringWorker as unknown as Worker,
    );

    const subscriber1Values: Array<Uint8Array | undefined> = [];
    const subscriber2Values: Array<Uint8Array | undefined> = [];

    const unsub1 = cloneTransport.onChange<Uint8Array>('binary_sync', (val) => {
      subscriber1Values.push(val);
      if (val) {
        val[0] = 255;
      }
    });
    const unsub2 = cloneTransport.onChange<Uint8Array>('binary_sync', (val) => {
      subscriber2Values.push(val);
    });

    const written = new Uint8Array([7, 8, 9]);
    await cloneTransport.write('binary_sync', written);

    expect(written.byteLength).toBe(3);
    expect(Array.from(written)).toEqual([7, 8, 9]);

    expect(subscriber1Values).toHaveLength(1);
    expect(ArrayBuffer.isView(subscriber1Values[0])).toBe(true);
    expect(Object.prototype.toString.call(subscriber1Values[0])).toBe('[object Uint8Array]');
    expect(subscriber1Values[0]!.byteLength).toBe(3);
    expect(subscriber1Values[0]).not.toBe(written);
    expect(Array.from(subscriber1Values[0]!)).toEqual([255, 8, 9]);

    expect(subscriber2Values).toHaveLength(1);
    expect(ArrayBuffer.isView(subscriber2Values[0])).toBe(true);
    expect(Object.prototype.toString.call(subscriber2Values[0])).toBe('[object Uint8Array]');
    expect(subscriber2Values[0]!.byteLength).toBe(3);
    expect(subscriber2Values[0]).not.toBe(written);
    expect(subscriber2Values[0]).not.toBe(subscriber1Values[0]);
    expect(Array.from(subscriber2Values[0]!)).toEqual([7, 8, 9]);

    unsub1();
    unsub2();
  });

  it('should execute readMany, writeMany, deleteMany, clear, keys, values, and entries in a single postMessage each', async () => {
    const readManyPromise = transport.readMany<number>(['a', 'b'], { serializer: 'toon' });
    expect(mockWorker.postMessage).toHaveBeenCalledTimes(1);
    expect(lastMessageSent.type).toBe('readMany');
    expect(lastMessageSent.keys).toEqual(['a', 'b']);
    expect(lastMessageSent.options.serializer).toBe('toon');
    expect('useToon' in lastMessageSent.options).toBe(false);
    mockWorker.onmessage({
      data: { type: 'response', requestId: lastMessageSent.requestId, payload: [1, 2] },
    } as MessageEvent);
    expect(await readManyPromise).toEqual([1, 2]);

    const cbA = vi.fn();
    const cbB = vi.fn();
    const cbOtherNs = vi.fn();
    const unsubA = transport.onChange('a', cbA, { dbName: 'db1', storeName: 's1' });
    const unsubB = transport.onChange('b', cbB, { dbName: 'db1', storeName: 's1' });
    const unsubOther = transport.onChange('a', cbOtherNs, { dbName: 'db2', storeName: 's1' });

    const writeManyPromise = transport.writeMany(
      [
        ['a', { v: 10 }],
        ['b', { v: 20 }],
      ],
      { dbName: 'db1', storeName: 's1' },
    );
    expect(mockWorker.postMessage).toHaveBeenCalledTimes(2);
    expect(lastMessageSent.type).toBe('writeMany');
    mockWorker.onmessage({
      data: { type: 'response', requestId: lastMessageSent.requestId },
    } as MessageEvent);
    await writeManyPromise;
    expect(cbA).toHaveBeenCalledWith({ v: 10 });
    expect(cbB).toHaveBeenCalledWith({ v: 20 });
    expect(cbOtherNs).not.toHaveBeenCalled();

    const deleteManyPromise = transport.deleteMany(['a', 'b'], { dbName: 'db1', storeName: 's1' });
    expect(mockWorker.postMessage).toHaveBeenCalledTimes(3);
    expect(lastMessageSent.type).toBe('deleteMany');
    expect(lastMessageSent.keys).toEqual(['a', 'b']);
    mockWorker.onmessage({
      data: { type: 'response', requestId: lastMessageSent.requestId },
    } as MessageEvent);
    await deleteManyPromise;
    expect(cbA).toHaveBeenLastCalledWith(undefined);
    expect(cbB).toHaveBeenLastCalledWith(undefined);
    expect(cbOtherNs).not.toHaveBeenCalled();

    const clearPromise = transport.clear({ dbName: 'db1', storeName: 's1' });
    expect(mockWorker.postMessage).toHaveBeenCalledTimes(4);
    expect(lastMessageSent.type).toBe('clear');
    mockWorker.onmessage({
      data: { type: 'response', requestId: lastMessageSent.requestId },
    } as MessageEvent);
    await clearPromise;
    expect(cbA).toHaveBeenCalledTimes(3);
    expect(cbB).toHaveBeenCalledTimes(3);
    expect(cbOtherNs).not.toHaveBeenCalled();

    // Cross-tab clear event from worker only notifies matching namespace
    mockWorker.onmessage({
      data: { type: 'clear', storageType: 'indexeddb', dbName: 'db2', storeName: 's1' },
    } as MessageEvent);
    expect(cbOtherNs).toHaveBeenCalledTimes(1);
    expect(cbOtherNs).toHaveBeenCalledWith(undefined);
    expect(cbA).toHaveBeenCalledTimes(3);

    const keysPromise = transport.keys({ dbName: 'db1', storeName: 's1' });
    expect(mockWorker.postMessage).toHaveBeenCalledTimes(5);
    expect(lastMessageSent.type).toBe('keys');
    mockWorker.onmessage({
      data: { type: 'response', requestId: lastMessageSent.requestId, payload: ['x', 'y'] },
    } as MessageEvent);
    expect(await keysPromise).toEqual(['x', 'y']);

    const valuesPromise = transport.values<string>();
    expect(mockWorker.postMessage).toHaveBeenCalledTimes(6);
    expect(lastMessageSent.type).toBe('values');
    mockWorker.onmessage({
      data: { type: 'response', requestId: lastMessageSent.requestId, payload: ['v1', 'v2'] },
    } as MessageEvent);
    expect(await valuesPromise).toEqual(['v1', 'v2']);

    const entriesPromise = transport.entries<number>();
    expect(mockWorker.postMessage).toHaveBeenCalledTimes(7);
    expect(lastMessageSent.type).toBe('entries');
    mockWorker.onmessage({
      data: {
        type: 'response',
        requestId: lastMessageSent.requestId,
        payload: [
          ['x', 1],
          ['y', 2],
        ],
      },
    } as MessageEvent);
    expect(await entriesPromise).toEqual([
      ['x', 1],
      ['y', 2],
    ]);

    unsubA();
    unsubB();
    unsubOther();
  });

  it('should dispatch changeMany worker messages through notifyChangeListeners with namespace filtering, cloning, and error isolation', () => {
    const receivedA1: Array<{ nested: { v: number } } | undefined> = [];
    const receivedA2: Array<{ nested: { v: number } } | undefined> = [];
    const throwingCb = vi.fn(() => {
      throw new Error('batch listener error');
    });
    const receivedB = vi.fn();
    const otherDbCb = vi.fn();

    const unsubA1 = transport.onChange<{ nested: { v: number } }>(
      'a',
      (val) => {
        if (val) val.nested.v = 999;
        receivedA1.push(val);
      },
      { storageType: 'indexeddb', dbName: 'db1', storeName: 's1' },
    );
    const unsubThrow = transport.onChange('a', throwingCb, {
      storageType: 'indexeddb',
      dbName: 'db1',
      storeName: 's1',
    });
    const unsubA2 = transport.onChange<{ nested: { v: number } }>(
      'a',
      (val) => receivedA2.push(val),
      { storageType: 'indexeddb', dbName: 'db1', storeName: 's1' },
    );
    const unsubB = transport.onChange('b', receivedB, {
      storageType: 'indexeddb',
      dbName: 'db1',
      storeName: 's1',
    });
    const unsubOther = transport.onChange('a', otherDbCb, {
      storageType: 'indexeddb',
      dbName: 'db2',
      storeName: 's1',
    });

    mockWorker.onmessage({
      data: {
        type: 'changeMany',
        changes: [
          { key: 'a', payload: { nested: { v: 1 } } },
          { key: 'b', payload: 'hello' },
        ],
        storageType: 'indexeddb',
        dbName: 'db1',
        storeName: 's1',
      },
    } as MessageEvent);

    expect(throwingCb).toHaveBeenCalledTimes(1);
    expect(receivedA2).toEqual([{ nested: { v: 1 } }]);
    expect(receivedB).toHaveBeenCalledWith('hello');
    expect(otherDbCb).not.toHaveBeenCalled();

    // Batch deletion (payload: undefined)
    mockWorker.onmessage({
      data: {
        type: 'changeMany',
        changes: [
          { key: 'a', payload: undefined },
          { key: 'b', payload: undefined },
        ],
        storageType: 'indexeddb',
        dbName: 'db1',
        storeName: 's1',
      },
    } as MessageEvent);

    expect(receivedA2).toEqual([{ nested: { v: 1 } }, undefined]);
    expect(receivedB).toHaveBeenLastCalledWith(undefined);
    expect(otherDbCb).not.toHaveBeenCalled();

    unsubA1();
    unsubThrow();
    unsubA2();
    unsubB();
    unsubOther();
  });

  it('should serialize concurrent update() calls across worker read, main-thread updater, and worker write', async () => {
    const workerStore = new Map<string, unknown>();
    const actionLog: string[] = [];
    const statefulWorker: any = {
      postMessage: vi.fn((message: WorkerStorageRequest) => {
        actionLog.push(`${message.type}:${message.key}`);
        setTimeout(() => {
          if (message.type === 'read' && message.key) {
            statefulWorker.onmessage?.({
              data: {
                type: 'response',
                requestId: message.requestId,
                payload: workerStore.get(message.key),
              },
            } as MessageEvent);
          } else if (message.type === 'write' && message.key) {
            workerStore.set(message.key, message.payload);
            statefulWorker.onmessage?.({
              data: { type: 'response', requestId: message.requestId },
            } as MessageEvent);
          }
        }, 2);
      }),
      onmessage: null,
      onerror: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      terminate: vi.fn(),
    };

    const workerTransport = WorkerStorageTransport.create(
      () => statefulWorker as unknown as Worker,
    );
    const onChangeCb = vi.fn();
    const unsub = workerTransport.onChange<number>('worker-hits', onChangeCb, {
      storageType: 'indexeddb',
      dbName: 'wdb',
      storeName: 'wstore',
    });

    const results = await Promise.all(
      Array.from({ length: 6 }, () =>
        workerTransport.update<number>('worker-hits', (n = 0) => n + 1, {
          storageType: 'indexeddb',
          dbName: 'wdb',
          storeName: 'wstore',
        }),
      ),
    );

    expect(results).toEqual([1, 2, 3, 4, 5, 6]);
    expect(workerStore.get('worker-hits')).toBe(6);
    expect(onChangeCb).toHaveBeenCalledTimes(6);
    expect(onChangeCb).toHaveBeenLastCalledWith(6);
    // Strict alternating read -> write pairs confirm serialization
    expect(actionLog).toEqual([
      'read:worker-hits',
      'write:worker-hits',
      'read:worker-hits',
      'write:worker-hits',
      'read:worker-hits',
      'write:worker-hits',
      'read:worker-hits',
      'write:worker-hits',
      'read:worker-hits',
      'write:worker-hits',
      'read:worker-hits',
      'write:worker-hits',
    ]);

    // Updater error skips write, releases lock, and allows subsequent update
    await expect(
      workerTransport.update<number>(
        'worker-hits',
        () => {
          throw new Error('worker updater boom');
        },
        { storageType: 'indexeddb', dbName: 'wdb', storeName: 'wstore' },
      ),
    ).rejects.toThrow('worker updater boom');
    expect(workerStore.get('worker-hits')).toBe(6);
    expect(
      await workerTransport.update<number>('worker-hits', (n = 0) => n + 4, {
        storageType: 'indexeddb',
        dbName: 'wdb',
        storeName: 'wstore',
      }),
    ).toBe(10);

    unsub();
  });

  it('should round-trip binary ArrayBuffer and Uint8Array values through WorkerStorageTransport and createStorageWorkerHandler with detectTransferables', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);

    const storeMap = new Map<string, unknown>();
    const dbHandle: any = {
      version: 1,
      objectStoreNames: { contains: vi.fn(() => true) },
      transaction: vi.fn((_storeName: string, mode: IDBTransactionMode = 'readonly') => {
        const staged = mode === 'readwrite' ? new Map(storeMap) : storeMap;
        let pending = 0;

        const tx: any = {
          error: null,
          oncomplete: null,
          onerror: null,
          onabort: null,
          objectStore: vi.fn(),
        };

        const checkComplete = () => {
          if (pending === 0) {
            if (mode === 'readwrite') {
              storeMap.clear();
              for (const [k, v] of staged.entries()) {
                storeMap.set(k, v);
              }
            }
            tx.oncomplete?.();
          }
        };

        const store: any = {
          get: vi.fn((key: string) => {
            pending++;
            const req: any = { result: undefined, error: null, onsuccess: null, onerror: null };
            setTimeout(() => {
              req.result = staged.get(key);
              req.onsuccess?.();
              pending--;
              checkComplete();
            }, 0);
            return req;
          }),
          put: vi.fn((val: unknown, key: string) => {
            pending++;
            const req: any = { error: null, onsuccess: null, onerror: null };
            setTimeout(() => {
              staged.set(key, val);
              req.onsuccess?.();
              pending--;
              checkComplete();
            }, 0);
            return req;
          }),
          getAllKeys: vi.fn(() => {
            pending++;
            const req: any = { result: null, error: null, onsuccess: null, onerror: null };
            setTimeout(() => {
              req.result = Array.from(staged.keys());
              req.onsuccess?.();
              pending--;
              checkComplete();
            }, 0);
            return req;
          }),
          getAll: vi.fn(() => {
            pending++;
            const req: any = { result: null, error: null, onsuccess: null, onerror: null };
            setTimeout(() => {
              req.result = Array.from(staged.values());
              req.onsuccess?.();
              pending--;
              checkComplete();
            }, 0);
            return req;
          }),
        };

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
        const req: any = {
          result: dbHandle,
          onsuccess: null,
          onerror: null,
          onupgradeneeded: null,
        };
        setTimeout(() => req.onsuccess?.(), 0);
        return req;
      }),
    });

    const recordedTransfers: Array<{ type: string; transfer: Transferable[] | undefined }> = [];
    const bridgedWorker: any = {
      onmessage: null as ((event: MessageEvent) => void) | null,
      onerror: null,
      terminate: vi.fn(),
      postMessage: vi.fn(),
    };

    const workerScope: StorageWorkerScope = {
      onmessage: null,
      postMessage: (message: any, transfer?: Transferable[]) => {
        recordedTransfers.push({ type: message.type, transfer });
        bridgedWorker.onmessage?.({ data: message } as MessageEvent);
      },
    };

    const handler = createStorageWorkerHandler({ scope: workerScope });
    bridgedWorker.postMessage.mockImplementation((message: WorkerStorageRequest) => {
      void handler.handleMessage({ data: message } as MessageEvent<WorkerStorageRequest>);
    });

    const integratedTransport = WorkerStorageTransport.create(
      () => bridgedWorker as unknown as Worker,
    );

    const rawBuf = new Uint8Array([11, 22, 33, 44]).buffer;
    const typedArr = new Uint8Array([55, 66, 77]);

    await integratedTransport.write('bin-buf', rawBuf);
    await integratedTransport.write('bin-typed', typedArr);

    // Omitted serializer should flow through and persist binary values natively in IndexedDB
    expect(storeMap.get('bin-buf')).toBeInstanceOf(ArrayBuffer);
    expect(storeMap.get('bin-typed')).toBeInstanceOf(Uint8Array);

    recordedTransfers.length = 0;

    const readBuf = await integratedTransport.read<ArrayBuffer>('bin-buf');
    expect(readBuf).toBeInstanceOf(ArrayBuffer);
    expect(Array.from(new Uint8Array(readBuf!))).toEqual([11, 22, 33, 44]);
    expect(recordedTransfers.at(-1)?.transfer).toContain(rawBuf);

    const readTyped = await integratedTransport.read<Uint8Array>('bin-typed');
    expect(readTyped).toBeInstanceOf(Uint8Array);
    expect(Array.from(readTyped!)).toEqual([55, 66, 77]);
    expect(recordedTransfers.at(-1)?.transfer).toContain(typedArr.buffer);

    const many = await integratedTransport.readMany<ArrayBuffer | Uint8Array>([
      'bin-buf',
      'bin-typed',
    ]);
    expect(many[0]).toBeInstanceOf(ArrayBuffer);
    expect(many[1]).toBeInstanceOf(Uint8Array);
    expect(recordedTransfers.at(-1)?.transfer).toContain(rawBuf);
    expect(recordedTransfers.at(-1)?.transfer).toContain(typedArr.buffer);

    const vals = await integratedTransport.values<ArrayBuffer | Uint8Array>();
    expect(vals).toHaveLength(2);
    expect(recordedTransfers.at(-1)?.transfer).toContain(rawBuf);
    expect(recordedTransfers.at(-1)?.transfer).toContain(typedArr.buffer);

    const ents = await integratedTransport.entries<ArrayBuffer | Uint8Array>();
    expect(ents).toHaveLength(2);
    expect(recordedTransfers.at(-1)?.transfer).toContain(rawBuf);
    expect(recordedTransfers.at(-1)?.transfer).toContain(typedArr.buffer);

    handler.dispose();
    integratedTransport.terminate();
  });
});
