import { DestroyRef, Injectable, type OnDestroy, inject } from '@angular/core';
import { injectErrorBoundaryReporter } from '@angular-helpers/core';
import {
  FetchBackend,
  HttpBackend,
  HttpErrorResponse,
  type HttpEvent,
  type HttpHeaders,
  HttpRequest,
  HttpResponse,
} from '@angular/common/http';
import { catchError, map, Observable, Subject, type Subscription, tap, throwError } from 'rxjs';

import { createWorkerTransport } from '@angular-helpers/worker-http/transport';
import type {
  CacheInvalidationFilter,
  CacheInvalidationResult,
  WorkerTransport,
} from '@angular-helpers/worker-http/transport';

import {
  WORKER_HTTP_CONFIGS_TOKEN,
  WORKER_HTTP_CONTEXT_SERIALIZERS_TOKEN,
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
import {
  compileCacheInvalidationFilter,
  composeInterceptors,
  createWorkerCacheRegistry,
  resolveSpec,
  runWithCacheRegistry,
  type WorkerCacheRegistry,
  type WorkerInterceptorFn,
  type WorkerInterceptorSpec,
} from '@angular-helpers/worker-http/interceptors';
import type { WorkerSerializer } from '@angular-helpers/worker-http/serializer';
import type {
  CacheInvalidationOptions,
  SerializableProgressEvent,
  SerializableRequest,
  SerializableResponse,
  WorkerConfig,
  WorkerHttpCacheInvalidationEvent,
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
  applySerializableRequest,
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

function extractHttpHeaders(headers: HttpHeaders): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const name of headers.keys()) {
    result[name.toLowerCase()] = headers.getAll(name) ?? [];
  }
  return result;
}

function createAbortError(signal?: AbortSignal | null): unknown {
  if (signal?.reason !== undefined) {
    return signal.reason;
  }
  return Object.assign(new Error('The operation was aborted.'), {
    name: 'WorkerHttpAbortError',
  });
}

function createAbortHttpError(
  req: HttpRequest<unknown>,
  signal?: AbortSignal | null,
): HttpErrorResponse {
  return new HttpErrorResponse({
    error: createAbortError(signal),
    status: 0,
    statusText: 'Request Aborted',
    url: req.urlWithParams,
  });
}

function normalizeHttpError(err: unknown, req: HttpRequest<unknown>): HttpErrorResponse {
  if (err instanceof HttpErrorResponse) {
    return err;
  }
  const errWithStatus = err as { status?: unknown; statusText?: unknown } | null;
  const errName = err instanceof Error ? err.name : '';
  const status = typeof errWithStatus?.status === 'number' ? errWithStatus.status : 0;
  const statusText =
    typeof errWithStatus?.statusText === 'string' && errWithStatus.statusText.length > 0
      ? errWithStatus.statusText
      : errName === 'WorkerHttpTimeoutError'
        ? 'Gateway Timeout'
        : errName === 'WorkerHttpAbortError' || errName === 'AbortError'
          ? 'Request Aborted'
          : 'Worker Error';
  return new HttpErrorResponse({
    error: err,
    status,
    statusText,
    url: req.urlWithParams,
  });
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

interface FallbackChainEntry {
  readonly chain: WorkerInterceptorFn;
  readonly registry: WorkerCacheRegistry;
}

function sanitizeCacheInvalidationFilter(filter: CacheInvalidationFilter): CacheInvalidationFilter {
  if (!filter || typeof filter !== 'object') {
    throw new TypeError('[WorkerHttpBackend] Cache invalidation filter must be a plain object.');
  }

  for (const [key, value] of Object.entries(filter)) {
    if (typeof value === 'function' || typeof value === 'symbol') {
      throw new TypeError(
        `[WorkerHttpBackend] Cache invalidation filter field "${key}" must be structured-clone safe (received "${typeof value}").`,
      );
    }
    if (value instanceof RegExp) {
      throw new TypeError(
        `[WorkerHttpBackend] Cache invalidation filter field "${key}" cannot be a RegExp instance; pass a structured-clone-safe regex source string via "urlPattern" (and optional "urlPatternFlags").`,
      );
    }
  }

  if (filter.tags !== undefined && !Array.isArray(filter.tags)) {
    throw new TypeError(
      '[WorkerHttpBackend] Cache invalidation filter field "tags" must be an array of strings.',
    );
  }

  const sanitized: CacheInvalidationFilter = {
    ...(filter.url !== undefined ? { url: filter.url } : {}),
    ...(filter.urlPrefix !== undefined ? { urlPrefix: filter.urlPrefix } : {}),
    ...(filter.urlPattern !== undefined ? { urlPattern: filter.urlPattern } : {}),
    ...(filter.urlPatternFlags !== undefined ? { urlPatternFlags: filter.urlPatternFlags } : {}),
    ...(filter.tags !== undefined ? { tags: [...filter.tags] } : {}),
    ...(filter.all !== undefined ? { all: filter.all } : {}),
  };

  // Validate regex syntax upfront before broadcasting across workers.
  compileCacheInvalidationFilter(sanitized);
  return sanitized;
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
  private readonly contextSerializers = inject(WORKER_HTTP_CONTEXT_SERIALIZERS_TOKEN);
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
  private readonly fallbackChains = new Map<string, FallbackChainEntry>();
  private readonly cacheInvalidationsSubject = new Subject<WorkerHttpCacheInvalidationEvent>();

  /**
   * Read-only main-thread stream of cache invalidation events emitted after
   * `invalidateCache()` or `clearCache()` finishes evicting worker and fallback caches.
   */
  readonly cacheInvalidations$: Observable<WorkerHttpCacheInvalidationEvent> =
    this.cacheInvalidationsSubject.asObservable();

  constructor() {
    super();
    this.destroyRef?.onDestroy(() => {
      this.cleanup();
    });
  }

  /**
   * Resolves the effective worker ID for a request URL, preferring an explicit
   * `WORKER_TARGET` over configured URL-pattern routes.
   */
  resolveWorkerTarget(url: string, explicitWorker?: string | null): string | null {
    return explicitWorker ?? matchCompiledWorkerRoute(url, this.compiledRoutes);
  }

  override handle(req: HttpRequest<unknown>): Observable<HttpEvent<unknown>> {
    const resolvedWorkerId = this.resolveWorkerTarget(req.url, req.context.get(WORKER_TARGET));

    if (typeof Worker === 'undefined') {
      return this.handleFallback(
        req,
        null,
        'Web Workers are not available in this environment (SSR)',
        resolvedWorkerId,
      );
    }

    const workerId = resolvedWorkerId;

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
    const serializable = toSerializableRequest(req, this.contextSerializers);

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
        const httpError = normalizeHttpError(err, req);
        this.emitError(base, httpError);
        if (req.context.get(WORKER_HTTP_REPORT_TO_BOUNDARY)) {
          this.errorReporter(httpError);
        }
        return throwError(() => httpError);
      }),
    );
  }

  /**
   * Invalidates cached responses matching `filter` across active worker instances
   * (including worker pools and shared workers) and in-process main-thread fallback
   * chains.
   *
   * Resolves once all targeted workers and Cache API deletions acknowledge completion.
   * Resolves with `{ evicted: 0 }` as a safe no-op if no matching worker or fallback
   * chain has been initialized yet.
   */
  async invalidateCache(
    filter: CacheInvalidationFilter,
    options?: CacheInvalidationOptions,
  ): Promise<CacheInvalidationResult> {
    const sanitized = sanitizeCacheInvalidationFilter(filter);
    const tasks: Array<Promise<number>> = [];
    const targetWorker = options?.worker;

    if (targetWorker !== undefined) {
      const transport = this.transports.get(targetWorker);
      if (transport?.invalidateCache) {
        tasks.push(transport.invalidateCache(sanitized).then((res) => res.evicted));
      }
      const fallbackEntry = this.fallbackChains.get(targetWorker);
      if (fallbackEntry) {
        tasks.push(fallbackEntry.registry.invalidate(sanitized));
      }
    } else {
      for (const transport of this.transports.values()) {
        if (transport.invalidateCache) {
          tasks.push(transport.invalidateCache(sanitized).then((res) => res.evicted));
        }
      }
      for (const fallbackEntry of this.fallbackChains.values()) {
        tasks.push(fallbackEntry.registry.invalidate(sanitized));
      }
    }

    const evicted =
      tasks.length === 0 ? 0 : (await Promise.all(tasks)).reduce((sum, count) => sum + count, 0);

    const event: WorkerHttpCacheInvalidationEvent = {
      filter: sanitized,
      ...(targetWorker !== undefined ? { worker: targetWorker } : {}),
      evicted,
    };
    this.cacheInvalidationsSubject.next(event);

    return { evicted };
  }

  /**
   * Evicts all cached responses across targeted (or all) active workers and
   * in-process fallback chains.
   */
  clearCache(options?: CacheInvalidationOptions): Promise<CacheInvalidationResult> {
    return this.invalidateCache({ all: true }, options);
  }

  private cleanup(): void {
    for (const transport of this.transports.values()) {
      transport.terminate();
    }
    this.transports.clear();
    for (const fallbackEntry of this.fallbackChains.values()) {
      fallbackEntry.registry.clear();
    }
    this.fallbackChains.clear();
    this.cacheInvalidationsSubject.complete();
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
      initMessage: { type: 'init-interceptors', specs },
      streamsPolyfill: this.streamsPolyfill,
    });

    this.transports.set(config.id, transport);
    return transport;
  }

  private resolveSpecsFor(workerId: string | null): readonly WorkerInterceptorSpec[] {
    const wildcard = this.interceptorSpecs['*'] ?? [];
    if (workerId === null) {
      return wildcard;
    }
    const specific = this.interceptorSpecs[workerId] ?? [];
    if (wildcard.length === 0) return specific;
    if (specific.length === 0) return wildcard;
    return [...wildcard, ...specific];
  }

  private getOrCreateFallbackChain(
    specKey: string,
    specs: readonly WorkerInterceptorSpec[],
  ): WorkerInterceptorFn {
    const existing = this.fallbackChains.get(specKey);
    if (existing) return existing.chain;

    const registry = createWorkerCacheRegistry();
    const fns = runWithCacheRegistry(registry, () =>
      specs.map((spec) => {
        try {
          return resolveSpec(spec);
        } catch (err) {
          if (spec.kind === 'custom') {
            throw new Error(
              `[WorkerHttpBackend] Cannot execute custom worker interceptor "${spec.name}" during main-thread/SSR fallback because it is not registered on the main thread. ` +
                `Call registerInterceptor("${spec.name}", factory) on the main thread or remove workerCustom("${spec.name}") from fallback-eligible routes.`,
              { cause: err },
            );
          }
          throw err;
        }
      }),
    );

    const chain = composeInterceptors(...fns);
    this.fallbackChains.set(specKey, { chain, registry });
    return chain;
  }

  private handleFallback(
    req: HttpRequest<unknown>,
    workerId: string | null,
    reason: string,
    specWorkerId: string | null = workerId,
  ): Observable<HttpEvent<unknown>> {
    if (this.fallback === 'error' || !this.fetchBackend) {
      return throwError(() => new Error(`[WorkerHttpBackend] ${reason}`));
    }

    const base = this.buildEventBase(req, workerId, 'fallback-fetch');
    this.emitRequest(base);

    const specs = this.resolveSpecsFor(specWorkerId);
    const signal = req.context.get(WORKER_HTTP_SIGNAL);

    if (specs.length === 0) {
      return this.handleDirectFallback(req, base, signal);
    }

    let chain: WorkerInterceptorFn;
    let serializable: SerializableRequest;
    try {
      chain = this.getOrCreateFallbackChain(specWorkerId ?? '*', specs);
      serializable = toSerializableRequest(req, this.contextSerializers);
    } catch (err) {
      this.emitError(base, err);
      if (req.context.get(WORKER_HTTP_REPORT_TO_BOUNDARY)) {
        this.errorReporter(err);
      }
      return throwError(() => err);
    }

    const fetchBackend = this.fetchBackend;

    return new Observable<HttpEvent<unknown>>((subscriber) => {
      let aborted = false;
      let activeSub: Subscription | null = null;

      const failWithError = (error: unknown): void => {
        if (subscriber.closed) return;
        this.emitError(base, error);
        if (req.context.get(WORKER_HTTP_REPORT_TO_BOUNDARY)) {
          this.errorReporter(error);
        }
        subscriber.error(error);
      };

      const onAbort = (): void => {
        if (aborted) return;
        aborted = true;
        activeSub?.unsubscribe();
        activeSub = null;
        failWithError(createAbortHttpError(req, signal));
      };

      if (signal) {
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
      }

      const finalNext = (modifiedReq: SerializableRequest): Promise<SerializableResponse> => {
        if (aborted || subscriber.closed) {
          return Promise.reject(createAbortError(signal));
        }

        const nextReq = applySerializableRequest(req, serializable, modifiedReq);

        return new Promise<SerializableResponse>((resolve, reject) => {
          let settled = false;
          const sub = fetchBackend.handle(nextReq).subscribe({
            next: (event) => {
              if (aborted || subscriber.closed) {
                return;
              }
              if (event instanceof HttpResponse) {
                settled = true;
                resolve({
                  status: event.status,
                  statusText: event.statusText,
                  headers: extractHttpHeaders(event.headers),
                  body: event.body,
                  url: event.url ?? nextReq.urlWithParams,
                  ok: event.ok,
                });
              } else {
                subscriber.next(event);
              }
            },
            error: (err: unknown) => {
              if (settled) return;
              settled = true;
              if (err instanceof HttpErrorResponse && err.status > 0) {
                resolve({
                  status: err.status,
                  statusText: err.statusText,
                  headers: extractHttpHeaders(err.headers),
                  body: err.error,
                  url: err.url ?? nextReq.urlWithParams,
                  ok: false,
                });
              } else {
                reject(err);
              }
            },
            complete: () => {
              if (!settled) {
                settled = true;
                reject(
                  new Error('[WorkerHttpBackend] Fallback fetch completed without a response'),
                );
              }
            },
          });
          activeSub = sub;
        });
      };

      chain(serializable, finalNext)
        .then((res) => {
          if (aborted || subscriber.closed) return;
          signal?.removeEventListener('abort', onAbort);
          const isOk = res.ok ?? (res.status >= 200 && res.status < 300);
          if (!isOk) {
            failWithError(toHttpErrorResponse(res, req));
            return;
          }
          const httpResponse = toHttpResponse(res, req);
          this.emitResponse(base, httpResponse.status);
          subscriber.next(httpResponse);
          subscriber.complete();
        })
        .catch((err: unknown) => {
          if (aborted || subscriber.closed) return;
          signal?.removeEventListener('abort', onAbort);
          failWithError(normalizeHttpError(err, req));
        });

      return () => {
        aborted = true;
        signal?.removeEventListener('abort', onAbort);
        activeSub?.unsubscribe();
        activeSub = null;
      };
    });
  }

  private handleDirectFallback(
    req: HttpRequest<unknown>,
    base: WorkerHttpTelemetryEventBase,
    signal: AbortSignal | null,
  ): Observable<HttpEvent<unknown>> {
    const fetchBackend = this.fetchBackend!;

    if (!signal) {
      return fetchBackend.handle(req).pipe(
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

    return new Observable<HttpEvent<unknown>>((subscriber) => {
      let sub: Subscription | null = null;

      const failWithError = (err: unknown): void => {
        if (subscriber.closed) return;
        this.emitError(base, err);
        if (req.context.get(WORKER_HTTP_REPORT_TO_BOUNDARY)) {
          this.errorReporter(err);
        }
        subscriber.error(err);
      };

      const onAbort = (): void => {
        sub?.unsubscribe();
        sub = null;
        failWithError(createAbortHttpError(req, signal));
      };

      if (signal.aborted) {
        onAbort();
        return;
      }

      signal.addEventListener('abort', onAbort, { once: true });

      sub = fetchBackend.handle(req).subscribe({
        next: (event) => {
          if (event instanceof HttpResponse) {
            this.emitResponse(base, event.status);
          }
          subscriber.next(event);
        },
        error: (err: unknown) => {
          signal.removeEventListener('abort', onAbort);
          failWithError(err);
        },
        complete: () => {
          signal.removeEventListener('abort', onAbort);
          subscriber.complete();
        },
      });

      return () => {
        signal.removeEventListener('abort', onAbort);
        sub?.unsubscribe();
        sub = null;
      };
    });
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
