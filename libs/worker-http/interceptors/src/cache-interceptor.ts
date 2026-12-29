import { buildCanonicalRequestUrl } from './canonical-request-url';
import { cloneSerializableResponse, isNonCacheableStreamBody } from './clone-serializable-response';
import type {
  CacheConfig,
  SerializableResponse,
  WorkerInterceptorFn,
} from './worker-interceptor.types';

interface CacheEntry {
  response: SerializableResponse;
  expiresAt: number;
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

  const cache = new Map<string, CacheEntry>();
  const inFlight = new Map<string, InFlightEntry>();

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
    const responseType = req.responseType ?? 'json';
    const cacheKey = `${req.method.toUpperCase()}:${responseType}:${canonicalUrl}${bodyKey}`;
    const now = Date.now();

    const cached = cache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cloneSerializableResponse(cached.response);
    }

    if (cached) {
      cache.delete(cacheKey);
    }

    const storeIfCacheable = (response: SerializableResponse): SerializableResponse => {
      if (
        response.ok !== false &&
        response.status >= 200 &&
        response.status < 300 &&
        !isNonCacheableStreamBody(response.body)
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
        });
      }
      return response;
    };

    const shouldDeduplicate = deduplicate && !req.reportProgress;
    if (!shouldDeduplicate) {
      const response = await next(req);
      return storeIfCacheable(response);
    }

    const existingInFlight = inFlight.get(cacheKey);
    if (existingInFlight) {
      existingInFlight.shared = true;
      return existingInFlight.promise.then(cloneSerializableResponse);
    }

    let requestPromise: Promise<SerializableResponse>;
    try {
      requestPromise = next(req).then((response) => storeIfCacheable(response));
    } catch (err) {
      return Promise.reject(err);
    }

    const entry: InFlightEntry = {
      promise: requestPromise,
      shared: false,
    };

    const trackedPromise = requestPromise.finally(() => {
      if (inFlight.get(cacheKey) === entry) {
        inFlight.delete(cacheKey);
      }
    });

    entry.promise = trackedPromise;
    inFlight.set(cacheKey, entry);
    return trackedPromise.then((response) =>
      entry.shared ? cloneSerializableResponse(response) : response,
    );
  };
}
