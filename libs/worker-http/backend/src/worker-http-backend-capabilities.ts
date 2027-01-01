import type { HttpBackend } from '@angular/common/http';
import type { Observable } from 'rxjs';

import type {
  CacheInvalidationFilter,
  CacheInvalidationOptions,
  CacheInvalidationResult,
  WorkerHttpCacheInvalidationEvent,
} from './worker-http-backend.types';

/**
 * Minimal capability contract shared by production `WorkerHttpBackend` and
 * testing backends such as `WorkerHttpTestingBackend`.
 */
export interface WorkerHttpBackendCapabilities {
  /**
   * Read-only main-thread stream of cache invalidation events emitted after
   * `invalidateCache()` or `clearCache()` finishes evicting caches.
   */
  readonly cacheInvalidations$: Observable<WorkerHttpCacheInvalidationEvent>;

  /**
   * Resolves the effective worker ID for a request URL, preferring an explicit
   * `WORKER_TARGET` over configured URL-pattern routes.
   */
  resolveWorkerTarget(url: string, explicitWorker?: string | null): string | null;

  /**
   * Invalidates cached responses matching `filter`.
   */
  invalidateCache(
    filter: CacheInvalidationFilter,
    options?: CacheInvalidationOptions,
  ): Promise<CacheInvalidationResult>;

  /**
   * Evicts all cached responses across targeted (or all) workers.
   */
  clearCache(options?: CacheInvalidationOptions): Promise<CacheInvalidationResult>;
}

/**
 * Runtime capability guard that checks whether an Angular `HttpBackend`
 * implements the `WorkerHttpBackendCapabilities` contract (such as
 * `WorkerHttpBackend` or `WorkerHttpTestingBackend`).
 */
export function isWorkerHttpBackend(
  backend: HttpBackend | null | undefined,
): backend is HttpBackend & WorkerHttpBackendCapabilities {
  if (!backend || typeof backend !== 'object') {
    return false;
  }
  const candidate = backend as Partial<WorkerHttpBackendCapabilities>;
  return (
    typeof candidate.invalidateCache === 'function' &&
    typeof candidate.clearCache === 'function' &&
    typeof candidate.resolveWorkerTarget === 'function' &&
    candidate.cacheInvalidations$ !== undefined &&
    typeof (candidate.cacheInvalidations$ as { subscribe?: unknown }).subscribe === 'function'
  );
}
