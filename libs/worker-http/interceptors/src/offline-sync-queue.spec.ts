import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { InMemoryQueueStore, type OfflineQueueStore } from './offline-queue-store';
import { offlineSyncQueueInterceptor } from './offline-sync-queue';
import { OFFLINE_SYNC_DEFAULTS } from './offline-sync-queue.constants';
import type { SerializableRequest, SerializableResponse } from './worker-interceptor.types';

const req: SerializableRequest = {
  method: 'POST',
  url: 'https://api.example.com/users',
  headers: {},
  params: {},
  body: { name: 'Alice' },
  responseType: 'json',
  withCredentials: false,
  context: {},
};

function makeResponse(body: unknown = { id: '123' }): SerializableResponse {
  return { status: 201, statusText: 'Created', headers: {}, body, url: req.url };
}

describe('offlineSyncQueueInterceptor', () => {
  const dbStore = new Map<string, any>();
  let originalIndexedDB: any;
  let originalNavigator: any;

  beforeEach(() => {
    vi.useFakeTimers();
    dbStore.clear();

    // Mock IndexedDB
    const mockIDBRequest = (result: any = null) => {
      const r: any = { onsuccess: null, onerror: null, result };
      return r;
    };

    const mockIDBTransaction = {
      objectStore: vi.fn().mockImplementation(() => {
        return {
          add: vi.fn().mockImplementation((item) => {
            dbStore.set(item.id, item);
            const r = mockIDBRequest(item.id);
            queueMicrotask(() => r.onsuccess?.({ target: { result: item.id } }));
            return r;
          }),
          getAll: vi.fn().mockImplementation(() => {
            const r = mockIDBRequest();
            queueMicrotask(() => {
              r.result = Array.from(dbStore.values());
              r.onsuccess?.();
            });
            return r;
          }),
          delete: vi.fn().mockImplementation((id) => {
            dbStore.delete(id);
            const r = mockIDBRequest();
            queueMicrotask(() => r.onsuccess?.());
            return r;
          }),
          count: vi.fn().mockImplementation(() => {
            const r = mockIDBRequest();
            queueMicrotask(() => {
              r.result = dbStore.size;
              r.onsuccess?.();
            });
            return r;
          }),
        };
      }),
    };

    const mockDB = {
      objectStoreNames: {
        contains: vi.fn().mockReturnValue(true),
      },
      transaction: vi.fn().mockReturnValue(mockIDBTransaction),
      close: vi.fn(),
    };

    const mockIDBOpenRequest = {
      result: mockDB,
      onsuccess: null,
      onerror: null,
      onupgradeneeded: null,
    };

    const mockIndexedDB = {
      open: vi.fn().mockImplementation(() => {
        queueMicrotask(() => {
          mockIDBOpenRequest.onupgradeneeded?.();
          mockIDBOpenRequest.onsuccess?.();
        });
        return mockIDBOpenRequest;
      }),
    };

    originalIndexedDB = (globalThis as any).indexedDB;
    (globalThis as any).indexedDB = mockIndexedDB;

    // Mock Navigator
    originalNavigator = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: true },
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalIndexedDB !== undefined) {
      (globalThis as any).indexedDB = originalIndexedDB;
    } else {
      delete (globalThis as any).indexedDB;
    }
    if (originalNavigator !== undefined) {
      Object.defineProperty(globalThis, 'navigator', {
        value: originalNavigator,
        configurable: true,
        writable: true,
      });
    } else {
      delete (globalThis as any).navigator;
    }
  });

  it('passes request straight to next when online and no pending queue exists', async () => {
    const next = vi.fn().mockResolvedValue(makeResponse());
    const interceptor = offlineSyncQueueInterceptor();

    const result = await interceptor(req, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(result.status).toBe(201);
    expect(dbStore.size).toBe(0);
  });

  it('intercepts and enqueues mutations (POST/PUT/PATCH/DELETE) when offline', async () => {
    // Simulate offline state
    (globalThis as any).navigator.onLine = false;

    const next = vi.fn();
    const interceptor = offlineSyncQueueInterceptor();

    const resultPromise = interceptor(req, next);
    await vi.runAllTimersAsync();
    const result = await resultPromise;

    expect(next).not.toHaveBeenCalled();
    expect(result.status).toBe(202);
    expect(result.statusText).toBe('Accepted (Enqueued Offline)');
    expect(dbStore.size).toBe(1);

    const queued = Array.from(dbStore.values())[0];
    expect(queued.request.method).toBe('POST');
    expect(queued.request.body).toEqual({ name: 'Alice' });
  });

  it('drains the queue in strict FIFO sequence when going online', async () => {
    const interceptor = offlineSyncQueueInterceptor();

    // 1. Enqueue two requests while offline
    (globalThis as any).navigator.onLine = false;
    const req1: SerializableRequest = { ...req, body: { order: 1 } };
    const req2: SerializableRequest = { ...req, body: { order: 2 } };

    const p1 = interceptor(req1, vi.fn());
    await vi.runAllTimersAsync();
    await p1;

    // Advance timer slightly to ensure deterministic timestamp order
    vi.advanceTimersByTime(10);

    const p2 = interceptor(req2, vi.fn());
    await vi.runAllTimersAsync();
    await p2;

    expect(dbStore.size).toBe(2);

    // 2. Transition back online and execute a new request
    (globalThis as any).navigator.onLine = true;
    const next = vi.fn().mockResolvedValue(makeResponse());

    const finalReq: SerializableRequest = {
      ...req,
      method: 'GET',
      url: 'https://api.example.com/status',
    };
    const finalPromise = interceptor(finalReq, next);
    await vi.runAllTimersAsync();
    await finalPromise;

    // "next" should have been called 3 times total:
    // - once for req1 (order: 1)
    // - once for req2 (order: 2)
    // - once for final status request
    expect(next).toHaveBeenCalledTimes(3);
    expect(next.mock.calls[0][0].body).toEqual({ order: 1 });
    expect(next.mock.calls[1][0].body).toEqual({ order: 2 });
    expect(next.mock.calls[2][0].url).toBe('https://api.example.com/status');
    expect(dbStore.size).toBe(0); // All mutations replayed and dequeued
  });

  it('handles synthetic offline-sync-status checks correctly', async () => {
    // Setup 1 pending request
    dbStore.set('xyz', { id: 'xyz', timestamp: Date.now(), request: req });

    const statusReq: SerializableRequest = {
      ...req,
      method: 'GET',
      url: 'https://angular-helpers.local/offline-sync-status',
    };

    const next = vi.fn();
    const interceptor = offlineSyncQueueInterceptor();

    const resultPromise = interceptor(statusReq, next);
    await vi.runAllTimersAsync();
    const result = await resultPromise;

    expect(next).not.toHaveBeenCalled();
    expect(result.status).toBe(200);
    expect(result.body).toEqual({
      online: true,
      pendingCount: 1,
    });
  });

  it('handles synthetic offline-sync-drain request correctly', async () => {
    // Setup 1 pending request
    dbStore.set('xyz', { id: 'xyz', timestamp: Date.now(), request: req });

    const drainReq: SerializableRequest = {
      ...req,
      method: 'GET',
      url: 'https://angular-helpers.local/offline-sync-drain',
    };

    const next = vi.fn().mockResolvedValue(makeResponse());
    const interceptor = offlineSyncQueueInterceptor();

    const resultPromise = interceptor(drainReq, next);
    await vi.runAllTimersAsync();
    const result = await resultPromise;

    // Should call next to process the queued mutation, but NOT the drain request itself
    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0][0].body).toEqual({ name: 'Alice' });
    expect(result.status).toBe(200);
    expect(result.body.success).toBe(true);
    expect(result.body.pendingCount).toBe(0);
    expect(dbStore.size).toBe(0);
  });

  it('bypasses queue when bypass header is present', async () => {
    (globalThis as any).navigator.onLine = false;
    const next = vi.fn().mockResolvedValue(makeResponse());
    const interceptor = offlineSyncQueueInterceptor({ bypassHeader: 'X-Custom-Bypass' });

    const bypassReq: SerializableRequest = {
      ...req,
      headers: { 'x-custom-bypass': ['true'] },
    };

    const result = await interceptor(bypassReq, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(result.status).toBe(201);
  });

  it('returns 503 when synthetic drain is requested while offline, and 500 when drain fails', async () => {
    dbStore.set('xyz', { id: 'xyz', timestamp: Date.now(), request: req });
    const drainReq: SerializableRequest = {
      ...req,
      method: 'GET',
      url: 'https://angular-helpers.local/offline-sync-drain',
    };

    // Offline drain attempt -> 503
    (globalThis as any).navigator.onLine = false;
    const interceptor = offlineSyncQueueInterceptor();
    const offlineDrainPromise = interceptor(drainReq, vi.fn());
    await vi.runAllTimersAsync();
    const offlineRes = await offlineDrainPromise;
    expect(offlineRes.status).toBe(503);
    expect((offlineRes.body as any).success).toBe(false);

    // Online drain failure -> 500
    (globalThis as any).navigator.onLine = true;
    const failingNext = vi.fn().mockRejectedValue(new Error('Backend 500'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failDrainPromise = interceptor(drainReq, failingNext);
    await vi.runAllTimersAsync();
    const failRes = await failDrainPromise;
    expect(failRes.status).toBe(500);
    expect((failRes.body as any).message).toBe('Backend 500');
    errorSpy.mockRestore();
  });

  it('handles background drain failure gracefully during normal online request and tests DB/navigator edge cases', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    dbStore.set('fail-1', { id: 'fail-1', timestamp: Date.now(), request: req });

    const interceptor = offlineSyncQueueInterceptor();
    const next = vi
      .fn()
      .mockRejectedValueOnce(new Error('Replay failed'))
      .mockResolvedValueOnce(makeResponse());

    const normalPromise = interceptor({ ...req, method: 'GET' }, next);
    await vi.runAllTimersAsync();
    const res = await normalPromise;
    expect(res.status).toBe(201);

    // Test missing indexedDB when offline mutation occurs -> throws enqueue error
    delete (globalThis as any).indexedDB;
    (globalThis as any).navigator.onLine = false;
    const noDbInterceptor = offlineSyncQueueInterceptor();
    await expect(noDbInterceptor(req, vi.fn())).rejects.toThrow(
      OFFLINE_SYNC_DEFAULTS.MESSAGE_ENQUEUE_FAILED,
    );

    // Test getQueuedRequests returning [] when indexedDB is missing
    const statusReq: SerializableRequest = {
      ...req,
      method: 'GET',
      url: 'https://angular-helpers.local/offline-sync-status',
    };
    delete (globalThis as any).navigator;
    const statusRes = await noDbInterceptor(statusReq, vi.fn());
    expect(statusRes.body).toEqual({ online: true, pendingCount: 0 });

    // Test onupgradeneeded creating object store when not present and IDB error callbacks
    const createObjectStoreSpy = vi.fn();
    (globalThis as any).indexedDB = {
      open: vi.fn().mockImplementation(() => {
        const openReq: any = {
          result: {
            objectStoreNames: { contains: () => false },
            createObjectStore: createObjectStoreSpy,
            transaction: () => ({
              objectStore: () => ({
                add: () => {
                  const r: any = { error: new Error('add error') };
                  queueMicrotask(() => r.onerror?.());
                  return r;
                },
                getAll: () => {
                  const r: any = { error: new Error('getAll error') };
                  queueMicrotask(() => r.onerror?.());
                  return r;
                },
              }),
            }),
          },
        };
        queueMicrotask(() => {
          openReq.onupgradeneeded?.();
          openReq.onsuccess?.();
        });
        return openReq;
      }),
    };
    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: false },
      configurable: true,
      writable: true,
    });
    const upgradeInterceptor = offlineSyncQueueInterceptor();
    await expect(upgradeInterceptor(req, vi.fn())).rejects.toThrow(
      OFFLINE_SYNC_DEFAULTS.MESSAGE_ENQUEUE_FAILED,
    );
    expect(createObjectStoreSpy).toHaveBeenCalledWith('requests', { keyPath: 'id' });

    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: true },
      configurable: true,
      writable: true,
    });
    const normalGetRes = await upgradeInterceptor(
      { ...req, method: 'GET' },
      vi.fn().mockResolvedValue(makeResponse()),
    );
    expect(normalGetRes.status).toBe(201);

    errorSpy.mockRestore();
  });

  it('invokes store.getAll() only once across 10 consecutive online requests on an empty store', async () => {
    const store = new InMemoryQueueStore();
    const getAllSpy = vi.spyOn(store, 'getAll');
    const next = vi.fn().mockResolvedValue(makeResponse());
    const interceptor = offlineSyncQueueInterceptor({ store });

    for (let i = 0; i < 10; i++) {
      const res = await interceptor(
        { ...req, method: 'GET', url: `https://api.example.com/${i}` },
        next,
      );
      expect(res.status).toBe(201);
    }

    expect(getAllSpy).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledTimes(10);
  });

  it('performs zero IndexedDB transactions on steady-state online requests after an empty cold-start drain', async () => {
    const openSpy = (globalThis as any).indexedDB.open as ReturnType<typeof vi.fn>;
    const next = vi.fn().mockResolvedValue(makeResponse());
    const interceptor = offlineSyncQueueInterceptor();

    // Cold-start online request checks IndexedDB once
    await interceptor({ ...req, method: 'GET' }, next);
    const mockDb = openSpy.mock.results[0].value.result;
    expect(mockDb.transaction).toHaveBeenCalledTimes(1);

    mockDb.transaction.mockClear();

    // Steady-state online requests 2..10 perform zero IndexedDB transactions
    for (let i = 0; i < 9; i++) {
      const res = await interceptor(
        { ...req, method: 'GET', url: `https://api.example.com/item/${i}` },
        next,
      );
      expect(res.status).toBe(201);
    }

    expect(mockDb.transaction).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(10);
  });

  it('resets state to dirty after an offline enqueue and drains in FIFO order on next online request', async () => {
    const store = new InMemoryQueueStore();
    const getAllSpy = vi.spyOn(store, 'getAll');
    const next = vi.fn().mockResolvedValue(makeResponse());
    const interceptor = offlineSyncQueueInterceptor({ store });

    // 1. Reach empty state while online
    await interceptor({ ...req, method: 'GET' }, next);
    await interceptor({ ...req, method: 'GET' }, next);
    expect(getAllSpy).toHaveBeenCalledTimes(1);

    // 2. Go offline and enqueue two mutations
    (globalThis as any).navigator.onLine = false;
    const res1 = await interceptor({ ...req, body: { order: 1 } }, next);
    vi.advanceTimersByTime(10);
    const res2 = await interceptor({ ...req, body: { order: 2 } }, next);
    expect(res1.status).toBe(OFFLINE_SYNC_DEFAULTS.STATUS_ACCEPTED);
    expect(res2.status).toBe(OFFLINE_SYNC_DEFAULTS.STATUS_ACCEPTED);

    // 3. Come back online and send a GET request -> drains both in FIFO order before GET
    (globalThis as any).navigator.onLine = true;
    next.mockClear();
    await interceptor({ ...req, method: 'GET', url: 'https://api.example.com/after' }, next);

    expect(getAllSpy).toHaveBeenCalledTimes(2);
    expect(next).toHaveBeenCalledTimes(3);
    expect(next.mock.calls[0][0].body).toEqual({ order: 1 });
    expect(next.mock.calls[1][0].body).toEqual({ order: 2 });
    expect(next.mock.calls[2][0].url).toBe('https://api.example.com/after');

    // 4. Subsequent online requests skip getAll again
    await interceptor({ ...req, method: 'GET', url: 'https://api.example.com/steady' }, next);
    expect(getAllSpy).toHaveBeenCalledTimes(2);
  });

  it('keeps state dirty when replay fails so the next online request retries the queued mutation', async () => {
    const store = new InMemoryQueueStore();
    await store.enqueue({ ...req, body: { retryMe: true } });
    const getAllSpy = vi.spyOn(store, 'getAll');
    const interceptor = offlineSyncQueueInterceptor({ store });

    // First online request: replay fails, normal request still runs
    const nextFail = vi
      .fn()
      .mockRejectedValueOnce(new Error('Temporary network error'))
      .mockResolvedValueOnce(makeResponse());
    const firstRes = await interceptor({ ...req, method: 'GET' }, nextFail);
    expect(firstRes.status).toBe(201);
    expect(getAllSpy).toHaveBeenCalledTimes(1);
    expect((await store.getAll()).length).toBe(1);
    getAllSpy.mockClear();

    // Second online request: retries replay and succeeds
    const nextSuccess = vi.fn().mockResolvedValue(makeResponse());
    await interceptor(
      { ...req, method: 'GET', url: 'https://api.example.com/second' },
      nextSuccess,
    );
    expect(getAllSpy).toHaveBeenCalledTimes(1);
    expect(nextSuccess).toHaveBeenCalledTimes(2);
    expect(nextSuccess.mock.calls[0][0].body).toEqual({ retryMe: true });
    expect(nextSuccess.mock.calls[1][0].url).toBe('https://api.example.com/second');

    // Third online request: queue is now confirmed empty, skips getAll
    await interceptor({ ...req, method: 'GET', url: 'https://api.example.com/third' }, nextSuccess);
    expect(getAllSpy).toHaveBeenCalledTimes(1);
  });

  it('does not mark queue empty if an enqueue succeeds concurrently during an active drain', async () => {
    const store = new InMemoryQueueStore();
    await store.enqueue({ ...req, body: { order: 1 } });
    const getAllSpy = vi.spyOn(store, 'getAll');
    const interceptor = offlineSyncQueueInterceptor({ store });

    let resolveFirstReplay!: (value: SerializableResponse) => void;
    const firstReplayGate = new Promise<SerializableResponse>((resolve) => {
      resolveFirstReplay = resolve;
    });

    const next = vi
      .fn()
      .mockImplementationOnce(() => firstReplayGate)
      .mockResolvedValue(makeResponse());

    // Start online request -> begins draining item 1
    const firstOnlinePromise = interceptor(
      { ...req, method: 'GET', url: 'https://api.example.com/first' },
      next,
    );
    await Promise.resolve();
    await Promise.resolve();

    // While drain is in flight, go offline briefly and enqueue item 2
    (globalThis as any).navigator.onLine = false;
    const queuedRes = await interceptor({ ...req, body: { order: 2 } }, next);
    expect(queuedRes.status).toBe(OFFLINE_SYNC_DEFAULTS.STATUS_ACCEPTED);

    // Finish draining item 1 while back online
    (globalThis as any).navigator.onLine = true;
    resolveFirstReplay(makeResponse());
    await firstOnlinePromise;

    // Next online request must still drain item 2 (not skipped as empty)
    next.mockClear();
    await interceptor({ ...req, method: 'GET', url: 'https://api.example.com/second' }, next);

    expect(getAllSpy).toHaveBeenCalledTimes(2);
    expect(next).toHaveBeenCalledTimes(2);
    expect(next.mock.calls[0][0].body).toEqual({ order: 2 });
    expect(next.mock.calls[1][0].url).toBe('https://api.example.com/second');
  });

  it('keeps state dirty when store.getAll() throws during drain so subsequent requests retry', async () => {
    let failRead = true;
    const customStore: OfflineQueueStore = {
      enqueue: vi.fn().mockResolvedValue('id-1'),
      dequeue: vi.fn().mockResolvedValue(undefined),
      getAll: vi.fn(async () => {
        if (failRead) {
          failRead = false;
          throw new Error('Transient read error');
        }
        return [];
      }),
    };

    const interceptor = offlineSyncQueueInterceptor({ store: customStore });
    const next = vi.fn().mockResolvedValue(makeResponse());

    // First online request hits getAll error -> state stays dirty
    await interceptor({ ...req, method: 'GET' }, next);
    expect(customStore.getAll).toHaveBeenCalledTimes(1);

    // Second online request retries getAll -> succeeds with empty queue -> state becomes empty
    await interceptor({ ...req, method: 'GET' }, next);
    expect(customStore.getAll).toHaveBeenCalledTimes(2);

    // Third online request skips getAll
    await interceptor({ ...req, method: 'GET' }, next);
    expect(customStore.getAll).toHaveBeenCalledTimes(2);
  });

  it('reconciles cached queueState via synthetic URL_STATUS and URL_DRAIN endpoints', async () => {
    const store = new InMemoryQueueStore();
    const getAllSpy = vi.spyOn(store, 'getAll');
    const countSpy = vi.spyOn(store, 'count');
    const next = vi.fn().mockResolvedValue(makeResponse());
    const interceptor = offlineSyncQueueInterceptor({ store });

    // Reach empty state
    await interceptor({ ...req, method: 'GET' }, next);
    expect(getAllSpy).toHaveBeenCalledTimes(1);

    // Simulate external tab writing directly to the backing store
    await store.enqueue({ ...req, body: { external: true } });

    // URL_STATUS reads store count directly and reconciles queueState to dirty without calling getAll()
    const statusRes = await interceptor(
      { ...req, method: 'GET', url: OFFLINE_SYNC_DEFAULTS.URL_STATUS },
      next,
    );
    expect(statusRes.body).toEqual({ online: true, pendingCount: 1 });
    expect(countSpy).toHaveBeenCalledTimes(1);
    expect(getAllSpy).toHaveBeenCalledTimes(1);

    // Next normal online request drains the externally added item
    next.mockClear();
    await interceptor({ ...req, method: 'GET', url: 'https://api.example.com/check' }, next);
    expect(getAllSpy).toHaveBeenCalledTimes(2);
    expect(next).toHaveBeenCalledTimes(2);
    expect(next.mock.calls[0][0].body).toEqual({ external: true });

    // Another external write reconciled via URL_DRAIN
    await store.enqueue({ ...req, body: { external2: true } });
    next.mockClear();
    const drainRes = await interceptor(
      { ...req, method: 'GET', url: OFFLINE_SYNC_DEFAULTS.URL_DRAIN },
      next,
    );
    expect(drainRes.status).toBe(OFFLINE_SYNC_DEFAULTS.STATUS_OK);
    expect((drainRes.body as any).pendingCount).toBe(0);
    expect(countSpy).toHaveBeenCalledTimes(2);
    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0][0].body).toEqual({ external2: true });

    // After URL_DRAIN confirms 0 remaining, steady-state requests skip getAll
    const callsAfterDrain = getAllSpy.mock.calls.length;
    await interceptor({ ...req, method: 'GET', url: 'https://api.example.com/after-drain' }, next);
    expect(getAllSpy).toHaveBeenCalledTimes(callsAfterDrain);
  });

  it('invalidates empty state on reconnection via online event or navigator.onLine transition', async () => {
    const store = new InMemoryQueueStore();
    const getAllSpy = vi.spyOn(store, 'getAll');
    const next = vi.fn().mockResolvedValue(makeResponse());
    const interceptor = offlineSyncQueueInterceptor({ store });

    // Reach empty state
    await interceptor({ ...req, method: 'GET' }, next);
    expect(getAllSpy).toHaveBeenCalledTimes(1);

    // 1. Reconnection via self 'online' event checks the store once
    self.dispatchEvent(new Event('online'));
    await interceptor({ ...req, method: 'GET' }, next);
    expect(getAllSpy).toHaveBeenCalledTimes(2);

    // Steady-state again
    await interceptor({ ...req, method: 'GET' }, next);
    expect(getAllSpy).toHaveBeenCalledTimes(2);

    // 2. Reconnection via navigator.onLine false -> true transition (with non-mutating GET offline)
    (globalThis as any).navigator.onLine = false;
    await interceptor({ ...req, method: 'GET' }, next);
    expect(getAllSpy).toHaveBeenCalledTimes(2);

    (globalThis as any).navigator.onLine = true;
    await interceptor({ ...req, method: 'GET' }, next);
    expect(getAllSpy).toHaveBeenCalledTimes(3);

    // Steady-state again
    await interceptor({ ...req, method: 'GET' }, next);
    expect(getAllSpy).toHaveBeenCalledTimes(3);
  });

  it('uses store.count() instead of store.getAll() on URL_STATUS and all URL_DRAIN count checks', async () => {
    const store = new InMemoryQueueStore();
    await store.enqueue({ ...req, body: { order: 1 } });
    await store.enqueue({ ...req, body: { order: 2 } });
    const countSpy = vi.spyOn(store, 'count');
    const getAllSpy = vi.spyOn(store, 'getAll');
    const interceptor = offlineSyncQueueInterceptor({ store });

    // 1. URL_STATUS invokes count() and never calls getAll()
    const statusRes = await interceptor(
      { ...req, method: 'GET', url: OFFLINE_SYNC_DEFAULTS.URL_STATUS },
      vi.fn(),
    );
    expect(statusRes.status).toBe(OFFLINE_SYNC_DEFAULTS.STATUS_OK);
    expect(statusRes.body).toEqual({ online: true, pendingCount: 2 });
    expect(countSpy).toHaveBeenCalledTimes(1);
    expect(getAllSpy).not.toHaveBeenCalled();

    // 2. URL_DRAIN while offline invokes count() and never calls getAll()
    (globalThis as any).navigator.onLine = false;
    const offlineDrainRes = await interceptor(
      { ...req, method: 'GET', url: OFFLINE_SYNC_DEFAULTS.URL_DRAIN },
      vi.fn(),
    );
    expect(offlineDrainRes.status).toBe(OFFLINE_SYNC_DEFAULTS.STATUS_UNAVAILABLE);
    expect((offlineDrainRes.body as any).pendingCount).toBe(2);
    expect(countSpy).toHaveBeenCalledTimes(2);
    expect(getAllSpy).not.toHaveBeenCalled();

    // 3. URL_DRAIN online failure calls getAll() once for replay and count() once for remaining count
    (globalThis as any).navigator.onLine = true;
    const failDrainRes = await interceptor(
      { ...req, method: 'GET', url: OFFLINE_SYNC_DEFAULTS.URL_DRAIN },
      vi.fn().mockRejectedValue(new Error('Server down')),
    );
    expect(failDrainRes.status).toBe(OFFLINE_SYNC_DEFAULTS.STATUS_ERROR);
    expect((failDrainRes.body as any).pendingCount).toBe(2);
    expect(countSpy).toHaveBeenCalledTimes(3);
    expect(getAllSpy).toHaveBeenCalledTimes(1);

    // 4. URL_DRAIN online success calls getAll() once for replay and count() once for post-drain count
    const okDrainRes = await interceptor(
      { ...req, method: 'GET', url: OFFLINE_SYNC_DEFAULTS.URL_DRAIN },
      vi.fn().mockResolvedValue(makeResponse()),
    );
    expect(okDrainRes.status).toBe(OFFLINE_SYNC_DEFAULTS.STATUS_OK);
    expect((okDrainRes.body as any).pendingCount).toBe(0);
    expect(countSpy).toHaveBeenCalledTimes(4);
    expect(getAllSpy).toHaveBeenCalledTimes(2);
  });

  it('falls back to store.getAll() when a custom OfflineQueueStore does not implement count()', async () => {
    const items: Array<{ id: string; timestamp: number; request: SerializableRequest }> = [
      { id: 'custom-1', timestamp: 1, request: { ...req, body: { order: 1 } } },
    ];
    const customStore: OfflineQueueStore = {
      enqueue: vi.fn(async (r) => {
        const id = `custom-${items.length + 1}`;
        items.push({ id, timestamp: Date.now(), request: r });
        return id;
      }),
      getAll: vi.fn(async () => [...items]),
      dequeue: vi.fn(async (id) => {
        const idx = items.findIndex((item) => item.id === id);
        if (idx !== -1) {
          items.splice(idx, 1);
        }
      }),
    };

    const interceptor = offlineSyncQueueInterceptor({ store: customStore });

    // URL_STATUS falls back to getAll()
    const statusRes = await interceptor(
      { ...req, method: 'GET', url: OFFLINE_SYNC_DEFAULTS.URL_STATUS },
      vi.fn(),
    );
    expect(statusRes.status).toBe(OFFLINE_SYNC_DEFAULTS.STATUS_OK);
    expect(statusRes.body).toEqual({ online: true, pendingCount: 1 });
    expect(customStore.getAll).toHaveBeenCalledTimes(1);

    // URL_DRAIN while offline falls back to getAll()
    (globalThis as any).navigator.onLine = false;
    const offlineDrainRes = await interceptor(
      { ...req, method: 'GET', url: OFFLINE_SYNC_DEFAULTS.URL_DRAIN },
      vi.fn(),
    );
    expect(offlineDrainRes.status).toBe(OFFLINE_SYNC_DEFAULTS.STATUS_UNAVAILABLE);
    expect((offlineDrainRes.body as any).pendingCount).toBe(1);
    expect(customStore.getAll).toHaveBeenCalledTimes(2);

    // URL_DRAIN online success falls back to getAll() for post-drain count
    (globalThis as any).navigator.onLine = true;
    const drainRes = await interceptor(
      { ...req, method: 'GET', url: OFFLINE_SYNC_DEFAULTS.URL_DRAIN },
      vi.fn().mockResolvedValue(makeResponse()),
    );
    expect(drainRes.status).toBe(OFFLINE_SYNC_DEFAULTS.STATUS_OK);
    expect((drainRes.body as any).pendingCount).toBe(0);
    expect(customStore.getAll).toHaveBeenCalledTimes(4);
  });

  it('returns English default messages for queued responses and enqueue failures', async () => {
    (globalThis as any).navigator.onLine = false;

    const store = new InMemoryQueueStore();
    const interceptor = offlineSyncQueueInterceptor({ store });

    const queuedRes = await interceptor(req, vi.fn());
    expect(queuedRes.status).toBe(OFFLINE_SYNC_DEFAULTS.STATUS_ACCEPTED);
    expect((queuedRes.body as { message: string }).message).toBe(
      OFFLINE_SYNC_DEFAULTS.MESSAGE_QUEUED,
    );

    const failingStore: OfflineQueueStore = {
      enqueue: vi.fn().mockRejectedValue(new Error('QuotaExceededError')),
      getAll: vi.fn().mockResolvedValue([]),
      dequeue: vi.fn().mockResolvedValue(undefined),
    };
    const failingInterceptor = offlineSyncQueueInterceptor({ store: failingStore });
    await expect(failingInterceptor(req, vi.fn())).rejects.toThrow(
      OFFLINE_SYNC_DEFAULTS.MESSAGE_ENQUEUE_FAILED,
    );
  });

  it('respects optional custom messages overrides on OfflineSyncConfig', async () => {
    (globalThis as any).navigator.onLine = false;

    const store = new InMemoryQueueStore();
    const customQueued = 'Saved offline. Will sync automatically.';
    const customFailed = 'Offline storage unavailable.';

    const interceptor = offlineSyncQueueInterceptor({
      store,
      messages: {
        queued: customQueued,
        enqueueFailed: customFailed,
      },
    });

    const queuedRes = await interceptor(req, vi.fn());
    expect(queuedRes.status).toBe(OFFLINE_SYNC_DEFAULTS.STATUS_ACCEPTED);
    expect((queuedRes.body as { message: string }).message).toBe(customQueued);

    const failingStore: OfflineQueueStore = {
      enqueue: vi.fn().mockRejectedValue(new Error('Disk full')),
      getAll: vi.fn().mockResolvedValue([]),
      dequeue: vi.fn().mockResolvedValue(undefined),
    };
    const failingInterceptor = offlineSyncQueueInterceptor({
      store: failingStore,
      messages: {
        enqueueFailed: customFailed,
      },
    });

    await expect(failingInterceptor(req, vi.fn())).rejects.toThrow(customFailed);
  });
});
