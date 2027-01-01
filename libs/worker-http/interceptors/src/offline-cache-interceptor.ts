import {
  isResponseCacheable,
  normalizeCachePolicy,
  resolveCacheKeyIsolation,
  shouldBypassRequestCache,
} from './cache-policy';
import { buildCanonicalRequestUrl } from './canonical-request-url';
import { cloneSerializableResponse } from './clone-serializable-response';
import {
  createInFlightTracker,
  isCacheableResponse,
  type InFlightRecord,
} from './in-flight-tracker';
import type { SerializableResponse, WorkerInterceptorFn } from './worker-interceptor.types';
import { OFFLINE_CACHE_DEFAULTS } from './offline-cache.constants';
import type { OfflineCacheConfig } from './offline-cache.types';
import { NOOP_WORKER_HTTP_LOGGER } from './worker-http-logger';
import {
  extractCacheTags,
  getWorkerCacheRegistry,
  resolveCompiledCacheInvalidationFilter,
} from './worker-cache-registry';

interface OfflineEntryMeta {
  url: string;
  rawUrl: string;
  tags: readonly string[];
}

interface OfflineFlightRecord extends InFlightRecord {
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

const INVALIDATION_CONCURRENCY = 16;

async function runWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  if (items.length === 0) {
    return;
  }
  const workerCount = Math.min(limit, items.length);
  let nextIndex = 0;

  const runWorker = async (): Promise<void> => {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex++;
      await worker(items[currentIndex]);
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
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
  let storeDeletePromise: Promise<void> | null = null;
  const pendingWrites = new Map<string, Promise<void>>();
  const pendingWriteRecords = new Set<PendingWriteRecord>();
  const inFlightRevalidations = new Map<string, Promise<void>>();
  const tracker = createInFlightTracker<OfflineFlightRecord>();
  const entryMeta = new Map<string, OfflineEntryMeta>();

  const openOrReuseCache = (cacheContext: CacheStorage): Promise<Cache> => {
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

  const getCache = (cacheContext: CacheStorage): Promise<Cache> => {
    if (!storeDeletePromise) {
      return openOrReuseCache(cacheContext);
    }
    return (async () => {
      while (storeDeletePromise) {
        await storeDeletePromise;
      }
      return openOrReuseCache(cacheContext);
    })();
  };

  getWorkerCacheRegistry().register(async (filter) => {
    const compiled = resolveCompiledCacheInvalidationFilter(filter);

    tracker.invalidate(compiled, (flight) => {
      if (
        flight.revalidationPromise &&
        inFlightRevalidations.get(flight.cacheKey) === flight.revalidationPromise
      ) {
        inFlightRevalidations.delete(flight.cacheKey);
      }
    });

    const cancelMatchingPendingWrites = (): Promise<void>[] => {
      const writesToAwait: Promise<void>[] = [];
      for (const record of pendingWriteRecords) {
        if (compiled.matches(record)) {
          record.cancelled = true;
          writesToAwait.push(record.promise);
        }
      }
      return writesToAwait;
    };

    const initialWritesToAwait = cancelMatchingPendingWrites();
    const cacheContext = typeof caches !== 'undefined' ? caches : null;

    if (!cacheContext) {
      if (initialWritesToAwait.length > 0) {
        await Promise.allSettled(initialWritesToAwait);
      }
      for (const [key, meta] of Array.from(entryMeta.entries())) {
        if (compiled.matches(meta)) {
          entryMeta.delete(key);
        }
      }
      return 0;
    }

    if (filter.all === true && typeof cacheContext.delete === 'function') {
      while (storeDeletePromise) {
        await storeDeletePromise;
      }

      let resolveDelete!: () => void;
      const deleteGate = new Promise<void>((resolve) => {
        resolveDelete = resolve;
      });
      storeDeletePromise = deleteGate;

      try {
        const remainingWrites = cancelMatchingPendingWrites();
        const writesToAwait =
          initialWritesToAwait.length > 0 || remainingWrites.length > 0
            ? Array.from(new Set([...initialWritesToAwait, ...remainingWrites]))
            : [];
        if (writesToAwait.length > 0) {
          await Promise.allSettled(writesToAwait);
        }

        const existingCache = await openOrReuseCache(cacheContext);
        const evicted =
          typeof existingCache.keys === 'function'
            ? (await existingCache.keys()).length
            : entryMeta.size;

        cachePromise = null;
        entryMeta.clear();
        const deleted = await cacheContext.delete(cacheName);
        return deleted === false ? 0 : evicted;
      } finally {
        if (storeDeletePromise === deleteGate) {
          storeDeletePromise = null;
        }
        resolveDelete();
      }
    }

    if (initialWritesToAwait.length > 0) {
      await Promise.allSettled(initialWritesToAwait);
    }

    const cache = await getCache(cacheContext);
    let evicted = 0;

    if (typeof cache.keys === 'function') {
      const keys = await cache.keys();
      const needsTagInspection = !filter.all && Array.isArray(filter.tags);

      await runWithConcurrency(keys, INVALIDATION_CONCURRENCY, async (request) => {
        const keyUrl = typeof request === 'string' ? request : request.url;
        const meta = entryMeta.get(keyUrl);
        let shouldDelete = false;

        if (filter.all === true) {
          shouldDelete = true;
        } else {
          const canonicalUrl = meta?.url ?? decodeCanonicalUrlFromCacheKey(keyUrl);
          if (!compiled.matchesUrl({ url: canonicalUrl, rawUrl: meta?.rawUrl })) {
            return;
          }

          let tags = meta?.tags;
          let hydratedFromCache = false;
          if (needsTagInspection && tags === undefined) {
            const matched = await cache.match(request);
            tags = parseTagsHeader(matched?.headers.get(OFFLINE_CACHE_DEFAULTS.HEADER_CACHE_TAGS));
            hydratedFromCache = matched !== undefined && matched !== null;
          }

          shouldDelete = compiled.matches({
            url: canonicalUrl,
            rawUrl: meta?.rawUrl,
            tags,
          });

          if (!shouldDelete && hydratedFromCache && !entryMeta.has(keyUrl)) {
            entryMeta.set(keyUrl, {
              url: canonicalUrl,
              rawUrl: canonicalUrl,
              tags: tags ?? [],
            });
          }
        }

        if (shouldDelete) {
          const deleted = await cache.delete(request);
          entryMeta.delete(keyUrl);
          if (deleted) {
            evicted++;
          }
        }
      });
    } else {
      const matchingKeys: string[] = [];
      for (const [keyUrl, meta] of Array.from(entryMeta.entries())) {
        if (compiled.matches(meta)) {
          matchingKeys.push(keyUrl);
        }
      }

      await runWithConcurrency(matchingKeys, INVALIDATION_CONCURRENCY, async (keyUrl) => {
        const deleted = await cache.delete(keyUrl);
        entryMeta.delete(keyUrl);
        if (deleted) {
          evicted++;
        }
      });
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
    tracker.addFlight(flight);

    if (strategy === OFFLINE_CACHE_DEFAULTS.STRATEGY_CACHE_FIRST) {
      const cached = await getCachedResponse();
      if (cached) {
        tracker.removeFlight(flight);
        // Asynchronously update cache in the background (stale-while-revalidate)
        if (!deduplicate || !inFlightRevalidations.has(cacheKey)) {
          const revalFlight: OfflineFlightRecord = {
            cacheKey,
            url: canonicalUrl,
            rawUrl: req.url,
            tags,
            invalidated: false,
          };
          tracker.addFlight(revalFlight);
          const promise = next(req);
          if (promise && typeof promise.then === 'function') {
            const revalidation = promise
              .then((fresh) => {
                if (
                  isCacheableResponse(fresh, revalFlight.invalidated) &&
                  isResponseCacheable(fresh, cachePolicy)
                ) {
                  void cacheResponse(fresh, revalFlight);
                }
              })
              .catch(() => {})
              .finally(() => {
                tracker.removeFlight(revalFlight);
                if (inFlightRevalidations.get(cacheKey) === revalidation) {
                  inFlightRevalidations.delete(cacheKey);
                }
              });
            revalFlight.revalidationPromise = revalidation;
            if (deduplicate) {
              inFlightRevalidations.set(cacheKey, revalidation);
            }
          } else {
            tracker.removeFlight(revalFlight);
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
          isCacheableResponse(response, activeFlight.invalidated) &&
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

    return tracker.run(flight, deduplicate && !req.reportProgress, executeNetworkRequest);
  };
}
