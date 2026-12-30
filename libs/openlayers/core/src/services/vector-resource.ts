import { resource, type ResourceRef, type Signal } from '@angular/core';
import GeoJSON from 'ol/format/GeoJSON';
import type { Feature } from '../models/types';
import type OLFeature from 'ol/Feature';
import { olFeatureToFeature } from '../utils/feature-utils';

const DEFAULT_CACHE_NAME = 'ol-vector-cache-v1';
const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000;
const DEFAULT_CACHE_MAX_ENTRIES = 50;
const CACHE_TIMESTAMP_HEADER = 'x-ol-vector-cached-at';

/**
 * Configuration options for browser Cache API caching in `createVectorResource`.
 */
export interface VectorResourceCacheOptions {
  /** Whether to enable browser Cache API caching (default: true). */
  enabled?: boolean;
  /** Cache Storage bucket name (default: 'ol-vector-cache-v1'). */
  cacheName?: string;
  /** Time-to-live in milliseconds for cached entries (default: 300000 / 5 minutes). */
  ttlMs?: number;
  /** Maximum number of entries retained in the cache bucket (default: 50). */
  maxEntries?: number;
}

export interface VectorResourceOptions {
  /** Optional custom fetch options */
  fetchOptions?: RequestInit;
  /**
   * Optional browser Cache API configuration.
   * Pass `false` to disable caching, `true` to use defaults, or an options object.
   */
  cache?: boolean | VectorResourceCacheOptions;
}

interface ResolvedCacheConfig {
  enabled: boolean;
  cacheName: string;
  ttlMs: number;
  maxEntries: number;
}

function resolveCacheConfig(cacheOption: VectorResourceOptions['cache']): ResolvedCacheConfig {
  if (cacheOption === false) {
    return {
      enabled: false,
      cacheName: DEFAULT_CACHE_NAME,
      ttlMs: DEFAULT_CACHE_TTL_MS,
      maxEntries: DEFAULT_CACHE_MAX_ENTRIES,
    };
  }

  if (cacheOption === true || cacheOption === undefined) {
    return {
      enabled: true,
      cacheName: DEFAULT_CACHE_NAME,
      ttlMs: DEFAULT_CACHE_TTL_MS,
      maxEntries: DEFAULT_CACHE_MAX_ENTRIES,
    };
  }

  return {
    enabled: cacheOption.enabled ?? true,
    cacheName: cacheOption.cacheName ?? DEFAULT_CACHE_NAME,
    ttlMs: cacheOption.ttlMs ?? DEFAULT_CACHE_TTL_MS,
    maxEntries: cacheOption.maxEntries ?? DEFAULT_CACHE_MAX_ENTRIES,
  };
}

function isCachedResponseExpired(response: Response, ttlMs: number): boolean {
  const cachedAtRaw = response.headers?.get(CACHE_TIMESTAMP_HEADER);
  if (cachedAtRaw === null || cachedAtRaw === undefined) {
    return false;
  }

  const cachedAt = Number(cachedAtRaw);
  if (!Number.isFinite(cachedAt)) {
    return false;
  }

  return Date.now() - cachedAt >= ttlMs;
}

function createTimestampedResponse(response: Response, bodyText: string): Response {
  const headers = new Headers(response.headers);
  headers.set(CACHE_TIMESTAMP_HEADER, String(Date.now()));
  return new Response(bodyText, {
    status: response.status || 200,
    statusText: response.statusText ?? '',
    headers,
  });
}

interface CacheMatchResult {
  response?: Response;
  pendingDelete?: Promise<void>;
}

async function openVectorCache(cacheName: string): Promise<Cache | undefined> {
  try {
    return await caches.open(cacheName);
  } catch {
    return undefined;
  }
}

async function matchValidCachedResponse(
  cache: Cache,
  fetchUrl: string,
  ttlMs: number,
): Promise<CacheMatchResult> {
  let cachedResponse: Response | undefined;
  try {
    cachedResponse = await cache.match(fetchUrl);
  } catch {
    return {};
  }

  if (!cachedResponse) {
    return {};
  }

  if (isCachedResponseExpired(cachedResponse, ttlMs)) {
    let pendingDelete: Promise<void>;
    try {
      pendingDelete = Promise.resolve(cache.delete(fetchUrl))
        .then(() => undefined)
        .catch(() => undefined);
    } catch {
      pendingDelete = Promise.resolve();
    }
    return { pendingDelete };
  }

  return { response: cachedResponse };
}

async function storeAndEvictCacheEntry(
  cache: Cache,
  fetchUrl: string,
  response: Response,
  bodyText: string,
  maxEntries: number,
  pendingDelete?: Promise<void>,
): Promise<void> {
  if (maxEntries <= 0) {
    return;
  }

  try {
    if (pendingDelete) {
      await pendingDelete;
    }
    const cacheableResponse = createTimestampedResponse(response, bodyText);
    await cache.put(fetchUrl, cacheableResponse);
  } catch {
    return;
  }

  try {
    const keys = await cache.keys();
    if (keys.length > maxEntries) {
      const excessCount = keys.length - maxEntries;
      await Promise.allSettled(
        keys.slice(0, excessCount).map(async (key) => {
          await cache.delete(key);
        }),
      );
    }
  } catch {
    // Ignore cache.keys() failures.
  }
}

/**
 * Creates an Angular resource for fetching and decoding GeoJSON into OpenLayers Features.
 * Must be called in an injection context.
 *
 * @param url The URL signal to fetch data from
 * @param options Additional vector resource options
 * @returns An Angular Resource containing an array of parsed Features
 */
export function createVectorResource(
  url: Signal<string | undefined>,
  options?: VectorResourceOptions,
): ResourceRef<Feature[] | undefined> {
  const cacheConfig = resolveCacheConfig(options?.cache);
  let cachePromise: Promise<Cache | undefined> | undefined;

  const getCache = (): Promise<Cache | undefined> => {
    if (!cachePromise) {
      cachePromise = openVectorCache(cacheConfig.cacheName).then((openedCache) => {
        if (!openedCache) {
          cachePromise = undefined;
        }
        return openedCache;
      });
    }
    return cachePromise;
  };

  return resource<Feature[] | undefined, string | undefined>({
    params: () => url(),
    defaultValue: [],
    loader: async ({ params: fetchUrl, abortSignal }) => {
      if (!fetchUrl) return [];

      const shouldUseCache = cacheConfig.enabled && typeof caches !== 'undefined';
      let response: Response | undefined;
      let cache: Cache | undefined;
      let pendingDelete: Promise<void> | undefined;
      let fromCache = false;

      if (shouldUseCache) {
        cache = await getCache();
        if (cache) {
          const matchResult = await matchValidCachedResponse(cache, fetchUrl, cacheConfig.ttlMs);
          response = matchResult.response;
          pendingDelete = matchResult.pendingDelete;
          fromCache = response !== undefined;
        }
      }

      if (!response) {
        response = await fetch(fetchUrl, {
          ...options?.fetchOptions,
          signal: abortSignal,
        });

        if (!response.ok) {
          throw new Error(`Failed to fetch vector data: ${response.statusText}`);
        }
      }

      // We process the text since GeoJSON readFeatures accepts string or object.
      // Doing text() might be slightly faster before passing to OL's parser.
      const data = await response.text();

      if (shouldUseCache && cache && !fromCache && !abortSignal.aborted) {
        void storeAndEvictCacheEntry(
          cache,
          fetchUrl,
          response,
          data,
          cacheConfig.maxEntries,
          pendingDelete,
        );
      }

      const format = new GeoJSON();

      // We parse the GeoJSON string into OpenLayers features.
      const olFeatures = format.readFeatures(data) as OLFeature[];

      // Convert to our generic Feature interface expected by OlVectorLayer
      return olFeatures.map((f) => olFeatureToFeature(f));
    },
  });
}
