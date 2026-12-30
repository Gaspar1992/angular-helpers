import { describe, expect, it, vi } from 'vitest';

import {
  createInFlightTracker,
  isCacheableResponse,
  type InFlightRecord,
} from './in-flight-tracker';
import { compileCacheInvalidationFilter } from './worker-cache-registry';
import type { SerializableResponse } from './worker-interceptor.types';

function makeFlight(overrides: Partial<InFlightRecord> = {}): InFlightRecord {
  return {
    cacheKey: 'GET:json:https://api.example.com/items',
    url: 'https://api.example.com/items',
    rawUrl: 'https://api.example.com/items',
    tags: [],
    invalidated: false,
    ...overrides,
  };
}

function makeResponse(overrides: Partial<SerializableResponse> = {}): SerializableResponse {
  return {
    status: 200,
    statusText: 'OK',
    headers: { 'content-type': ['application/json'] },
    body: { ok: true },
    url: 'https://api.example.com/items',
    ...overrides,
  };
}

describe('isCacheableResponse', () => {
  it('returns true for non-invalidated 2xx responses without ok: false', () => {
    expect(isCacheableResponse(makeResponse({ status: 200 }))).toBe(true);
    expect(isCacheableResponse(makeResponse({ status: 201, ok: true }))).toBe(true);
    expect(isCacheableResponse(makeResponse({ status: 299 }))).toBe(true);
  });

  it('returns false when invalidated, nullish, ok is false, or status is outside 2xx', () => {
    expect(isCacheableResponse(makeResponse(), true)).toBe(false);
    expect(isCacheableResponse(null)).toBe(false);
    expect(isCacheableResponse(undefined)).toBe(false);
    expect(isCacheableResponse(makeResponse({ ok: false }))).toBe(false);
    expect(isCacheableResponse(makeResponse({ status: 199 }))).toBe(false);
    expect(isCacheableResponse(makeResponse({ status: 300 }))).toBe(false);
    expect(isCacheableResponse(makeResponse({ status: 404 }))).toBe(false);
    expect(isCacheableResponse(makeResponse({ status: 500 }))).toBe(false);
  });
});

describe('createInFlightTracker', () => {
  it('returns the original response uncloned for a single deduplicated caller and clones for concurrent shared callers', async () => {
    const tracker = createInFlightTracker();

    // Single caller: response is not unnecessarily cloned
    const singleBuf = new Uint8Array([1, 2, 3]).buffer;
    const singleRes = makeResponse({ body: singleBuf });
    const singleOut = await tracker.run(makeFlight(), true, async () => singleRes);
    expect(singleOut).toBe(singleRes);
    expect(singleOut.body).toBe(singleBuf);

    // Concurrent shared callers: both callers receive independent cloned ArrayBuffers
    let resolveFetch!: (res: SerializableResponse) => void;
    const execute = vi.fn(
      () =>
        new Promise<SerializableResponse>((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const p1 = tracker.run(makeFlight(), true, execute);
    const p2 = tracker.run(makeFlight(), true, execute);
    expect(execute).toHaveBeenCalledTimes(1);

    const sharedBuf = new Uint8Array([4, 5, 6, 7]).buffer;
    resolveFetch(makeResponse({ body: sharedBuf }));

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).not.toBe(r2);
    expect(r1.body).not.toBe(r2.body);
    expect(Array.from(new Uint8Array(r1.body as ArrayBuffer))).toEqual([4, 5, 6, 7]);
    expect(Array.from(new Uint8Array(r2.body as ArrayBuffer))).toEqual([4, 5, 6, 7]);
  });

  it('handles synchronous throws from execute in both deduplicated and non-deduplicated modes without leaking state', async () => {
    const tracker = createInFlightTracker();
    const syncErr = new Error('sync boom');

    const dedupFlight = makeFlight();
    await expect(
      tracker.run(dedupFlight, true, () => {
        throw syncErr;
      }),
    ).rejects.toThrow('sync boom');

    const nonDedupFlight = makeFlight();
    await expect(
      tracker.run(nonDedupFlight, false, () => {
        throw syncErr;
      }),
    ).rejects.toThrow('sync boom');

    // Invalidation after sync throw must not touch already-cleaned flights
    const onInvalidate = vi.fn();
    tracker.invalidate(compileCacheInvalidationFilter({ all: true }), onInvalidate);
    expect(onInvalidate).not.toHaveBeenCalled();
    expect(dedupFlight.invalidated).toBe(false);
    expect(nonDedupFlight.invalidated).toBe(false);

    // Subsequent call on the same cacheKey executes cleanly
    const recovered = await tracker.run(makeFlight(), true, async () =>
      makeResponse({ body: { ok: 'recovered' } }),
    );
    expect(recovered.body).toEqual({ ok: 'recovered' });
  });

  it('invalidates only matching active flights and does not evict a newer post-invalidation in-flight entry', async () => {
    const tracker = createInFlightTracker();
    const resolvers: Array<(res: SerializableResponse) => void> = [];
    const execute = vi.fn(
      () =>
        new Promise<SerializableResponse>((resolve) => {
          resolvers.push(resolve);
        }),
    );

    const staleFlight = makeFlight();
    const stalePromise = tracker.run(staleFlight, true, execute);

    // Invalidate first flight while in progress
    const onInvalidate = vi.fn();
    tracker.invalidate(
      compileCacheInvalidationFilter({ urlPrefix: 'https://api.example.com/items' }),
      onInvalidate,
    );
    expect(staleFlight.invalidated).toBe(true);
    expect(onInvalidate).toHaveBeenCalledTimes(1);
    expect(onInvalidate).toHaveBeenCalledWith(staleFlight);

    // Start a fresh flight on the same cacheKey
    const freshFlight = makeFlight();
    const freshPromise = tracker.run(freshFlight, true, execute);
    expect(execute).toHaveBeenCalledTimes(2);

    // Resolving the stale flight must NOT delete the fresh flight's in-flight entry
    resolvers[0](makeResponse({ body: { v: 'stale' } }));
    await stalePromise;

    // A third concurrent caller must coalesce onto the still-active fresh flight
    const coalescedPromise = tracker.run(makeFlight(), true, execute);
    expect(execute).toHaveBeenCalledTimes(2);

    resolvers[1](makeResponse({ body: { v: 'fresh' } }));
    const [freshRes, coalescedRes] = await Promise.all([freshPromise, coalescedPromise]);
    expect(freshRes.body).toEqual({ v: 'fresh' });
    expect(coalescedRes.body).toEqual({ v: 'fresh' });
    expect(freshFlight.invalidated).toBe(false);
  });

  it('tracks manually registered flights via addFlight/removeFlight for invalidation', () => {
    interface CustomFlight extends InFlightRecord {
      kind: 'revalidation';
    }
    const tracker = createInFlightTracker<CustomFlight>();
    const flight: CustomFlight = { ...makeFlight(), kind: 'revalidation' };

    tracker.addFlight(flight);
    const onInvalidate = vi.fn();
    tracker.invalidate(
      compileCacheInvalidationFilter({ url: 'https://api.example.com/items' }),
      onInvalidate,
    );
    expect(flight.invalidated).toBe(true);
    expect(onInvalidate).toHaveBeenCalledWith(flight);

    tracker.removeFlight(flight);
    onInvalidate.mockClear();
    tracker.invalidate(compileCacheInvalidationFilter({ all: true }), onInvalidate);
    expect(onInvalidate).not.toHaveBeenCalled();
  });
});
