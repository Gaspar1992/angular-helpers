import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformServer } from '@angular/common';
import {
  HttpBackend,
  HttpClient,
  HttpContext,
  HttpRequest,
  type HttpEvent,
  type HttpHeaders,
  type HttpParams,
  type HttpResponse,
} from '@angular/common/http';
import { Observable } from 'rxjs';

import { isWorkerHttpBackend } from './worker-http-backend-capabilities';
import type {
  CacheInvalidationFilter,
  CacheInvalidationOptions,
  CacheInvalidationResult,
} from './worker-http-backend.types';
import {
  WORKER_HTTP_CONTEXT,
  WORKER_HTTP_SIGNAL,
  WORKER_HTTP_TIMEOUT,
  WORKER_TARGET,
} from './worker-http-tokens';

/**
 * Options accepted by `WorkerHttpClient` methods.
 * Identical to `HttpClient` options with optional `worker`, `signal`, `timeout`,
 * and `workerContext` fields added.
 */
export interface WorkerRequestOptions {
  /** Target worker ID. Overrides URL-pattern routing for this specific request. */
  worker?: string | null;
  /**
   * External `AbortSignal`. When it fires, the backend posts a `cancel` to
   * the worker and the request errors with `WorkerHttpAbortError` (wrapped in
   * `HttpErrorResponse`). Useful with `AbortController` or
   * `takeUntilDestroyed()`.
   */
  signal?: AbortSignal;
  /**
   * Per-request timeout in milliseconds. Overrides the transport-level
   * `requestTimeout` for this single call. On expiry the request errors with
   * `WorkerHttpTimeoutError`. `0` or non-finite disables the timeout for this
   * request only.
   */
  timeout?: number;
  /**
   * Structured-clone-safe metadata entries forwarded into `SerializableRequest.context`
   * for worker and fallback interceptors (merged into `WORKER_HTTP_CONTEXT`).
   */
  workerContext?: Record<string, unknown>;
  body?: unknown;
  context?: HttpContext;
  headers?: HttpHeaders | Record<string, string | string[]>;
  params?:
    | HttpParams
    | Record<string, string | number | boolean | ReadonlyArray<string | number | boolean>>;
  responseType?: 'arraybuffer' | 'blob' | 'json' | 'text';
  withCredentials?: boolean;
  observe?: 'body' | 'events' | 'response';
  reportProgress?: boolean;
  transferCache?:
    | {
        includeHeaders?: string[];
      }
    | boolean;
}

/**
 * Options accepted by `WorkerHttpClient.prefetch()`.
 * Supports routing, timeout, cancellation, query parameters, headers, and
 * context options so prefetched cache keys match `workerHttpResource` URLs.
 */
export type WorkerPrefetchOptions = Pick<
  WorkerRequestOptions,
  'worker' | 'timeout' | 'signal' | 'params' | 'headers' | 'workerContext' | 'context'
>;

type AngularRequestOptions = Omit<
  WorkerRequestOptions,
  'worker' | 'signal' | 'timeout' | 'workerContext'
> & {
  context: HttpContext;
};

/**
 * Convenience wrapper over `HttpClient` that adds an optional `{ worker }` field
 * to every method. Under the hood it sets `WORKER_TARGET` on the `HttpContext` —
 * the caller never has to touch the context manually.
 *
 * Usage is identical to `HttpClient` — just inject `WorkerHttpClient` instead.
 *
 * @example
 * ```typescript
 * @Injectable({ providedIn: 'root' })
 * export class DataService {
 *   private readonly http = inject(WorkerHttpClient);
 *
 *   getUsers(): Observable<User[]> {
 *     return this.http.get<User[]>('/api/users'); // auto-routed by URL pattern
 *   }
 *
 *   getSensitiveReport(): Observable<Report> {
 *     return this.http.get<Report>('/api/secure/reports', { worker: 'secure' });
 *   }
 * }
 * ```
 */
@Injectable()
export class WorkerHttpClient {
  private readonly http = inject(HttpClient);
  private readonly backend = inject(HttpBackend, { optional: true });
  private readonly platformId = inject(PLATFORM_ID, { optional: true });

  get(
    url: string,
    options: WorkerRequestOptions & { observe?: 'body'; responseType: 'arraybuffer' },
  ): Observable<ArrayBuffer>;
  get(
    url: string,
    options: WorkerRequestOptions & { observe?: 'body'; responseType: 'blob' },
  ): Observable<Blob>;
  get(
    url: string,
    options: WorkerRequestOptions & { observe?: 'body'; responseType: 'text' },
  ): Observable<string>;
  get(
    url: string,
    options: WorkerRequestOptions & { observe: 'events'; responseType: 'arraybuffer' },
  ): Observable<HttpEvent<ArrayBuffer>>;
  get(
    url: string,
    options: WorkerRequestOptions & { observe: 'events'; responseType: 'blob' },
  ): Observable<HttpEvent<Blob>>;
  get(
    url: string,
    options: WorkerRequestOptions & { observe: 'events'; responseType: 'text' },
  ): Observable<HttpEvent<string>>;
  get<T = unknown>(
    url: string,
    options: WorkerRequestOptions & { observe: 'events'; responseType?: 'json' },
  ): Observable<HttpEvent<T>>;
  get(
    url: string,
    options: WorkerRequestOptions & { observe: 'response'; responseType: 'arraybuffer' },
  ): Observable<HttpResponse<ArrayBuffer>>;
  get(
    url: string,
    options: WorkerRequestOptions & { observe: 'response'; responseType: 'blob' },
  ): Observable<HttpResponse<Blob>>;
  get(
    url: string,
    options: WorkerRequestOptions & { observe: 'response'; responseType: 'text' },
  ): Observable<HttpResponse<string>>;
  get<T = unknown>(
    url: string,
    options: WorkerRequestOptions & { observe: 'response'; responseType?: 'json' },
  ): Observable<HttpResponse<T>>;
  get<T = unknown>(
    url: string,
    options?: WorkerRequestOptions & { observe?: 'body'; responseType?: 'json' },
  ): Observable<T>;
  get(url: string, options?: WorkerRequestOptions): Observable<unknown>;
  get(url: string, options?: WorkerRequestOptions): Observable<unknown> {
    return this.http.get(url, this.withWorker(options) as Record<string, unknown>);
  }

  post(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe?: 'body'; responseType: 'arraybuffer' },
  ): Observable<ArrayBuffer>;
  post(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe?: 'body'; responseType: 'blob' },
  ): Observable<Blob>;
  post(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe?: 'body'; responseType: 'text' },
  ): Observable<string>;
  post(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'events'; responseType: 'arraybuffer' },
  ): Observable<HttpEvent<ArrayBuffer>>;
  post(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'events'; responseType: 'blob' },
  ): Observable<HttpEvent<Blob>>;
  post(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'events'; responseType: 'text' },
  ): Observable<HttpEvent<string>>;
  post<T = unknown>(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'events'; responseType?: 'json' },
  ): Observable<HttpEvent<T>>;
  post(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'response'; responseType: 'arraybuffer' },
  ): Observable<HttpResponse<ArrayBuffer>>;
  post(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'response'; responseType: 'blob' },
  ): Observable<HttpResponse<Blob>>;
  post(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'response'; responseType: 'text' },
  ): Observable<HttpResponse<string>>;
  post<T = unknown>(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'response'; responseType?: 'json' },
  ): Observable<HttpResponse<T>>;
  post<T = unknown>(
    url: string,
    body: unknown,
    options?: WorkerRequestOptions & { observe?: 'body'; responseType?: 'json' },
  ): Observable<T>;
  post(url: string, body: unknown, options?: WorkerRequestOptions): Observable<unknown>;
  post(url: string, body: unknown, options?: WorkerRequestOptions): Observable<unknown> {
    return this.http.post(url, body, this.withWorker(options) as Record<string, unknown>);
  }

  query(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe?: 'body'; responseType: 'arraybuffer' },
  ): Observable<ArrayBuffer>;
  query(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe?: 'body'; responseType: 'blob' },
  ): Observable<Blob>;
  query(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe?: 'body'; responseType: 'text' },
  ): Observable<string>;
  query(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'events'; responseType: 'arraybuffer' },
  ): Observable<HttpEvent<ArrayBuffer>>;
  query(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'events'; responseType: 'blob' },
  ): Observable<HttpEvent<Blob>>;
  query(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'events'; responseType: 'text' },
  ): Observable<HttpEvent<string>>;
  query<T = unknown>(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'events'; responseType?: 'json' },
  ): Observable<HttpEvent<T>>;
  query(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'response'; responseType: 'arraybuffer' },
  ): Observable<HttpResponse<ArrayBuffer>>;
  query(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'response'; responseType: 'blob' },
  ): Observable<HttpResponse<Blob>>;
  query(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'response'; responseType: 'text' },
  ): Observable<HttpResponse<string>>;
  query<T = unknown>(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'response'; responseType?: 'json' },
  ): Observable<HttpResponse<T>>;
  query<T = unknown>(
    url: string,
    body: unknown,
    options?: WorkerRequestOptions & { observe?: 'body'; responseType?: 'json' },
  ): Observable<T>;
  query(url: string, body: unknown, options?: WorkerRequestOptions): Observable<unknown>;
  query(url: string, body: unknown, options?: WorkerRequestOptions): Observable<unknown> {
    const httpWithQuery = this.http as unknown as {
      query?: (url: string, body: unknown, options?: AngularRequestOptions) => Observable<unknown>;
    };
    if (typeof httpWithQuery.query !== 'function') {
      throw new Error(
        'WorkerHttpClient.query() requires Angular 22 or newer (HttpClient.query is not available in the installed @angular/common runtime).',
      );
    }
    return httpWithQuery.query(url, body, this.withWorker(options));
  }

  put(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe?: 'body'; responseType: 'arraybuffer' },
  ): Observable<ArrayBuffer>;
  put(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe?: 'body'; responseType: 'blob' },
  ): Observable<Blob>;
  put(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe?: 'body'; responseType: 'text' },
  ): Observable<string>;
  put(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'events'; responseType: 'arraybuffer' },
  ): Observable<HttpEvent<ArrayBuffer>>;
  put(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'events'; responseType: 'blob' },
  ): Observable<HttpEvent<Blob>>;
  put(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'events'; responseType: 'text' },
  ): Observable<HttpEvent<string>>;
  put<T = unknown>(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'events'; responseType?: 'json' },
  ): Observable<HttpEvent<T>>;
  put(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'response'; responseType: 'arraybuffer' },
  ): Observable<HttpResponse<ArrayBuffer>>;
  put(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'response'; responseType: 'blob' },
  ): Observable<HttpResponse<Blob>>;
  put(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'response'; responseType: 'text' },
  ): Observable<HttpResponse<string>>;
  put<T = unknown>(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'response'; responseType?: 'json' },
  ): Observable<HttpResponse<T>>;
  put<T = unknown>(
    url: string,
    body: unknown,
    options?: WorkerRequestOptions & { observe?: 'body'; responseType?: 'json' },
  ): Observable<T>;
  put(url: string, body: unknown, options?: WorkerRequestOptions): Observable<unknown>;
  put(url: string, body: unknown, options?: WorkerRequestOptions): Observable<unknown> {
    return this.http.put(url, body, this.withWorker(options) as Record<string, unknown>);
  }

  patch(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe?: 'body'; responseType: 'arraybuffer' },
  ): Observable<ArrayBuffer>;
  patch(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe?: 'body'; responseType: 'blob' },
  ): Observable<Blob>;
  patch(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe?: 'body'; responseType: 'text' },
  ): Observable<string>;
  patch(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'events'; responseType: 'arraybuffer' },
  ): Observable<HttpEvent<ArrayBuffer>>;
  patch(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'events'; responseType: 'blob' },
  ): Observable<HttpEvent<Blob>>;
  patch(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'events'; responseType: 'text' },
  ): Observable<HttpEvent<string>>;
  patch<T = unknown>(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'events'; responseType?: 'json' },
  ): Observable<HttpEvent<T>>;
  patch(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'response'; responseType: 'arraybuffer' },
  ): Observable<HttpResponse<ArrayBuffer>>;
  patch(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'response'; responseType: 'blob' },
  ): Observable<HttpResponse<Blob>>;
  patch(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'response'; responseType: 'text' },
  ): Observable<HttpResponse<string>>;
  patch<T = unknown>(
    url: string,
    body: unknown,
    options: WorkerRequestOptions & { observe: 'response'; responseType?: 'json' },
  ): Observable<HttpResponse<T>>;
  patch<T = unknown>(
    url: string,
    body: unknown,
    options?: WorkerRequestOptions & { observe?: 'body'; responseType?: 'json' },
  ): Observable<T>;
  patch(url: string, body: unknown, options?: WorkerRequestOptions): Observable<unknown>;
  patch(url: string, body: unknown, options?: WorkerRequestOptions): Observable<unknown> {
    return this.http.patch(url, body, this.withWorker(options) as Record<string, unknown>);
  }

  delete(
    url: string,
    options: WorkerRequestOptions & { observe?: 'body'; responseType: 'arraybuffer' },
  ): Observable<ArrayBuffer>;
  delete(
    url: string,
    options: WorkerRequestOptions & { observe?: 'body'; responseType: 'blob' },
  ): Observable<Blob>;
  delete(
    url: string,
    options: WorkerRequestOptions & { observe?: 'body'; responseType: 'text' },
  ): Observable<string>;
  delete(
    url: string,
    options: WorkerRequestOptions & { observe: 'events'; responseType: 'arraybuffer' },
  ): Observable<HttpEvent<ArrayBuffer>>;
  delete(
    url: string,
    options: WorkerRequestOptions & { observe: 'events'; responseType: 'blob' },
  ): Observable<HttpEvent<Blob>>;
  delete(
    url: string,
    options: WorkerRequestOptions & { observe: 'events'; responseType: 'text' },
  ): Observable<HttpEvent<string>>;
  delete<T = unknown>(
    url: string,
    options: WorkerRequestOptions & { observe: 'events'; responseType?: 'json' },
  ): Observable<HttpEvent<T>>;
  delete(
    url: string,
    options: WorkerRequestOptions & { observe: 'response'; responseType: 'arraybuffer' },
  ): Observable<HttpResponse<ArrayBuffer>>;
  delete(
    url: string,
    options: WorkerRequestOptions & { observe: 'response'; responseType: 'blob' },
  ): Observable<HttpResponse<Blob>>;
  delete(
    url: string,
    options: WorkerRequestOptions & { observe: 'response'; responseType: 'text' },
  ): Observable<HttpResponse<string>>;
  delete<T = unknown>(
    url: string,
    options: WorkerRequestOptions & { observe: 'response'; responseType?: 'json' },
  ): Observable<HttpResponse<T>>;
  delete<T = unknown>(
    url: string,
    options?: WorkerRequestOptions & { observe?: 'body'; responseType?: 'json' },
  ): Observable<T>;
  delete(url: string, options?: WorkerRequestOptions): Observable<unknown>;
  delete(url: string, options?: WorkerRequestOptions): Observable<unknown> {
    return this.http.delete(url, this.withWorker(options) as Record<string, unknown>);
  }

  head(
    url: string,
    options: WorkerRequestOptions & { observe?: 'body'; responseType: 'arraybuffer' },
  ): Observable<ArrayBuffer>;
  head(
    url: string,
    options: WorkerRequestOptions & { observe?: 'body'; responseType: 'blob' },
  ): Observable<Blob>;
  head(
    url: string,
    options: WorkerRequestOptions & { observe?: 'body'; responseType: 'text' },
  ): Observable<string>;
  head(
    url: string,
    options: WorkerRequestOptions & { observe: 'events'; responseType: 'arraybuffer' },
  ): Observable<HttpEvent<ArrayBuffer>>;
  head(
    url: string,
    options: WorkerRequestOptions & { observe: 'events'; responseType: 'blob' },
  ): Observable<HttpEvent<Blob>>;
  head(
    url: string,
    options: WorkerRequestOptions & { observe: 'events'; responseType: 'text' },
  ): Observable<HttpEvent<string>>;
  head<T = unknown>(
    url: string,
    options: WorkerRequestOptions & { observe: 'events'; responseType?: 'json' },
  ): Observable<HttpEvent<T>>;
  head(
    url: string,
    options: WorkerRequestOptions & { observe: 'response'; responseType: 'arraybuffer' },
  ): Observable<HttpResponse<ArrayBuffer>>;
  head(
    url: string,
    options: WorkerRequestOptions & { observe: 'response'; responseType: 'blob' },
  ): Observable<HttpResponse<Blob>>;
  head(
    url: string,
    options: WorkerRequestOptions & { observe: 'response'; responseType: 'text' },
  ): Observable<HttpResponse<string>>;
  head<T = unknown>(
    url: string,
    options: WorkerRequestOptions & { observe: 'response'; responseType?: 'json' },
  ): Observable<HttpResponse<T>>;
  head<T = unknown>(
    url: string,
    options?: WorkerRequestOptions & { observe?: 'body'; responseType?: 'json' },
  ): Observable<T>;
  head(url: string, options?: WorkerRequestOptions): Observable<unknown>;
  head(url: string, options?: WorkerRequestOptions): Observable<unknown> {
    return this.http.head(url, this.withWorker(options) as Record<string, unknown>);
  }

  options(
    url: string,
    options: WorkerRequestOptions & { observe?: 'body'; responseType: 'arraybuffer' },
  ): Observable<ArrayBuffer>;
  options(
    url: string,
    options: WorkerRequestOptions & { observe?: 'body'; responseType: 'blob' },
  ): Observable<Blob>;
  options(
    url: string,
    options: WorkerRequestOptions & { observe?: 'body'; responseType: 'text' },
  ): Observable<string>;
  options(
    url: string,
    options: WorkerRequestOptions & { observe: 'events'; responseType: 'arraybuffer' },
  ): Observable<HttpEvent<ArrayBuffer>>;
  options(
    url: string,
    options: WorkerRequestOptions & { observe: 'events'; responseType: 'blob' },
  ): Observable<HttpEvent<Blob>>;
  options(
    url: string,
    options: WorkerRequestOptions & { observe: 'events'; responseType: 'text' },
  ): Observable<HttpEvent<string>>;
  options<T = unknown>(
    url: string,
    options: WorkerRequestOptions & { observe: 'events'; responseType?: 'json' },
  ): Observable<HttpEvent<T>>;
  options(
    url: string,
    options: WorkerRequestOptions & { observe: 'response'; responseType: 'arraybuffer' },
  ): Observable<HttpResponse<ArrayBuffer>>;
  options(
    url: string,
    options: WorkerRequestOptions & { observe: 'response'; responseType: 'blob' },
  ): Observable<HttpResponse<Blob>>;
  options(
    url: string,
    options: WorkerRequestOptions & { observe: 'response'; responseType: 'text' },
  ): Observable<HttpResponse<string>>;
  options<T = unknown>(
    url: string,
    options: WorkerRequestOptions & { observe: 'response'; responseType?: 'json' },
  ): Observable<HttpResponse<T>>;
  options<T = unknown>(
    url: string,
    options?: WorkerRequestOptions & { observe?: 'body'; responseType?: 'json' },
  ): Observable<T>;
  options(url: string, options?: WorkerRequestOptions): Observable<unknown>;
  options(url: string, options?: WorkerRequestOptions): Observable<unknown> {
    return this.http.options(url, this.withWorker(options) as Record<string, unknown>);
  }

  request<R = unknown>(req: HttpRequest<unknown>): Observable<HttpEvent<R>>;
  request(
    method: string,
    url: string,
    options: WorkerRequestOptions & { observe?: 'body'; responseType: 'arraybuffer' },
  ): Observable<ArrayBuffer>;
  request(
    method: string,
    url: string,
    options: WorkerRequestOptions & { observe?: 'body'; responseType: 'blob' },
  ): Observable<Blob>;
  request(
    method: string,
    url: string,
    options: WorkerRequestOptions & { observe?: 'body'; responseType: 'text' },
  ): Observable<string>;
  request(
    method: string,
    url: string,
    options: WorkerRequestOptions & { observe: 'events'; responseType: 'arraybuffer' },
  ): Observable<HttpEvent<ArrayBuffer>>;
  request(
    method: string,
    url: string,
    options: WorkerRequestOptions & { observe: 'events'; responseType: 'blob' },
  ): Observable<HttpEvent<Blob>>;
  request(
    method: string,
    url: string,
    options: WorkerRequestOptions & { observe: 'events'; responseType: 'text' },
  ): Observable<HttpEvent<string>>;
  request<T = unknown>(
    method: string,
    url: string,
    options: WorkerRequestOptions & { observe: 'events'; responseType?: 'json' },
  ): Observable<HttpEvent<T>>;
  request(
    method: string,
    url: string,
    options: WorkerRequestOptions & { observe: 'response'; responseType: 'arraybuffer' },
  ): Observable<HttpResponse<ArrayBuffer>>;
  request(
    method: string,
    url: string,
    options: WorkerRequestOptions & { observe: 'response'; responseType: 'blob' },
  ): Observable<HttpResponse<Blob>>;
  request(
    method: string,
    url: string,
    options: WorkerRequestOptions & { observe: 'response'; responseType: 'text' },
  ): Observable<HttpResponse<string>>;
  request<T = unknown>(
    method: string,
    url: string,
    options: WorkerRequestOptions & { observe: 'response'; responseType?: 'json' },
  ): Observable<HttpResponse<T>>;
  request<T = unknown>(
    method: string,
    url: string,
    options?: WorkerRequestOptions & { observe?: 'body'; responseType?: 'json' },
  ): Observable<T>;
  request(method: string, url: string, options?: WorkerRequestOptions): Observable<unknown>;
  request(
    first: string | HttpRequest<unknown>,
    url?: string,
    options?: WorkerRequestOptions,
  ): Observable<unknown> {
    if (first instanceof HttpRequest) {
      return this.http.request(first);
    }
    return this.http.request(first, url!, this.withWorker(options) as Record<string, unknown>);
  }

  /**
   * Constructs a `JSONP` request for the given URL and callback parameter name.
   *
   * JSONP requires DOM `<script>` injection and therefore always delegates
   * directly to Angular's `HttpClient.jsonp()` on the main thread rather than
   * routing to a Web Worker.
   */
  jsonp<T = unknown>(url: string, callbackParam: string): Observable<T> {
    return this.http.jsonp<T>(url, callbackParam);
  }

  /**
   * Invalidates cached responses matching `filter` across active worker instances
   * (including pools and shared workers) and in-process main-thread fallback chains.
   *
   * Resolves once all targeted workers and Cache API deletions finish.
   *
   * @example
   * ```typescript
   * await this.http.invalidateCache({ urlPrefix: '/api/items' });
   * await this.http.invalidateCache({ tags: ['user-profile'] });
   * await this.http.invalidateCache({ url: '/api/items/42' }, { worker: 'read' });
   * ```
   */
  invalidateCache(
    filter: CacheInvalidationFilter,
    options?: CacheInvalidationOptions,
  ): Promise<CacheInvalidationResult> {
    if (isWorkerHttpBackend(this.backend)) {
      return this.backend.invalidateCache(filter, options);
    }
    return Promise.resolve({ evicted: 0 });
  }

  /**
   * Clears all cached responses across active worker instances and fallback chains
   * (or a single configured worker when `options.worker` is specified).
   */
  clearCache(options?: CacheInvalidationOptions): Promise<CacheInvalidationResult> {
    if (isWorkerHttpBackend(this.backend)) {
      return this.backend.clearCache(options);
    }
    return Promise.resolve({ evicted: 0 });
  }

  /**
   * Warms the worker (or main-thread fallback) cache by dispatching a GET request
   * through `this.get()`, allowing `cacheInterceptor` and `offlineCacheInterceptor`
   * to store the response and deduplicate concurrent in-flight requests.
   *
   * Network, timeout, and abort errors are swallowed so callers (hover/focus
   * handlers, effects, and route loaders) never encounter unhandled rejections.
   * On SSR platforms (`isPlatformServer`), this method is a no-op and resolves
   * immediately.
   *
   * @example
   * ```typescript
   * void this.http.prefetch('/api/items', {
   *   params: { page: 2 },
   *   worker: 'http',
   * });
   * ```
   */
  prefetch(url: string, options?: WorkerPrefetchOptions): Promise<void> {
    if (this.platformId !== null && isPlatformServer(this.platformId)) {
      return Promise.resolve();
    }
    if (options?.signal?.aborted) {
      return Promise.resolve();
    }

    const requestOptions: WorkerRequestOptions | undefined = options
      ? {
          ...(options.worker !== undefined ? { worker: options.worker } : {}),
          ...(options.timeout !== undefined ? { timeout: options.timeout } : {}),
          ...(options.signal !== undefined ? { signal: options.signal } : {}),
          ...(options.params !== undefined ? { params: options.params } : {}),
          ...(options.headers !== undefined ? { headers: options.headers } : {}),
          ...(options.workerContext !== undefined ? { workerContext: options.workerContext } : {}),
          ...(options.context !== undefined ? { context: options.context } : {}),
        }
      : undefined;

    return new Promise<void>((resolve) => {
      try {
        const sub = this.get(url, requestOptions).subscribe({
          error: () => {
            resolve();
          },
          complete: () => {
            resolve();
          },
        });

        if (options?.signal) {
          const signal = options.signal;
          const onAbort = (): void => {
            sub.unsubscribe();
            resolve();
          };
          if (signal.aborted) {
            onAbort();
          } else {
            signal.addEventListener('abort', onAbort, { once: true });
            sub.add(() => {
              signal.removeEventListener('abort', onAbort);
            });
          }
        }
      } catch {
        resolve();
      }
    });
  }

  private withWorker(options?: WorkerRequestOptions): AngularRequestOptions {
    const { worker, signal, timeout, workerContext, context, ...rest } = options ?? {};
    const ctx = new HttpContext();
    if (context) {
      for (const token of context.keys()) {
        ctx.set(token, context.get(token));
      }
    }
    if (worker !== undefined) {
      ctx.set(WORKER_TARGET, worker);
    } else if (!ctx.has(WORKER_TARGET)) {
      ctx.set(WORKER_TARGET, null);
    }
    if (signal !== undefined) {
      ctx.set(WORKER_HTTP_SIGNAL, signal);
    }
    if (timeout !== undefined) {
      ctx.set(WORKER_HTTP_TIMEOUT, timeout);
    }
    if (workerContext !== undefined) {
      const existing = ctx.has(WORKER_HTTP_CONTEXT) ? ctx.get(WORKER_HTTP_CONTEXT) : {};
      ctx.set(WORKER_HTTP_CONTEXT, { ...existing, ...workerContext });
    }
    return { ...rest, context: ctx };
  }
}
