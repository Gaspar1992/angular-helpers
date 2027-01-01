import type { HttpFeature, HttpFeatureKind, HttpHeaders, HttpRequest } from '@angular/common/http';
import type {
  CacheInvalidationFilter,
  CacheInvalidationOptions,
  WorkerHttpFeature,
  WorkerHttpFeatureKind,
} from '@angular-helpers/worker-http/backend';

import type { TestWorkerRequest } from './test-worker-request';

/**
 * Configuration options accepted by `provideWorkerHttpTesting()`.
 */
export interface WorkerHttpTestingOptions {
  /**
   * When `true`, executes worker interceptors registered via `withWorkerInterceptors()`
   * in-process before capturing the final network request in `WorkerHttpTestingController`.
   *
   * Defaults to `false` so unit tests intercept requests directly without worker
   * interceptor side effects unless explicitly opted in.
   */
  readonly executeWorkerInterceptors?: boolean;
}

/**
 * Feature union accepted by `provideWorkerHttpTesting()`.
 */
export type WorkerHttpTestingFeature =
  | WorkerHttpFeature<WorkerHttpFeatureKind>
  | HttpFeature<HttpFeatureKind>;

/**
 * Declarative matcher for pending requests in `WorkerHttpTestingController`.
 */
export interface WorkerRequestMatch {
  readonly method?: string;
  readonly url?: string;
  readonly worker?: string | null;
}

/**
 * Matcher accepted by `expectOne()`, `expectNone()`, and `match()`.
 */
export type WorkerRequestMatcher =
  | string
  | WorkerRequestMatch
  | ((req: HttpRequest<unknown>, testReq: TestWorkerRequest) => boolean);

/**
 * Body types accepted by `TestWorkerRequest.flush()`.
 */
export type TestWorkerRequestFlushBody =
  | ArrayBuffer
  | Blob
  | boolean
  | string
  | number
  | object
  | readonly (boolean | string | number | object | null)[]
  | null;

/**
 * Optional response metadata for `TestWorkerRequest.flush()`.
 */
export interface TestWorkerRequestFlushOptions {
  readonly headers?: HttpHeaders | Record<string, string | string[]>;
  readonly status?: number;
  readonly statusText?: string;
}

/**
 * Optional error metadata for `TestWorkerRequest.error()`.
 */
export interface TestWorkerRequestErrorOptions {
  readonly headers?: HttpHeaders | Record<string, string | string[]>;
  readonly status?: number;
  readonly statusText?: string;
}

/**
 * Record of a `WorkerHttpClient.invalidateCache()` or `clearCache()` call
 * captured by `WorkerHttpTestingBackend`.
 */
export interface RecordedCacheInvalidation {
  readonly type: 'invalidate' | 'clear';
  readonly filter: CacheInvalidationFilter;
  readonly options?: CacheInvalidationOptions;
  readonly worker?: string;
  readonly evicted: number;
  readonly timestamp: number;
}

/**
 * Filter criteria or predicate for `WorkerHttpTestingController.expectCacheInvalidation()`.
 */
export type CacheInvalidationMatcher =
  | (CacheInvalidationFilter & {
      readonly worker?: string;
      readonly type?: 'invalidate' | 'clear';
    })
  | ((record: RecordedCacheInvalidation) => boolean);
