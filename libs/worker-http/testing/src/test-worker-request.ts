import {
  HttpErrorResponse,
  HttpHeaders,
  HttpResponse,
  type HttpEvent,
  type HttpRequest,
} from '@angular/common/http';
import type { Observer } from 'rxjs';
import type { SerializableRequest } from '@angular-helpers/worker-http/backend';

import type {
  TestWorkerRequestErrorOptions,
  TestWorkerRequestFlushBody,
  TestWorkerRequestFlushOptions,
} from './worker-http-testing.types';

/** @internal */
export interface TestWorkerRequestCallbacks {
  readonly onResponse: (response: HttpResponse<unknown>) => void;
  readonly onError: (error: HttpErrorResponse) => void;
  readonly onSettled: () => void;
}

function normalizeHeaders(headers?: HttpHeaders | Record<string, string | string[]>): HttpHeaders {
  if (headers instanceof HttpHeaders) {
    return headers;
  }
  return new HttpHeaders(headers);
}

/**
 * Represents a single pending HTTP request captured by `WorkerHttpTestingBackend`.
 *
 * Mirrors Angular's `TestRequest` while exposing worker-specific metadata:
 * resolved `workerId`, serialized `workerContext`, `AbortSignal`, and `timeout`.
 */
export class TestWorkerRequest {
  private _cancelled = false;
  private _closed = false;

  /** Full serialized request payload crossing the worker boundary. */
  readonly serializableRequest: SerializableRequest;

  /** Serialized worker context metadata (including `withWorkerContextSerializers()`). */
  readonly workerContext: Readonly<Record<string, unknown>>;

  constructor(
    /** The Angular `HttpRequest` captured by the testing backend. */
    readonly request: HttpRequest<unknown>,
    /** Effective worker ID resolved from `WORKER_TARGET` or `withWorkerRoutes()`, or `null`. */
    readonly workerId: string | null,
    serializableRequest: SerializableRequest,
    /** External `AbortSignal` attached via `WORKER_HTTP_SIGNAL`, if any. */
    readonly signal: AbortSignal | null,
    /** Per-request timeout in milliseconds attached via `WORKER_HTTP_TIMEOUT`, if any. */
    readonly timeout: number | null,
    private readonly observer: Observer<HttpEvent<unknown>>,
    private readonly callbacks: TestWorkerRequestCallbacks,
  ) {
    this.serializableRequest = serializableRequest;
    this.workerContext = Object.freeze({ ...serializableRequest.context });
  }

  /** Whether the request was cancelled via unsubscribe or `AbortSignal`. */
  get cancelled(): boolean {
    return this._cancelled;
  }

  /**
   * Resolves the request by returning a response body (or an HTTP error response
   * when `opts.status` is outside the 2xx range).
   */
  flush(body: TestWorkerRequestFlushBody, opts: TestWorkerRequestFlushOptions = {}): void {
    if (this._cancelled) {
      throw new Error('Cannot flush a cancelled request.');
    }
    if (this._closed) {
      throw new Error('Cannot flush a request that has already been completed.');
    }

    const status = opts.status ?? 200;
    const statusText = opts.statusText ?? 'OK';
    const headers = normalizeHeaders(opts.headers);
    const url = this.request.urlWithParams;

    this._closed = true;
    this.callbacks.onSettled();

    if (status >= 200 && status < 300) {
      const response = new HttpResponse({
        body,
        headers,
        status,
        statusText,
        url,
      });
      this.callbacks.onResponse(response);
      this.observer.next(response);
      this.observer.complete();
      return;
    }

    const errorResponse = new HttpErrorResponse({
      error: body,
      headers,
      status,
      statusText,
      url,
    });
    this.callbacks.onError(errorResponse);
    this.observer.error(errorResponse);
  }

  /**
   * Resolves the request by emitting an error (for example, a network `ProgressEvent`,
   * an `Error`, or an `HttpErrorResponse`).
   */
  error(error: ProgressEvent | Error | unknown, opts: TestWorkerRequestErrorOptions = {}): void {
    if (this._cancelled) {
      throw new Error('Cannot error a cancelled request.');
    }
    if (this._closed) {
      throw new Error('Cannot error a request that has already been completed.');
    }

    const errorResponse =
      error instanceof HttpErrorResponse
        ? error
        : new HttpErrorResponse({
            error,
            headers: normalizeHeaders(opts.headers),
            status: opts.status ?? 0,
            statusText: opts.statusText ?? '',
            url: this.request.urlWithParams,
          });

    this._closed = true;
    this.callbacks.onSettled();
    this.callbacks.onError(errorResponse);
    this.observer.error(errorResponse);
  }

  /**
   * Delivers an arbitrary `HttpEvent` (such as progress or header events) to the
   * subscriber. Passing an `HttpResponse` completes the request.
   */
  event(event: HttpEvent<unknown>): void {
    if (this._cancelled) {
      throw new Error('Cannot send event to a cancelled request.');
    }
    if (this._closed) {
      throw new Error('Cannot send event to a request that has already been completed.');
    }

    if (event instanceof HttpResponse) {
      this._closed = true;
      this.callbacks.onSettled();
      this.callbacks.onResponse(event);
      this.observer.next(event);
      this.observer.complete();
      return;
    }

    this.observer.next(event);
  }

  /** @internal */
  _markCancelled(): void {
    if (!this._closed) {
      this._cancelled = true;
      this._closed = true;
    }
  }
}
