import type { CacheInvalidationFilter } from '@angular-helpers/worker-http/transport';

import { buildCanonicalRequestUrl } from './canonical-request-url';
import { WORKER_HTTP_CONTEXT_KEYS } from './worker-interceptor.types';

/**
 * Metadata associated with a cached or in-flight GET request, used to match
 * `CacheInvalidationFilter` criteria.
 */
export interface CacheEntryMatchMetadata {
  /** Canonical request URL (with merged & sorted query parameters). */
  readonly url: string;
  /** Original raw `req.url` before canonicalization, if available. */
  readonly rawUrl?: string;
  /** Cache tags attached to the request via `WORKER_HTTP_CONTEXT`. */
  readonly tags?: readonly string[];
}

/**
 * Handler registered by a cache interceptor (`cacheInterceptor` or
 * `offlineCacheInterceptor`) to evict entries matching a filter.
 * Returns the number of evicted entries (sync or async).
 */
export type CacheInvalidationHandler = (
  filter: CacheInvalidationFilter,
) => number | Promise<number>;

/**
 * Registry of active cache invalidation handlers inside a worker or fallback
 * pipeline.
 */
export interface WorkerCacheRegistry {
  /** Register an invalidation handler and return an unregister callback. */
  register(handler: CacheInvalidationHandler): () => void;
  /** Invoke all registered handlers with `filter` and return total evicted entries. */
  invalidate(filter: CacheInvalidationFilter): Promise<number>;
  /** Remove all registered handlers. */
  clear(): void;
  /** Number of currently registered cache handlers. */
  readonly size: number;
}

/**
 * Extracts normalized, deduplicated non-empty string cache tags from
 * `SerializableRequest.context`.
 */
export function extractCacheTags(context?: Record<string, unknown>): readonly string[] {
  const raw = context?.[WORKER_HTTP_CONTEXT_KEYS.cacheTags];
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return trimmed.length > 0 ? [trimmed] : [];
  }
  if (!Array.isArray(raw) || raw.length === 0) {
    return [];
  }

  const seen = new Set<string>();
  const tags: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (trimmed.length > 0 && !seen.has(trimmed)) {
        seen.add(trimmed);
        tags.push(trimmed);
      }
    }
  }
  return tags;
}

/**
 * Pre-compiled matcher for evaluating a `CacheInvalidationFilter` against many
 * entries without recompiling regular expressions or canonical URLs per entry.
 */
export interface CompiledCacheInvalidationFilter {
  matches(entry: CacheEntryMatchMetadata): boolean;
  /**
   * Evaluates only the URL predicates (`url`, `urlPrefix`, `urlPattern`)
   * without checking `tags`. Returns `true` for `{ all: true }` or tag-only
   * filters (where no URL predicate is specified), and `false` for empty
   * filters or empty `tags: []` filters.
   */
  matchesUrl(entry: Pick<CacheEntryMatchMetadata, 'url' | 'rawUrl'>): boolean;
}

interface ActiveCompiledFilterEntry {
  readonly compiled: CompiledCacheInvalidationFilter;
  count: number;
}

const activeRegistryCompiledFilters = new WeakMap<
  CacheInvalidationFilter,
  ActiveCompiledFilterEntry
>();

/** @internal */
export function resolveCompiledCacheInvalidationFilter(
  filter: CacheInvalidationFilter,
): CompiledCacheInvalidationFilter {
  return (
    activeRegistryCompiledFilters.get(filter)?.compiled ?? compileCacheInvalidationFilter(filter)
  );
}

/**
 * Compiles a `CacheInvalidationFilter` into a fast reusable predicate.
 * Throws a `SyntaxError` if `urlPattern` is not a valid regular expression.
 */
export function compileCacheInvalidationFilter(
  filter: CacheInvalidationFilter,
): CompiledCacheInvalidationFilter {
  const cached = activeRegistryCompiledFilters.get(filter);
  if (cached) {
    return cached.compiled;
  }

  if (filter.all === true) {
    return { matches: () => true, matchesUrl: () => true };
  }

  const hasUrl = typeof filter.url === 'string' && filter.url.length > 0;
  const hasPrefix = typeof filter.urlPrefix === 'string' && filter.urlPrefix.length > 0;
  const hasPattern = typeof filter.urlPattern === 'string' && filter.urlPattern.length > 0;
  const hasTags = Array.isArray(filter.tags);

  if (!hasUrl && !hasPrefix && !hasPattern && !hasTags) {
    return { matches: () => false, matchesUrl: () => false };
  }

  const canonicalFilterUrl = hasUrl ? buildCanonicalRequestUrl(filter.url!) : undefined;
  const regex = hasPattern ? new RegExp(filter.urlPattern!, filter.urlPatternFlags) : undefined;
  const tagSet = hasTags ? new Set(filter.tags!) : undefined;

  if (tagSet && tagSet.size === 0) {
    return { matches: () => false, matchesUrl: () => false };
  }

  const matchesUrl = (entry: Pick<CacheEntryMatchMetadata, 'url' | 'rawUrl'>): boolean => {
    if (hasUrl) {
      const urlMatched =
        entry.url === filter.url ||
        entry.url === canonicalFilterUrl ||
        (entry.rawUrl !== undefined &&
          (entry.rawUrl === filter.url || entry.rawUrl === canonicalFilterUrl));
      if (!urlMatched) {
        return false;
      }
    }

    if (hasPrefix) {
      const prefix = filter.urlPrefix!;
      const prefixMatched =
        entry.url.startsWith(prefix) ||
        (entry.rawUrl !== undefined && entry.rawUrl.startsWith(prefix));
      if (!prefixMatched) {
        return false;
      }
    }

    if (regex) {
      // Reset lastIndex defensively when global/sticky flags are provided.
      regex.lastIndex = 0;
      const patternMatched =
        regex.test(entry.url) ||
        (entry.rawUrl !== undefined && ((regex.lastIndex = 0), regex.test(entry.rawUrl)));
      if (!patternMatched) {
        return false;
      }
    }

    return true;
  };

  return {
    matchesUrl,
    matches(entry: CacheEntryMatchMetadata): boolean {
      if (!matchesUrl(entry)) {
        return false;
      }

      if (tagSet) {
        if (!entry.tags || entry.tags.length === 0) {
          return false;
        }
        let anyTagMatched = false;
        for (const tag of entry.tags) {
          if (tagSet.has(tag)) {
            anyTagMatched = true;
            break;
          }
        }
        if (!anyTagMatched) {
          return false;
        }
      }

      return true;
    },
  };
}

/**
 * Evaluates whether a single cache entry matches the provided
 * `CacheInvalidationFilter`.
 */
export function matchesCacheInvalidationFilter(
  filter: CacheInvalidationFilter,
  entry: CacheEntryMatchMetadata,
): boolean {
  return compileCacheInvalidationFilter(filter).matches(entry);
}

/**
 * Creates an isolated `WorkerCacheRegistry` instance.
 */
export function createWorkerCacheRegistry(): WorkerCacheRegistry {
  const handlers = new Set<CacheInvalidationHandler>();

  return {
    register(handler: CacheInvalidationHandler): () => void {
      handlers.add(handler);
      return () => {
        handlers.delete(handler);
      };
    },
    async invalidate(filter: CacheInvalidationFilter): Promise<number> {
      if (handlers.size === 0) {
        return 0;
      }
      // Validate regex syntax upfront and reuse the compiled matcher across all handlers.
      const existing = activeRegistryCompiledFilters.get(filter);
      const compiled = existing ? existing.compiled : compileCacheInvalidationFilter(filter);
      if (existing) {
        existing.count += 1;
      } else {
        activeRegistryCompiledFilters.set(filter, { compiled, count: 1 });
      }
      try {
        const snapshot = Array.from(handlers);
        const counts = await Promise.all(
          snapshot.map((handler) => Promise.resolve(handler(filter))),
        );
        let total = 0;
        for (const count of counts) {
          if (typeof count === 'number' && Number.isFinite(count) && count > 0) {
            total += count;
          }
        }
        return total;
      } finally {
        const entry = activeRegistryCompiledFilters.get(filter);
        if (entry) {
          entry.count -= 1;
          if (entry.count <= 0) {
            activeRegistryCompiledFilters.delete(filter);
          }
        }
      }
    },
    clear(): void {
      handlers.clear();
    },
    get size(): number {
      return handlers.size;
    },
  };
}

const defaultCacheRegistry = createWorkerCacheRegistry();
let activeCacheRegistry: WorkerCacheRegistry = defaultCacheRegistry;

/**
 * Returns the currently active `WorkerCacheRegistry` (either the scoped
 * registry inside `runWithCacheRegistry` or the worker's default registry).
 */
export function getWorkerCacheRegistry(): WorkerCacheRegistry {
  return activeCacheRegistry;
}

/**
 * Executes `fn` synchronously with `registry` as the active cache registry so
 * any `cacheInterceptor()` or `offlineCacheInterceptor()` created during `fn`
 * automatically registers with `registry`.
 */
export function runWithCacheRegistry<T>(registry: WorkerCacheRegistry, fn: () => T): T {
  const previous = activeCacheRegistry;
  activeCacheRegistry = registry;
  try {
    return fn();
  } finally {
    activeCacheRegistry = previous;
  }
}

/**
 * Invalidates all caches registered in the default worker cache registry.
 */
export function invalidateWorkerCaches(filter: CacheInvalidationFilter): Promise<number> {
  return defaultCacheRegistry.invalidate(filter);
}

/** Test-only: clears all handlers from the default worker cache registry. */
export function __clearWorkerCacheRegistry(): void {
  defaultCacheRegistry.clear();
}
