import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cacheInterceptor } from './cache-interceptor';
import { createConfigurableWorkerPipeline } from './configurable-pipeline';
import { offlineCacheInterceptor } from './offline-cache-interceptor';
import { OFFLINE_CACHE_DEFAULTS } from './offline-cache.constants';
import {
  __clearWorkerCacheRegistry,
  compileCacheInvalidationFilter,
  createWorkerCacheRegistry,
  extractCacheTags,
  invalidateWorkerCaches,
  matchesCacheInvalidationFilter,
  runWithCacheRegistry,
} from './worker-cache-registry';
import type { SerializableRequest, SerializableResponse } from './worker-interceptor.types';
import { attachPortLoop } from './worker-port-loop';

function makeReq(overrides: Partial<SerializableRequest> = {}): SerializableRequest {
  return {
    method: 'GET',
    url: 'https://api.example.com/items',
    headers: {},
    params: {},
    body: null,
    responseType: 'json',
    withCredentials: false,
    context: {},
    ...overrides,
  };
}

function makeRes(body: unknown, url = 'https://api.example.com/items'): SerializableResponse {
  return {
    status: 200,
    statusText: 'OK',
    headers: { 'content-type': ['application/json'] },
    body,
    url,
    ok: true,
  };
}

describe('worker-cache-registry & filter matching', () => {
  afterEach(() => {
    __clearWorkerCacheRegistry();
  });

  it('extracts normalized deduplicated tags from request context', () => {
    expect(extractCacheTags(undefined)).toEqual([]);
    expect(extractCacheTags({})).toEqual([]);
    expect(extractCacheTags({ cacheTags: 'users' })).toEqual(['users']);
    expect(extractCacheTags({ cacheTags: '   ' })).toEqual([]);
    expect(extractCacheTags({ cacheTags: ['users', ' users ', '', 42, 'admin'] })).toEqual([
      'users',
      'admin',
    ]);
  });

  it('matches exact URL including canonicalized query parameter ordering', () => {
    const entry = { url: 'https://api.example.com/items?a=1&b=2' };
    expect(
      matchesCacheInvalidationFilter({ url: 'https://api.example.com/items?b=2&a=1' }, entry),
    ).toBe(true);
    expect(matchesCacheInvalidationFilter({ url: 'https://api.example.com/items' }, entry)).toBe(
      false,
    );
  });

  it('matches URL prefix, regex source string with flags, tags, combined AND filters, and all: true', () => {
    const entry = {
      url: 'https://api.example.com/v2/items/42',
      tags: ['items', 'featured'],
    };

    expect(
      matchesCacheInvalidationFilter({ urlPrefix: 'https://api.example.com/v2/items' }, entry),
    ).toBe(true);
    expect(
      matchesCacheInvalidationFilter({ urlPrefix: 'https://api.example.com/v1/' }, entry),
    ).toBe(false);

    // Regex with global flag must not lose state across consecutive evaluations
    const compiled = compileCacheInvalidationFilter({
      urlPattern: '/ITEMS/\\d+$',
      urlPatternFlags: 'ig',
    });
    expect(compiled.matches(entry)).toBe(true);
    expect(compiled.matches(entry)).toBe(true);

    // Tag matching (OR within tags)
    expect(matchesCacheInvalidationFilter({ tags: ['other', 'featured'] }, entry)).toBe(true);
    expect(matchesCacheInvalidationFilter({ tags: ['other'] }, entry)).toBe(false);
    expect(matchesCacheInvalidationFilter({ tags: [] }, entry)).toBe(false);

    // Combined criteria (AND across filter fields)
    expect(
      matchesCacheInvalidationFilter(
        { urlPrefix: 'https://api.example.com/v2/', tags: ['items'] },
        entry,
      ),
    ).toBe(true);
    expect(
      matchesCacheInvalidationFilter(
        { urlPrefix: 'https://api.example.com/v2/', tags: ['missing'] },
        entry,
      ),
    ).toBe(false);

    // Empty filter is a safe no-op
    expect(matchesCacheInvalidationFilter({}, entry)).toBe(false);

    // Full clear overrides all other fields
    expect(matchesCacheInvalidationFilter({ all: true, url: '/never-matches' }, entry)).toBe(true);
  });

  it('throws SyntaxError for invalid urlPattern regular expressions', () => {
    expect(() => compileCacheInvalidationFilter({ urlPattern: '[unclosed' })).toThrow(SyntaxError);
  });

  it('evaluates URL predicates via matchesUrl without requiring tags', () => {
    const entry = {
      url: 'https://api.example.com/v2/items/42',
      rawUrl: '/v2/items/42',
    };

    expect(compileCacheInvalidationFilter({ all: true }).matchesUrl(entry)).toBe(true);
    expect(compileCacheInvalidationFilter({}).matchesUrl(entry)).toBe(false);
    expect(compileCacheInvalidationFilter({ tags: [] }).matchesUrl(entry)).toBe(false);
    expect(compileCacheInvalidationFilter({ tags: ['items'] }).matchesUrl(entry)).toBe(true);

    const combined = compileCacheInvalidationFilter({
      urlPrefix: 'https://api.example.com/v2/items/',
      tags: ['featured'],
    });
    expect(combined.matchesUrl(entry)).toBe(true);
    expect(combined.matchesUrl({ url: 'https://api.example.com/v1/items/42' })).toBe(false);

    const patternWithTags = compileCacheInvalidationFilter({
      urlPattern: '/items/\\d+$',
      urlPatternFlags: 'ig',
      tags: ['featured'],
    });
    expect(patternWithTags.matchesUrl(entry)).toBe(true);
    expect(patternWithTags.matchesUrl(entry)).toBe(true);
    expect(patternWithTags.matchesUrl({ url: 'https://api.example.com/v2/users/42' })).toBe(false);
  });

  it('isolates scoped registries via runWithCacheRegistry', async () => {
    const scoped = createWorkerCacheRegistry();
    const defaultHandler = vi.fn().mockReturnValue(1);
    const scopedHandler = vi.fn().mockReturnValue(2);

    const unregisterDefault = createWorkerCacheRegistry().register(() => 0);
    unregisterDefault();

    runWithCacheRegistry(scoped, () => {
      scoped.register(scopedHandler);
    });
    // Register on default registry
    const globalInterceptor = cacheInterceptor();
    await globalInterceptor(makeReq({ url: '/api/global' }), vi.fn().mockResolvedValue(makeRes(1)));

    const scopedEvicted = await scoped.invalidate({ all: true });
    expect(scopedEvicted).toBe(2);
    expect(scopedHandler).toHaveBeenCalledTimes(1);
    expect(defaultHandler).not.toHaveBeenCalled();

    const defaultEvicted = await invalidateWorkerCaches({ all: true });
    expect(defaultEvicted).toBe(1);
  });

  it('reuses a single compiled filter across registry validation, cacheInterceptor, offlineCacheInterceptor, and custom handlers without leaking stale matchers across mutations', async () => {
    const registry = createWorkerCacheRegistry();
    const compiledRefs: unknown[] = [];

    runWithCacheRegistry(registry, () => {
      cacheInterceptor({ ttl: 60_000 });
      offlineCacheInterceptor({ strategy: 'cache-first' });
      registry.register((filter) => {
        compiledRefs.push(compileCacheInvalidationFilter(filter));
        return 0;
      });
      registry.register((filter) => {
        compiledRefs.push(compileCacheInvalidationFilter(filter));
        return 0;
      });
    });

    const OriginalRegExp = globalThis.RegExp;
    const compiledPatterns: string[] = [];
    globalThis.RegExp = new Proxy(OriginalRegExp, {
      construct(target, args, newTarget) {
        const pattern = args[0];
        if (typeof pattern === 'string' && pattern.startsWith('^/api/reuse-test/')) {
          compiledPatterns.push(pattern);
        }
        return Reflect.construct(target, args, newTarget);
      },
    });

    try {
      const filter: { urlPattern: string } = { urlPattern: '^/api/reuse-test/a$' };
      await registry.invalidate(filter);

      // Registry + cacheInterceptor + offlineCacheInterceptor + 2 custom handlers all shared 1 RegExp compilation
      expect(compiledPatterns).toEqual(['^/api/reuse-test/a$']);
      expect(compiledRefs).toHaveLength(2);
      expect(compiledRefs[0]).toBe(compiledRefs[1]);

      // Mutating the same filter object between separate invalidate() calls must recompile freshly
      filter.urlPattern = '^/api/reuse-test/b$';
      await registry.invalidate(filter);
      expect(compiledPatterns).toEqual(['^/api/reuse-test/a$', '^/api/reuse-test/b$']);
      expect(compiledRefs).toHaveLength(4);
      expect(compiledRefs[2]).toBe(compiledRefs[3]);
      expect(compiledRefs[2]).not.toBe(compiledRefs[0]);
    } finally {
      globalThis.RegExp = OriginalRegExp;
    }
  });
});

describe('cacheInterceptor — cache invalidation & in-flight races', () => {
  afterEach(() => {
    __clearWorkerCacheRegistry();
  });

  it('evicts by exact URL, URL prefix, regex pattern, tags, and full clear', async () => {
    const registry = createWorkerCacheRegistry();
    const interceptor = runWithCacheRegistry(registry, () => cacheInterceptor({ ttl: 60_000 }));

    let counter = 0;
    const next = vi.fn(async (req: SerializableRequest) =>
      makeRes({ v: ++counter, url: req.url }, req.url),
    );

    await interceptor(
      makeReq({ url: '/api/items/1', context: { cacheTags: ['items', 'item-1'] } }),
      next,
    );
    await interceptor(
      makeReq({ url: '/api/items/2', context: { cacheTags: ['items', 'item-2'] } }),
      next,
    );
    await interceptor(makeReq({ url: '/api/users/9', context: { cacheTags: ['users'] } }), next);
    expect(next).toHaveBeenCalledTimes(3);

    // Exact URL invalidation
    expect(await registry.invalidate({ url: '/api/items/1' })).toBe(1);
    const item1Fresh = await interceptor(
      makeReq({ url: '/api/items/1', context: { cacheTags: ['items', 'item-1'] } }),
      next,
    );
    const item2Cached = await interceptor(
      makeReq({ url: '/api/items/2', context: { cacheTags: ['items', 'item-2'] } }),
      next,
    );
    expect((item1Fresh.body as { v: number }).v).toBe(4);
    expect((item2Cached.body as { v: number }).v).toBe(2);

    // Tag invalidation
    expect(await registry.invalidate({ tags: ['item-2'] })).toBe(1);
    const item2Fresh = await interceptor(
      makeReq({ url: '/api/items/2', context: { cacheTags: ['items', 'item-2'] } }),
      next,
    );
    expect((item2Fresh.body as { v: number }).v).toBe(5);

    // Prefix invalidation
    expect(await registry.invalidate({ urlPrefix: '/api/items' })).toBe(2);
    const userStillCached = await interceptor(
      makeReq({ url: '/api/users/9', context: { cacheTags: ['users'] } }),
      next,
    );
    expect((userStillCached.body as { v: number }).v).toBe(3);

    // Regex invalidation
    expect(await registry.invalidate({ urlPattern: '^/api/users/\\d+$' })).toBe(1);
    const userFresh = await interceptor(
      makeReq({ url: '/api/users/9', context: { cacheTags: ['users'] } }),
      next,
    );
    expect((userFresh.body as { v: number }).v).toBe(6);

    // Full clear
    await interceptor(makeReq({ url: '/api/items/1' }), next);
    expect(await registry.invalidate({ all: true })).toBe(2);
  });

  it('prevents stale in-flight GET responses from repopulating cache and prevents post-invalidation coalescing', async () => {
    const registry = createWorkerCacheRegistry();
    const interceptor = runWithCacheRegistry(registry, () =>
      cacheInterceptor({ ttl: 60_000, deduplicate: true }),
    );

    const resolvers: Array<(res: SerializableResponse) => void> = [];
    const next = vi.fn(
      () =>
        new Promise<SerializableResponse>((resolve) => {
          resolvers.push(resolve);
        }),
    );

    // 1. Start GET before invalidation
    const stalePromise = interceptor(makeReq({ url: '/api/items' }), next);
    expect(next).toHaveBeenCalledTimes(1);

    // 2. Invalidate while GET is still in flight
    await registry.invalidate({ urlPrefix: '/api/items' });

    // 3. A new GET started AFTER invalidation must NOT coalesce onto the stale pre-invalidation promise
    const freshPromise = interceptor(makeReq({ url: '/api/items' }), next);
    expect(next).toHaveBeenCalledTimes(2);

    // 4. Stale pre-invalidation response resolves first — delivered to its caller, NOT cached
    resolvers[0](makeRes({ version: 'stale' }));
    const staleResult = await stalePromise;
    expect(staleResult.body).toEqual({ version: 'stale' });

    // 5. Fresh post-invalidation response resolves — delivered AND cached
    resolvers[1](makeRes({ version: 'fresh' }));
    const freshResult = await freshPromise;
    expect(freshResult.body).toEqual({ version: 'fresh' });

    // 6. Subsequent GET serves the fresh cached response
    const cachedAfter = await interceptor(makeReq({ url: '/api/items' }), next);
    expect(next).toHaveBeenCalledTimes(2);
    expect(cachedAfter.body).toEqual({ version: 'fresh' });
  });

  it('prevents stale in-flight GET from caching when deduplicate is false', async () => {
    const registry = createWorkerCacheRegistry();
    const interceptor = runWithCacheRegistry(registry, () =>
      cacheInterceptor({ ttl: 60_000, deduplicate: false }),
    );

    let resolveFirst!: (res: SerializableResponse) => void;
    const next = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<SerializableResponse>((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockResolvedValueOnce(makeRes({ version: 'after-invalidation' }));

    const firstPromise = interceptor(makeReq({ url: '/api/orders' }), next);
    await registry.invalidate({ url: '/api/orders' });

    resolveFirst(makeRes({ version: 'stale' }));
    expect((await firstPromise).body).toEqual({ version: 'stale' });

    // Cache must still be empty so next GET hits network
    const second = await interceptor(makeReq({ url: '/api/orders' }), next);
    expect(next).toHaveBeenCalledTimes(2);
    expect(second.body).toEqual({ version: 'after-invalidation' });
  });

  it('keeps reportProgress requests invalidatable mid-flight while bypassing deduplication', async () => {
    const registry = createWorkerCacheRegistry();
    const interceptor = runWithCacheRegistry(registry, () =>
      cacheInterceptor({ ttl: 60_000, deduplicate: true }),
    );

    const resolvers: Array<(res: SerializableResponse) => void> = [];
    const next = vi.fn(
      () =>
        new Promise<SerializableResponse>((resolve) => {
          resolvers.push(resolve);
        }),
    );

    const progressReq = makeReq({ url: '/api/download', reportProgress: true });
    const p1 = interceptor(progressReq, next);
    const p2 = interceptor(progressReq, next);
    expect(next).toHaveBeenCalledTimes(2);

    await registry.invalidate({ url: '/api/download' });

    resolvers[0](makeRes({ chunk: 'stale-1' }, '/api/download'));
    resolvers[1](makeRes({ chunk: 'stale-2' }, '/api/download'));
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.body).toEqual({ chunk: 'stale-1' });
    expect(r2.body).toEqual({ chunk: 'stale-2' });

    // Neither invalidated progress response should have populated the cache
    next.mockResolvedValueOnce(makeRes({ chunk: 'fresh' }, '/api/download'));
    const fresh = await interceptor(makeReq({ url: '/api/download' }), next);
    expect(next).toHaveBeenCalledTimes(3);
    expect(fresh.body).toEqual({ chunk: 'fresh' });
  });
});

describe('offlineCacheInterceptor — Cache API eviction & in-flight races', () => {
  let cacheStore: Map<string, Response>;
  let mockCache: {
    match: ReturnType<typeof vi.fn>;
    put: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
    keys: ReturnType<typeof vi.fn>;
  };
  let originalCaches: unknown;

  const flushMicrotasks = async (turns = 8): Promise<void> => {
    for (let i = 0; i < turns; i++) {
      await Promise.resolve();
    }
  };

  beforeEach(() => {
    cacheStore = new Map<string, Response>();
    mockCache = {
      match: vi.fn(async (key: string | Request) => {
        const keyUrl = typeof key === 'string' ? key : key.url;
        const stored = cacheStore.get(keyUrl);
        return stored ? stored.clone() : undefined;
      }),
      put: vi.fn(async (key: string, val: Response) => {
        cacheStore.set(key, val);
      }),
      delete: vi.fn(async (key: string | Request) => {
        const keyUrl = typeof key === 'string' ? key : key.url;
        return cacheStore.delete(keyUrl);
      }),
      keys: vi.fn(async () => Array.from(cacheStore.keys()).map((url) => ({ url }) as Request)),
    };

    originalCaches = (globalThis as Record<string, unknown>)['caches'];
    (globalThis as Record<string, unknown>)['caches'] = {
      open: vi.fn().mockResolvedValue(mockCache),
    };
  });

  afterEach(() => {
    __clearWorkerCacheRegistry();
    if (originalCaches !== undefined) {
      (globalThis as Record<string, unknown>)['caches'] = originalCaches;
    } else {
      delete (globalThis as Record<string, unknown>)['caches'];
    }
  });

  it('evicts Cache API entries by exact URL, prefix, regex, persisted tags, and full clear', async () => {
    const registry = createWorkerCacheRegistry();
    const interceptor = runWithCacheRegistry(registry, () =>
      offlineCacheInterceptor({ strategy: 'cache-first' }),
    );

    const next = vi.fn(async (req: SerializableRequest) => makeRes({ url: req.url }, req.url));

    await interceptor(
      makeReq({ url: '/api/items/1', context: { cacheTags: ['items', 'a'] } }),
      next,
    );
    await interceptor(
      makeReq({ url: '/api/items/2', context: { cacheTags: ['items', 'b'] } }),
      next,
    );
    await interceptor(makeReq({ url: '/api/profile', context: { cacheTags: ['user'] } }), next);
    await flushMicrotasks();

    expect(cacheStore.size).toBe(3);

    // Exact URL eviction
    expect(await registry.invalidate({ url: '/api/items/1' })).toBe(1);
    expect(cacheStore.size).toBe(2);

    // Tag eviction from persisted Cache API headers (simulate fresh interceptor with cold entryMeta)
    const coldRegistry = createWorkerCacheRegistry();
    runWithCacheRegistry(coldRegistry, () => offlineCacheInterceptor({ strategy: 'cache-first' }));
    expect(await coldRegistry.invalidate({ tags: ['b'] })).toBe(1);
    expect(cacheStore.size).toBe(1);

    // Full clear resolves only after Cache API delete finishes
    let resolveDelete!: (val: boolean) => void;
    let deleteResolved = false;
    mockCache.delete.mockImplementationOnce(
      (key: string | Request) =>
        new Promise<boolean>((resolve) => {
          const keyUrl = typeof key === 'string' ? key : key.url;
          resolveDelete = (val) => {
            deleteResolved = true;
            cacheStore.delete(keyUrl);
            resolve(val);
          };
        }),
    );

    const clearPromise = registry.invalidate({ all: true });
    await flushMicrotasks();
    expect(deleteResolved).toBe(false);

    resolveDelete(true);
    const evicted = await clearPromise;
    expect(deleteResolved).toBe(true);
    expect(evicted).toBe(1);
    expect(cacheStore.size).toBe(0);
  });

  it('prevents stale in-flight GET and pending Cache API write from repopulating after invalidation', async () => {
    const registry = createWorkerCacheRegistry();
    const interceptor = runWithCacheRegistry(registry, () =>
      offlineCacheInterceptor({ strategy: 'cache-first' }),
    );

    let resolveNetwork!: (res: SerializableResponse) => void;
    const next = vi.fn().mockImplementationOnce(
      () =>
        new Promise<SerializableResponse>((resolve) => {
          resolveNetwork = resolve;
        }),
    );

    const inFlightReq = interceptor(makeReq({ url: '/api/catalog' }), next);
    await registry.invalidate({ urlPrefix: '/api/catalog' });

    resolveNetwork(makeRes({ version: 'stale' }, '/api/catalog'));
    const res = await inFlightReq;
    expect(res.body).toEqual({ version: 'stale' });

    await flushMicrotasks();
    expect(cacheStore.size).toBe(0);

    // Verify cache key for /api/catalog is absent from ah-http-offline-cache
    const expectedKey = `${OFFLINE_CACHE_DEFAULTS.VIRTUAL_BASE_URL}${encodeURIComponent('/api/catalog')}`;
    expect(cacheStore.has(expectedKey)).toBe(false);
  });

  it('uses caches.delete(cacheName) once on full clear, resets cachePromise, clears entryMeta, and returns exact evicted count', async () => {
    const cachesDelete = vi.fn(async () => {
      cacheStore.clear();
      return true;
    });
    const freshStore = new Map<string, Response>();
    const freshCache = {
      match: vi.fn(async (key: string | Request) => {
        const keyUrl = typeof key === 'string' ? key : key.url;
        const stored = freshStore.get(keyUrl);
        return stored ? stored.clone() : undefined;
      }),
      put: vi.fn(async (key: string, val: Response) => {
        freshStore.set(key, val);
      }),
      delete: vi.fn(async (key: string | Request) => {
        const keyUrl = typeof key === 'string' ? key : key.url;
        return freshStore.delete(keyUrl);
      }),
      keys: vi.fn(async () => Array.from(freshStore.keys()).map((url) => ({ url }) as Request)),
    };
    const cachesOpen = vi.fn().mockResolvedValueOnce(mockCache).mockResolvedValue(freshCache);
    (globalThis as Record<string, unknown>)['caches'] = {
      open: cachesOpen,
      delete: cachesDelete,
    };

    const registry = createWorkerCacheRegistry();
    const interceptor = runWithCacheRegistry(registry, () =>
      offlineCacheInterceptor({ strategy: 'cache-first', cacheName: 'custom-offline-store' }),
    );
    const next = vi.fn(async (req: SerializableRequest) => makeRes({ url: req.url }, req.url));

    await interceptor(makeReq({ url: '/api/a', context: { cacheTags: ['t1'] } }), next);
    await interceptor(makeReq({ url: '/api/b', context: { cacheTags: ['t2'] } }), next);
    await flushMicrotasks();
    expect(cacheStore.size).toBe(2);

    const evicted = await registry.invalidate({ all: true });
    expect(evicted).toBe(2);
    expect(cachesDelete).toHaveBeenCalledTimes(1);
    expect(cachesDelete).toHaveBeenCalledWith('custom-offline-store');
    expect(mockCache.delete).not.toHaveBeenCalled();
    expect(cacheStore.size).toBe(0);

    // Subsequent GET opens a fresh Cache handle because cachePromise was reset
    await interceptor(makeReq({ url: '/api/c' }), next);
    await flushMicrotasks();
    expect(cachesOpen).toHaveBeenCalledTimes(2);
    expect(freshCache.put).toHaveBeenCalledTimes(1);
    expect(mockCache.put).toHaveBeenCalledTimes(2);
  });

  it('coordinates concurrent GET and background write during clearCache so deleted Cache handles are never written to', async () => {
    let resolveStoreDelete!: (val: boolean) => void;
    const deletedStore = new Map<string, Response>();
    const freshStore = new Map<string, Response>();

    const deletedCache = {
      match: vi.fn(async (key: string | Request) => {
        const keyUrl = typeof key === 'string' ? key : key.url;
        const stored = deletedStore.get(keyUrl);
        return stored ? stored.clone() : undefined;
      }),
      put: vi.fn(async (key: string, val: Response) => {
        deletedStore.set(key, val);
      }),
      delete: vi.fn(async (key: string | Request) => {
        const keyUrl = typeof key === 'string' ? key : key.url;
        return deletedStore.delete(keyUrl);
      }),
      keys: vi.fn(async () => Array.from(deletedStore.keys()).map((url) => ({ url }) as Request)),
    };

    const freshCache = {
      match: vi.fn(async (key: string | Request) => {
        const keyUrl = typeof key === 'string' ? key : key.url;
        const stored = freshStore.get(keyUrl);
        return stored ? stored.clone() : undefined;
      }),
      put: vi.fn(async (key: string, val: Response) => {
        freshStore.set(key, val);
      }),
      delete: vi.fn(async (key: string | Request) => {
        const keyUrl = typeof key === 'string' ? key : key.url;
        return freshStore.delete(keyUrl);
      }),
      keys: vi.fn(async () => Array.from(freshStore.keys()).map((url) => ({ url }) as Request)),
    };

    const cachesOpen = vi.fn().mockResolvedValueOnce(deletedCache).mockResolvedValue(freshCache);
    const cachesDelete = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolveStoreDelete = (val) => {
            deletedStore.clear();
            resolve(val);
          };
        }),
    );

    (globalThis as Record<string, unknown>)['caches'] = {
      open: cachesOpen,
      delete: cachesDelete,
    };

    const registry = createWorkerCacheRegistry();
    const interceptor = runWithCacheRegistry(registry, () =>
      offlineCacheInterceptor({ strategy: 'cache-first' }),
    );

    // Seed initial entry in deletedCache
    await interceptor(
      makeReq({ url: '/api/profile' }),
      vi.fn().mockResolvedValue(makeRes({ v: 'old' }, '/api/profile')),
    );
    await flushMicrotasks();
    expect(deletedStore.size).toBe(1);
    deletedCache.put.mockClear();

    // Start clearCache() — pauses inside caches.delete()
    const clearPromise = registry.invalidate({ all: true });
    await flushMicrotasks();
    expect(cachesDelete).toHaveBeenCalledTimes(1);

    // Concurrent GET arrives while clearCache() is deleting the store
    const nextFresh = vi.fn().mockResolvedValue(makeRes({ v: 'new' }, '/api/profile'));
    const concurrentGetPromise = interceptor(makeReq({ url: '/api/profile' }), nextFresh);
    await flushMicrotasks();

    // Concurrent GET must not have opened a new cache or returned stale data yet
    expect(cachesOpen).toHaveBeenCalledTimes(1);
    expect(nextFresh).not.toHaveBeenCalled();

    // Finish caches.delete()
    resolveStoreDelete(true);
    const evicted = await clearPromise;
    expect(evicted).toBe(1);

    const concurrentRes = await concurrentGetPromise;
    await flushMicrotasks();

    expect(concurrentRes.body).toEqual({ v: 'new' });
    expect(deletedCache.put).not.toHaveBeenCalled();
    expect(deletedStore.size).toBe(0);
    expect(freshCache.put).toHaveBeenCalledTimes(1);
    expect(freshStore.size).toBe(1);
  });

  it('pre-filters URLs before calling cache.match for combined urlPrefix and tags invalidation on cold entryMeta', async () => {
    for (let i = 0; i < 30; i++) {
      const url =
        i < 5 ? `https://api.example.com/items/${i}` : `https://api.example.com/other/${i}`;
      const key = `${OFFLINE_CACHE_DEFAULTS.VIRTUAL_BASE_URL}${encodeURIComponent(url)}`;
      const tags = i % 2 === 0 ? ['featured'] : ['regular'];
      cacheStore.set(
        key,
        new Response(JSON.stringify({ i }), {
          status: 200,
          headers: {
            [OFFLINE_CACHE_DEFAULTS.HEADER_CONTENT_TYPE]: OFFLINE_CACHE_DEFAULTS.CONTENT_TYPE_JSON,
            [OFFLINE_CACHE_DEFAULTS.HEADER_CACHE_TAGS]: JSON.stringify(tags),
          },
        }),
      );
    }

    const coldRegistry = createWorkerCacheRegistry();
    runWithCacheRegistry(coldRegistry, () => offlineCacheInterceptor({ strategy: 'cache-first' }));

    const evicted = await coldRegistry.invalidate({
      urlPrefix: 'https://api.example.com/items/',
      tags: ['featured'],
    });

    // Only the 5 URLs matching urlPrefix should trigger cache.match
    expect(mockCache.match).toHaveBeenCalledTimes(5);
    // Of those 5 (indices 0, 1, 2, 3, 4), indices 0, 2, 4 have tag 'featured'
    expect(evicted).toBe(3);
    expect(cacheStore.size).toBe(27);
  });

  it('runs cold-start tag scans with bounded concurrency (<= 16) and hydrates entryMeta for non-deleted entries', async () => {
    const totalEntries = 48;
    for (let i = 0; i < totalEntries; i++) {
      const url = `https://api.example.com/records/${i}`;
      const key = `${OFFLINE_CACHE_DEFAULTS.VIRTUAL_BASE_URL}${encodeURIComponent(url)}`;
      const tags = i % 4 === 0 ? ['target'] : ['keep'];
      cacheStore.set(
        key,
        new Response(JSON.stringify({ i }), {
          status: 200,
          headers: {
            [OFFLINE_CACHE_DEFAULTS.HEADER_CONTENT_TYPE]: OFFLINE_CACHE_DEFAULTS.CONTENT_TYPE_JSON,
            [OFFLINE_CACHE_DEFAULTS.HEADER_CACHE_TAGS]: JSON.stringify(tags),
          },
        }),
      );
    }

    let inFlight = 0;
    let peakConcurrency = 0;

    mockCache.match.mockImplementation(async (key: string | Request) => {
      inFlight++;
      peakConcurrency = Math.max(peakConcurrency, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 2));
      inFlight--;
      const keyUrl = typeof key === 'string' ? key : key.url;
      const stored = cacheStore.get(keyUrl);
      return stored ? stored.clone() : undefined;
    });

    mockCache.delete.mockImplementation(async (key: string | Request) => {
      inFlight++;
      peakConcurrency = Math.max(peakConcurrency, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 2));
      inFlight--;
      const keyUrl = typeof key === 'string' ? key : key.url;
      return cacheStore.delete(keyUrl);
    });

    const coldRegistry = createWorkerCacheRegistry();
    runWithCacheRegistry(coldRegistry, () => offlineCacheInterceptor({ strategy: 'cache-first' }));

    const evicted = await coldRegistry.invalidate({ tags: ['target'] });
    expect(evicted).toBe(12);
    expect(cacheStore.size).toBe(36);
    expect(peakConcurrency).toBeGreaterThan(1);
    expect(peakConcurrency).toBeLessThanOrEqual(16);

    // Non-deleted entries were hydrated into entryMeta, so a second tag invalidation
    // in the same session should not call cache.match again.
    mockCache.match.mockClear();
    const secondEvicted = await coldRegistry.invalidate({ tags: ['keep'] });
    expect(mockCache.match).not.toHaveBeenCalled();
    expect(secondEvicted).toBe(36);
    expect(cacheStore.size).toBe(0);
  });

  it('uses bounded concurrency in the fallback entryMeta branch when cache.keys is unavailable', async () => {
    const fallbackStore = new Map<string, Response>();
    let inFlight = 0;
    let peakConcurrency = 0;

    const noKeysCache = {
      match: vi.fn(async (key: string | Request) => {
        const keyUrl = typeof key === 'string' ? key : key.url;
        const stored = fallbackStore.get(keyUrl);
        return stored ? stored.clone() : undefined;
      }),
      put: vi.fn(async (key: string, val: Response) => {
        fallbackStore.set(key, val);
      }),
      delete: vi.fn(async (key: string | Request) => {
        inFlight++;
        peakConcurrency = Math.max(peakConcurrency, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 2));
        inFlight--;
        const keyUrl = typeof key === 'string' ? key : key.url;
        return fallbackStore.delete(keyUrl);
      }),
    };

    (globalThis as Record<string, unknown>)['caches'] = {
      open: vi.fn().mockResolvedValue(noKeysCache),
    };

    const registry = createWorkerCacheRegistry();
    const interceptor = runWithCacheRegistry(registry, () =>
      offlineCacheInterceptor({ strategy: 'network-first' }),
    );
    const next = vi.fn(async (req: SerializableRequest) => makeRes({ url: req.url }, req.url));

    for (let i = 0; i < 32; i++) {
      await interceptor(
        makeReq({
          url: `https://api.example.com/fallback/${i}`,
          context: { cacheTags: ['batch'] },
        }),
        next,
      );
    }
    await flushMicrotasks();
    expect(fallbackStore.size).toBe(32);

    const evicted = await registry.invalidate({ tags: ['batch'] });
    expect(evicted).toBe(32);
    expect(fallbackStore.size).toBe(0);
    expect(peakConcurrency).toBeGreaterThan(1);
    expect(peakConcurrency).toBeLessThanOrEqual(16);
  });
});

describe('worker-port-loop & configurable-pipeline — cache-invalidate protocol', () => {
  it('handles cache-invalidate without blocking unrelated in-flight HTTP requests', async () => {
    const postMessageSpy = vi.fn();
    const mockPort = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      postMessage: postMessageSpy,
    };

    const registry = createWorkerCacheRegistry();
    const cacheFn = runWithCacheRegistry(registry, () => cacheInterceptor({ ttl: 60_000 }));

    let resolveSlow!: (res: SerializableResponse) => void;
    const slowChain = vi.fn((req: SerializableRequest) => {
      if (req.url === '/api/slow') {
        return new Promise<SerializableResponse>((resolve) => {
          resolveSlow = resolve;
        });
      }
      return cacheFn(req, async () => makeRes({ cached: true }, req.url));
    });

    const cleanup = attachPortLoop(mockPort as any, slowChain as any, registry);
    try {
      const handler = mockPort.addEventListener.mock.calls[0][1];

      // Prime cache with /api/fast
      handler({
        data: { type: 'request', requestId: 'r-fast', payload: makeReq({ url: '/api/fast' }) },
      } as MessageEvent);
      await vi.waitFor(() => {
        expect(postMessageSpy).toHaveBeenCalledTimes(1);
      });

      // Start slow unrelated HTTP request
      handler({
        data: { type: 'request', requestId: 'r-slow', payload: makeReq({ url: '/api/slow' }) },
      } as MessageEvent);

      postMessageSpy.mockClear();

      // Send cache-invalidate while /api/slow is still pending
      handler({
        data: {
          type: 'cache-invalidate',
          requestId: 'cinv-1',
          payload: { urlPrefix: '/api/fast' },
        },
      } as MessageEvent);

      await vi.waitFor(() => {
        expect(postMessageSpy).toHaveBeenCalledWith({
          type: 'cache-invalidate-ack',
          requestId: 'cinv-1',
          result: { evicted: 1 },
        });
      });

      // Resolve slow request afterwards to prove it was never canceled or blocked
      resolveSlow(makeRes({ slowDone: true }, '/api/slow'));
      await vi.waitFor(() => {
        const batchCall = postMessageSpy.mock.calls.find((c) => c[0]?.type === 'batch-response');
        expect(batchCall?.[0].responses[0]).toMatchObject({
          type: 'response',
          requestId: 'r-slow',
          result: { body: { slowDone: true } },
        });
      });
    } finally {
      cleanup();
    }
  });

  it('buffers cache-invalidate behind init-interceptors in configurable pipeline', async () => {
    const listeners = new Set<(e: MessageEvent) => void>();
    const originalOnMessage = self.onmessage;
    const originalAdd = self.addEventListener;
    const originalRemove = self.removeEventListener;
    const originalDispatch = self.dispatchEvent;
    const originalPost = self.postMessage;

    const postSpy = vi.fn();
    self.onmessage = null;
    self.postMessage = postSpy as any;
    self.addEventListener = vi.fn((type: string, fn: any) => {
      if (type === 'message') listeners.add(fn);
    }) as any;
    self.removeEventListener = vi.fn((type: string, fn: any) => {
      if (type === 'message') listeners.delete(fn);
    }) as any;
    self.dispatchEvent = vi.fn((event: any) => {
      for (const fn of listeners) fn(event);
      return true;
    }) as any;

    try {
      createConfigurableWorkerPipeline();

      // Send cache-invalidate BEFORE init-interceptors arrives
      const initialHandler = self.onmessage as (e: MessageEvent) => void;
      initialHandler({
        data: { type: 'cache-invalidate', requestId: 'cinv-buffered', payload: { all: true } },
      } as MessageEvent);

      // Should be buffered, not acknowledged yet
      expect(postSpy).not.toHaveBeenCalled();

      // Now send init-interceptors with cache interceptor spec
      initialHandler({
        data: { type: 'init-interceptors', specs: [{ kind: 'cache', config: { ttl: 60_000 } }] },
      } as MessageEvent);

      await vi.waitFor(() => {
        expect(postSpy).toHaveBeenCalledWith({
          type: 'cache-invalidate-ack',
          requestId: 'cinv-buffered',
          result: { evicted: 0 },
        });
      });
    } finally {
      self.onmessage = originalOnMessage;
      self.addEventListener = originalAdd;
      self.removeEventListener = originalRemove;
      self.dispatchEvent = originalDispatch;
      self.postMessage = originalPost;
    }
  });
});
