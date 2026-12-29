import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { signal, EnvironmentInjector, runInInjectionContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { createVectorResource } from './vector-resource';

describe('createVectorResource', () => {
  let injector: EnvironmentInjector;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    injector = TestBed.inject(EnvironmentInjector);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should return empty array if url is undefined or empty', async () => {
    await runInInjectionContext(injector, async () => {
      const urlSignal = signal<string | undefined>(undefined);
      const res = createVectorResource(urlSignal);

      await new Promise((r) => setTimeout(r, 20));
      expect(res.value()).toEqual([]);
    });
  });

  it('should fetch GeoJSON and convert to features', async () => {
    const geoJsonData = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          id: 'f1',
          geometry: { type: 'Point', coordinates: [10, 20] },
          properties: { name: 'Test Point' },
        },
      ],
    };

    const mockResponse = {
      ok: true,
      text: async () => JSON.stringify(geoJsonData),
      clone: () => mockResponse,
    };

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse as any);

    await runInInjectionContext(injector, async () => {
      const urlSignal = signal<string | undefined>('https://example.com/data.geojson');
      const res = createVectorResource(urlSignal);

      await new Promise((r) => setTimeout(r, 50));
      const value = res.value();
      expect(value).toBeDefined();
      expect(value?.length).toBe(1);
      expect(value?.[0].properties?.name).toBe('Test Point');
    });
  });

  it('should throw error when fetch fails with non-ok response', async () => {
    const mockResponse = {
      ok: false,
      statusText: 'Not Found',
    };

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse as any);

    await runInInjectionContext(injector, async () => {
      const urlSignal = signal<string | undefined>('https://example.com/notfound.geojson');
      const res = createVectorResource(urlSignal);

      await new Promise((r) => setTimeout(r, 50));
      expect(res.error()).toBeDefined();
    });
  });

  it('should use browser Cache API if available', async () => {
    const geoJsonData = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          id: 'cached-1',
          geometry: { type: 'Point', coordinates: [0, 0] },
          properties: { name: 'Cached Feature' },
        },
      ],
    };

    const mockCachedResponse = {
      ok: true,
      text: async () => JSON.stringify(geoJsonData),
    };

    const mockCache = {
      match: vi.fn().mockResolvedValue(mockCachedResponse),
      put: vi.fn().mockResolvedValue(undefined),
    };

    (globalThis as any).caches = {
      open: vi.fn().mockResolvedValue(mockCache),
    };

    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    await runInInjectionContext(injector, async () => {
      const urlSignal = signal<string | undefined>('https://example.com/cached.geojson');
      const res = createVectorResource(urlSignal);

      await new Promise((r) => setTimeout(r, 50));
      expect(mockCache.match).toHaveBeenCalledWith('https://example.com/cached.geojson');
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(res.value()?.length).toBe(1);
    });

    delete (globalThis as any).caches;
  });

  function makeGeoJson(id: string, name: string) {
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          id,
          geometry: { type: 'Point', coordinates: [1, 2] },
          properties: { name },
        },
      ],
    };
  }

  function makeMockResponse(data: unknown, init?: { headers?: Record<string, string> }) {
    const body = JSON.stringify(data);
    return new Response(body, {
      status: 200,
      statusText: 'OK',
      headers: init?.headers,
    });
  }

  function createInMemoryCache(initialEntries?: Map<string, Response>) {
    const store = new Map<string, Response>(initialEntries);
    const cache = {
      match: vi.fn(async (req: RequestInfo | URL) => {
        const key = typeof req === 'string' ? req : req.toString();
        const found = store.get(key);
        return found ? found.clone() : undefined;
      }),
      put: vi.fn(async (req: RequestInfo | URL, res: Response) => {
        const key = typeof req === 'string' ? req : req.toString();
        store.set(key, res);
      }),
      keys: vi.fn(async () => Array.from(store.keys()).map((url) => ({ url }) as Request)),
      delete: vi.fn(async (req: RequestInfo | URL) => {
        const key = typeof req === 'string' ? req : 'url' in req ? req.url : req.toString();
        return store.delete(key);
      }),
    };
    return { cache, store };
  }

  it('should reload features when url signal changes and reset to empty on undefined or empty string', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(makeMockResponse(makeGeoJson('f1', 'Region A')))
      .mockResolvedValueOnce(makeMockResponse(makeGeoJson('f2', 'Region B')));

    await runInInjectionContext(injector, async () => {
      const urlSignal = signal<string | undefined>('https://example.com/a.geojson');
      const res = createVectorResource(urlSignal, { cache: false });

      await new Promise((r) => setTimeout(r, 50));
      expect(res.value()?.[0].properties?.name).toBe('Region A');

      urlSignal.set('https://example.com/b.geojson');
      TestBed.tick();
      await new Promise((r) => setTimeout(r, 50));

      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(fetchSpy).toHaveBeenLastCalledWith(
        'https://example.com/b.geojson',
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
      expect(res.value()?.[0].properties?.name).toBe('Region B');

      urlSignal.set('');
      TestBed.tick();
      await new Promise((r) => setTimeout(r, 50));
      expect(res.value()).toEqual([]);

      urlSignal.set(undefined);
      TestBed.tick();
      await new Promise((r) => setTimeout(r, 50));
      expect(res.value()).toEqual([]);
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });
  });

  it('should abort in-flight fetch when url signal updates before completion', async () => {
    const capturedSignals: AbortSignal[] = [];
    let resolveFirstFetch: ((res: Response) => void) | undefined;

    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      if (init?.signal) {
        capturedSignals.push(init.signal);
      }
      if (input === 'https://example.com/slow.geojson') {
        return new Promise<Response>((resolve) => {
          resolveFirstFetch = resolve;
        });
      }
      return Promise.resolve(makeMockResponse(makeGeoJson('fast', 'Fast Region')));
    });

    await runInInjectionContext(injector, async () => {
      const urlSignal = signal<string | undefined>('https://example.com/slow.geojson');
      const res = createVectorResource(urlSignal, { cache: false });

      await new Promise((r) => setTimeout(r, 20));
      expect(capturedSignals).toHaveLength(1);
      expect(capturedSignals[0].aborted).toBe(false);

      urlSignal.set('https://example.com/fast.geojson');
      TestBed.tick();
      await new Promise((r) => setTimeout(r, 50));

      expect(capturedSignals[0].aborted).toBe(true);
      expect(res.value()?.[0].properties?.name).toBe('Fast Region');

      resolveFirstFetch?.(makeMockResponse(makeGeoJson('slow', 'Slow Region')));
      await new Promise((r) => setTimeout(r, 20));
      expect(res.value()?.[0].properties?.name).toBe('Fast Region');
    });
  });

  it('should fall back to fetch when caches.open, cache.match, or cache.put rejects', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => makeMockResponse(makeGeoJson('net', 'Network Feature')));

    // 1. caches.open rejects
    (globalThis as unknown as { caches: unknown }).caches = {
      open: vi.fn().mockRejectedValue(new DOMException('SecurityError')),
    };

    await runInInjectionContext(injector, async () => {
      const urlSignal = signal<string | undefined>('https://example.com/open-fail.geojson');
      const res = createVectorResource(urlSignal);
      await new Promise((r) => setTimeout(r, 50));
      expect(res.error()).toBeUndefined();
      expect(res.value()?.[0].properties?.name).toBe('Network Feature');
    });

    // 2. cache.match and cache.put reject
    const failingCache = {
      match: vi.fn().mockRejectedValue(new Error('match failed')),
      put: vi.fn().mockRejectedValue(new Error('quota exceeded')),
      keys: vi.fn().mockRejectedValue(new Error('keys failed')),
      delete: vi.fn().mockRejectedValue(new Error('delete failed')),
    };
    (globalThis as unknown as { caches: unknown }).caches = {
      open: vi.fn().mockResolvedValue(failingCache),
    };

    await runInInjectionContext(injector, async () => {
      const urlSignal = signal<string | undefined>('https://example.com/ops-fail.geojson');
      const res = createVectorResource(urlSignal);
      await new Promise((r) => setTimeout(r, 50));
      expect(res.error()).toBeUndefined();
      expect(res.value()?.[0].properties?.name).toBe('Network Feature');
      expect(failingCache.match).toHaveBeenCalled();
      expect(failingCache.put).toHaveBeenCalled();
    });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    delete (globalThis as unknown as { caches?: unknown }).caches;
  });

  it('should skip all Cache API calls when cache is false or enabled is false', async () => {
    const openSpy = vi.fn();
    (globalThis as unknown as { caches: unknown }).caches = {
      open: openSpy,
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      makeMockResponse(makeGeoJson('live', 'Live Feature')),
    );

    await runInInjectionContext(injector, async () => {
      const url1 = signal<string | undefined>('https://example.com/live-1.geojson');
      const res1 = createVectorResource(url1, { cache: false });

      const url2 = signal<string | undefined>('https://example.com/live-2.geojson');
      const res2 = createVectorResource(url2, { cache: { enabled: false } });

      await new Promise((r) => setTimeout(r, 50));
      expect(res1.value()?.[0].properties?.name).toBe('Live Feature');
      expect(res2.value()?.[0].properties?.name).toBe('Live Feature');
      expect(openSpy).not.toHaveBeenCalled();
    });

    delete (globalThis as unknown as { caches?: unknown }).caches;
  });

  it('should treat cached entries older than ttlMs as cache misses and fetch fresh data', async () => {
    const url = 'https://example.com/ttl.geojson';
    const expiredTimestamp = String(Date.now() - 10_000);
    const expiredResponse = makeMockResponse(makeGeoJson('old', 'Stale Feature'), {
      headers: { 'x-ol-vector-cached-at': expiredTimestamp },
    });

    const { cache, store } = createInMemoryCache(new Map([[url, expiredResponse]]));
    const openSpy = vi.fn().mockResolvedValue(cache);
    (globalThis as unknown as { caches: unknown }).caches = { open: openSpy };

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(makeMockResponse(makeGeoJson('new', 'Fresh Feature')));

    await runInInjectionContext(injector, async () => {
      const urlSignal = signal<string | undefined>(url);
      const res = createVectorResource(urlSignal, {
        cache: { cacheName: 'custom-ol-cache', ttlMs: 1000 },
      });

      await new Promise((r) => setTimeout(r, 50));
      expect(openSpy).toHaveBeenCalledWith('custom-ol-cache');
      expect(cache.delete).toHaveBeenCalledWith(url);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(res.value()?.[0].properties?.name).toBe('Fresh Feature');

      const stored = store.get(url);
      expect(stored?.headers.get('x-ol-vector-cached-at')).toBeTruthy();
    });

    delete (globalThis as unknown as { caches?: unknown }).caches;
  });

  it('should evict oldest cached keys when stored entries exceed maxEntries', async () => {
    const { cache, store } = createInMemoryCache();
    (globalThis as unknown as { caches: unknown }).caches = {
      open: vi.fn().mockResolvedValue(cache),
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
      makeMockResponse(makeGeoJson(String(input), `Feature ${String(input)}`)),
    );

    await runInInjectionContext(injector, async () => {
      const urlSignal = signal<string | undefined>('https://example.com/1.geojson');
      const res = createVectorResource(urlSignal, {
        cache: { maxEntries: 2, ttlMs: 60_000 },
      });

      await new Promise((r) => setTimeout(r, 40));
      urlSignal.set('https://example.com/2.geojson');
      TestBed.tick();
      await new Promise((r) => setTimeout(r, 40));
      urlSignal.set('https://example.com/3.geojson');
      TestBed.tick();
      await new Promise((r) => setTimeout(r, 40));

      expect(res.value()?.[0].properties?.name).toBe('Feature https://example.com/3.geojson');
      expect(Array.from(store.keys())).toEqual([
        'https://example.com/2.geojson',
        'https://example.com/3.geojson',
      ]);
      expect(cache.delete).toHaveBeenCalledTimes(1);
    });

    delete (globalThis as unknown as { caches?: unknown }).caches;
  });

  it('should safely attach cache timestamps without mutating immutable response headers', async () => {
    const { cache, store } = createInMemoryCache();
    (globalThis as unknown as { caches: unknown }).caches = {
      open: vi.fn().mockResolvedValue(cache),
    };

    const immutableResponse = makeMockResponse(makeGeoJson('imm', 'Immutable Feature'), {
      headers: { 'content-type': 'application/geo+json' },
    });
    vi.spyOn(immutableResponse.headers, 'set').mockImplementation(() => {
      throw new TypeError('Headers are immutable');
    });

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(immutableResponse);

    await runInInjectionContext(injector, async () => {
      const url = 'https://example.com/immutable.geojson';
      const urlSignal = signal<string | undefined>(url);
      const res = createVectorResource(urlSignal);

      await new Promise((r) => setTimeout(r, 50));
      expect(res.error()).toBeUndefined();
      expect(res.value()?.[0].properties?.name).toBe('Immutable Feature');
      expect(store.get(url)?.headers.get('x-ol-vector-cached-at')).toBeTruthy();
      expect(store.get(url)?.headers.get('content-type')).toBe('application/geo+json');
    });

    delete (globalThis as unknown as { caches?: unknown }).caches;
  });
});
