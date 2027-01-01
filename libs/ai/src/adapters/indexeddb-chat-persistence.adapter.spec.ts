import { describe, expect, it, vi } from 'vitest';
import type { AiChatMessage } from '../models/ai.types';
import { createIndexedDbChatPersistenceAdapter } from './indexeddb-chat-persistence.adapter';

interface MockIdbOptions {
  failOpen?: DOMException;
  blockOpen?: boolean;
  failPut?: DOMException;
  failGet?: DOMException;
  failDelete?: DOMException;
  failGetAllKeys?: DOMException;
}

function cloneIdbValue<T>(value: T): T {
  if (value instanceof Blob) {
    return value.slice(0, value.size, value.type) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => cloneIdbValue(item)) as unknown as T;
  }
  if (value instanceof Uint8Array) {
    return new Uint8Array(value) as unknown as T;
  }
  if (value instanceof ArrayBuffer) {
    return value.slice(0) as unknown as T;
  }
  if (value instanceof Date) {
    return new Date(value.getTime()) as unknown as T;
  }
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = cloneIdbValue(v);
    }
    return out as T;
  }
  return value;
}

/**
 * Spec-faithful in-memory `IDBFactory` mock that clones values on writes and
 * reads to verify binary `Blob` / `Uint8Array` / `ArrayBuffer` payloads
 * survive IndexedDB structured cloning natively.
 */
function createMemoryIndexedDb(mockOptions: MockIdbOptions = {}): {
  factory: IDBFactory;
  stores: Map<string, Map<string, unknown>>;
  openSpy: ReturnType<typeof vi.fn>;
  triggerVersionChange: () => void;
} {
  const stores = new Map<string, Map<string, unknown>>();
  let activeDb: IDBDatabase | null = null;

  const openSpy = vi.fn((_name: string, _version?: number): IDBOpenDBRequest => {
    const req = {
      result: undefined as unknown as IDBDatabase,
      error: null as DOMException | null,
      onupgradeneeded: null as ((ev: IDBVersionChangeEvent) => void) | null,
      onsuccess: null as ((ev: Event) => void) | null,
      onerror: null as ((ev: Event) => void) | null,
      onblocked: null as ((ev: Event) => void) | null,
    } as unknown as IDBOpenDBRequest;

    queueMicrotask(() => {
      if (mockOptions.blockOpen) {
        req.onblocked?.(new Event('blocked') as IDBVersionChangeEvent);
        return;
      }
      if (mockOptions.failOpen) {
        (req as { error: DOMException | null }).error = mockOptions.failOpen;
        req.onerror?.(new Event('error'));
        return;
      }

      const objectStoreNames = {
        contains: (storeName: string) => stores.has(storeName),
      } as DOMStringList;

      const db = {
        objectStoreNames,
        onversionchange: null as ((ev: IDBVersionChangeEvent) => void) | null,
        onclose: null as ((ev: Event) => void) | null,
        close: vi.fn(() => {
          db.onclose?.(new Event('close'));
        }),
        createObjectStore: (storeName: string) => {
          if (!stores.has(storeName)) {
            stores.set(storeName, new Map());
          }
          return {} as IDBObjectStore;
        },
        transaction: (storeName: string, _mode: IDBTransactionMode): IDBTransaction => {
          const storeMap = stores.get(storeName);
          if (!storeMap) {
            throw new DOMException(`Object store "${storeName}" not found.`, 'NotFoundError');
          }

          const tx = {
            error: null as DOMException | null,
            oncomplete: null as ((ev: Event) => void) | null,
            onerror: null as ((ev: Event) => void) | null,
            onabort: null as ((ev: Event) => void) | null,
            objectStore: (): IDBObjectStore =>
              ({
                get: (key: IDBValidKey) => {
                  const r = {
                    result: undefined as unknown,
                    error: null as DOMException | null,
                    onsuccess: null as ((ev: Event) => void) | null,
                    onerror: null as ((ev: Event) => void) | null,
                  } as unknown as IDBRequest;
                  queueMicrotask(() => {
                    if (mockOptions.failGet) {
                      (r as { error: DOMException | null }).error = mockOptions.failGet;
                      r.onerror?.(new Event('error'));
                      return;
                    }
                    const found = storeMap.get(String(key));
                    (r as { result: unknown }).result =
                      found !== undefined ? cloneIdbValue(found) : undefined;
                    r.onsuccess?.(new Event('success'));
                    tx.oncomplete?.(new Event('complete'));
                  });
                  return r;
                },
                put: (value: unknown, key?: IDBValidKey) => {
                  const r = {
                    result: key,
                    error: null as DOMException | null,
                    onsuccess: null as ((ev: Event) => void) | null,
                    onerror: null as ((ev: Event) => void) | null,
                  } as unknown as IDBRequest;
                  queueMicrotask(() => {
                    if (mockOptions.failPut) {
                      (r as { error: DOMException | null }).error = mockOptions.failPut;
                      (tx as { error: DOMException | null }).error = mockOptions.failPut;
                      r.onerror?.(new Event('error'));
                      tx.onerror?.(new Event('error'));
                      return;
                    }
                    storeMap.set(String(key), cloneIdbValue(value));
                    r.onsuccess?.(new Event('success'));
                    tx.oncomplete?.(new Event('complete'));
                  });
                  return r;
                },
                delete: (key: IDBValidKey) => {
                  const r = {
                    result: undefined,
                    error: null as DOMException | null,
                    onsuccess: null as ((ev: Event) => void) | null,
                    onerror: null as ((ev: Event) => void) | null,
                  } as unknown as IDBRequest;
                  queueMicrotask(() => {
                    if (mockOptions.failDelete) {
                      (r as { error: DOMException | null }).error = mockOptions.failDelete;
                      (tx as { error: DOMException | null }).error = mockOptions.failDelete;
                      r.onerror?.(new Event('error'));
                      tx.onerror?.(new Event('error'));
                      return;
                    }
                    storeMap.delete(String(key));
                    r.onsuccess?.(new Event('success'));
                    tx.oncomplete?.(new Event('complete'));
                  });
                  return r;
                },
                getAllKeys: () => {
                  const r = {
                    result: [] as IDBValidKey[],
                    error: null as DOMException | null,
                    onsuccess: null as ((ev: Event) => void) | null,
                    onerror: null as ((ev: Event) => void) | null,
                  } as unknown as IDBRequest<IDBValidKey[]>;
                  queueMicrotask(() => {
                    if (mockOptions.failGetAllKeys) {
                      (r as { error: DOMException | null }).error = mockOptions.failGetAllKeys;
                      r.onerror?.(new Event('error'));
                      return;
                    }
                    (r as { result: IDBValidKey[] }).result = Array.from(storeMap.keys());
                    r.onsuccess?.(new Event('success'));
                    tx.oncomplete?.(new Event('complete'));
                  });
                  return r;
                },
              }) as unknown as IDBObjectStore,
          } as unknown as IDBTransaction;
          return tx;
        },
      } as unknown as IDBDatabase;

      activeDb = db;
      (req as { result: IDBDatabase }).result = db;
      req.onupgradeneeded?.(new Event('upgradeneeded') as IDBVersionChangeEvent);
      req.onsuccess?.(new Event('success'));
    });

    return req;
  });

  return {
    factory: { open: openSpy } as unknown as IDBFactory,
    stores,
    openSpy,
    triggerVersionChange: () => {
      activeDb?.onversionchange?.(new Event('versionchange') as IDBVersionChangeEvent);
    },
  };
}

describe('createIndexedDbChatPersistenceAdapter', () => {
  it('saves, loads, lists, and deletes threads while preserving binary image and audio parts natively', async () => {
    const { factory, openSpy } = createMemoryIndexedDb();
    const adapter = createIndexedDbChatPersistenceAdapter({
      indexedDB: factory,
      dbName: 'test-ai-db',
      storeName: 'threads',
    });

    const createdAt = new Date('2026-08-01T12:30:00.000Z');
    const imageBlob = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
    const audioBytes = new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4]);

    const multimodalMessages: readonly AiChatMessage[] = [
      {
        id: 'm1',
        role: 'user',
        content: 'Describe this image and audio clip',
        parts: [
          { type: 'text', value: 'Describe this image and audio clip' },
          { type: 'image', value: imageBlob },
          { type: 'audio', value: audioBytes },
        ],
        createdAt,
      },
      {
        id: 'm2',
        role: 'assistant',
        content: 'PNG image and WAV header received.',
        createdAt,
      },
    ];

    expect(await adapter.load('thread-1')).toBeNull();

    await adapter.save('thread-1', multimodalMessages);
    await adapter.save('thread-2', [
      { id: 'm3', role: 'user', content: 'Second thread', createdAt },
    ]);

    const loaded = await adapter.load('thread-1');
    expect(loaded).toHaveLength(2);
    expect(loaded?.[0].createdAt).toBeInstanceOf(Date);
    expect(loaded?.[0].createdAt.toISOString()).toBe('2026-08-01T12:30:00.000Z');
    expect(loaded?.[0].parts).toHaveLength(3);

    const imagePart = loaded?.[0].parts?.[1];
    expect(imagePart?.type).toBe('image');
    expect(imagePart?.type === 'image' && imagePart.value).toBeInstanceOf(Blob);
    if (imagePart?.type === 'image' && imagePart.value instanceof Blob) {
      expect(imagePart.value.type).toBe('image/png');
      expect(imagePart.value.size).toBe(4);
    }

    const audioPart = loaded?.[0].parts?.[2];
    expect(audioPart?.type).toBe('audio');
    expect(audioPart?.type === 'audio' && audioPart.value).toBeInstanceOf(Uint8Array);
    if (audioPart?.type === 'audio' && audioPart.value instanceof Uint8Array) {
      expect(Array.from(audioPart.value)).toEqual([82, 73, 70, 70, 1, 2, 3, 4]);
    }

    expect(await adapter.listThreads?.()).toEqual(['thread-1', 'thread-2']);

    await adapter.delete?.('thread-1');
    expect(await adapter.load('thread-1')).toBeNull();
    expect(await adapter.listThreads?.()).toEqual(['thread-2']);

    // Database handle is cached across operations
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(openSpy).toHaveBeenCalledWith('test-ai-db', 1);
  });

  it('degrades to no-op behavior under SSR when platformId is server or indexedDB is unavailable', async () => {
    const { factory, openSpy } = createMemoryIndexedDb();
    const ssrAdapter = createIndexedDbChatPersistenceAdapter({
      indexedDB: factory,
      platformId: 'server' as unknown as object,
    });

    await ssrAdapter.save('ssr-thread', [
      { id: '1', role: 'user', content: 'Server', createdAt: new Date() },
    ]);
    expect(await ssrAdapter.load('ssr-thread')).toBeNull();
    await ssrAdapter.delete?.('ssr-thread');
    expect(await ssrAdapter.listThreads?.()).toEqual([]);
    expect(openSpy).not.toHaveBeenCalled();

    // Also degrades cleanly when globalThis.indexedDB is absent and no override is passed
    const fallbackAdapter = createIndexedDbChatPersistenceAdapter();
    expect(await fallbackAdapter.load('any')).toBeNull();
    await expect(
      fallbackAdapter.save('any', [
        { id: '1', role: 'user', content: 'Hi', createdAt: new Date() },
      ]),
    ).resolves.toBeUndefined();
    await expect(fallbackAdapter.delete?.('any')).resolves.toBeUndefined();
    expect(await fallbackAdapter.listThreads?.()).toEqual([]);
  });

  it('propagates IndexedDB write, read, open, and blocked errors so callers can handle them non-fatally', async () => {
    const quotaError = new DOMException('Quota exceeded', 'QuotaExceededError');
    const writeFail = createMemoryIndexedDb({ failPut: quotaError });
    const writeAdapter = createIndexedDbChatPersistenceAdapter({ indexedDB: writeFail.factory });

    await expect(
      writeAdapter.save('t-1', [{ id: '1', role: 'user', content: 'Big', createdAt: new Date() }]),
    ).rejects.toThrow(quotaError);

    const openError = new DOMException('Open failed', 'UnknownError');
    const openFail = createMemoryIndexedDb({ failOpen: openError });
    const openAdapter = createIndexedDbChatPersistenceAdapter({ indexedDB: openFail.factory });

    await expect(openAdapter.load('t-1')).rejects.toThrow(openError);

    const blocked = createMemoryIndexedDb({ blockOpen: true });
    const blockedAdapter = createIndexedDbChatPersistenceAdapter({ indexedDB: blocked.factory });
    await expect(blockedAdapter.listThreads?.()).rejects.toThrow(/blocked/);
  });

  it('reopens the database cleanly after a versionchange event closes the cached connection', async () => {
    const { factory, openSpy, triggerVersionChange } = createMemoryIndexedDb();
    const adapter = createIndexedDbChatPersistenceAdapter({ indexedDB: factory });

    await adapter.save('t-1', [{ id: '1', role: 'user', content: 'First', createdAt: new Date() }]);
    expect(openSpy).toHaveBeenCalledTimes(1);

    triggerVersionChange();

    const loaded = await adapter.load('t-1');
    expect(loaded).toHaveLength(1);
    expect(openSpy).toHaveBeenCalledTimes(2);
  });
});
