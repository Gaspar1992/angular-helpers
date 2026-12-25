import { DestroyRef, Injectable, type OnDestroy, inject } from '@angular/core';
import { injectErrorBoundaryReporter } from '@angular-helpers/core';
import {
  FetchBackend,
  HttpBackend,
  HttpErrorResponse,
  type HttpEvent,
  HttpRequest,
  HttpResponse,
} from '@angular/common/http';
import { catchError, map, Observable, tap, throwError } from 'rxjs';

import { createWorkerTransport } from '@angular-helpers/worker-http/transport';
import type { WorkerTransport } from '@angular-helpers/worker-http/transport';

import {
  WORKER_HTTP_CONFIGS_TOKEN,
  WORKER_HTTP_FALLBACK_TOKEN,
  WORKER_HTTP_INTERCEPTORS_TOKEN,
  WORKER_HTTP_ROUTES_TOKEN,
  WORKER_HTTP_SERIALIZER_TOKEN,
  WORKER_HTTP_SIGNAL,
  WORKER_HTTP_STREAMS_POLYFILL_TOKEN,
  WORKER_HTTP_TELEMETRY_TOKEN,
  WORKER_HTTP_TIMEOUT,
  WORKER_TARGET,
  WORKER_HTTP_MIN_PAYLOAD_SIZE_TOKEN,
  WORKER_HTTP_REPORT_TO_BOUNDARY,
} from './worker-http-tokens';
import type { WorkerInterceptorSpec } from '@angular-helpers/worker-http/interceptors';
import type { WorkerSerializer } from '@angular-helpers/worker-http/serializer';
import type {
  SerializableProgressEvent,
  SerializableRequest,
  SerializableResponse,
  WorkerConfig,
} from './worker-http-backend.types';
import type {
  WorkerHttpErrorEvent,
  WorkerHttpRequestEvent,
  WorkerHttpResponseEvent,
  WorkerHttpTelemetry,
  WorkerHttpTelemetryEventBase,
  WorkerHttpTransportKind,
} from './worker-http-telemetry';
import {
  compileWorkerRoutes,
  isSerializableProgressEvent,
  matchCompiledWorkerRoute,
  toHttpErrorResponse,
  toHttpProgressEvent,
  toHttpResponse,
  toSerializableRequest,
} from './worker-request-adapter';

let telemetryRequestCounter = 0;
function nextTelemetryRequestId(): string {
  telemetryRequestCounter = (telemetryRequestCounter + 1) >>> 0;
  return `whttp-${telemetryRequestCounter.toString(36)}`;
}

function now(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

let sharedTextEncoder: TextEncoder | undefined;

function utf8ByteLength(value: string): number {
  if (typeof TextEncoder === 'undefined') {
    return value.length;
  }
  return (sharedTextEncoder ??= new TextEncoder()).encode(value).byteLength;
}

function isBinaryOrFormBody(body: unknown): boolean {
  return (
    body instanceof Blob ||
    body instanceof ArrayBuffer ||
    ArrayBuffer.isView(body) ||
    body instanceof URLSearchParams ||
    body instanceof FormData
  );
}

// Helper to estimate body size in bytes
export function getRequestBodySize(body: unknown, serializer?: WorkerSerializer | null): number {
  if (body === null || body === undefined) {
    return 0;
  }

  try {
    if (typeof body === 'string') {
      return utf8ByteLength(body);
    }
    if (body instanceof Blob) {
      return body.size;
    }
    if (body instanceof ArrayBuffer) {
      return body.byteLength;
    }
    if (ArrayBuffer.isView(body)) {
      return body.byteLength;
    }
    if (body instanceof URLSearchParams) {
      return utf8ByteLength(body.toString());
    }
    if (body instanceof FormData) {
      let total = 0;
      body.forEach((value, key) => {
        total += utf8ByteLength(key);
        if (value instanceof Blob) {
          total += value.size;
        } else if (typeof value === 'string') {
          total += utf8ByteLength(value);
        }
      });
      return total;
    }
    if (typeof body === 'object') {
      if (serializer) {
        const serialized = serializer.serialize(body).data;
        if (typeof serialized === 'string') {
          return utf8ByteLength(serialized);
        }
        return getRequestBodySize(serialized, null);
      }
      const json = JSON.stringify(body);
      return utf8ByteLength(json);
    }
  } catch {
    // If anything fails (e.g., circular references in JSON.stringify),
    // return Infinity to guarantee it's routed to the worker.
    return Infinity;
  }

  return 0;
}

/**
 * Angular `HttpBackend` replacement that routes HTTP requests to web workers.
 *
 * Registered via `provideWorkerHttpClient()`. Not meant to be used directly.
 *
 * Flow per request:
 * 1. Check SSR: if `Worker` is undefined → fallback strategy
 * 2. Resolve target worker ID from `WORKER_TARGET` context or URL-pattern routing
 * 3. Serialize `HttpRequest` → `SerializableRequest` (structured-clone safe)
 * 4. Dispatch to the worker's `WorkerTransport`
 * 5. Deserialize `SerializableResponse` → `HttpResponse`
 */
@Injectable()
export class WorkerHttpBackend extends HttpBackend implements OnDestroy {
  private readonly configs = inject(WORKER_HTTP_CONFIGS_TOKEN);
  private readonly routes = inject(WORKER_HTTP_ROUTES_TOKEN);
  private readonly compiledRoutes = compileWorkerRoutes(this.routes);
  private readonly fallback = inject(WORKER_HTTP_FALLBACK_TOKEN);
  private readonly serializer = inject(WORKER_HTTP_SERIALIZER_TOKEN);
  private readonly interceptorSpecs = inject(WORKER_HTTP_INTERCEPTORS_TOKEN);
  private readonly fetchBackend = inject(FetchBackend, { optional: true });
  private readonly telemetry = inject(WORKER_HTTP_TELEMETRY_TOKEN);
  private readonly streamsPolyfill = inject(WORKER_HTTP_STREAMS_POLYFILL_TOKEN);
  private readonly minPayloadSize = inject(WORKER_HTTP_MIN_PAYLOAD_SIZE_TOKEN, { optional: true });
  private readonly destroyRef = inject(DestroyRef, { optional: true });
  private readonly errorReporter = injectErrorBoundaryReporter({ rethrow: false });

  private readonly transports = new Map<
    string,
    WorkerTransport<SerializableRequest, SerializableResponse | SerializableProgressEvent>
  >();

  constructor() {
    super();
    this.destroyRef?.onDestroy(() => {
      this.cleanup();
    });
  }

  override handle(req: HttpRequest<unknown>): Observable<HttpEvent<unknown>> {
    if (typeof Worker === 'undefined') {
      return this.handleFallback(
        req,
        null,
        'Web Workers are not available in this environment (SSR)',
      );
    }

    const workerId =
      req.context.get(WORKER_TARGET) ?? matchCompiledWorkerRoute(req.url, this.compiledRoutes);

    if (!workerId) {
      return this.handleFallback(req, null, `No worker route matched for URL: ${req.url}`);
    }

    let preSerializedBody: unknown;
    let hasPreSerializedBody = false;

    // Check if we should bypass the worker based on the payload size threshold
    let bypassWorker = false;
    if (this.minPayloadSize !== null && this.fallback === 'main-thread') {
      const hasExplicitTarget = req.context.get(WORKER_TARGET) !== null;
      if (!hasExplicitTarget) {
        const isGetOrHead = req.method === 'GET' || req.method === 'HEAD';
        if (!isGetOrHead) {
          let bodySize: number;
          if (
            this.serializer !== null &&
            req.body !== null &&
            req.body !== undefined &&
            typeof req.body === 'object' &&
            !isBinaryOrFormBody(req.body)
          ) {
            preSerializedBody = this.serializer.serialize(req.body).data;
            hasPreSerializedBody = true;
            bodySize = getRequestBodySize(preSerializedBody, null);
          } else {
            bodySize = getRequestBodySize(req.body, this.serializer);
          }
          if (bodySize < this.minPayloadSize) {
            bypassWorker = true;
          }
        }
      }
    }

    if (bypassWorker) {
      return this.handleFallback(
        req,
        workerId,
        `Request payload size is below the threshold of ${this.minPayloadSize} bytes. Bypassing worker.`,
      );
    }

    const config = this.configs.find((c) => c.id === workerId);

    if (!config) {
      return throwError(
        () =>
          new Error(
            `[WorkerHttpBackend] Unknown worker id: "${workerId}". ` +
              `Register it via withWorkerConfigs([{ id: "${workerId}", workerUrl: ... }]).`,
          ),
      );
    }

    const transport = this.getOrCreateTransport(config);
    const serializable = toSerializableRequest(req);

    const body = hasPreSerializedBody
      ? preSerializedBody
      : this.serializer !== null &&
          serializable.body !== null &&
          serializable.body !== undefined &&
          !isBinaryOrFormBody(req.body)
        ? this.serializer.serialize(serializable.body).data
        : serializable.body;
    const payload = body !== serializable.body ? { ...serializable, body } : serializable;

    const base = this.buildEventBase(req, workerId, 'worker');
    this.emitRequest(base);

    const signal = req.context.get(WORKER_HTTP_SIGNAL) ?? undefined;
    const timeout = req.context.get(WORKER_HTTP_TIMEOUT);
    const executeOptions =
      signal !== undefined || timeout !== null
        ? { signal, timeout: timeout ?? undefined }
        : undefined;

    const partialTextBuffer = { text: '' };

    return transport.execute(payload, executeOptions).pipe(
      map((msg): HttpEvent<unknown> => {
        if (isSerializableProgressEvent(msg)) {
          return toHttpProgressEvent(msg, req, partialTextBuffer);
        }
        const res = msg as SerializableResponse;
        const isOk = res.ok ?? (res.status >= 200 && res.status < 300);
        if (!isOk) {
          throw toHttpErrorResponse(res, req);
        }
        return toHttpResponse(res, req);
      }),
      tap((event) => {
        if (event instanceof HttpResponse) {
          this.emitResponse(base, event.status);
        }
      }),
      catchError((err: unknown) => {
        let httpError: HttpErrorResponse;
        if (err instanceof HttpErrorResponse) {
          httpError = err;
        } else {
          const errWithStatus = err as { status?: unknown; statusText?: unknown } | null;
          const errName = err instanceof Error ? err.name : '';
          const status = typeof errWithStatus?.status === 'number' ? errWithStatus.status : 0;
          const statusText =
            typeof errWithStatus?.statusText === 'string' && errWithStatus.statusText.length > 0
              ? errWithStatus.statusText
              : errName === 'WorkerHttpTimeoutError'
                ? 'Gateway Timeout'
                : errName === 'WorkerHttpAbortError'
                  ? 'Request Aborted'
                  : 'Worker Error';
          httpError = new HttpErrorResponse({
            error: err,
            status,
            statusText,
            url: req.urlWithParams,
          });
        }
        this.emitError(base, httpError);
        if (req.context.get(WORKER_HTTP_REPORT_TO_BOUNDARY)) {
          this.errorReporter(httpError);
        }
        return throwError(() => httpError);
      }),
    );
  }

  private cleanup(): void {
    for (const transport of this.transports.values()) {
      transport.terminate();
    }
    this.transports.clear();
  }

  ngOnDestroy(): void {
    this.cleanup();
  }

  private getOrCreateTransport(
    config: WorkerConfig,
  ): WorkerTransport<SerializableRequest, SerializableResponse | SerializableProgressEvent> {
    const existing = this.transports.get(config.id);
    if (existing) return existing;

    const specs = this.resolveSpecsFor(config.id);

    const transport = createWorkerTransport<
      SerializableRequest,
      SerializableResponse | SerializableProgressEvent
    >({
      workerFactory: () => {
        if (config.mode === 'shared') {
          return new SharedWorker(config.workerUrl, {
            type: 'module',
            name: config.name ?? config.id,
          });
        }
        return new Worker(config.workerUrl, { type: 'module' });
      },
      mode: config.mode,
      sharedWorkerName: config.name ?? config.id,
      maxInstances: config.maxInstances ?? 1,
      transferDetection: config.transferDetection ?? 'auto',
      initMessage: specs.length > 0 ? { type: 'init-interceptors', specs } : undefined,
      streamsPolyfill: this.streamsPolyfill,
    });

    this.transports.set(config.id, transport);
    return transport;
  }

  private resolveSpecsFor(workerId: string): readonly WorkerInterceptorSpec[] {
    const wildcard = this.interceptorSpecs['*'] ?? [];
    const specific = this.interceptorSpecs[workerId] ?? [];
    if (wildcard.length === 0) return specific;
    if (specific.length === 0) return wildcard;
    return [...wildcard, ...specific];
  }

  private handleFallback(
    req: HttpRequest<unknown>,
    workerId: string | null,
    reason: string,
  ): Observable<HttpEvent<unknown>> {
    if (this.fallback === 'error' || !this.fetchBackend) {
      return throwError(() => new Error(`[WorkerHttpBackend] ${reason}`));
    }

    const base = this.buildEventBase(req, workerId, 'fallback-fetch');
    this.emitRequest(base);

    return this.fetchBackend.handle(req).pipe(
      tap((event) => {
        if (event instanceof HttpResponse) {
          this.emitResponse(base, event.status);
        }
      }),
      catchError((err: unknown) => {
        this.emitError(base, err);
        if (req.context.get(WORKER_HTTP_REPORT_TO_BOUNDARY)) {
          this.errorReporter(err);
        }
        return throwError(() => err);
      }),
    );
  }

  // --- Telemetry ---------------------------------------------------------

  private buildEventBase(
    req: HttpRequest<unknown>,
    workerId: string | null,
    transport: WorkerHttpTransportKind,
  ): WorkerHttpTelemetryEventBase {
    return {
      requestId: nextTelemetryRequestId(),
      method: req.method,
      url: req.url,
      urlWithParams: req.urlWithParams,
      workerId,
      transport,
      timestamp: now(),
    };
  }

  private emitRequest(base: WorkerHttpTelemetryEventBase): void {
    if (this.telemetry.length === 0) return;
    const event: WorkerHttpRequestEvent = { ...base, kind: 'request' };
    this.dispatch((sub) => sub.onRequest?.(event));
  }

  private emitResponse(base: WorkerHttpTelemetryEventBase, status: number): void {
    if (this.telemetry.length === 0) return;
    const event: WorkerHttpResponseEvent = {
      ...base,
      kind: 'response',
      status,
      durationMs: now() - base.timestamp,
      timestamp: now(),
    };
    this.dispatch((sub) => sub.onResponse?.(event));
  }

  private emitError(base: WorkerHttpTelemetryEventBase, error: unknown): void {
    if (this.telemetry.length === 0) return;
    const event: WorkerHttpErrorEvent = {
      ...base,
      kind: 'error',
      error,
      durationMs: now() - base.timestamp,
      timestamp: now(),
    };
    this.dispatch((sub) => sub.onError?.(event));
  }

  private dispatch(invoke: (subscriber: WorkerHttpTelemetry) => void): void {
    for (const subscriber of this.telemetry) {
      try {
        invoke(subscriber);
      } catch (telemetryError) {
        // A throwing telemetry subscriber must never affect the HTTP request.
        // oxlint-disable-next-line no-console -- defensive log when user-provided telemetry throws
        console.error('[WorkerHttpBackend] telemetry subscriber threw:', telemetryError);
      }
    }
  }
}
