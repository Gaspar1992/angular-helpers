import {
  isResponseCacheable,
  normalizeCachePolicy,
  resolveCacheKeyIsolation,
  shouldBypassRequestCache,
} from './cache-policy';
import { buildCanonicalRequestUrl } from './canonical-request-url';
import { cloneSerializableResponse, isNonCacheableStreamBody } from './clone-serializable-response';
import {
  createInFlightTracker,
  isCacheableResponse,
  type InFlightRecord,
} from './in-flight-tracker';
import {
  extractCacheTags,
  getWorkerCacheRegistry,
  resolveCompiledCacheInvalidationFilter,
} from './worker-cache-registry';
import type {
  CacheConfig,
  SerializableResponse,
  WorkerInterceptorFn,
} from './worker-interceptor.types';

interface CacheEntry {
  response: SerializableResponse;
  expiresAt: number;
  url: string;
  rawUrl: string;
  tags: readonly string[];
}

/**
 * Creates a cache interceptor that stores responses in worker memory.
 *
 * Caches GET responses by default (configurable). Evicts oldest entry
 * when `maxEntries` is reached (insertion-order eviction).
 * Deduplicates concurrent identical in-flight requests by default.
 * Automatically registers with the active `WorkerCacheRegistry` so
 * `WorkerHttpClient.invalidateCache()` and `clearCache()` can evict entries.
 * Each factory call creates an independent cache instance.
 *
 * @example
 * ```typescript
 * createWorkerPipeline([
 *   cacheInterceptor({ ttl: 30000, maxEntries: 50 }),
 * ]);
 * ```
 */
export function cacheInterceptor(config?: CacheConfig): WorkerInterceptorFn {
  const ttl = config?.ttl ?? 60_000;
  const maxEntries = config?.maxEntries ?? 100;
  const methods = config?.methods ?? ['GET'];
  const deduplicate = config?.deduplicate ?? true;
  const cachePolicy = normalizeCachePolicy(config);

  const cache = new Map<string, CacheEntry>();
  const tracker = createInFlightTracker();

  getWorkerCacheRegistry().register((filter) => {
    const compiled = resolveCompiledCacheInvalidationFilter(filter);
    let evicted = 0;

    for (const [key, entry] of Array.from(cache.entries())) {
      if (compiled.matches(entry)) {
        cache.delete(key);
        evicted++;
      }
    }

    tracker.invalidate(compiled);

    return evicted;
  });

  return async (req, next) => {
    if (!methods.includes(req.method.toUpperCase())) {
      return next(req);
    }

    const ctx = req.context;
    if (
      ctx &&
      (ctx['cacheBypass'] === true || ctx['skipCache'] === true || ctx['cache'] === false)
    ) {
      return next(req);
    }

    const contextTtl = ctx?.['cacheTtl'];
    const effectiveTtl =
      typeof contextTtl === 'number' && Number.isFinite(contextTtl) && contextTtl >= 0
        ? contextTtl
        : ttl;

    if (effectiveTtl === 0) {
      return next(req);
    }

    if (shouldBypassRequestCache(req, cachePolicy)) {
      return next(req);
    }

    const isolation = resolveCacheKeyIsolation(req, cachePolicy);
    let keySuffix: string;
    if (isolation.sync) {
      keySuffix = isolation.suffix;
    } else {
      const resolvedSuffix = await isolation.promise;
      if (resolvedSuffix === null) {
        return next(req);
      }
      keySuffix = resolvedSuffix;
    }

    let bodyKey = '';
    if (req.body !== undefined && req.body !== null) {
      if (typeof req.body === 'string') {
        bodyKey = `:${req.body}`;
      } else {
        try {
          bodyKey = `:${JSON.stringify(req.body)}`;
        } catch {
          bodyKey = `:${String(req.body)}`;
        }
      }
    }

    const canonicalUrl = buildCanonicalRequestUrl(req.url, req.params);
    const tags = extractCacheTags(ctx);
    const responseType = req.responseType ?? 'json';
    const isolationSegment = keySuffix.length > 0 ? `:${keySuffix}` : '';
    const cacheKey = `${req.method.toUpperCase()}:${responseType}:${canonicalUrl}${bodyKey}${isolationSegment}`;
    const now = Date.now();

    const cached = cache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cloneSerializableResponse(cached.response);
    }

    if (cached) {
      cache.delete(cacheKey);
    }

    const storeIfCacheable = (
      response: SerializableResponse,
      flight: InFlightRecord,
    ): SerializableResponse => {
      if (
        isCacheableResponse(response, flight.invalidated) &&
        !isNonCacheableStreamBody(response.body) &&
        isResponseCacheable(response, cachePolicy)
      ) {
        if (cache.size >= maxEntries && !cache.has(cacheKey)) {
          const firstKey = cache.keys().next().value;
          if (firstKey !== undefined) {
            cache.delete(firstKey);
          }
        }
        cache.set(cacheKey, {
          response: cloneSerializableResponse(response),
          expiresAt: now + effectiveTtl,
          url: canonicalUrl,
          rawUrl: req.url,
          tags,
        });
      }
      return response;
    };

    const flight: InFlightRecord = {
      cacheKey,
      url: canonicalUrl,
      rawUrl: req.url,
      tags,
      invalidated: false,
    };

    return tracker.run(flight, deduplicate && !req.reportProgress, (activeFlight) =>
      next(req).then((response) => storeIfCacheable(response, activeFlight)),
    );
  };
}
