import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { offlineCacheInterceptor } from './offline-cache-interceptor';
import { buildChain } from './worker-fetch-executor';
import { attachPortLoop } from './worker-port-loop';
import type { SerializableRequest, SerializableResponse } from './worker-interceptor.types';

const req: SerializableRequest = {
  method: 'GET',
  url: 'https://api.example.com/users',
  headers: {},
  params: {},
  body: null,
  responseType: 'json',
  withCredentials: false,
  context: {},
};

function makeResponse(body: unknown = { ok: true }): SerializableResponse {
  return { status: 200, statusText: 'OK', headers: {}, body, url: req.url };
}

describe('offlineCacheInterceptor', () => {
  let mockCaches: any;
  let mockCache: any;
  let originalCaches: any;
  let originalResponse: any;

  beforeEach(() => {
    vi.useFakeTimers();

    // Mock global Response class if not present in test env
    if (typeof globalThis.Response === 'undefined') {
      originalResponse = undefined;
      (globalThis as any).Response = class MockResponse {
        headers = new Map<string, string>();
        constructor(
          public bodyStr: string,
          public init?: any,
        ) {
          if (init?.headers) {
            Object.entries(init.headers).forEach(([k, v]) => {
              this.headers.set(k, v as string);
            });
          }
        }
        get status() {
          return this.init?.status ?? 200;
        }
        get statusText() {
          return this.init?.statusText ?? 'OK';
        }
        async json() {
          return JSON.parse(this.bodyStr);
        }
        async text() {
          return this.bodyStr;
        }
      };
    } else {
      originalResponse = globalThis.Response;
    }

    // Setup Cache Mock
    const cacheStore = new Map<string, any>();
    mockCache = {
      match: vi.fn().mockImplementation(async (key) => {
        const stored = cacheStore.get(key);
        if (!stored) return null;
        return typeof stored.clone === 'function' ? stored.clone() : stored;
      }),
      put: vi.fn().mockImplementation(async (key, val) => {
        cacheStore.set(key, val);
      }),
      delete: vi.fn().mockImplementation(async (key) => cacheStore.delete(key)),
    };

    mockCaches = {
      open: vi.fn().mockResolvedValue(mockCache),
    };

    originalCaches = (globalThis as any).caches;
    (globalThis as any).caches = mockCaches;
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalCaches !== undefined) {
      (globalThis as any).caches = originalCaches;
    } else {
      delete (globalThis as any).caches;
    }
    if (originalResponse !== undefined) {
      globalThis.Response = originalResponse;
    }
  });

  const flushMicrotasks = async (turns = 6): Promise<void> => {
    for (let i = 0; i < turns; i++) {
      await Promise.resolve();
    }
  };

  it('performs standard network-first fetching and populates cache', async () => {
    const next = vi.fn().mockResolvedValue(makeResponse({ count: 10 }));
    const interceptor = offlineCacheInterceptor({ strategy: 'network-first' });

    const result = await interceptor(req, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(result.body).toEqual({ count: 10 });

    await flushMicrotasks();

    expect(mockCaches.open).toHaveBeenCalledWith('ah-http-offline-cache');
    expect(mockCache.put).toHaveBeenCalled();
  });

  it('resolves network-first requests before a delayed cache.put finishes', async () => {
    let resolvePut!: () => void;
    let putCompleted = false;
    mockCache.put.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolvePut = () => {
            putCompleted = true;
            resolve();
          };
        }),
    );

    const next = vi.fn().mockResolvedValue(makeResponse({ fast: true }));
    const interceptor = offlineCacheInterceptor({ strategy: 'network-first' });

    const result = await interceptor(req, next);

    expect(result.body).toEqual({ fast: true });
    expect(putCompleted).toBe(false);

    await flushMicrotasks();
    expect(mockCache.put).toHaveBeenCalledTimes(1);
    expect(putCompleted).toBe(false);

    resolvePut();
    await flushMicrotasks();
    expect(putCompleted).toBe(true);
  });

  it('calls caches.open only once across 20 consecutive GET requests in network-first and cache-first', async () => {
    const networkFirst = offlineCacheInterceptor({ strategy: 'network-first' });
    const nextNetwork = vi.fn().mockResolvedValue(makeResponse({ ok: true }));

    for (let i = 0; i < 20; i++) {
      const result = await networkFirst({ ...req, url: `${req.url}/${i}` }, nextNetwork);
      expect(result.body).toEqual({ ok: true });
    }
    await flushMicrotasks();
    expect(mockCaches.open).toHaveBeenCalledTimes(1);

    mockCaches.open.mockClear();

    const cacheFirst = offlineCacheInterceptor({ strategy: 'cache-first' });
    const nextCache = vi.fn().mockResolvedValue(makeResponse({ cached: true }));

    for (let i = 0; i < 20; i++) {
      const result = await cacheFirst(req, nextCache);
      expect(result.body).toEqual({ cached: true });
    }
    await flushMicrotasks();
    expect(mockCaches.open).toHaveBeenCalledTimes(1);
  });

  it('falls back to next(req) when caches.open rejects and retries open on the next request', async () => {
    const logger = {
      error: vi.fn(),
      warn: vi.fn(),
      info: vi.fn(),
      debug: vi.fn(),
    };
    mockCaches.open
      .mockRejectedValueOnce(new Error('CacheStorage unavailable'))
      .mockResolvedValue(mockCache);

    const interceptor = offlineCacheInterceptor({ strategy: 'network-first', logger });
    const next1 = vi.fn().mockResolvedValue(makeResponse({ attempt: 1 }));
    const next2 = vi.fn().mockResolvedValue(makeResponse({ attempt: 2 }));

    const result1 = await interceptor(req, next1);
    expect(result1.body).toEqual({ attempt: 1 });
    expect(next1).toHaveBeenCalledTimes(1);

    await flushMicrotasks();
    expect(mockCaches.open).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledTimes(1);

    const result2 = await interceptor(req, next2);
    expect(result2.body).toEqual({ attempt: 2 });

    await flushMicrotasks();
    expect(mockCaches.open).toHaveBeenCalledTimes(2);
    expect(mockCache.put).toHaveBeenCalledTimes(1);
  });

  it('falls back to next(req) in cache-first when caches.open rejects and retries open on subsequent access', async () => {
    mockCaches.open.mockRejectedValueOnce(new Error('SecurityError')).mockResolvedValue(mockCache);

    const interceptor = offlineCacheInterceptor({ strategy: 'cache-first' });
    const next = vi.fn().mockResolvedValue(makeResponse({ recovered: true }));

    const result = await interceptor(req, next);
    expect(result.body).toEqual({ recovered: true });
    expect(next).toHaveBeenCalledTimes(1);

    await flushMicrotasks();
    expect(mockCaches.open).toHaveBeenCalledTimes(2);
    expect(mockCache.put).toHaveBeenCalledTimes(1);
  });

  it('waits for an in-flight background write on the same cacheKey during immediate offline fallback', async () => {
    let resolvePut!: () => void;
    const originalPutImpl = mockCache.put.getMockImplementation();
    mockCache.put.mockImplementation(
      (key: string, val: unknown) =>
        new Promise<void>((resolve) => {
          resolvePut = () => {
            void originalPutImpl?.(key, val);
            resolve();
          };
        }),
    );

    const interceptor = offlineCacheInterceptor({ strategy: 'network-first' });

    const firstResult = await interceptor(req, vi.fn().mockResolvedValue(makeResponse({ id: 99 })));
    expect(firstResult.body).toEqual({ id: 99 });

    // Immediately trigger offline fallback while the background write is still in flight
    const fallbackPromise = interceptor(req, vi.fn().mockRejectedValue(new Error('Offline')));

    await flushMicrotasks();
    expect(mockCache.put).toHaveBeenCalledTimes(1);
    expect(mockCache.match).not.toHaveBeenCalled();

    resolvePut();
    const fallbackResult = await fallbackPromise;
    expect(fallbackResult.status).toBe(200);
    expect(fallbackResult.body).toEqual({ id: 99 });
    expect(mockCache.match).toHaveBeenCalledTimes(1);
  });

  it('never calls caches.open for non-GET requests', async () => {
    const postReq: SerializableRequest = {
      ...req,
      method: 'POST',
      body: { name: 'Alice' },
    };
    const next = vi.fn().mockResolvedValue(makeResponse({ created: true }));
    const interceptor = offlineCacheInterceptor();

    const result = await interceptor(postReq, next);

    expect(result.body).toEqual({ created: true });
    expect(next).toHaveBeenCalledTimes(1);
    expect(mockCaches.open).not.toHaveBeenCalled();
  });

  it('falls back to next(req) when Cache API is not available', async () => {
    delete (globalThis as any).caches;
    const next = vi.fn().mockResolvedValue(makeResponse({ direct: true }));
    const interceptor = offlineCacheInterceptor();

    const result = await interceptor(req, next);

    expect(result.body).toEqual({ direct: true });
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('serves cached response when offline/network failure in network-first strategy', async () => {
    const interceptor = offlineCacheInterceptor({ strategy: 'network-first' });

    // 1. Populates cache first
    const nextSuccess = vi.fn().mockResolvedValue(makeResponse({ count: 42 }));
    await interceptor(req, nextSuccess);

    // 2. Next request fails (network error)
    const nextFailure = vi.fn().mockRejectedValue(new Error('Network error'));
    const result = await interceptor(req, nextFailure);

    expect(result.status).toBe(200);
    expect(result.body).toEqual({ count: 42 });
  });

  it('uses cache-first strategy to serve from cache immediately and revalidate in background', async () => {
    const interceptor = offlineCacheInterceptor({ strategy: 'cache-first' });

    // 1. Populates cache
    const nextSuccess = vi.fn().mockResolvedValue(makeResponse({ version: 1 }));
    await interceptor(req, nextSuccess);

    // 2. Request again with different server response
    const nextFresh = vi.fn().mockResolvedValue(makeResponse({ version: 2 }));
    const result = await interceptor(req, nextFresh);

    // Should return version 1 immediately
    expect(result.body).toEqual({ version: 1 });

    // But should asynchronously trigger nextFresh in background to revalidate cache
    await vi.runAllTimersAsync();
    expect(nextFresh).toHaveBeenCalledTimes(1);

    // Third request should now see version 2
    const result3 = await interceptor(req, vi.fn());
    expect(result3.body).toEqual({ version: 2 });
  });

  it('deletes expired cache entries based on TTL', async () => {
    const interceptor = offlineCacheInterceptor({ strategy: 'network-first', ttl: 5000 });

    // Populate
    await interceptor(req, vi.fn().mockResolvedValue(makeResponse({ val: 'test' })));

    // Fast-forward past TTL
    vi.advanceTimersByTime(5001);

    // Request again, network fails. Cache should be deleted and not returned
    const next = vi.fn().mockRejectedValue(new Error('Network error'));
    await expect(interceptor(req, next)).rejects.toThrow('Network error');
    expect(mockCache.delete).toHaveBeenCalled();
  });

  it('bypasses offline cache if custom bypassHeader is present', async () => {
    const bypassReq: SerializableRequest = {
      ...req,
      headers: { 'x-bypass-offline-cache': ['true'] },
    };
    const next = vi.fn().mockResolvedValue(makeResponse());
    const interceptor = offlineCacheInterceptor();

    await interceptor(bypassReq, next);

    expect(mockCaches.open).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('stores and retrieves separate Cache API entries for different req.params', async () => {
    const interceptor = offlineCacheInterceptor({ strategy: 'network-first' });
    const page1Req: SerializableRequest = { ...req, params: { page: ['1'] } };
    const page2Req: SerializableRequest = { ...req, params: { page: ['2'] } };

    await interceptor(page1Req, vi.fn().mockResolvedValue(makeResponse({ page: 1 })));
    await interceptor(page2Req, vi.fn().mockResolvedValue(makeResponse({ page: 2 })));
    await flushMicrotasks();

    const offlinePage1 = await interceptor(
      page1Req,
      vi.fn().mockRejectedValue(new Error('Offline')),
    );
    const offlinePage2 = await interceptor(
      page2Req,
      vi.fn().mockRejectedValue(new Error('Offline')),
    );

    expect(offlinePage1.body).toEqual({ page: 1 });
    expect(offlinePage2.body).toEqual({ page: 2 });
  });

  it('normalizes parameter order and combines inline URL query string with req.params', async () => {
    const interceptor = offlineCacheInterceptor({ strategy: 'network-first' });

    await interceptor(
      { ...req, url: 'https://api.example.com/users?b=2&a=1', params: {} },
      vi.fn().mockResolvedValue(makeResponse({ normalized: true })),
    );
    await flushMicrotasks();

    const fromParams = await interceptor(
      { ...req, url: 'https://api.example.com/users', params: { a: ['1'], b: ['2'] } },
      vi.fn().mockRejectedValue(new Error('Offline')),
    );
    const fromCombined = await interceptor(
      { ...req, url: 'https://api.example.com/users?a=1', params: { b: ['2'] } },
      vi.fn().mockRejectedValue(new Error('Offline')),
    );

    expect(fromParams.body).toEqual({ normalized: true });
    expect(fromCombined.body).toEqual({ normalized: true });
  });

  it('deduplicates concurrent identical requests and cleans up after resolution or rejection', async () => {
    let resolveFetch!: (res: SerializableResponse) => void;
    const next = vi.fn().mockImplementationOnce(
      () =>
        new Promise<SerializableResponse>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    const interceptor = offlineCacheInterceptor({ strategy: 'network-first' });

    const p1 = interceptor({ ...req, params: { a: ['1'], b: ['2'] } }, next);
    const p2 = interceptor({ ...req, params: { b: ['2'], a: ['1'] } }, next);

    expect(next).toHaveBeenCalledTimes(1);
    resolveFetch(makeResponse({ deduped: true }));

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.body).toEqual({ deduped: true });
    expect(r2.body).toEqual({ deduped: true });

    // Clean up on rejection
    let rejectFetch!: (err: Error) => void;
    const failingNext = vi.fn().mockImplementationOnce(
      () =>
        new Promise<SerializableResponse>((_, reject) => {
          rejectFetch = reject;
        }),
    );
    const failReq: SerializableRequest = {
      ...req,
      url: 'https://api.example.com/uncached',
    };

    const f1 = interceptor(failReq, failingNext);
    const f2 = interceptor(failReq, failingNext);
    expect(failingNext).toHaveBeenCalledTimes(1);

    rejectFetch(new Error('Down'));
    await expect(f1).rejects.toThrow('Down');
    await expect(f2).rejects.toThrow('Down');

    // Subsequent call executes normally
    const retryNext = vi.fn().mockResolvedValue(makeResponse({ recovered: true }));
    const r3 = await interceptor(failReq, retryNext);
    expect(retryNext).toHaveBeenCalledTimes(1);
    expect(r3.body).toEqual({ recovered: true });
  });

  it('bypasses in-flight deduplication when deduplicate is false or reportProgress is true', async () => {
    const resolversA: Array<(res: SerializableResponse) => void> = [];
    const nextA = vi.fn().mockImplementation(
      () =>
        new Promise<SerializableResponse>((resolve) => {
          resolversA.push(resolve);
        }),
    );
    const noDedup = offlineCacheInterceptor({ strategy: 'network-first', deduplicate: false });

    const a1 = noDedup(req, nextA);
    const a2 = noDedup(req, nextA);
    expect(nextA).toHaveBeenCalledTimes(2);
    resolversA[0](makeResponse({ n: 1 }));
    resolversA[1](makeResponse({ n: 2 }));
    await Promise.all([a1, a2]);

    const resolversB: Array<(res: SerializableResponse) => void> = [];
    const nextB = vi.fn().mockImplementation(
      () =>
        new Promise<SerializableResponse>((resolve) => {
          resolversB.push(resolve);
        }),
    );
    const withProgress = offlineCacheInterceptor({ strategy: 'network-first' });
    const progressReq: SerializableRequest = { ...req, reportProgress: true };

    const b1 = withProgress(progressReq, nextB);
    const b2 = withProgress(progressReq, nextB);
    expect(nextB).toHaveBeenCalledTimes(2);
    resolversB[0](makeResponse({ p: 1 }));
    resolversB[1](makeResponse({ p: 2 }));
    await Promise.all([b1, b2]);
  });

  it('deduplicates concurrent background revalidation fetches in cache-first strategy', async () => {
    const interceptor = offlineCacheInterceptor({ strategy: 'cache-first' });

    // Prime cache
    await interceptor(req, vi.fn().mockResolvedValue(makeResponse({ version: 1 })));
    await flushMicrotasks();

    // Two concurrent cache hits while background revalidation is in flight
    let resolveRevalidate!: (res: SerializableResponse) => void;
    const nextRevalidate = vi.fn().mockImplementation(
      () =>
        new Promise<SerializableResponse>((resolve) => {
          resolveRevalidate = resolve;
        }),
    );

    const [hit1, hit2] = await Promise.all([
      interceptor(req, nextRevalidate),
      interceptor(req, nextRevalidate),
    ]);

    expect(hit1.body).toEqual({ version: 1 });
    expect(hit2.body).toEqual({ version: 1 });
    expect(nextRevalidate).toHaveBeenCalledTimes(1);

    resolveRevalidate(makeResponse({ version: 2 }));
    await flushMicrotasks();

    // After previous revalidation settles, a subsequent cache hit can revalidate again
    const nextRevalidate2 = vi.fn().mockResolvedValue(makeResponse({ version: 3 }));
    const hit3 = await interceptor(req, nextRevalidate2);
    expect(hit3.body).toEqual({ version: 2 });
    expect(nextRevalidate2).toHaveBeenCalledTimes(1);
  });

  it('delivers distinct non-detached ArrayBuffers to concurrent deduplicated requests through attachPortLoop', async () => {
    const listeners = new Set<(event: MessageEvent) => void>();
    const received: Array<{ data: any; transfer: Transferable[] }> = [];
    const port = {
      addEventListener(type: string, listener: (event: MessageEvent) => void) {
        if (type === 'message') listeners.add(listener);
      },
      removeEventListener(type: string, listener: (event: MessageEvent) => void) {
        if (type === 'message') listeners.delete(listener);
      },
      postMessage(data: unknown, transfer: Transferable[] = []) {
        const cloned = structuredClone(data, { transfer });
        received.push({ data: cloned, transfer });
      },
    };

    const expectedBytes = new Uint8Array([11, 22, 33, 44, 55, 66]);
    let resolveFetch!: (res: SerializableResponse) => void;
    const finalHandler = vi.fn(
      () =>
        new Promise<SerializableResponse>((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const chain = buildChain(
      [offlineCacheInterceptor({ strategy: 'network-first', deduplicate: true })],
      finalHandler,
    );
    const cleanup = attachPortLoop(port, chain);

    try {
      const binaryReq: SerializableRequest = {
        ...req,
        url: 'https://api.example.com/offline-concurrent.bin',
        responseType: 'arraybuffer',
      };

      for (const listener of listeners) {
        listener({
          data: { type: 'request', requestId: 'off-1', payload: binaryReq },
        } as MessageEvent);
        listener({
          data: { type: 'request', requestId: 'off-2', payload: binaryReq },
        } as MessageEvent);
      }

      expect(finalHandler).toHaveBeenCalledTimes(1);

      resolveFetch({
        status: 200,
        statusText: 'OK',
        headers: {},
        body: expectedBytes.slice().buffer,
        url: binaryReq.url,
        ok: true,
      });

      await flushMicrotasks(10);

      const allResponses = received.flatMap((batch) => batch.data.responses);
      expect(allResponses).toHaveLength(2);

      const buf1 = allResponses[0].result.body as ArrayBuffer;
      const buf2 = allResponses[1].result.body as ArrayBuffer;
      expect(Object.prototype.toString.call(buf1)).toBe('[object ArrayBuffer]');
      expect(Object.prototype.toString.call(buf2)).toBe('[object ArrayBuffer]');
      expect(buf1).not.toBe(buf2);
      expect(buf1.byteLength).toBe(6);
      expect(buf2.byteLength).toBe(6);
      expect(Array.from(new Uint8Array(buf1))).toEqual(Array.from(expectedBytes));
      expect(Array.from(new Uint8Array(buf2))).toEqual(Array.from(expectedBytes));
    } finally {
      cleanup();
    }
  });

  it('writes the full large string body to the Cache API when attachPortLoop flushes in the same microtask cycle', async () => {
    const listeners = new Set<(event: MessageEvent) => void>();
    const received: Array<{ data: any; transfer: Transferable[] }> = [];
    const port = {
      addEventListener(type: string, listener: (event: MessageEvent) => void) {
        if (type === 'message') listeners.add(listener);
      },
      removeEventListener(type: string, listener: (event: MessageEvent) => void) {
        if (type === 'message') listeners.delete(listener);
      },
      postMessage(data: unknown, transfer: Transferable[] = []) {
        const cloned = structuredClone(data, { transfer });
        received.push({ data: cloned, transfer });
      },
    };

    const largeString = 'offline-large-body-'.repeat(6000); // > 102,400 UTF-8 bytes
    const interceptor = offlineCacheInterceptor({ strategy: 'network-first' });
    const finalHandler = vi.fn(async () => ({
      status: 200,
      statusText: 'OK',
      headers: { 'content-type': ['text/plain'] },
      body: largeString,
      url: 'https://api.example.com/large-offline.txt',
      ok: true,
    }));

    const chain = buildChain([interceptor], finalHandler);
    const cleanup = attachPortLoop(port, chain);

    try {
      const textReq: SerializableRequest = {
        ...req,
        url: 'https://api.example.com/large-offline.txt',
        responseType: 'text',
      };

      for (const listener of listeners) {
        listener({
          data: { type: 'request', requestId: 'off-large-1', payload: textReq },
        } as MessageEvent);
      }

      await flushMicrotasks(12);

      // Port flush transferred the encoded ArrayBuffer zero-copy
      expect(received).toHaveLength(1);
      const sentResult = received[0].data.responses[0].result;
      expect(sentResult._bodyWasString).toBe(true);
      expect(Object.prototype.toString.call(sentResult.body)).toBe('[object ArrayBuffer]');
      expect((received[0].transfer[0] as ArrayBuffer).byteLength).toBe(0);
      expect(new TextDecoder().decode(sentResult.body as ArrayBuffer)).toBe(largeString);

      // Background Cache API write persisted the full unmutated string
      expect(mockCache.put).toHaveBeenCalledTimes(1);
      const offlineFallback = await interceptor(
        textReq,
        vi.fn().mockRejectedValue(new Error('Offline')),
      );
      expect(offlineFallback.body).toBe(largeString);
    } finally {
      cleanup();
    }
  });

  describe('RFC 9111 credential and Cache-Control/Vary defaults', () => {
    const makeCredReq = (
      headers: Record<string, string[]> = {},
      withCredentials = false,
    ): SerializableRequest => ({
      ...req,
      url: 'https://api.example.com/account/profile',
      headers,
      withCredentials,
    });

    it('bypasses Cache Storage lookup, writes, offline fallback, and deduplication for credentialed requests by default', async () => {
      const interceptor = offlineCacheInterceptor({ strategy: 'network-first' });

      const authReq = makeCredReq({ Authorization: ['Bearer secret-a'] });
      const cookieReq = makeCredReq({ Cookie: ['session=abc'] });
      const proxyReq = makeCredReq({ 'Proxy-Authorization': ['Basic 123'] });
      const wcReq = makeCredReq({}, true);

      await interceptor(authReq, vi.fn().mockResolvedValue(makeResponse({ user: 'a' })));
      await interceptor(cookieReq, vi.fn().mockResolvedValue(makeResponse({ user: 'cookie' })));
      await interceptor(proxyReq, vi.fn().mockResolvedValue(makeResponse({ user: 'proxy' })));
      await interceptor(wcReq, vi.fn().mockResolvedValue(makeResponse({ user: 'wc' })));
      await flushMicrotasks();

      expect(mockCaches.open).not.toHaveBeenCalled();
      expect(mockCache.put).not.toHaveBeenCalled();

      // Concurrent credentialed requests with distinct tokens do not share an in-flight promise
      const resolvers: Array<(res: SerializableResponse) => void> = [];
      const concurrentNext = vi.fn().mockImplementation(
        () =>
          new Promise<SerializableResponse>((resolve) => {
            resolvers.push(resolve);
          }),
      );
      const pA = interceptor(
        makeCredReq({ Authorization: ['Bearer marker-user-a'] }),
        concurrentNext,
      );
      const pB = interceptor(
        makeCredReq({ Authorization: ['Bearer marker-user-b'] }),
        concurrentNext,
      );
      expect(concurrentNext).toHaveBeenCalledTimes(2);
      resolvers[0](makeResponse({ principal: 'user-a' }));
      resolvers[1](makeResponse({ principal: 'user-b' }));
      const [resA, resB] = await Promise.all([pA, pB]);
      expect(resA.body).toEqual({ principal: 'user-a' });
      expect(resB.body).toEqual({ principal: 'user-b' });
    });

    it('never serves Account A authenticated response to Account B in cache-first or network-first offline fallback', async () => {
      const cacheFirst = offlineCacheInterceptor({ strategy: 'cache-first' });
      const accountAReq = makeCredReq({ Authorization: ['Bearer account-a'] });
      const accountBReq = makeCredReq({ Authorization: ['Bearer account-b'] });
      const anonReq = makeCredReq({}, false);

      // Account A fetches profile in cache-first mode
      const nextA = vi.fn().mockResolvedValue(makeResponse({ account: 'A', balance: 9999 }));
      const resA = await cacheFirst(accountAReq, nextA);
      await flushMicrotasks();
      expect(resA.body).toEqual({ account: 'A', balance: 9999 });
      expect(mockCache.put).not.toHaveBeenCalled();

      // Account B and unauthenticated caller must NOT receive Account A's data
      const nextB = vi.fn().mockResolvedValue(makeResponse({ account: 'B', balance: 10 }));
      const resB = await cacheFirst(accountBReq, nextB);
      expect(resB.body).toEqual({ account: 'B', balance: 10 });
      expect(nextB).toHaveBeenCalledTimes(1);

      // In network-first mode, Account A's response is never persisted for offline fallback to Account B
      const networkFirst = offlineCacheInterceptor({ strategy: 'network-first' });
      await networkFirst(
        accountAReq,
        vi.fn().mockResolvedValue({
          ...makeResponse({ account: 'A-offline' }),
          headers: { 'Cache-Control': ['private, no-store'] },
        }),
      );
      await flushMicrotasks();
      expect(mockCache.put).not.toHaveBeenCalled();

      await expect(
        networkFirst(accountBReq, vi.fn().mockRejectedValue(new Error('Offline'))),
      ).rejects.toThrow('Offline');
      await expect(
        networkFirst(anonReq, vi.fn().mockRejectedValue(new Error('Offline'))),
      ).rejects.toThrow('Offline');
    });

    it('bypasses lookup and storage when request specifies Cache-Control: no-store or no-cache', async () => {
      const interceptor = offlineCacheInterceptor({ strategy: 'cache-first' });

      // Seed public cache entry
      await interceptor(req, vi.fn().mockResolvedValue(makeResponse({ version: 1 })));
      await flushMicrotasks();
      expect(mockCache.put).toHaveBeenCalledTimes(1);

      // Request with Cache-Control: no-store bypasses cache-first hit and does not overwrite cache
      const nextNoStore = vi.fn().mockResolvedValue(makeResponse({ version: 2 }));
      const resNoStore = await interceptor(
        { ...req, headers: { 'Cache-Control': ['no-store'] } },
        nextNoStore,
      );
      await flushMicrotasks();
      expect(resNoStore.body).toEqual({ version: 2 });
      expect(nextNoStore).toHaveBeenCalledTimes(1);
      expect(mockCache.put).toHaveBeenCalledTimes(1);

      // Request with Cache-Control: no-cache also bypasses cache-first hit
      const nextNoCache = vi.fn().mockResolvedValue(makeResponse({ version: 3 }));
      const resNoCache = await interceptor(
        { ...req, headers: { 'cache-control': ['no-cache'] } },
        nextNoCache,
      );
      await flushMicrotasks();
      expect(resNoCache.body).toEqual({ version: 3 });
      expect(nextNoCache).toHaveBeenCalledTimes(1);
      expect(mockCache.put).toHaveBeenCalledTimes(1);
    });

    it('never persists responses with Cache-Control: no-store, no-cache, private, or Vary: * in primary fetches or background revalidation', async () => {
      const networkFirst = offlineCacheInterceptor({ strategy: 'network-first' });

      const uncacheableHeaders: Array<Record<string, string[]>> = [
        { 'Cache-Control': ['no-store'] },
        { 'Cache-Control': ['no-cache'] },
        { 'Cache-Control': ['private, max-age=300'] },
        { Vary: ['*'] },
        { Vary: ['Accept-Language'] },
      ];

      for (let i = 0; i < uncacheableHeaders.length; i++) {
        const res = await networkFirst(
          { ...req, url: `https://api.example.com/uncacheable/${i}` },
          vi.fn().mockResolvedValue({
            ...makeResponse({ idx: i }),
            headers: uncacheableHeaders[i],
          }),
        );
        expect(res.body).toEqual({ idx: i });
      }
      await flushMicrotasks();
      expect(mockCache.put).not.toHaveBeenCalled();

      // Verify background revalidation in cache-first enforces the same Cache-Control checks
      const cacheFirst = offlineCacheInterceptor({ strategy: 'cache-first' });
      const revalReq = { ...req, url: 'https://api.example.com/reval-policy' };

      // 1. Seed cache with a cacheable public response
      await cacheFirst(revalReq, vi.fn().mockResolvedValue(makeResponse({ version: 'public-v1' })));
      await flushMicrotasks();
      expect(mockCache.put).toHaveBeenCalledTimes(1);

      // 2. Cache hit triggers background revalidation that returns Cache-Control: private, no-store
      const revalNext = vi.fn().mockResolvedValue({
        ...makeResponse({ version: 'private-v2' }),
        headers: { 'Cache-Control': ['private, no-store'] },
      });
      const hit = await cacheFirst(revalReq, revalNext);
      expect(hit.body).toEqual({ version: 'public-v1' });
      await flushMicrotasks(10);

      // Revalidation ran, but MUST NOT overwrite Cache Storage with the no-store response
      expect(revalNext).toHaveBeenCalledTimes(1);
      expect(mockCache.put).toHaveBeenCalledTimes(1);

      const subsequentHit = await cacheFirst(revalReq, vi.fn());
      expect(subsequentHit.body).toEqual({ version: 'public-v1' });
    });

    it('isolates distinct credentials via SHA-256 without leaking raw tokens in Cache Storage keys when allowAuthenticatedCache is true', async () => {
      const interceptor = offlineCacheInterceptor({
        strategy: 'network-first',
        allowAuthenticatedCache: true,
        varyHeaders: ['Accept-Language'],
      });

      const tokenA = 'super-secret-token-alice';
      const tokenB = 'super-secret-token-bob';

      const reqA = makeCredReq({
        Authorization: [`Bearer ${tokenA}`],
        'Accept-Language': ['en-US'],
      });
      const reqB = makeCredReq({
        Authorization: [`Bearer ${tokenB}`],
        'Accept-Language': ['en-US'],
      });

      await interceptor(
        reqA,
        vi.fn().mockResolvedValue({
          ...makeResponse({ user: 'alice' }),
          headers: { 'Cache-Control': ['private'], Vary: ['Authorization, Accept-Language'] },
        }),
      );
      await interceptor(
        reqB,
        vi.fn().mockResolvedValue({
          ...makeResponse({ user: 'bob' }),
          headers: { 'Cache-Control': ['private'], Vary: ['Authorization, Accept-Language'] },
        }),
      );
      await flushMicrotasks();

      expect(mockCache.put).toHaveBeenCalledTimes(2);
      const storedKeys = mockCache.put.mock.calls.map((call: unknown[]) => String(call[0]));
      expect(storedKeys[0]).not.toBe(storedKeys[1]);
      for (const key of storedKeys) {
        expect(key).not.toContain(tokenA);
        expect(key).not.toContain(tokenB);
      }

      // Offline fallback serves each user only their own cached entry
      const offlineA = await interceptor(reqA, vi.fn().mockRejectedValue(new Error('Offline')));
      const offlineB = await interceptor(reqB, vi.fn().mockRejectedValue(new Error('Offline')));
      expect(offlineA.body).toEqual({ user: 'alice' });
      expect(offlineB.body).toEqual({ user: 'bob' });

      // Unauthenticated caller offline gets no match
      await expect(
        interceptor(makeCredReq({}, false), vi.fn().mockRejectedValue(new Error('Offline'))),
      ).rejects.toThrow('Offline');
    });
  });
});
