import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cacheInterceptor } from './cache-interceptor';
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

describe('cacheInterceptor', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('returns cached response on second identical GET (next not called twice)', async () => {
    const next = vi.fn().mockResolvedValue(makeResponse({ id: 1 }));
    const interceptor = cacheInterceptor({ ttl: 60000 });

    const first = await interceptor(req, next);
    const second = await interceptor(req, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(first).toEqual(second);
  });

  it('re-fetches after TTL expires', async () => {
    const next = vi.fn().mockResolvedValue(makeResponse());
    const interceptor = cacheInterceptor({ ttl: 1000 });

    await interceptor(req, next);
    vi.advanceTimersByTime(1001);
    await interceptor(req, next);

    expect(next).toHaveBeenCalledTimes(2);
  });

  it('does NOT cache POST requests by default', async () => {
    const postReq: SerializableRequest = { ...req, method: 'POST', body: { name: 'test' } };
    const next = vi.fn().mockResolvedValue(makeResponse());
    const interceptor = cacheInterceptor();

    await interceptor(postReq, next);
    await interceptor(postReq, next);

    expect(next).toHaveBeenCalledTimes(2);
  });

  it('evicts oldest entry when maxEntries is exceeded', async () => {
    const next = vi.fn().mockResolvedValue(makeResponse());
    const interceptor = cacheInterceptor({ ttl: 60000, maxEntries: 2 });

    const makeReq = (url: string): SerializableRequest => ({ ...req, url });

    // Fill cache: a, b
    await interceptor(makeReq('https://api.example.com/a'), next); // cache: {a}
    await interceptor(makeReq('https://api.example.com/b'), next); // cache: {a, b}
    expect(next).toHaveBeenCalledTimes(2);

    // Add c — evicts a (oldest) → cache: {b, c}
    await interceptor(makeReq('https://api.example.com/c'), next);
    expect(next).toHaveBeenCalledTimes(3);

    // c is now cached
    await interceptor(makeReq('https://api.example.com/c'), next);
    expect(next).toHaveBeenCalledTimes(3);

    // a was evicted — re-fetching adds it → evicts b (oldest) → cache: {c, a}
    await interceptor(makeReq('https://api.example.com/a'), next);
    expect(next).toHaveBeenCalledTimes(4);

    // b was also evicted by previous step — must re-fetch
    await interceptor(makeReq('https://api.example.com/b'), next);
    expect(next).toHaveBeenCalledTimes(5);
  });

  it('never caches when ttl is 0', async () => {
    const next = vi.fn().mockResolvedValue(makeResponse());
    const interceptor = cacheInterceptor({ ttl: 0 });

    await interceptor(req, next);
    await interceptor(req, next);

    expect(next).toHaveBeenCalledTimes(2);
  });

  it('differentiates cached QUERY requests by request body', async () => {
    const queryReqA: SerializableRequest = { ...req, method: 'QUERY', body: { q: 'angular' } };
    const queryReqB: SerializableRequest = { ...req, method: 'QUERY', body: { q: 'signals' } };
    const next = vi
      .fn()
      .mockResolvedValueOnce(makeResponse({ hit: 'a' }))
      .mockResolvedValueOnce(makeResponse({ hit: 'b' }));
    const interceptor = cacheInterceptor({ ttl: 60000, methods: ['GET', 'QUERY'] });

    const resA1 = await interceptor(queryReqA, next);
    const resA2 = await interceptor(queryReqA, next);
    const resB = await interceptor(queryReqB, next);

    expect(next).toHaveBeenCalledTimes(2);
    expect(resA1).toEqual({ ...makeResponse({ hit: 'a' }) });
    expect(resA2).toEqual(resA1);
    expect(resB).toEqual({ ...makeResponse({ hit: 'b' }) });
  });

  it('bypasses cache lookup and storage when req.context sets cacheBypass, skipCache, or cache=false', async () => {
    const next = vi
      .fn()
      .mockResolvedValueOnce(makeResponse({ v: 1 }))
      .mockResolvedValueOnce(makeResponse({ v: 2 }))
      .mockResolvedValueOnce(makeResponse({ v: 3 }))
      .mockResolvedValueOnce(makeResponse({ v: 4 }));
    const interceptor = cacheInterceptor({ ttl: 60000 });

    // Prime cache with normal request
    const cached = await interceptor(req, next);
    expect(cached.body).toEqual({ v: 1 });

    // Bypass flags ignore cached entry and do not overwrite it
    const r2 = await interceptor({ ...req, context: { cacheBypass: true } }, next);
    const r3 = await interceptor({ ...req, context: { skipCache: true } }, next);
    const r4 = await interceptor({ ...req, context: { cache: false } }, next);
    expect(r2.body).toEqual({ v: 2 });
    expect(r3.body).toEqual({ v: 3 });
    expect(r4.body).toEqual({ v: 4 });
    expect(next).toHaveBeenCalledTimes(4);

    // Original cached entry is still returned for a normal request
    const stillCached = await interceptor(req, next);
    expect(stillCached.body).toEqual({ v: 1 });
    expect(next).toHaveBeenCalledTimes(4);
  });

  it('honors per-request cacheTtl override including cacheTtl=0', async () => {
    const next = vi.fn().mockResolvedValue(makeResponse());
    const interceptor = cacheInterceptor({ ttl: 60000 });

    // Short per-request TTL
    await interceptor({ ...req, context: { cacheTtl: 500 } }, next);
    vi.advanceTimersByTime(501);
    await interceptor(req, next);
    expect(next).toHaveBeenCalledTimes(2);

    // cacheTtl: 0 disables caching for this request
    await interceptor(
      { ...req, url: 'https://api.example.com/no-cache', context: { cacheTtl: 0 } },
      next,
    );
    await interceptor({ ...req, url: 'https://api.example.com/no-cache' }, next);
    expect(next).toHaveBeenCalledTimes(4);
  });

  it('produces distinct cache entries for the same url with different req.params', async () => {
    const page1Req: SerializableRequest = { ...req, params: { page: ['1'] } };
    const page2Req: SerializableRequest = { ...req, params: { page: ['2'] } };
    const next = vi
      .fn()
      .mockResolvedValueOnce(makeResponse({ page: 1 }))
      .mockResolvedValueOnce(makeResponse({ page: 2 }));
    const interceptor = cacheInterceptor({ ttl: 60000 });

    const res1 = await interceptor(page1Req, next);
    const res2 = await interceptor(page2Req, next);
    const res1Cached = await interceptor(page1Req, next);
    const res2Cached = await interceptor(page2Req, next);

    expect(next).toHaveBeenCalledTimes(2);
    expect(res1.body).toEqual({ page: 1 });
    expect(res2.body).toEqual({ page: 2 });
    expect(res1Cached.body).toEqual({ page: 1 });
    expect(res2Cached.body).toEqual({ page: 2 });
  });

  it('maps equivalent query parameters in different orders and inline+params combinations to the same cache key', async () => {
    const next = vi.fn().mockResolvedValue(makeResponse({ items: [1, 2] }));
    const interceptor = cacheInterceptor({ ttl: 60000 });

    const first = await interceptor(
      { ...req, url: 'https://api.example.com/users?b=2&a=1', params: {} },
      next,
    );
    const second = await interceptor(
      { ...req, url: 'https://api.example.com/users', params: { a: ['1'], b: ['2'] } },
      next,
    );
    const third = await interceptor(
      { ...req, url: 'https://api.example.com/users?a=1', params: { b: ['2'] } },
      next,
    );

    expect(next).toHaveBeenCalledTimes(1);
    expect(first).toEqual(second);
    expect(third).toEqual(first);
  });

  it('does not mutate req.url or req.params before passing to next', async () => {
    const next = vi.fn().mockResolvedValue(makeResponse({ ok: true }));
    const interceptor = cacheInterceptor({ ttl: 60000 });
    const parameterizedReq: SerializableRequest = {
      ...req,
      url: 'https://api.example.com/users',
      params: { page: ['2'], filter: ['active'] },
    };

    await interceptor(parameterizedReq, next);

    expect(next).toHaveBeenCalledWith(parameterizedReq);
    expect(parameterizedReq.url).toBe('https://api.example.com/users');
    expect(parameterizedReq.params).toEqual({ page: ['2'], filter: ['active'] });
  });

  it('differentiates cached entries by req.responseType', async () => {
    const next = vi
      .fn()
      .mockResolvedValueOnce(makeResponse({ asJson: true }))
      .mockResolvedValueOnce(makeResponse('plain-text'));
    const interceptor = cacheInterceptor({ ttl: 60000 });

    const jsonRes = await interceptor({ ...req, responseType: 'json' }, next);
    const textRes = await interceptor({ ...req, responseType: 'text' }, next);

    expect(next).toHaveBeenCalledTimes(2);
    expect(jsonRes.body).toEqual({ asJson: true });
    expect(textRes.body).toBe('plain-text');
  });

  it('deduplicates concurrent identical requests and cleans up in-flight entry after resolution', async () => {
    let resolveFetch!: (res: SerializableResponse) => void;
    const next = vi.fn().mockImplementation(
      () =>
        new Promise<SerializableResponse>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    const interceptor = cacheInterceptor({ ttl: 1000 });

    const p1 = interceptor({ ...req, params: { a: ['1'], b: ['2'] } }, next);
    const p2 = interceptor({ ...req, params: { b: ['2'], a: ['1'] } }, next);

    expect(next).toHaveBeenCalledTimes(1);

    const payload = makeResponse({ shared: true });
    resolveFetch(payload);

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toEqual(payload);
    expect(r2).toEqual(payload);

    // After TTL expires, a new request triggers a fresh fetch (in-flight entry was cleaned up)
    vi.advanceTimersByTime(1001);
    next.mockResolvedValueOnce(makeResponse({ shared: 'refreshed' }));
    const r3 = await interceptor({ ...req, params: { a: ['1'], b: ['2'] } }, next);
    expect(next).toHaveBeenCalledTimes(2);
    expect(r3.body).toEqual({ shared: 'refreshed' });
  });

  it('cleans up in-flight entry after rejection so subsequent retries execute normally', async () => {
    let rejectFetch!: (err: Error) => void;
    const next = vi.fn().mockImplementationOnce(
      () =>
        new Promise<SerializableResponse>((_, reject) => {
          rejectFetch = reject;
        }),
    );
    const interceptor = cacheInterceptor({ ttl: 60000 });

    const p1 = interceptor(req, next);
    const p2 = interceptor(req, next);
    expect(next).toHaveBeenCalledTimes(1);

    rejectFetch(new Error('Network down'));

    await expect(p1).rejects.toThrow('Network down');
    await expect(p2).rejects.toThrow('Network down');

    next.mockResolvedValueOnce(makeResponse({ recovered: true }));
    const r3 = await interceptor(req, next);
    expect(next).toHaveBeenCalledTimes(2);
    expect(r3.body).toEqual({ recovered: true });
  });

  it('skips caching HTTP 4xx, HTTP 5xx, and ok: false responses without evicting valid entries', async () => {
    const next = vi
      .fn()
      .mockResolvedValueOnce(makeResponse({ valid: true }))
      .mockResolvedValueOnce({ ...makeResponse({ error: 'not found' }), status: 404 })
      .mockResolvedValueOnce({ ...makeResponse({ error: 'server error' }), status: 500 })
      .mockResolvedValueOnce({ ...makeResponse({ error: 'parse fail' }), status: 200, ok: false })
      .mockResolvedValueOnce(makeResponse({ recovered: 404 }))
      .mockResolvedValueOnce(makeResponse({ recovered: 500 }))
      .mockResolvedValueOnce(makeResponse({ recovered: 'ok-false' }));

    const interceptor = cacheInterceptor({ ttl: 60000, maxEntries: 1 });

    // Seed valid entry at maxEntries=1
    const valid = await interceptor({ ...req, url: 'https://api.example.com/valid' }, next);
    expect(valid.body).toEqual({ valid: true });

    // Non-2xx and ok: false responses are returned but NOT cached and must NOT evict /valid
    const r404 = await interceptor({ ...req, url: 'https://api.example.com/404' }, next);
    const r500 = await interceptor({ ...req, url: 'https://api.example.com/500' }, next);
    const rOkFalse = await interceptor({ ...req, url: 'https://api.example.com/bad-json' }, next);
    expect(r404.status).toBe(404);
    expect(r500.status).toBe(500);
    expect(rOkFalse.ok).toBe(false);

    // /valid is still cached
    const stillValid = await interceptor({ ...req, url: 'https://api.example.com/valid' }, next);
    expect(stillValid.body).toEqual({ valid: true });
    expect(next).toHaveBeenCalledTimes(4);

    // Re-requesting the failed endpoints hits next again
    expect((await interceptor({ ...req, url: 'https://api.example.com/404' }, next)).body).toEqual({
      recovered: 404,
    });
    expect((await interceptor({ ...req, url: 'https://api.example.com/500' }, next)).body).toEqual({
      recovered: 500,
    });
    expect(
      (await interceptor({ ...req, url: 'https://api.example.com/bad-json' }, next)).body,
    ).toEqual({ recovered: 'ok-false' });
    expect(next).toHaveBeenCalledTimes(7);
  });

  it('bypasses in-flight deduplication when deduplicate is false', async () => {
    const resolvers: Array<(res: SerializableResponse) => void> = [];
    const next = vi.fn().mockImplementation(
      () =>
        new Promise<SerializableResponse>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    const interceptor = cacheInterceptor({ ttl: 60000, deduplicate: false });

    const p1 = interceptor(req, next);
    const p2 = interceptor(req, next);

    expect(next).toHaveBeenCalledTimes(2);
    resolvers[0](makeResponse({ call: 1 }));
    resolvers[1](makeResponse({ call: 2 }));

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.body).toEqual({ call: 1 });
    expect(r2.body).toEqual({ call: 2 });
  });

  it('bypasses in-flight deduplication when req.reportProgress is true', async () => {
    const resolvers: Array<(res: SerializableResponse) => void> = [];
    const next = vi.fn().mockImplementation(
      () =>
        new Promise<SerializableResponse>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    const interceptor = cacheInterceptor({ ttl: 60000 });
    const progressReq: SerializableRequest = { ...req, reportProgress: true };

    const p1 = interceptor(progressReq, next);
    const p2 = interceptor(progressReq, next);

    expect(next).toHaveBeenCalledTimes(2);
    resolvers[0](makeResponse({ stream: 1 }));
    resolvers[1](makeResponse({ stream: 2 }));

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.body).toEqual({ stream: 1 });
    expect(r2.body).toEqual({ stream: 2 });
  });

  it('cleans up in-flight tracking when next(req) throws synchronously', async () => {
    const next = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error('Sync failure');
      })
      .mockResolvedValueOnce(makeResponse({ recovered: true }));
    const interceptor = cacheInterceptor({ ttl: 60000, deduplicate: true });

    await expect(interceptor(req, next)).rejects.toThrow('Sync failure');

    const recovered = await interceptor(req, next);
    expect(next).toHaveBeenCalledTimes(2);
    expect(recovered.body).toEqual({ recovered: true });
  });

  it('clones ArrayBufferView sub-views and DataView bodies independently across cache hits', async () => {
    const backing = new Uint8Array([0, 1, 10, 20, 30, 40, 99, 99]).buffer;
    const subView = new Uint8Array(backing, 2, 4);
    const dataView = new DataView(backing, 2, 4);

    const next = vi
      .fn()
      .mockResolvedValueOnce(makeResponse(subView))
      .mockResolvedValueOnce(makeResponse(dataView));
    const interceptor = cacheInterceptor({ ttl: 60000 });

    const viewReq: SerializableRequest = {
      ...req,
      url: 'https://api.example.com/subview',
      responseType: 'arraybuffer',
    };
    const r1 = await interceptor(viewReq, next);
    const r2 = await interceptor(viewReq, next);

    expect(next).toHaveBeenCalledTimes(1);
    const v1 = r1.body as Uint8Array;
    const v2 = r2.body as Uint8Array;
    expect(v1).toBeInstanceOf(Uint8Array);
    expect(v2).toBeInstanceOf(Uint8Array);
    expect(v1.buffer).not.toBe(v2.buffer);
    expect(Array.from(v1)).toEqual([10, 20, 30, 40]);
    expect(Array.from(v2)).toEqual([10, 20, 30, 40]);

    const dvReq: SerializableRequest = {
      ...req,
      url: 'https://api.example.com/dataview',
      responseType: 'arraybuffer',
    };
    const d1 = await interceptor(dvReq, next);
    const d2 = await interceptor(dvReq, next);

    expect(next).toHaveBeenCalledTimes(2);
    const dv1 = d1.body as DataView;
    const dv2 = d2.body as DataView;
    expect(dv1).toBeInstanceOf(DataView);
    expect(dv2).toBeInstanceOf(DataView);
    expect(dv1.buffer).not.toBe(dv2.buffer);
    expect(dv1.getUint32(0)).toBe(dv2.getUint32(0));
  });

  it('clones depth-1 object and array bodies containing ArrayBuffer properties across cache hits', async () => {
    const objBuf = new Uint8Array([1, 2, 3]).buffer;
    const arrBuf = new Uint8Array([4, 5, 6]).buffer;
    const next = vi
      .fn()
      .mockResolvedValueOnce(makeResponse({ data: objBuf, label: 'obj' }))
      .mockResolvedValueOnce(makeResponse([arrBuf, 'tail']));
    const interceptor = cacheInterceptor({ ttl: 60000 });

    const objReq: SerializableRequest = { ...req, url: 'https://api.example.com/obj-buf' };
    const o1 = await interceptor(objReq, next);
    const o2 = await interceptor(objReq, next);
    expect(next).toHaveBeenCalledTimes(1);
    const o1Body = o1.body as { data: ArrayBuffer; label: string };
    const o2Body = o2.body as { data: ArrayBuffer; label: string };
    expect(o1Body.data).not.toBe(o2Body.data);
    expect(Array.from(new Uint8Array(o1Body.data))).toEqual([1, 2, 3]);
    expect(Array.from(new Uint8Array(o2Body.data))).toEqual([1, 2, 3]);
    expect(o2Body.label).toBe('obj');

    const arrReq: SerializableRequest = { ...req, url: 'https://api.example.com/arr-buf' };
    const a1 = await interceptor(arrReq, next);
    const a2 = await interceptor(arrReq, next);
    expect(next).toHaveBeenCalledTimes(2);
    const a1Body = a1.body as [ArrayBuffer, string];
    const a2Body = a2.body as [ArrayBuffer, string];
    expect(a1Body[0]).not.toBe(a2Body[0]);
    expect(Array.from(new Uint8Array(a1Body[0]))).toEqual([4, 5, 6]);
    expect(Array.from(new Uint8Array(a2Body[0]))).toEqual([4, 5, 6]);
    expect(a2Body[1]).toBe('tail');
  });

  it('does not cache non-cloneable ReadableStream bodies', async () => {
    const OriginalReadableStream = globalThis.ReadableStream;
    class FakeReadableStream {
      constructor(public readonly id: number) {}
    }
    if (typeof globalThis.ReadableStream === 'undefined') {
      (globalThis as Record<string, unknown>)['ReadableStream'] = FakeReadableStream;
    }

    try {
      const stream1 = new globalThis.ReadableStream();
      const stream2 = new globalThis.ReadableStream();
      const next = vi
        .fn()
        .mockResolvedValueOnce(makeResponse(stream1))
        .mockResolvedValueOnce(makeResponse(stream2));
      const interceptor = cacheInterceptor({ ttl: 60000 });

      const r1 = await interceptor(req, next);
      const r2 = await interceptor(req, next);

      expect(next).toHaveBeenCalledTimes(2);
      expect(r1.body).toBe(stream1);
      expect(r2.body).toBe(stream2);
    } finally {
      if (OriginalReadableStream === undefined) {
        delete (globalThis as Record<string, unknown>)['ReadableStream'];
      }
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

    it('bypasses cache lookup and storage for Authorization, Cookie, Proxy-Authorization (case-insensitive) and withCredentials: true by default', async () => {
      const next = vi
        .fn()
        .mockResolvedValueOnce(makeResponse({ principal: 'auth-1' }))
        .mockResolvedValueOnce(makeResponse({ principal: 'auth-2' }))
        .mockResolvedValueOnce(makeResponse({ principal: 'cookie-1' }))
        .mockResolvedValueOnce(makeResponse({ principal: 'cookie-2' }))
        .mockResolvedValueOnce(makeResponse({ principal: 'proxy-1' }))
        .mockResolvedValueOnce(makeResponse({ principal: 'proxy-2' }))
        .mockResolvedValueOnce(makeResponse({ principal: 'wc-1' }))
        .mockResolvedValueOnce(makeResponse({ principal: 'wc-2' }));
      const interceptor = cacheInterceptor({ ttl: 60_000 });

      const a1 = await interceptor(makeCredReq({ Authorization: ['Bearer user-a'] }), next);
      const a2 = await interceptor(makeCredReq({ authorization: ['Bearer user-a'] }), next);
      const c1 = await interceptor(makeCredReq({ Cookie: ['sid=abc'] }), next);
      const c2 = await interceptor(makeCredReq({ cookie: ['sid=abc'] }), next);
      const p1 = await interceptor(makeCredReq({ 'Proxy-Authorization': ['Basic xyz'] }), next);
      const p2 = await interceptor(makeCredReq({ 'proxy-authorization': ['Basic xyz'] }), next);
      const w1 = await interceptor(makeCredReq({}, true), next);
      const w2 = await interceptor(makeCredReq({}, true), next);

      expect(next).toHaveBeenCalledTimes(8);
      expect(a1.body).toEqual({ principal: 'auth-1' });
      expect(a2.body).toEqual({ principal: 'auth-2' });
      expect(c1.body).toEqual({ principal: 'cookie-1' });
      expect(c2.body).toEqual({ principal: 'cookie-2' });
      expect(p1.body).toEqual({ principal: 'proxy-1' });
      expect(p2.body).toEqual({ principal: 'proxy-2' });
      expect(w1.body).toEqual({ principal: 'wc-1' });
      expect(w2.body).toEqual({ principal: 'wc-2' });
    });

    it('never leaks User A authenticated private/no-store response to a subsequent unauthenticated caller', async () => {
      const next = vi
        .fn()
        .mockResolvedValueOnce({
          ...makeResponse({ secret: 'user-a-private' }),
          headers: { 'Cache-Control': ['private, no-store'] },
        })
        .mockResolvedValueOnce(makeResponse({ public: 'anonymous' }));
      const interceptor = cacheInterceptor({ ttl: 60_000 });

      const resA = await interceptor(
        makeCredReq({ Authorization: ['Bearer marker-user-a'] }, true),
        next,
      );
      const resB = await interceptor(makeCredReq({}, false), next);

      expect(next).toHaveBeenCalledTimes(2);
      expect(resA.body).toEqual({ secret: 'user-a-private' });
      expect(resB.body).toEqual({ public: 'anonymous' });
    });

    it('does not coalesce concurrent in-flight requests with distinct Authorization headers or withCredentials: true by default', async () => {
      const resolvers: Array<(res: SerializableResponse) => void> = [];
      const next = vi.fn().mockImplementation(
        () =>
          new Promise<SerializableResponse>((resolve) => {
            resolvers.push(resolve);
          }),
      );
      const interceptor = cacheInterceptor({ ttl: 60_000, deduplicate: true });

      const pA = interceptor(makeCredReq({ Authorization: ['Bearer marker-user-a'] }), next);
      const pB = interceptor(makeCredReq({ Authorization: ['Bearer marker-user-b'] }), next);

      expect(next).toHaveBeenCalledTimes(2);
      resolvers[0](makeResponse({ principal: 'user-a' }));
      resolvers[1](makeResponse({ principal: 'user-b' }));

      const [resA, resB] = await Promise.all([pA, pB]);
      expect(resA.body).toEqual({ principal: 'user-a' });
      expect(resB.body).toEqual({ principal: 'user-b' });
    });

    it('bypasses cache lookup, storage, and in-flight deduplication when request Cache-Control has no-store or no-cache', async () => {
      const next = vi
        .fn()
        .mockResolvedValueOnce(makeResponse({ v: 1 }))
        .mockResolvedValueOnce(makeResponse({ v: 2 }))
        .mockResolvedValueOnce(makeResponse({ v: 3 }));
      const interceptor = cacheInterceptor({ ttl: 60_000 });

      // Seed public cache entry
      expect((await interceptor(req, next)).body).toEqual({ v: 1 });

      // Request with Cache-Control: no-store or no-cache bypasses cached entry and does not overwrite it
      expect(
        (await interceptor({ ...req, headers: { 'Cache-Control': ['no-store'] } }, next)).body,
      ).toEqual({ v: 2 });
      expect(
        (await interceptor({ ...req, headers: { 'cache-control': ['NO-CACHE, max-age=0'] } }, next))
          .body,
      ).toEqual({ v: 3 });
      expect(next).toHaveBeenCalledTimes(3);

      // Original cached entry remains intact for normal request
      expect((await interceptor(req, next)).body).toEqual({ v: 1 });
      expect(next).toHaveBeenCalledTimes(3);
    });

    it('refuses to store responses with Cache-Control: no-store, no-cache, or private (including quoted directives)', async () => {
      const next = vi
        .fn()
        .mockResolvedValueOnce({
          ...makeResponse({ kind: 'no-store-1' }),
          headers: { 'Cache-Control': ['public, NO-STORE'] },
        })
        .mockResolvedValueOnce(makeResponse({ kind: 'no-store-2' }))
        .mockResolvedValueOnce({
          ...makeResponse({ kind: 'no-cache-1' }),
          headers: { 'cache-control': ['no-cache="Set-Cookie, Authorization", max-age=60'] },
        })
        .mockResolvedValueOnce(makeResponse({ kind: 'no-cache-2' }))
        .mockResolvedValueOnce({
          ...makeResponse({ kind: 'private-1' }),
          headers: { 'Cache-Control': ['private="Set-Cookie", max-age=60'] },
        })
        .mockResolvedValueOnce(makeResponse({ kind: 'private-2' }));
      const interceptor = cacheInterceptor({ ttl: 60_000 });

      const noStoreReq = { ...req, url: 'https://api.example.com/no-store' };
      const noCacheReq = { ...req, url: 'https://api.example.com/no-cache' };
      const privateReq = { ...req, url: 'https://api.example.com/private' };

      expect((await interceptor(noStoreReq, next)).body).toEqual({ kind: 'no-store-1' });
      expect((await interceptor(noStoreReq, next)).body).toEqual({ kind: 'no-store-2' });

      expect((await interceptor(noCacheReq, next)).body).toEqual({ kind: 'no-cache-1' });
      expect((await interceptor(noCacheReq, next)).body).toEqual({ kind: 'no-cache-2' });

      expect((await interceptor(privateReq, next)).body).toEqual({ kind: 'private-1' });
      expect((await interceptor(privateReq, next)).body).toEqual({ kind: 'private-2' });

      expect(next).toHaveBeenCalledTimes(6);
    });

    it('refuses to store responses with Vary: * and uncovered Vary headers, but caches when varyHeaders covers them', async () => {
      const next = vi
        .fn()
        .mockResolvedValueOnce({
          ...makeResponse({ v: 'star-1' }),
          headers: { Vary: ['*'] },
        })
        .mockResolvedValueOnce(makeResponse({ v: 'star-2' }))
        .mockResolvedValueOnce({
          ...makeResponse({ v: 'uncovered-1' }),
          headers: { Vary: ['Accept-Language'] },
        })
        .mockResolvedValueOnce(makeResponse({ v: 'uncovered-2' }));

      const defaultInterceptor = cacheInterceptor({ ttl: 60_000 });
      const starReq = { ...req, url: 'https://api.example.com/vary-star' };
      const langReq = {
        ...req,
        url: 'https://api.example.com/vary-lang',
        headers: { 'Accept-Language': ['en-US'] },
      };

      expect((await defaultInterceptor(starReq, next)).body).toEqual({ v: 'star-1' });
      expect((await defaultInterceptor(starReq, next)).body).toEqual({ v: 'star-2' });
      expect((await defaultInterceptor(langReq, next)).body).toEqual({ v: 'uncovered-1' });
      expect((await defaultInterceptor(langReq, next)).body).toEqual({ v: 'uncovered-2' });
      expect(next).toHaveBeenCalledTimes(4);

      // With varyHeaders configured, isolates by header value and caches safely
      const varyNext = vi
        .fn()
        .mockResolvedValueOnce({
          ...makeResponse({ lang: 'en' }),
          headers: { Vary: ['Accept-Language'] },
        })
        .mockResolvedValueOnce({
          ...makeResponse({ lang: 'es' }),
          headers: { Vary: ['Accept-Language'] },
        })
        .mockResolvedValueOnce({
          ...makeResponse({ star: 1 }),
          headers: { Vary: ['Accept-Language, *'] },
        })
        .mockResolvedValueOnce(makeResponse({ star: 2 }));

      const varyInterceptor = cacheInterceptor({
        ttl: 60_000,
        varyHeaders: ['Accept-Language'],
      });

      const enReq = { ...langReq, headers: { 'Accept-Language': ['en-US'] } };
      const enLowerReq = { ...langReq, headers: { 'accept-language': ['en-US'] } };
      const esReq = { ...langReq, headers: { 'Accept-Language': ['es-ES'] } };

      expect((await varyInterceptor(enReq, varyNext)).body).toEqual({ lang: 'en' });
      expect((await varyInterceptor(enLowerReq, varyNext)).body).toEqual({ lang: 'en' });
      expect((await varyInterceptor(esReq, varyNext)).body).toEqual({ lang: 'es' });
      expect(varyNext).toHaveBeenCalledTimes(2);

      // Vary: * is still refused even when varyHeaders is set
      expect((await varyInterceptor(starReq, varyNext)).body).toEqual({ star: 1 });
      expect((await varyInterceptor(starReq, varyNext)).body).toEqual({ star: 2 });
      expect(varyNext).toHaveBeenCalledTimes(4);
    });

    it('isolates distinct credentials via SHA-256 and allows Cache-Control: private when allowAuthenticatedCache is true', async () => {
      const next = vi
        .fn()
        .mockResolvedValueOnce({
          ...makeResponse({ user: 'alice' }),
          headers: { 'Cache-Control': ['private, max-age=60'], Vary: ['Authorization'] },
        })
        .mockResolvedValueOnce({
          ...makeResponse({ user: 'bob' }),
          headers: { 'Cache-Control': ['private, max-age=60'], Vary: ['Authorization'] },
        })
        .mockResolvedValueOnce({
          ...makeResponse({ user: 'anon' }),
          headers: { 'Cache-Control': ['public, max-age=60'] },
        })
        .mockResolvedValueOnce({
          ...makeResponse({ secret: 'no-store-1' }),
          headers: { 'Cache-Control': ['private, no-store'] },
        })
        .mockResolvedValueOnce({
          ...makeResponse({ secret: 'no-store-2' }),
          headers: { 'Cache-Control': ['private, no-store'] },
        });

      const interceptor = cacheInterceptor({ ttl: 60_000, allowAuthenticatedCache: true });

      const aliceReq = makeCredReq({ Authorization: ['Bearer alice-token'] });
      const bobReq = makeCredReq({ Authorization: ['Bearer bob-token'] });
      const anonReq = makeCredReq({}, false);

      expect((await interceptor(aliceReq, next)).body).toEqual({ user: 'alice' });
      expect((await interceptor(bobReq, next)).body).toEqual({ user: 'bob' });
      expect((await interceptor(anonReq, next)).body).toEqual({ user: 'anon' });

      // Subsequent hits return each caller's isolated entry without calling next again
      expect((await interceptor(aliceReq, next)).body).toEqual({ user: 'alice' });
      expect((await interceptor(bobReq, next)).body).toEqual({ user: 'bob' });
      expect((await interceptor(anonReq, next)).body).toEqual({ user: 'anon' });
      expect(next).toHaveBeenCalledTimes(3);

      // Even with allowAuthenticatedCache: true, Cache-Control: no-store is never cached
      const sensitiveReq = {
        ...aliceReq,
        url: 'https://api.example.com/account/secrets',
      };
      expect((await interceptor(sensitiveReq, next)).body).toEqual({ secret: 'no-store-1' });
      expect((await interceptor(sensitiveReq, next)).body).toEqual({ secret: 'no-store-2' });
      expect(next).toHaveBeenCalledTimes(5);
    });
  });
});

function createTransferDetachingPort() {
  const listeners = new Set<(event: MessageEvent) => void>();
  const received: Array<{ data: any; transfer: Transferable[] }> = [];

  const port = {
    addEventListener(type: string, listener: (event: MessageEvent) => void) {
      if (type === 'message') {
        listeners.add(listener);
      }
    },
    removeEventListener(type: string, listener: (event: MessageEvent) => void) {
      if (type === 'message') {
        listeners.delete(listener);
      }
    },
    postMessage(data: unknown, transfer: Transferable[] = []) {
      const cloned = structuredClone(data, { transfer });
      received.push({ data: cloned, transfer });
    },
  };

  const dispatch = (data: unknown) => {
    for (const listener of listeners) {
      listener({ data } as MessageEvent);
    }
  };

  return { port, received, dispatch };
}

async function flushMicrotasks(turns = 8): Promise<void> {
  for (let i = 0; i < turns; i++) {
    await Promise.resolve();
  }
}

describe('cacheInterceptor + attachPortLoop transfer detachment integration', () => {
  it('returns equal non-detached ArrayBuffers across repeat cached requests without DataCloneError', async () => {
    const { port, received, dispatch } = createTransferDetachingPort();
    const expectedBytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const finalHandler = vi.fn(async () => ({
      status: 200,
      statusText: 'OK',
      headers: { 'content-type': ['application/octet-stream'] },
      body: expectedBytes.slice().buffer,
      url: 'https://api.example.com/file.pdf',
      ok: true,
    }));

    const chain = buildChain([cacheInterceptor({ ttl: 60_000 })], finalHandler);
    const cleanup = attachPortLoop(port, chain);

    try {
      const binaryReq: SerializableRequest = {
        ...req,
        url: 'https://api.example.com/file.pdf',
        responseType: 'arraybuffer',
      };

      dispatch({ type: 'request', requestId: 'bin-1', payload: binaryReq });
      await flushMicrotasks();

      dispatch({ type: 'request', requestId: 'bin-2', payload: binaryReq });
      await flushMicrotasks();

      expect(finalHandler).toHaveBeenCalledTimes(1);
      expect(received).toHaveLength(2);

      const firstBuf = received[0].data.responses[0].result.body as ArrayBuffer;
      const secondBuf = received[1].data.responses[0].result.body as ArrayBuffer;

      expect(Object.prototype.toString.call(firstBuf)).toBe('[object ArrayBuffer]');
      expect(Object.prototype.toString.call(secondBuf)).toBe('[object ArrayBuffer]');
      expect((received[0].transfer[0] as ArrayBuffer).byteLength).toBe(0);
      expect((received[1].transfer[0] as ArrayBuffer).byteLength).toBe(0);
      expect(firstBuf).not.toBe(secondBuf);
      expect(firstBuf.byteLength).toBe(8);
      expect(secondBuf.byteLength).toBe(8);
      expect(Array.from(new Uint8Array(firstBuf))).toEqual(Array.from(expectedBytes));
      expect(Array.from(new Uint8Array(secondBuf))).toEqual(Array.from(expectedBytes));
    } finally {
      cleanup();
    }
  });

  it('returns complete decoded strings across repeat cached requests over 102,400 UTF-8 bytes without mutating cached body', async () => {
    const { port, received, dispatch } = createTransferDetachingPort();
    const largeString = 'payload-chunk-'.repeat(8000); // > 102,400 bytes
    const interceptor = cacheInterceptor({ ttl: 60_000 });
    const finalHandler = vi.fn(async () => ({
      status: 200,
      statusText: 'OK',
      headers: { 'content-type': ['text/plain'] },
      body: largeString,
      url: 'https://api.example.com/large.txt',
      ok: true,
    }));

    const chain = buildChain([interceptor], finalHandler);
    const cleanup = attachPortLoop(port, chain);

    try {
      const textReq: SerializableRequest = {
        ...req,
        url: 'https://api.example.com/large.txt',
        responseType: 'text',
      };

      dispatch({ type: 'request', requestId: 'str-1', payload: textReq });
      await flushMicrotasks();

      dispatch({ type: 'request', requestId: 'str-2', payload: textReq });
      await flushMicrotasks();

      expect(finalHandler).toHaveBeenCalledTimes(1);
      expect(received).toHaveLength(2);

      const decoder = new TextDecoder();
      for (const batch of received) {
        const result = batch.data.responses[0].result;
        expect(result._bodyWasString).toBe(true);
        expect(Object.prototype.toString.call(result.body)).toBe('[object ArrayBuffer]');
        expect((batch.transfer[0] as ArrayBuffer).byteLength).toBe(0);
        expect((result.body as ArrayBuffer).byteLength).toBeGreaterThan(102_400);
        expect(decoder.decode(result.body as ArrayBuffer)).toBe(largeString);
      }

      // Direct hit on the interceptor still returns the unmutated cached string
      const directHit = await interceptor(textReq, finalHandler);
      expect(typeof directHit.body).toBe('string');
      expect(directHit.body).toBe(largeString);
      expect(finalHandler).toHaveBeenCalledTimes(1);
    } finally {
      cleanup();
    }
  });

  it('delivers distinct non-detached ArrayBuffers to concurrent deduplicated requests', async () => {
    const { port, received, dispatch } = createTransferDetachingPort();
    const expectedBytes = new Uint8Array([9, 8, 7, 6, 5, 4, 3, 2]);
    let resolveFetch!: (res: SerializableResponse) => void;
    const finalHandler = vi.fn(
      () =>
        new Promise<SerializableResponse>((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const chain = buildChain([cacheInterceptor({ ttl: 60_000, deduplicate: true })], finalHandler);
    const cleanup = attachPortLoop(port, chain);

    try {
      const binaryReq: SerializableRequest = {
        ...req,
        url: 'https://api.example.com/concurrent.bin',
        responseType: 'arraybuffer',
      };

      dispatch({ type: 'request', requestId: 'conc-1', payload: binaryReq });
      dispatch({ type: 'request', requestId: 'conc-2', payload: binaryReq });
      expect(finalHandler).toHaveBeenCalledTimes(1);

      resolveFetch({
        status: 200,
        statusText: 'OK',
        headers: {},
        body: expectedBytes.slice().buffer,
        url: binaryReq.url,
        ok: true,
      });

      await flushMicrotasks();

      const allResponses = received.flatMap((batch) => batch.data.responses);
      expect(allResponses).toHaveLength(2);

      const buf1 = allResponses[0].result.body as ArrayBuffer;
      const buf2 = allResponses[1].result.body as ArrayBuffer;
      expect(Object.prototype.toString.call(buf1)).toBe('[object ArrayBuffer]');
      expect(Object.prototype.toString.call(buf2)).toBe('[object ArrayBuffer]');
      expect(buf1).not.toBe(buf2);
      expect(buf1.byteLength).toBe(8);
      expect(buf2.byteLength).toBe(8);
      expect(Array.from(new Uint8Array(buf1))).toEqual(Array.from(expectedBytes));
      expect(Array.from(new Uint8Array(buf2))).toEqual(Array.from(expectedBytes));
    } finally {
      cleanup();
    }
  });
});
