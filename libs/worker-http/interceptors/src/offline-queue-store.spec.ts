import { afterEach, describe, expect, it, vi } from 'vitest';
import { IndexedDBQueueStore, InMemoryQueueStore } from './offline-queue-store';
import { offlineSyncQueueInterceptor } from './offline-sync-queue';
import { OFFLINE_SYNC_DEFAULTS } from './offline-sync-queue.constants';
import type { SerializableRequest, SerializableResponse } from './worker-interceptor.types';
import type { WorkerHttpLogger } from './worker-http-logger';

function makeRequest(overrides: Partial<SerializableRequest> = {}): SerializableRequest {
  return {
    method: 'POST',
    url: '/api/items',
    headers: {},
    params: {},
    body: { name: 'item' },
    responseType: 'json',
    withCredentials: false,
    context: {},
    ...overrides,
  };
}

function makeOkResponse(url = '/api/items'): SerializableResponse {
  return {
    status: 200,
    statusText: 'OK',
    headers: {},
    body: { ok: true },
    url,
  };
}

describe('InMemoryQueueStore & offlineSyncQueueInterceptor', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('enqueues, sorts chronologically, and dequeues items in InMemoryQueueStore', async () => {
    const store = new InMemoryQueueStore();
    const id1 = await store.enqueue(makeRequest({ url: '/api/1' }));
    const id2 = await store.enqueue(makeRequest({ url: '/api/2' }));

    const all = await store.getAll();
    expect(all.map((x) => x.id)).toEqual([id1, id2]);
    expect(all.map((x) => x.request.url)).toEqual(['/api/1', '/api/2']);

    await store.dequeue(id1);
    const remaining = await store.getAll();
    expect(remaining.map((x) => x.id)).toEqual([id2]);
  });

  it('queues offline mutations in injected InMemoryQueueStore and logs via WorkerHttpLogger', async () => {
    vi.stubGlobal('navigator', { onLine: false });

    const store = new InMemoryQueueStore();
    const logger: Required<WorkerHttpLogger> = {
      log: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    };
    const next = vi.fn<Parameters<ReturnType<typeof offlineSyncQueueInterceptor>>[1]>();
    const interceptor = offlineSyncQueueInterceptor({ store, logger });

    const res = await interceptor(makeRequest({ url: '/api/save' }), next);

    expect(res.status).toBe(OFFLINE_SYNC_DEFAULTS.STATUS_ACCEPTED);
    expect(next).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect((await store.getAll()).length).toBe(1);

    // Come back online and drain via synthetic drain URL
    vi.stubGlobal('navigator', { onLine: true });
    next.mockResolvedValue(makeOkResponse('/api/save'));

    const drainRes = await interceptor(
      makeRequest({ method: 'GET', url: OFFLINE_SYNC_DEFAULTS.URL_DRAIN }),
      next,
    );

    expect(drainRes.status).toBe(OFFLINE_SYNC_DEFAULTS.STATUS_OK);
    expect(drainRes.body).toEqual({
      success: true,
      message: 'Queue drained successfully',
      pendingCount: 0,
    });
    expect(logger.log).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({
        url: '/api/save',
        headers: expect.objectContaining({
          [OFFLINE_SYNC_DEFAULTS.BYPASS_HEADER.toLowerCase()]: ['true'],
        }),
      }),
    );
  });

  it('remains silent when no logger is provided (Null Object default)', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const store = new InMemoryQueueStore();
    const interceptor = offlineSyncQueueInterceptor({ store });

    await interceptor(makeRequest(), vi.fn());

    expect(warnSpy).not.toHaveBeenCalled();
    expect(logSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('returns queue length in O(1) via InMemoryQueueStore.count() without calling getAll()', async () => {
    const store = new InMemoryQueueStore();
    const getAllSpy = vi.spyOn(store, 'getAll');

    expect(await store.count()).toBe(0);

    const id1 = await store.enqueue(makeRequest({ url: '/api/1' }));
    const id2 = await store.enqueue(makeRequest({ url: '/api/2' }));
    expect(await store.count()).toBe(2);

    await store.dequeue(id1);
    expect(await store.count()).toBe(1);

    await store.dequeue(id2);
    expect(await store.count()).toBe(0);
    expect(getAllSpy).not.toHaveBeenCalled();
  });

  it('counts records via IDBObjectStore.count() in IndexedDBQueueStore and returns 0 on errors', async () => {
    const countSpy = vi.fn().mockImplementation(() => {
      const req: { result: number; onsuccess: (() => void) | null; onerror: (() => void) | null } =
        {
          result: 42,
          onsuccess: null,
          onerror: null,
        };
      queueMicrotask(() => req.onsuccess?.());
      return req;
    });
    const getAllSpy = vi.fn();
    const transactionSpy = vi.fn().mockReturnValue({
      objectStore: vi.fn().mockReturnValue({
        count: countSpy,
        getAll: getAllSpy,
      }),
    });

    vi.stubGlobal('indexedDB', {
      open: vi.fn().mockImplementation(() => {
        const openReq: {
          result: {
            objectStoreNames: { contains: () => boolean };
            transaction: typeof transactionSpy;
          };
          onsuccess: (() => void) | null;
          onerror: (() => void) | null;
          onupgradeneeded: (() => void) | null;
        } = {
          result: {
            objectStoreNames: { contains: () => true },
            transaction: transactionSpy,
          },
          onsuccess: null,
          onerror: null,
          onupgradeneeded: null,
        };
        queueMicrotask(() => openReq.onsuccess?.());
        return openReq;
      }),
    });

    const store = new IndexedDBQueueStore();
    expect(await store.count()).toBe(42);
    expect(transactionSpy).toHaveBeenCalledWith(
      OFFLINE_SYNC_DEFAULTS.STORE_NAME,
      OFFLINE_SYNC_DEFAULTS.TX_READONLY,
    );
    expect(countSpy).toHaveBeenCalledTimes(1);
    expect(getAllSpy).not.toHaveBeenCalled();

    // Error callback on IDBRequest returns 0
    countSpy.mockImplementationOnce(() => {
      const req: {
        error: Error;
        onsuccess: (() => void) | null;
        onerror: (() => void) | null;
      } = {
        error: new Error('count failed'),
        onsuccess: null,
        onerror: null,
      };
      queueMicrotask(() => req.onerror?.());
      return req;
    });
    expect(await store.count()).toBe(0);

    // Missing indexedDB returns 0
    vi.stubGlobal('indexedDB', undefined);
    const unavailableStore = new IndexedDBQueueStore();
    expect(await unavailableStore.count()).toBe(0);
  });
});
