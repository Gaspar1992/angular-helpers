import {
  isResponseCacheable,
  normalizeCachePolicy,
  resolveCacheKeyIsolation,
  shouldBypassRequestCache,
} from './cache-policy';
import { buildCanonicalRequestUrl } from './canonical-request-url';
import { cloneSerializableResponse } from './clone-serializable-response';
import type { SerializableResponse, WorkerInterceptorFn } from './worker-interceptor.types';
import { OFFLINE_CACHE_DEFAULTS } from './offline-cache.constants';
import type { OfflineCacheConfig } from './offline-cache.types';
import { NOOP_WORKER_HTTP_LOGGER } from './worker-http-logger';
import {
  compileCacheInvalidationFilter,
  extractCacheTags,
  getWorkerCacheRegistry,
} from './worker-cache-registry';

interface OfflineEntryMeta {
  url: string;
  rawUrl: string;
  tags: readonly string[];
}

interface OfflineFlightRecord {
  cacheKey: string;
  url: string;
  rawUrl: string;
  tags: readonly string[];
  invalidated: boolean;
  promise?: Promise<SerializableResponse>;
  revalidationPromise?: Promise<void>;
}

interface PendingWriteRecord {
  cacheKey: string;
  url: string;
  rawUrl: string;
  tags: readonly string[];
  cancelled: boolean;
  promise: Promise<void>;
}

function decodeCanonicalUrlFromCacheKey(keyUrl: string): string {
  const prefix = OFFLINE_CACHE_DEFAULTS.VIRTUAL_BASE_URL;
  if (!keyUrl.startsWith(prefix)) {
    return keyUrl;
  }
  const rest = keyUrl.slice(prefix.length);
  const queryIndex = rest.indexOf('?');
  const encoded = queryIndex === -1 ? rest : rest.slice(0, queryIndex);
  try {
    return decodeURIComponent(encoded);
  } catch {
    return encoded;
  }
}

function parseTagsHeader(raw: string | null | undefined): readonly string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is string => typeof item === 'string' && item.length > 0);
    }
  } catch {
    // Ignore malformed header values
  }
  return [];
}

interface InFlightEntry {
  promise: Promise<SerializableResponse>;
  shared: boolean;
}

/**
 * Creates an offline cache interceptor that leverages native Cache API in the worker thread.
 * Only caches GET requests.
 * Automatically registers with the active `WorkerCacheRegistry` so
 * `WorkerHttpClient.invalidateCache()` and `clearCache()` can evict Cache API entries.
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
  const cachePolicy = normalizeCachePolicy(config);

  let cachePromise: Promise<Cache> | null = null;
  const pendingWrites = new Map<string, Promise<void>>();
  const pendingWriteRecords = new Set<PendingWriteRecord>();
  const inFlight = new Map<string, InFlightEntry>();
  const inFlightRevalidations = new Map<string, Promise<void>>();
  const activeFlights = new Set<OfflineFlightRecord>();
  const entryMeta = new Map<string, OfflineEntryMeta>();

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

  getWorkerCacheRegistry().register(async (filter) => {
    const compiled = compileCacheInvalidationFilter(filter);

    for (const flight of activeFlights) {
      if (compiled.matches(flight)) {
        flight.invalidated = true;
        if (flight.promise && inFlight.get(flight.cacheKey)?.promise === flight.promise) {
          inFlight.delete(flight.cacheKey);
        }
        if (
          flight.revalidationPromise &&
          inFlightRevalidations.get(flight.cacheKey) === flight.revalidationPromise
        ) {
          inFlightRevalidations.delete(flight.cacheKey);
        }
      }
    }

    const writesToAwait: Promise<void>[] = [];
    for (const record of pendingWriteRecords) {
      if (compiled.matches(record)) {
        record.cancelled = true;
        writesToAwait.push(record.promise);
      }
    }
    if (writesToAwait.length > 0) {
      await Promise.allSettled(writesToAwait);
    }

    const cacheContext = typeof caches !== 'undefined' ? caches : null;
    if (!cacheContext) {
      for (const [key, meta] of Array.from(entryMeta.entries())) {
        if (compiled.matches(meta)) {
          entryMeta.delete(key);
        }
      }
      return 0;
    }

    const cache = await getCache(cacheContext);
    let evicted = 0;

    if (typeof cache.keys === 'function') {
      const keys = await cache.keys();
      const needsTagInspection = !filter.all && Array.isArray(filter.tags);

      for (const request of keys) {
        const keyUrl = typeof request === 'string' ? request : request.url;
        const meta = entryMeta.get(keyUrl);
        let shouldDelete = false;

        if (filter.all === true) {
          shouldDelete = true;
        } else {
          const canonicalUrl = meta?.url ?? decodeCanonicalUrlFromCacheKey(keyUrl);
          let tags = meta?.tags;
          if (needsTagInspection && tags === undefined) {
            const matched = await cache.match(request);
            tags = parseTagsHeader(matched?.headers.get(OFFLINE_CACHE_DEFAULTS.HEADER_CACHE_TAGS));
          }
          shouldDelete = compiled.matches({
            url: canonicalUrl,
            rawUrl: meta?.rawUrl,
            tags,
          });
        }

        if (shouldDelete) {
          const deleted = await cache.delete(request);
          entryMeta.delete(keyUrl);
          if (deleted) {
            evicted++;
          }
        }
      }
    } else {
      for (const [keyUrl, meta] of Array.from(entryMeta.entries())) {
        if (compiled.matches(meta)) {
          const deleted = await cache.delete(keyUrl);
          entryMeta.delete(keyUrl);
          if (deleted) {
            evicted++;
          }
        }
      }
    }

    return evicted;
  });

  return async (req, next) => {
    // Only cache GET requests and only if bypass header is not present
    const bypass = Object.keys(req.headers).some((h) => h.toLowerCase() === bypassHeader);

    if (req.method.toUpperCase() !== OFFLINE_CACHE_DEFAULTS.HTTP_METHOD_GET || bypass) {
      return next(req);
    }

    if (shouldBypassRequestCache(req, cachePolicy)) {
      return next(req);
    }

    const cacheContext = typeof caches !== 'undefined' ? caches : null;

    if (!cacheContext) {
      // If Cache API is not supported in the current environment, fallback to direct fetch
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

    const canonicalUrl = buildCanonicalRequestUrl(req.url, req.params);
    const tags = extractCacheTags(req.context);
    const baseCacheKey = `${OFFLINE_CACHE_DEFAULTS.VIRTUAL_BASE_URL}${encodeURIComponent(canonicalUrl)}`;
    const cacheKey =
      keySuffix.length > 0 ? `${baseCacheKey}?v=${encodeURIComponent(keySuffix)}` : baseCacheKey;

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
          entryMeta.delete(cacheKey);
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

    const cacheResponse = (
      res: SerializableResponse,
      flight?: OfflineFlightRecord,
    ): Promise<void> => {
      if (flight?.invalidated || !isResponseCacheable(res, cachePolicy)) {
        return Promise.resolve();
      }

      const storageDate = new Date().toISOString();
      const previousWrite = pendingWrites.get(cacheKey);
      const snapshot = cloneSerializableResponse(res);
      const record: PendingWriteRecord = {
        cacheKey,
        url: canonicalUrl,
        rawUrl: req.url,
        tags,
        cancelled: false,
        promise: Promise.resolve(),
      };

      const writePromise: Promise<void> = (async () => {
        try {
          if (previousWrite) {
            await previousWrite;
          }
          // Yield a microtask so callers awaiting the interceptor response resume before
          // serialization and Cache API I/O run in the background.
          await Promise.resolve();
          if (record.cancelled || flight?.invalidated) {
            return;
          }
          const cache = await getCache(cacheContext);
          if (record.cancelled || flight?.invalidated) {
            return;
          }
          const headers: Record<string, string> = {
            [OFFLINE_CACHE_DEFAULTS.HEADER_CONTENT_TYPE]: OFFLINE_CACHE_DEFAULTS.CONTENT_TYPE_JSON,
            [OFFLINE_CACHE_DEFAULTS.HEADER_STORAGE_DATE]: storageDate,
          };
          if (tags.length > 0) {
            headers[OFFLINE_CACHE_DEFAULTS.HEADER_CACHE_TAGS] = JSON.stringify(tags);
          }
          const responseToCache = new Response(JSON.stringify(snapshot.body), {
            status: snapshot.status,
            statusText: snapshot.statusText,
            headers,
          });
          await cache.put(cacheKey, responseToCache);
          if (!record.cancelled && !flight?.invalidated) {
            entryMeta.set(cacheKey, {
              url: canonicalUrl,
              rawUrl: req.url,
              tags,
            });
          }
        } catch (err: unknown) {
          logger.error?.('[offlineCacheInterceptor] Error writing response to cache:', err);
        }
      })().finally(() => {
        pendingWriteRecords.delete(record);
        if (pendingWrites.get(cacheKey) === writePromise) {
          pendingWrites.delete(cacheKey);
        }
      });

      record.promise = writePromise;
      pendingWriteRecords.add(record);
      pendingWrites.set(cacheKey, writePromise);
      return writePromise;
    };

    const flight: OfflineFlightRecord = {
      cacheKey,
      url: canonicalUrl,
      rawUrl: req.url,
      tags,
      invalidated: false,
    };
    activeFlights.add(flight);

    if (strategy === OFFLINE_CACHE_DEFAULTS.STRATEGY_CACHE_FIRST) {
      const cached = await getCachedResponse();
      if (cached) {
        activeFlights.delete(flight);
        // Asynchronously update cache in the background (stale-while-revalidate)
        if (!deduplicate || !inFlightRevalidations.has(cacheKey)) {
          const revalFlight: OfflineFlightRecord = {
            cacheKey,
            url: canonicalUrl,
            rawUrl: req.url,
            tags,
            invalidated: false,
          };
          activeFlights.add(revalFlight);
          const promise = next(req);
          if (promise && typeof promise.then === 'function') {
            const revalidation = promise
              .then((fresh) => {
                if (
                  !revalFlight.invalidated &&
                  fresh &&
                  fresh.ok !== false &&
                  fresh.status >= 200 &&
                  fresh.status < 300 &&
                  isResponseCacheable(fresh, cachePolicy)
                ) {
                  void cacheResponse(fresh, revalFlight);
                }
              })
              .catch(() => {})
              .finally(() => {
                activeFlights.delete(revalFlight);
                if (inFlightRevalidations.get(cacheKey) === revalidation) {
                  inFlightRevalidations.delete(cacheKey);
                }
              });
            revalFlight.revalidationPromise = revalidation;
            if (deduplicate) {
              inFlightRevalidations.set(cacheKey, revalidation);
            }
          } else {
            activeFlights.delete(revalFlight);
          }
        }
        return cached;
      }
    }

    const executeNetworkRequest = async (
      activeFlight: OfflineFlightRecord,
    ): Promise<SerializableResponse> => {
      try {
        const response = await next(req);
        if (
          !activeFlight.invalidated &&
          response.ok !== false &&
          response.status >= 200 &&
          response.status < 300 &&
          isResponseCacheable(response, cachePolicy)
        ) {
          void cacheResponse(response, activeFlight);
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
      try {
        return await executeNetworkRequest(flight);
      } finally {
        activeFlights.delete(flight);
      }
    }

    const existingInFlight = inFlight.get(cacheKey);
    if (existingInFlight) {
      activeFlights.delete(flight);
      existingInFlight.shared = true;
      return existingInFlight.promise.then(cloneSerializableResponse);
    }

    const requestPromise = executeNetworkRequest(flight);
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
