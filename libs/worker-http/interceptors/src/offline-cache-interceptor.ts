import { buildCanonicalRequestUrl } from './canonical-request-url';
import { cloneSerializableResponse } from './clone-serializable-response';
import type { SerializableResponse, WorkerInterceptorFn } from './worker-interceptor.types';
import { OFFLINE_CACHE_DEFAULTS } from './offline-cache.constants';
import type { OfflineCacheConfig } from './offline-cache.types';
import { NOOP_WORKER_HTTP_LOGGER } from './worker-http-logger';

interface InFlightEntry {
  promise: Promise<SerializableResponse>;
  shared: boolean;
}

/**
 * Creates an offline cache interceptor that leverages native Cache API in the worker thread.
 * Only caches GET requests.
 *
 * @param config Optional configuration for the offline cache.
 */
export function offlineCacheInterceptor(config?: OfflineCacheConfig): WorkerInterceptorFn {
  const strategy = config?.strategy ?? OFFLINE_CACHE_DEFAULTS.STRATEGY;
  const cacheName = config?.cacheName ?? OFFLINE_CACHE_DEFAULTS.CACHE_NAME;
  const ttl = config?.ttl ?? OFFLINE_CACHE_DEFAULTS.TTL;
  const bypassHeader = (config?.bypassHeader ?? OFFLINE_CACHE_DEFAULTS.BYPASS_HEADER).toLowerCase();
  const logger = config?.logger ?? NOOP_WORKER_HTTP_LOGGER;
  const deduplicate = config?.deduplicate ?? true;

  let cachePromise: Promise<Cache> | null = null;
  const pendingWrites = new Map<string, Promise<void>>();
  const inFlight = new Map<string, InFlightEntry>();
  const inFlightRevalidations = new Map<string, Promise<void>>();

  const getCache = (cacheContext: CacheStorage): Promise<Cache> => {
    if (!cachePromise) {
      const pending = cacheContext.open(cacheName).catch((err: unknown) => {
        if (cachePromise === pending) {
          cachePromise = null;
        }
        throw err;
      });
      cachePromise = pending;
    }
    return cachePromise;
  };

  return async (req, next) => {
    // Only cache GET requests and only if bypass header is not present
    const bypass = Object.keys(req.headers).some((h) => h.toLowerCase() === bypassHeader);

    if (req.method.toUpperCase() !== OFFLINE_CACHE_DEFAULTS.HTTP_METHOD_GET || bypass) {
      return next(req);
    }

    const cacheContext = typeof caches !== 'undefined' ? caches : null;

    if (!cacheContext) {
      // If Cache API is not supported in the current environment, fallback to direct fetch
      return next(req);
    }

    const canonicalUrl = buildCanonicalRequestUrl(req.url, req.params);
    const cacheKey = `${OFFLINE_CACHE_DEFAULTS.VIRTUAL_BASE_URL}${encodeURIComponent(canonicalUrl)}`;

    const getCachedResponse = async (): Promise<SerializableResponse | null> => {
      try {
        const pendingWrite = pendingWrites.get(cacheKey);
        if (pendingWrite) {
          await pendingWrite;
        }

        const cache = await getCache(cacheContext);
        const matched = await cache.match(cacheKey);
        if (!matched) return null;

        const dateHeader = matched.headers.get(OFFLINE_CACHE_DEFAULTS.HEADER_STORAGE_DATE);
        if (dateHeader && Date.now() - new Date(dateHeader).getTime() > ttl) {
          await cache.delete(cacheKey);
          return null;
        }

        // Convert Headers back to Record<string, string[]>
        const headersRecord: Record<string, string[]> = {};
        matched.headers.forEach((val, name) => {
          headersRecord[name] = [val];
        });

        // Safe body parsing
        let body: unknown;
        try {
          body = await matched.json();
        } catch {
          body = await matched.text();
        }

        return {
          status: matched.status,
          statusText: matched.statusText,
          headers: headersRecord,
          body,
          url: req.url,
        };
      } catch {
        return null;
      }
    };

    const cacheResponse = (res: SerializableResponse): Promise<void> => {
      const storageDate = new Date().toISOString();
      const previousWrite = pendingWrites.get(cacheKey);
      const snapshot = cloneSerializableResponse(res);

      const writePromise: Promise<void> = (async () => {
        try {
          if (previousWrite) {
            await previousWrite;
          }
          // Yield a microtask so callers awaiting the interceptor response resume before
          // serialization and Cache API I/O run in the background.
          await Promise.resolve();
          const cache = await getCache(cacheContext);
          const responseToCache = new Response(JSON.stringify(snapshot.body), {
            status: snapshot.status,
            statusText: snapshot.statusText,
            headers: {
              [OFFLINE_CACHE_DEFAULTS.HEADER_CONTENT_TYPE]:
                OFFLINE_CACHE_DEFAULTS.CONTENT_TYPE_JSON,
              [OFFLINE_CACHE_DEFAULTS.HEADER_STORAGE_DATE]: storageDate,
            },
          });
          await cache.put(cacheKey, responseToCache);
        } catch (err: unknown) {
          logger.error?.('[offlineCacheInterceptor] Error writing response to cache:', err);
        }
      })().finally(() => {
        if (pendingWrites.get(cacheKey) === writePromise) {
          pendingWrites.delete(cacheKey);
        }
      });

      pendingWrites.set(cacheKey, writePromise);
      return writePromise;
    };

    if (strategy === OFFLINE_CACHE_DEFAULTS.STRATEGY_CACHE_FIRST) {
      const cached = await getCachedResponse();
      if (cached) {
        // Asynchronously update cache in the background (stale-while-revalidate)
        if (!deduplicate || !inFlightRevalidations.has(cacheKey)) {
          const promise = next(req);
          if (promise && typeof promise.then === 'function') {
            const revalidation = promise
              .then((fresh) => {
                if (fresh && fresh.ok !== false && fresh.status >= 200 && fresh.status < 300) {
                  void cacheResponse(fresh);
                }
              })
              .catch(() => {})
              .finally(() => {
                if (inFlightRevalidations.get(cacheKey) === revalidation) {
                  inFlightRevalidations.delete(cacheKey);
                }
              });
            if (deduplicate) {
              inFlightRevalidations.set(cacheKey, revalidation);
            }
          }
        }
        return cached;
      }
    }

    const executeNetworkRequest = async (): Promise<SerializableResponse> => {
      try {
        const response = await next(req);
        if (response.ok !== false && response.status >= 200 && response.status < 300) {
          void cacheResponse(response);
        }
        return response;
      } catch (networkError) {
        if (strategy === OFFLINE_CACHE_DEFAULTS.STRATEGY_NETWORK_FIRST) {
          const cached = await getCachedResponse();
          if (cached) {
            return cached;
          }
        }
        throw networkError;
      }
    };

    const shouldDeduplicate = deduplicate && !req.reportProgress;
    if (!shouldDeduplicate) {
      return executeNetworkRequest();
    }

    const existingInFlight = inFlight.get(cacheKey);
    if (existingInFlight) {
      existingInFlight.shared = true;
      return existingInFlight.promise.then(cloneSerializableResponse);
    }

    const requestPromise = executeNetworkRequest();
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
