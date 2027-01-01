import {
  HttpErrorResponse,
  type HttpEvent,
  type HttpHeaders,
  type HttpRequest,
  HttpResponse,
} from '@angular/common/http';
import {
  compileCacheInvalidationFilter,
  type CompiledCacheInvalidationFilter,
  type WorkerInterceptorSpec,
} from '@angular-helpers/worker-http/interceptors';

import type { CacheInvalidationFilter, SerializableResponse } from './worker-http-backend.types';
import type {
  WorkerHttpErrorEvent,
  WorkerHttpRequestEvent,
  WorkerHttpResponseEvent,
  WorkerHttpTelemetry,
  WorkerHttpTelemetryEventBase,
  WorkerHttpTransportKind,
} from './worker-http-telemetry';
import type { WorkerInterceptorSpecsMap } from './worker-http-tokens';

/** @internal */
export function now(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

/** @internal */
export function createAbortError(signal?: AbortSignal | null): unknown {
  if (signal?.reason !== undefined) {
    return signal.reason;
  }
  return Object.assign(new Error('The operation was aborted.'), {
    name: 'WorkerHttpAbortError',
  });
}

/** @internal */
export function createAbortHttpError(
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

/** @internal */
export function normalizeHttpError(err: unknown, req: HttpRequest<unknown>): HttpErrorResponse {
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

/** @internal */
export function extractHttpHeaders(headers: HttpHeaders): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const name of headers.keys()) {
    result[name.toLowerCase()] = headers.getAll(name) ?? [];
  }
  return result;
}

/** @internal */
export function isBinaryOrFormBody(body: unknown): boolean {
  return (
    (typeof Blob !== 'undefined' && body instanceof Blob) ||
    body instanceof ArrayBuffer ||
    ArrayBuffer.isView(body) ||
    (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) ||
    (typeof FormData !== 'undefined' && body instanceof FormData)
  );
}

/** @internal */
export interface SanitizedCacheInvalidationFilter {
  readonly sanitized: CacheInvalidationFilter;
  readonly compiled: CompiledCacheInvalidationFilter;
}

/** @internal */
export function sanitizeCacheInvalidationFilter(
  filter: CacheInvalidationFilter,
  errorPrefix = '[WorkerHttpBackend]',
): SanitizedCacheInvalidationFilter {
  if (!filter || typeof filter !== 'object') {
    throw new TypeError(`${errorPrefix} Cache invalidation filter must be a plain object.`);
  }

  for (const [key, value] of Object.entries(filter)) {
    if (typeof value === 'function' || typeof value === 'symbol') {
      throw new TypeError(
        `${errorPrefix} Cache invalidation filter field "${key}" must be structured-clone safe (received "${typeof value}").`,
      );
    }
    if (value instanceof RegExp) {
      throw new TypeError(
        `${errorPrefix} Cache invalidation filter field "${key}" cannot be a RegExp instance; pass a structured-clone-safe regex source string via "urlPattern" (and optional "urlPatternFlags").`,
      );
    }
  }

  if (filter.tags !== undefined && !Array.isArray(filter.tags)) {
    throw new TypeError(
      `${errorPrefix} Cache invalidation filter field "tags" must be an array of strings.`,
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
  const compiled = compileCacheInvalidationFilter(sanitized);
  return { sanitized, compiled };
}

/** @internal */
export function resolveInterceptorSpecs(
  interceptorSpecs: WorkerInterceptorSpecsMap,
  workerId: string | null,
): readonly WorkerInterceptorSpec[] {
  const wildcard = interceptorSpecs['*'] ?? [];
  if (workerId === null) {
    return wildcard;
  }
  const specific = interceptorSpecs[workerId] ?? [];
  if (wildcard.length === 0) {
    return specific;
  }
  if (specific.length === 0) {
    return wildcard;
  }
  return [...wildcard, ...specific];
}

/** @internal */
export interface SerializableResponseObserverOptions {
  readonly nextReq: HttpRequest<unknown>;
  readonly isCancelled: () => boolean;
  readonly onNonTerminalEvent: (event: HttpEvent<unknown>) => void;
  readonly emptyResponseErrorMessage: string;
  readonly resolve: (res: SerializableResponse) => void;
  readonly reject: (err: unknown) => void;
}

/** @internal */
export function createSerializableResponseObserver(options: SerializableResponseObserverOptions): {
  next: (event: HttpEvent<unknown>) => void;
  error: (err: unknown) => void;
  complete: () => void;
} {
  let settled = false;
  return {
    next: (event) => {
      if (options.isCancelled()) {
        return;
      }
      if (event instanceof HttpResponse) {
        settled = true;
        options.resolve({
          status: event.status,
          statusText: event.statusText,
          headers: extractHttpHeaders(event.headers),
          body: event.body,
          url: event.url ?? options.nextReq.urlWithParams,
          ok: event.ok,
        });
      } else {
        options.onNonTerminalEvent(event);
      }
    },
    error: (err: unknown) => {
      if (settled) {
        return;
      }
      settled = true;
      if (err instanceof HttpErrorResponse && err.status > 0) {
        options.resolve({
          status: err.status,
          statusText: err.statusText,
          headers: extractHttpHeaders(err.headers),
          body: err.error,
          url: err.url ?? options.nextReq.urlWithParams,
          ok: false,
        });
      } else {
        options.reject(err);
      }
    },
    complete: () => {
      if (!settled) {
        settled = true;
        options.reject(new Error(options.emptyResponseErrorMessage));
      }
    },
  };
}

/** @internal */
export interface WorkerHttpTelemetryEmitter {
  buildEventBase(
    req: HttpRequest<unknown>,
    workerId: string | null,
    transport: WorkerHttpTransportKind,
  ): WorkerHttpTelemetryEventBase;
  emitRequest(base: WorkerHttpTelemetryEventBase): void;
  emitResponse(base: WorkerHttpTelemetryEventBase, status: number): void;
  emitError(base: WorkerHttpTelemetryEventBase, error: unknown): void;
}

/** @internal */
export interface CreateTelemetryEmitterOptions {
  readonly subscribers: readonly WorkerHttpTelemetry[];
  readonly requestIdPrefix: string;
  readonly logPrefix: string;
}

const telemetryCounters = new Map<string, number>();

function nextTelemetryRequestId(prefix: string): string {
  const next = ((telemetryCounters.get(prefix) ?? 0) + 1) >>> 0;
  telemetryCounters.set(prefix, next);
  return `${prefix}-${next.toString(36)}`;
}

/** @internal */
export function createTelemetryEmitter(
  options: CreateTelemetryEmitterOptions,
): WorkerHttpTelemetryEmitter {
  const { subscribers, requestIdPrefix, logPrefix } = options;

  const dispatch = (invoke: (subscriber: WorkerHttpTelemetry) => void): void => {
    for (const subscriber of subscribers) {
      try {
        invoke(subscriber);
      } catch (telemetryError) {
        // A throwing telemetry subscriber must never affect the HTTP request.
        // oxlint-disable-next-line no-console -- defensive log when user-provided telemetry throws
        console.error(`${logPrefix} telemetry subscriber threw:`, telemetryError);
      }
    }
  };

  return {
    buildEventBase(req, workerId, transport) {
      return {
        requestId: nextTelemetryRequestId(requestIdPrefix),
        method: req.method,
        url: req.url,
        urlWithParams: req.urlWithParams,
        workerId,
        transport,
        timestamp: now(),
      };
    },
    emitRequest(base) {
      if (subscribers.length === 0) return;
      const event: WorkerHttpRequestEvent = { ...base, kind: 'request' };
      dispatch((sub) => sub.onRequest?.(event));
    },
    emitResponse(base, status) {
      if (subscribers.length === 0) return;
      const event: WorkerHttpResponseEvent = {
        ...base,
        kind: 'response',
        status,
        durationMs: now() - base.timestamp,
        timestamp: now(),
      };
      dispatch((sub) => sub.onResponse?.(event));
    },
    emitError(base, error) {
      if (subscribers.length === 0) return;
      const event: WorkerHttpErrorEvent = {
        ...base,
        kind: 'error',
        error,
        durationMs: now() - base.timestamp,
        timestamp: now(),
      };
      dispatch((sub) => sub.onError?.(event));
    },
  };
}
