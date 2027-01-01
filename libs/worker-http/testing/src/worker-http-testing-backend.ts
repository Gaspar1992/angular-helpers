import { DestroyRef, Injectable, InjectionToken, type OnDestroy, inject } from '@angular/core';
import {
  HttpBackend,
  HttpErrorResponse,
  HttpEventType,
  HttpHeaders,
  HttpParams,
  HttpRequest,
  HttpResponse,
  type HttpEvent,
} from '@angular/common/http';
import { injectErrorBoundaryReporter } from '@angular-helpers/core';
import { Observable, Subject } from 'rxjs';

import {
  WORKER_HTTP_CONTEXT_SERIALIZERS_TOKEN,
  WORKER_HTTP_INTERCEPTORS_TOKEN,
  WORKER_HTTP_REPORT_TO_BOUNDARY,
  WORKER_HTTP_ROUTES_TOKEN,
  WORKER_HTTP_SERIALIZER_TOKEN,
  WORKER_HTTP_SIGNAL,
  WORKER_HTTP_TELEMETRY_TOKEN,
  WORKER_HTTP_TIMEOUT,
  WORKER_TARGET,
  matchWorkerRoute,
  toHttpResponse,
  toSerializableRequest,
  type CacheInvalidationFilter,
  type CacheInvalidationOptions,
  type CacheInvalidationResult,
  type SerializableRequest,
  type SerializableResponse,
  type WorkerHttpBackendCapabilities,
  type WorkerHttpCacheInvalidationEvent,
  type WorkerHttpErrorEvent,
  type WorkerHttpRequestEvent,
  type WorkerHttpResponseEvent,
  type WorkerHttpTelemetry,
  type WorkerHttpTelemetryEventBase,
  type WorkerHttpTransportKind,
} from '@angular-helpers/worker-http/backend';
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

import { TestWorkerRequest } from './test-worker-request';
import type { WorkerHttpTestingController } from './worker-http-testing-controller';
import type {
  CacheInvalidationMatcher,
  RecordedCacheInvalidation,
  WorkerHttpTestingOptions,
  WorkerRequestMatcher,
} from './worker-http-testing.types';

/** @internal */
export const WORKER_HTTP_TESTING_OPTIONS = new InjectionToken<WorkerHttpTestingOptions>(
  'WorkerHttpTestingOptions',
  { factory: () => ({}) },
);

interface TestingInterceptorChainEntry {
  readonly chain: WorkerInterceptorFn;
  readonly registry: WorkerCacheRegistry;
}

let testingTelemetryCounter = 0;

function nextTestingTelemetryId(): string {
  testingTelemetryCounter = (testingTelemetryCounter + 1) >>> 0;
  return `whttp-test-${testingTelemetryCounter.toString(36)}`;
}

function now(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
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

function extractHttpHeaders(headers: HttpHeaders): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const name of headers.keys()) {
    result[name.toLowerCase()] = headers.getAll(name) ?? [];
  }
  return result;
}

function toHttpHeaders(headers: Record<string, string[]>): HttpHeaders {
  const headerInit: Record<string, string[]> = {};
  for (const [key, values] of Object.entries(headers)) {
    if (values.length > 0) {
      headerInit[key] = values;
    }
  }
  return new HttpHeaders(headerInit);
}

function applyModifiedSerializableRequest(
  originalReq: HttpRequest<unknown>,
  initial: SerializableRequest,
  modified: SerializableRequest,
): HttpRequest<unknown> {
  const headersChanged = modified.headers !== initial.headers;
  const paramsChanged = modified.params !== initial.params;
  const bodyChanged = modified.body !== initial.body;
  const urlChanged = modified.url !== initial.url;
  const withCredentialsChanged = modified.withCredentials !== initial.withCredentials;
  const reportProgressChanged = Boolean(modified.reportProgress) !== originalReq.reportProgress;
  const responseTypeChanged = modified.responseType !== initial.responseType;

  if (
    !headersChanged &&
    !paramsChanged &&
    !bodyChanged &&
    !urlChanged &&
    !withCredentialsChanged &&
    !reportProgressChanged &&
    !responseTypeChanged
  ) {
    return originalReq;
  }

  return originalReq.clone({
    ...(urlChanged ? { url: modified.url } : {}),
    ...(headersChanged ? { headers: toHttpHeaders(modified.headers) } : {}),
    ...(paramsChanged ? { params: new HttpParams({ fromObject: modified.params }) } : {}),
    ...(bodyChanged ? { body: modified.body } : {}),
    ...(withCredentialsChanged ? { withCredentials: modified.withCredentials } : {}),
    ...(reportProgressChanged ? { reportProgress: Boolean(modified.reportProgress) } : {}),
    ...(responseTypeChanged ? { responseType: modified.responseType } : {}),
  });
}

function isBinaryOrFormBody(body: unknown): boolean {
  return (
    (typeof Blob !== 'undefined' && body instanceof Blob) ||
    body instanceof ArrayBuffer ||
    ArrayBuffer.isView(body) ||
    (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) ||
    (typeof FormData !== 'undefined' && body instanceof FormData)
  );
}

function sanitizeCacheInvalidationFilter(filter: CacheInvalidationFilter): CacheInvalidationFilter {
  if (!filter || typeof filter !== 'object') {
    throw new TypeError(
      '[WorkerHttpTestingBackend] Cache invalidation filter must be a plain object.',
    );
  }

  for (const [key, value] of Object.entries(filter)) {
    if (typeof value === 'function' || typeof value === 'symbol') {
      throw new TypeError(
        `[WorkerHttpTestingBackend] Cache invalidation filter field "${key}" must be structured-clone safe (received "${typeof value}").`,
      );
    }
    if (value instanceof RegExp) {
      throw new TypeError(
        `[WorkerHttpTestingBackend] Cache invalidation filter field "${key}" cannot be a RegExp instance; pass a structured-clone-safe regex source string via "urlPattern" (and optional "urlPatternFlags").`,
      );
    }
  }

  if (filter.tags !== undefined && !Array.isArray(filter.tags)) {
    throw new TypeError(
      '[WorkerHttpTestingBackend] Cache invalidation filter field "tags" must be an array of strings.',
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

  compileCacheInvalidationFilter(sanitized);
  return sanitized;
}

function describeRequestMatcher(match: WorkerRequestMatcher, description?: string): string {
  if (description) {
    return description;
  }
  if (typeof match === 'string') {
    return `URL: ${match}`;
  }
  if (typeof match === 'function') {
    return `Match by function: ${match.name || '<anonymous>'}`;
  }
  const parts: string[] = [];
  if (match.method !== undefined) {
    parts.push(`method: ${match.method}`);
  }
  if (match.url !== undefined) {
    parts.push(`URL: ${match.url}`);
  }
  if (match.worker !== undefined) {
    parts.push(`worker: ${String(match.worker)}`);
  }
  return parts.length > 0 ? parts.join(', ') : '(any)';
}

function describeInvalidationMatcher(
  matcher?: CacheInvalidationMatcher,
  description?: string,
): string {
  if (description) {
    return description;
  }
  if (matcher === undefined) {
    return 'any cache invalidation';
  }
  if (typeof matcher === 'function') {
    return `predicate: ${matcher.name || '<anonymous>'}`;
  }
  return JSON.stringify(matcher);
}

function matchesInvalidationRecord(
  record: RecordedCacheInvalidation,
  matcher?: CacheInvalidationMatcher,
): boolean {
  if (matcher === undefined) {
    return true;
  }
  if (typeof matcher === 'function') {
    return matcher(record);
  }
  if (matcher.type !== undefined && record.type !== matcher.type) {
    return false;
  }
  if (matcher.worker !== undefined && record.worker !== matcher.worker) {
    return false;
  }
  if (matcher.all !== undefined && record.filter.all !== matcher.all) {
    return false;
  }
  if (matcher.url !== undefined && record.filter.url !== matcher.url) {
    return false;
  }
  if (matcher.urlPrefix !== undefined && record.filter.urlPrefix !== matcher.urlPrefix) {
    return false;
  }
  if (matcher.urlPattern !== undefined && record.filter.urlPattern !== matcher.urlPattern) {
    return false;
  }
  if (
    matcher.urlPatternFlags !== undefined &&
    record.filter.urlPatternFlags !== matcher.urlPatternFlags
  ) {
    return false;
  }
  if (matcher.tags !== undefined) {
    const recordTags = record.filter.tags ?? [];
    for (const tag of matcher.tags) {
      if (!recordTags.includes(tag)) {
        return false;
      }
    }
  }
  return true;
}

/**
 * In-memory `HttpBackend` replacement for unit-testing `@angular-helpers/worker-http`
 * in Angular `TestBed` without requiring a global `Worker` constructor.
 *
 * Implements both `WorkerHttpTestingController` and `WorkerHttpBackendCapabilities`,
 * so `WorkerHttpClient.invalidateCache()`, `workerHttpResource`, and `workerHttpMutation`
 * behave identically to production.
 */
@Injectable()
export class WorkerHttpTestingBackend
  extends HttpBackend
  implements WorkerHttpTestingController, WorkerHttpBackendCapabilities, OnDestroy
{
  private readonly routes = inject(WORKER_HTTP_ROUTES_TOKEN);
  private readonly contextSerializers = inject(WORKER_HTTP_CONTEXT_SERIALIZERS_TOKEN);
  private readonly telemetry = inject(WORKER_HTTP_TELEMETRY_TOKEN);
  private readonly interceptorSpecs = inject(WORKER_HTTP_INTERCEPTORS_TOKEN);
  private readonly serializer = inject(WORKER_HTTP_SERIALIZER_TOKEN);
  private readonly options = inject(WORKER_HTTP_TESTING_OPTIONS);
  private readonly destroyRef = inject(DestroyRef, { optional: true });
  private readonly errorReporter = injectErrorBoundaryReporter({ rethrow: false });

  private open: TestWorkerRequest[] = [];
  private readonly interceptorChains = new Map<string, TestingInterceptorChainEntry>();
  private readonly cacheInvalidationsSubject = new Subject<WorkerHttpCacheInvalidationEvent>();
  private readonly recordedInvalidations: RecordedCacheInvalidation[] = [];
  private readonly unconsumedInvalidations: RecordedCacheInvalidation[] = [];

  /**
   * Read-only main-thread stream of cache invalidation events emitted after
   * `invalidateCache()` or `clearCache()` completes.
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
   * Read-only list of all `invalidateCache()` and `clearCache()` calls recorded
   * by this testing backend.
   */
  get cacheInvalidations(): readonly RecordedCacheInvalidation[] {
    return [...this.recordedInvalidations];
  }

  /**
   * Resolves the effective worker ID for a request URL, preferring an explicit
   * `WORKER_TARGET` over configured `withWorkerRoutes()` rules.
   */
  resolveWorkerTarget(url: string, explicitWorker?: string | null): string | null {
    return explicitWorker ?? matchWorkerRoute(url, this.routes);
  }

  override handle(req: HttpRequest<unknown>): Observable<HttpEvent<unknown>> {
    return new Observable<HttpEvent<unknown>>((observer) => {
      const workerId = this.resolveWorkerTarget(req.url, req.context.get(WORKER_TARGET));
      const transport: WorkerHttpTransportKind = workerId !== null ? 'worker' : 'fallback-fetch';
      const base = this.buildEventBase(req, workerId, transport);
      const signal = req.context.get(WORKER_HTTP_SIGNAL);
      const timeout = req.context.get(WORKER_HTTP_TIMEOUT);

      let serializable: SerializableRequest;
      try {
        const rawSerializable = toSerializableRequest(req, this.contextSerializers);
        const body =
          this.serializer !== null &&
          rawSerializable.body !== null &&
          rawSerializable.body !== undefined &&
          !isBinaryOrFormBody(req.body)
            ? this.serializer.serialize(rawSerializable.body).data
            : rawSerializable.body;
        serializable =
          body !== rawSerializable.body ? { ...rawSerializable, body } : rawSerializable;
      } catch (err) {
        const httpError = normalizeHttpError(err, req);
        this.emitRequest(base);
        this.emitError(base, httpError);
        if (req.context.get(WORKER_HTTP_REPORT_TO_BOUNDARY)) {
          this.errorReporter(httpError);
        }
        observer.error(httpError);
        return undefined;
      }

      this.emitRequest(base);

      if (signal?.aborted) {
        const abortError = createAbortHttpError(req, signal);
        this.emitError(base, abortError);
        if (req.context.get(WORKER_HTTP_REPORT_TO_BOUNDARY)) {
          this.errorReporter(abortError);
        }
        observer.error(abortError);
        return undefined;
      }

      if (this.options.executeWorkerInterceptors) {
        const specs = this.resolveSpecsFor(workerId);
        if (specs.length > 0) {
          return this.handleWithInterceptors(
            req,
            serializable,
            workerId,
            specs,
            base,
            signal,
            timeout,
            observer,
          );
        }
      }

      let active = true;
      const cleanupSignal = (): void => {
        if (signal) {
          signal.removeEventListener('abort', onAbort);
        }
      };

      const testReq = new TestWorkerRequest(
        req,
        workerId,
        serializable,
        signal,
        timeout,
        observer,
        {
          onResponse: (response) => {
            this.emitResponse(base, response.status);
          },
          onError: (error) => {
            this.emitError(base, error);
            if (req.context.get(WORKER_HTTP_REPORT_TO_BOUNDARY)) {
              this.errorReporter(error);
            }
          },
          onSettled: () => {
            active = false;
            cleanupSignal();
          },
        },
      );

      const onAbort = (): void => {
        if (!active || observer.closed) {
          return;
        }
        active = false;
        testReq._markCancelled();
        const abortError = createAbortHttpError(req, signal);
        this.emitError(base, abortError);
        if (req.context.get(WORKER_HTTP_REPORT_TO_BOUNDARY)) {
          this.errorReporter(abortError);
        }
        observer.error(abortError);
      };

      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
      }

      this.open.push(testReq);
      observer.next({ type: HttpEventType.Sent });

      return () => {
        active = false;
        cleanupSignal();
        testReq._markCancelled();
      };
    });
  }

  /**
   * Records a cache invalidation call, evicts any in-process testing interceptor
   * caches, and emits the event on `cacheInvalidations$`.
   */
  invalidateCache(
    filter: CacheInvalidationFilter,
    options?: CacheInvalidationOptions,
  ): Promise<CacheInvalidationResult> {
    return this.runCacheInvalidation('invalidate', filter, options);
  }

  /**
   * Records a full cache clear call, evicts any in-process testing interceptor
   * caches, and emits the event on `cacheInvalidations$`.
   */
  clearCache(options?: CacheInvalidationOptions): Promise<CacheInvalidationResult> {
    return this.runCacheInvalidation('clear', { all: true }, options);
  }

  match(match: WorkerRequestMatcher): TestWorkerRequest[] {
    const predicate = this.createRequestPredicate(match);
    const matched: TestWorkerRequest[] = [];
    const remaining: TestWorkerRequest[] = [];

    for (const testReq of this.open) {
      if (predicate(testReq)) {
        matched.push(testReq);
      } else {
        remaining.push(testReq);
      }
    }

    this.open = remaining;
    return matched;
  }

  expectOne(match: WorkerRequestMatcher, description?: string): TestWorkerRequest {
    const matches = this.match(match);
    const desc = describeRequestMatcher(match, description);
    if (matches.length > 1) {
      throw new Error(
        `Expected one matching request for criteria "${desc}", found ${matches.length} requests.`,
      );
    }
    if (matches.length === 0) {
      const openSummary =
        this.open.length > 0
          ? ` Open requests: ${this.open.map((r) => `${r.request.method} ${r.request.urlWithParams}`).join(', ')}.`
          : '';
      throw new Error(
        `Expected one matching request for criteria "${desc}", found none.${openSummary}`,
      );
    }
    return matches[0];
  }

  expectNone(match: WorkerRequestMatcher, description?: string): void {
    const matches = this.match(match);
    if (matches.length > 0) {
      const desc = describeRequestMatcher(match, description);
      throw new Error(
        `Expected zero matching requests for criteria "${desc}", found ${matches.length}.`,
      );
    }
  }

  verify(opts: { ignoreCancelled?: boolean } = {}): void {
    let open = this.open;
    if (opts.ignoreCancelled) {
      open = open.filter((testReq) => !testReq.cancelled);
    }
    if (open.length > 0) {
      const requests = open
        .map((r) => `${r.request.method} ${r.request.urlWithParams} (worker=${String(r.workerId)})`)
        .join(', ');
      throw new Error(`Expected no open requests, found ${open.length}: ${requests}`);
    }
  }

  expectCacheInvalidation(
    matcher?: CacheInvalidationMatcher,
    description?: string,
  ): RecordedCacheInvalidation {
    const idx = this.unconsumedInvalidations.findIndex((record) =>
      matchesInvalidationRecord(record, matcher),
    );
    if (idx === -1) {
      const desc = describeInvalidationMatcher(matcher, description);
      const recordedSummary =
        this.recordedInvalidations.length > 0
          ? ` Recorded invalidations: ${this.recordedInvalidations
              .map((r) => `${r.type}(${JSON.stringify(r.filter)})`)
              .join(', ')}.`
          : ' No cache invalidations were recorded.';
      throw new Error(
        `Expected a cache invalidation matching "${desc}", found none.${recordedSummary}`,
      );
    }
    const [matched] = this.unconsumedInvalidations.splice(idx, 1);
    return matched;
  }

  clearRecordedCacheInvalidations(): void {
    this.recordedInvalidations.length = 0;
    this.unconsumedInvalidations.length = 0;
  }

  ngOnDestroy(): void {
    this.cleanup();
  }

  private async runCacheInvalidation(
    type: 'invalidate' | 'clear',
    filter: CacheInvalidationFilter,
    options?: CacheInvalidationOptions,
  ): Promise<CacheInvalidationResult> {
    const sanitized = sanitizeCacheInvalidationFilter(filter);
    const targetWorker = options?.worker;
    const tasks: Array<Promise<number>> = [];

    if (targetWorker !== undefined) {
      const entry = this.interceptorChains.get(targetWorker);
      if (entry) {
        tasks.push(entry.registry.invalidate(sanitized));
      }
    } else {
      for (const entry of this.interceptorChains.values()) {
        tasks.push(entry.registry.invalidate(sanitized));
      }
    }

    const evicted =
      tasks.length === 0 ? 0 : (await Promise.all(tasks)).reduce((sum, count) => sum + count, 0);

    const record: RecordedCacheInvalidation = {
      type,
      filter: sanitized,
      ...(options !== undefined ? { options } : {}),
      ...(targetWorker !== undefined ? { worker: targetWorker } : {}),
      evicted,
      timestamp: now(),
    };
    this.recordedInvalidations.push(record);
    this.unconsumedInvalidations.push(record);

    const event: WorkerHttpCacheInvalidationEvent = {
      filter: sanitized,
      ...(targetWorker !== undefined ? { worker: targetWorker } : {}),
      evicted,
    };
    this.cacheInvalidationsSubject.next(event);

    return { evicted };
  }

  private handleWithInterceptors(
    req: HttpRequest<unknown>,
    serializable: SerializableRequest,
    workerId: string | null,
    specs: readonly WorkerInterceptorSpec[],
    base: WorkerHttpTelemetryEventBase,
    signal: AbortSignal | null,
    timeout: number | null,
    observer: {
      next: (value: HttpEvent<unknown>) => void;
      error: (err: unknown) => void;
      complete: () => void;
      closed: boolean;
    },
  ): () => void {
    let chain: WorkerInterceptorFn;
    try {
      chain = this.getOrCreateInterceptorChain(workerId ?? '*', specs);
    } catch (err) {
      const httpError = normalizeHttpError(err, req);
      this.emitError(base, httpError);
      if (req.context.get(WORKER_HTTP_REPORT_TO_BOUNDARY)) {
        this.errorReporter(httpError);
      }
      observer.error(httpError);
      return () => undefined;
    }

    let aborted = false;
    let activeTestReq: TestWorkerRequest | null = null;

    const failWithError = (error: unknown): void => {
      if (observer.closed) {
        return;
      }
      const httpError = normalizeHttpError(error, req);
      this.emitError(base, httpError);
      if (req.context.get(WORKER_HTTP_REPORT_TO_BOUNDARY)) {
        this.errorReporter(httpError);
      }
      observer.error(httpError);
    };

    const onAbort = (): void => {
      if (aborted) {
        return;
      }
      aborted = true;
      activeTestReq?._markCancelled();
      activeTestReq = null;
      failWithError(createAbortHttpError(req, signal));
    };

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    observer.next({ type: HttpEventType.Sent });

    const finalNext = (modifiedReq: SerializableRequest): Promise<SerializableResponse> => {
      if (aborted || observer.closed) {
        return Promise.reject(createAbortError(signal));
      }

      const nextReq = applyModifiedSerializableRequest(req, serializable, modifiedReq);

      return new Promise<SerializableResponse>((resolve, reject) => {
        let settled = false;
        const innerTestReq = new TestWorkerRequest(
          nextReq,
          workerId,
          modifiedReq,
          signal,
          timeout,
          {
            next: (event) => {
              if (aborted || observer.closed) {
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
                observer.next(event);
              }
            },
            error: (err: unknown) => {
              if (settled) {
                return;
              }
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
                  new Error(
                    '[WorkerHttpTestingBackend] Request completed without emitting a response.',
                  ),
                );
              }
            },
          },
          {
            onResponse: () => undefined,
            onError: () => undefined,
            onSettled: () => {
              if (activeTestReq === innerTestReq) {
                activeTestReq = null;
              }
            },
          },
        );

        activeTestReq = innerTestReq;
        this.open.push(innerTestReq);
      });
    };

    chain(serializable, finalNext)
      .then((res) => {
        if (aborted || observer.closed) {
          return;
        }
        signal?.removeEventListener('abort', onAbort);
        const isOk = res.ok ?? (res.status >= 200 && res.status < 300);
        if (!isOk) {
          failWithError(
            new HttpErrorResponse({
              error: res.body,
              headers: toHttpHeaders(res.headers),
              status: res.status,
              statusText: res.statusText,
              url: res.url || req.urlWithParams,
            }),
          );
          return;
        }
        const httpResponse = toHttpResponse(res, req);
        this.emitResponse(base, httpResponse.status);
        observer.next(httpResponse);
        observer.complete();
      })
      .catch((err: unknown) => {
        if (aborted || observer.closed) {
          return;
        }
        signal?.removeEventListener('abort', onAbort);
        failWithError(err);
      });

    return () => {
      aborted = true;
      signal?.removeEventListener('abort', onAbort);
      activeTestReq?._markCancelled();
      activeTestReq = null;
    };
  }

  private resolveSpecsFor(workerId: string | null): readonly WorkerInterceptorSpec[] {
    const wildcard = this.interceptorSpecs['*'] ?? [];
    if (workerId === null) {
      return wildcard;
    }
    const specific = this.interceptorSpecs[workerId] ?? [];
    if (wildcard.length === 0) {
      return specific;
    }
    if (specific.length === 0) {
      return wildcard;
    }
    return [...wildcard, ...specific];
  }

  private getOrCreateInterceptorChain(
    specKey: string,
    specs: readonly WorkerInterceptorSpec[],
  ): WorkerInterceptorFn {
    const existing = this.interceptorChains.get(specKey);
    if (existing) {
      return existing.chain;
    }

    const registry = createWorkerCacheRegistry();
    const fns = runWithCacheRegistry(registry, () => specs.map((spec) => resolveSpec(spec)));
    const chain = composeInterceptors(...fns);
    this.interceptorChains.set(specKey, { chain, registry });
    return chain;
  }

  private createRequestPredicate(
    match: WorkerRequestMatcher,
  ): (testReq: TestWorkerRequest) => boolean {
    if (typeof match === 'string') {
      return (testReq) => testReq.request.urlWithParams === match;
    }
    if (typeof match === 'function') {
      return (testReq) => match(testReq.request, testReq);
    }
    return (testReq) => {
      if (
        match.method !== undefined &&
        testReq.request.method.toUpperCase() !== match.method.toUpperCase()
      ) {
        return false;
      }
      if (match.url !== undefined && testReq.request.urlWithParams !== match.url) {
        return false;
      }
      if (match.worker !== undefined && testReq.workerId !== match.worker) {
        return false;
      }
      return true;
    };
  }

  private buildEventBase(
    req: HttpRequest<unknown>,
    workerId: string | null,
    transport: WorkerHttpTransportKind,
  ): WorkerHttpTelemetryEventBase {
    return {
      requestId: nextTestingTelemetryId(),
      method: req.method,
      url: req.url,
      urlWithParams: req.urlWithParams,
      workerId,
      transport,
      timestamp: now(),
    };
  }

  private emitRequest(base: WorkerHttpTelemetryEventBase): void {
    if (this.telemetry.length === 0) {
      return;
    }
    const event: WorkerHttpRequestEvent = { ...base, kind: 'request' };
    this.dispatchTelemetry((sub) => sub.onRequest?.(event));
  }

  private emitResponse(base: WorkerHttpTelemetryEventBase, status: number): void {
    if (this.telemetry.length === 0) {
      return;
    }
    const event: WorkerHttpResponseEvent = {
      ...base,
      kind: 'response',
      status,
      durationMs: now() - base.timestamp,
      timestamp: now(),
    };
    this.dispatchTelemetry((sub) => sub.onResponse?.(event));
  }

  private emitError(base: WorkerHttpTelemetryEventBase, error: unknown): void {
    if (this.telemetry.length === 0) {
      return;
    }
    const event: WorkerHttpErrorEvent = {
      ...base,
      kind: 'error',
      error,
      durationMs: now() - base.timestamp,
      timestamp: now(),
    };
    this.dispatchTelemetry((sub) => sub.onError?.(event));
  }

  private dispatchTelemetry(invoke: (subscriber: WorkerHttpTelemetry) => void): void {
    for (const subscriber of this.telemetry) {
      try {
        invoke(subscriber);
      } catch (telemetryError) {
        // oxlint-disable-next-line no-console -- defensive log when user-provided telemetry throws
        console.error('[WorkerHttpTestingBackend] telemetry subscriber threw:', telemetryError);
      }
    }
  }

  private cleanup(): void {
    for (const entry of this.interceptorChains.values()) {
      entry.registry.clear();
    }
    this.interceptorChains.clear();
    this.cacheInvalidationsSubject.complete();
  }
}
