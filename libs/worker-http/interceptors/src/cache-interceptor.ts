import {
  isResponseCacheable,
  normalizeCachePolicy,
  resolveCacheKeyIsolation,
  shouldBypassRequestCache,
} from './cache-policy';
import { buildCanonicalRequestUrl } from './canonical-request-url';
import { cloneSerializableResponse, isNonCacheableStreamBody } from './clone-serializable-response';
import {
  compileCacheInvalidationFilter,
  extractCacheTags,
  getWorkerCacheRegistry,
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

interface InFlightRecord {
  cacheKey: string;
  url: string;
  rawUrl: string;
  tags: readonly string[];
  invalidated: boolean;
  promise?: Promise<SerializableResponse>;
}

interface InFlightEntry {
  promise: Promise<SerializableResponse>;
  shared: boolean;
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
  const inFlight = new Map<string, InFlightEntry>();
  const activeFlights = new Set<InFlightRecord>();

  getWorkerCacheRegistry().register((filter) => {
    const compiled = compileCacheInvalidationFilter(filter);
    let evicted = 0;

    for (const [key, entry] of Array.from(cache.entries())) {
      if (compiled.matches(entry)) {
        cache.delete(key);
        evicted++;
      }
    }

    for (const flight of activeFlights) {
      if (compiled.matches(flight)) {
        flight.invalidated = true;
        if (flight.promise && inFlight.get(flight.cacheKey)?.promise === flight.promise) {
          inFlight.delete(flight.cacheKey);
        }
      }
    }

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
        !flight.invalidated &&
        response.ok !== false &&
        response.status >= 200 &&
        response.status < 300 &&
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

    const shouldDeduplicate = deduplicate && !req.reportProgress;
    if (!shouldDeduplicate) {
      const flight: InFlightRecord = {
        cacheKey,
        url: canonicalUrl,
        rawUrl: req.url,
        tags,
        invalidated: false,
      };
      activeFlights.add(flight);
      try {
        const response = await next(req);
        return storeIfCacheable(response, flight);
      } finally {
        activeFlights.delete(flight);
      }
    }

    const existingInFlight = inFlight.get(cacheKey);
    if (existingInFlight) {
      existingInFlight.shared = true;
      return existingInFlight.promise.then(cloneSerializableResponse);
    }

    const flight: InFlightRecord = {
      cacheKey,
      url: canonicalUrl,
      rawUrl: req.url,
      tags,
      invalidated: false,
    };
    activeFlights.add(flight);

    let requestPromise: Promise<SerializableResponse>;
    try {
      requestPromise = next(req).then((response) => storeIfCacheable(response, flight));
    } catch (err) {
      activeFlights.delete(flight);
      return Promise.reject(err);
    }

    const entry: InFlightEntry = {
      promise: requestPromise,
      shared: false,
    };

    const trackedPromise = requestPromise.finally(() => {
      activeFlights.delete(flight);
      if (inFlight.get(cacheKey) === entry) {
        inFlight.delete(cacheKey);
      }
    });

    flight.promise = trackedPromise;
    entry.promise = trackedPromise;
    inFlight.set(cacheKey, entry);
    return trackedPromise.then((response) =>
      entry.shared ? cloneSerializableResponse(response) : response,
    );
  };
}
