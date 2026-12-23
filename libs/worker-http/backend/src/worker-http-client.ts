import { Injectable, inject } from '@angular/core';
import {
  HttpClient,
  HttpContext,
  type HttpEvent,
  type HttpHeaders,
  type HttpParams,
  type HttpResponse,
} from '@angular/common/http';
import { Observable } from 'rxjs';

import { WORKER_HTTP_SIGNAL, WORKER_HTTP_TIMEOUT, WORKER_TARGET } from './worker-http-tokens';

/**
 * Options accepted by `WorkerHttpClient` methods.
 * Identical to `HttpClient` options with optional `worker`, `signal`, and `timeout` fields added.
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

type AngularRequestOptions = Omit<WorkerRequestOptions, 'worker' | 'signal' | 'timeout'> & {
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

  private withWorker(options?: WorkerRequestOptions): AngularRequestOptions {
    const { worker = null, signal, timeout, context, ...rest } = options ?? {};
    let ctx = (context ?? new HttpContext()).set(WORKER_TARGET, worker);
    if (signal !== undefined) {
      ctx = ctx.set(WORKER_HTTP_SIGNAL, signal);
    }
    if (timeout !== undefined) {
      ctx = ctx.set(WORKER_HTTP_TIMEOUT, timeout);
    }
    return { ...rest, context: ctx };
  }
}
