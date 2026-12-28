import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cacheInterceptor } from './cache-interceptor';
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
});
