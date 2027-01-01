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

import {
  createWorkerTransport,
  WorkerHttpTimeoutError,
} from '@angular-helpers/worker-http/transport';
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
  type CompiledCacheInvalidationFilter,
  type WorkerCacheRegistry,
  type WorkerInterceptorFn,
  type WorkerInterceptorSpec,
} from '@angular-helpers/worker-http/interceptors';
import type { WorkerSerializer } from '@angular-helpers/worker-http/serializer';
import type { WorkerHttpBackendCapabilities } from './worker-http-backend-capabilities';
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

function utf8ByteLength(value: string, limit = Infinity): number {
  if (limit <= 0) {
    return 0;
  }
  const len = value.length;
  // Every UTF-16 code unit produces at least 1 UTF-8 byte (surrogate pairs: 2 units -> 4 bytes).
  if (len >= limit) {
    return limit;
  }

  let bytes = 0;
  for (let i = 0; i < len; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 < len) {
        const next = value.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          bytes += 4;
          i++;
        } else {
          // Unpaired high surrogate encodes as U+FFFD (3 UTF-8 bytes)
          bytes += 3;
        }
      } else {
        bytes += 3;
      }
    } else {
      // BMP 0x800..0xd7ff, 0xe000..0xffff, and unpaired low surrogates (U+FFFD)
      bytes += 3;
    }

    if (bytes >= limit) {
      return bytes;
    }
  }
  return bytes;
}

function jsonStringUtf8ByteLength(value: string, limit = Infinity): number {
  if (limit <= 0) {
    return 0;
  }
  const len = value.length;
  // Opening and closing quotes add 2 bytes; every UTF-16 code unit adds at least 1 byte.
  if (len + 2 >= limit) {
    return limit;
  }

  let bytes = 2;
  for (let i = 0; i < len; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x80) {
      if (
        code === 0x22 ||
        code === 0x5c ||
        code === 0x08 ||
        code === 0x09 ||
        code === 0x0a ||
        code === 0x0c ||
        code === 0x0d
      ) {
        bytes += 2;
      } else if (code < 0x20) {
        bytes += 6;
      } else {
        bytes += 1;
      }
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 < len) {
        const next = value.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          bytes += 4;
          i++;
        } else {
          // ES2019 well-formed JSON.stringify escapes lone surrogates as \udXXX (6 bytes)
          bytes += 6;
        }
      } else {
        bytes += 6;
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      bytes += 6;
    } else {
      bytes += 3;
    }

    if (bytes >= limit) {
      return bytes;
    }
  }
  return bytes;
}

function formUrlEncodedByteLength(value: string, limit = Infinity): number {
  if (limit <= 0) {
    return 0;
  }
  const len = value.length;
  // Every UTF-16 code unit produces at least 1 byte in application/x-www-form-urlencoded.
  if (len >= limit) {
    return limit;
  }

  let bytes = 0;
  for (let i = 0; i < len; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x80) {
      if (
        (code >= 0x30 && code <= 0x39) ||
        (code >= 0x41 && code <= 0x5a) ||
        (code >= 0x61 && code <= 0x7a) ||
        code === 0x20 ||
        code === 0x2a ||
        code === 0x2d ||
        code === 0x2e ||
        code === 0x5f
      ) {
        bytes += 1;
      } else {
        bytes += 3;
      }
    } else if (code < 0x800) {
      bytes += 6;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 < len) {
        const next = value.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          bytes += 12;
          i++;
        } else {
          bytes += 9;
        }
      } else {
        bytes += 9;
      }
    } else {
      bytes += 9;
    }

    if (bytes >= limit) {
      return bytes;
    }
  }
  return bytes;
}

type JsonTraversalFrame =
  | {
      readonly kind: 'array';
      readonly value: readonly unknown[];
      index: number;
    }
  | {
      readonly kind: 'object';
      readonly value: Record<string, unknown>;
      readonly keys: readonly string[];
      index: number;
      hasProp: boolean;
    };

function resolveJsonValue(value: unknown, key: string): unknown {
  if (value !== null && (typeof value === 'object' || typeof value === 'bigint')) {
    const toJSON = (value as { toJSON?: unknown }).toJSON;
    if (typeof toJSON === 'function') {
      value = toJSON.call(value, key);
    }
  }
  if (value instanceof Number) {
    return Number(value);
  }
  if (value instanceof String) {
    return String(value);
  }
  if (value instanceof Boolean) {
    return value.valueOf();
  }
  return value;
}

function measureJsonPrimitive(value: unknown, limit: number): number | null {
  if (value === null) {
    return 4;
  }
  const type = typeof value;
  if (type === 'string') {
    return jsonStringUtf8ByteLength(value as string, limit);
  }
  if (type === 'number') {
    return Number.isFinite(value as number) ? String(value).length : 4;
  }
  if (type === 'boolean') {
    return value ? 4 : 5;
  }
  if (type === 'bigint') {
    throw new TypeError('Do not know how to serialize a BigInt');
  }
  return null;
}

function isJsonBelowThreshold(root: unknown, minPayloadSize: number): boolean {
  let total = 0;
  const resolvedRoot = resolveJsonValue(root, '');
  if (
    resolvedRoot === undefined ||
    typeof resolvedRoot === 'function' ||
    typeof resolvedRoot === 'symbol'
  ) {
    return true;
  }

  const rootPrimitiveBytes = measureJsonPrimitive(resolvedRoot, minPayloadSize);
  if (rootPrimitiveBytes !== null) {
    return rootPrimitiveBytes < minPayloadSize;
  }

  const ancestors = new Set<object>();
  const stack: JsonTraversalFrame[] = [];

  const pushContainer = (container: object): boolean => {
    if (ancestors.has(container)) {
      return false;
    }
    ancestors.add(container);
    total += 1; // '[' or '{'
    if (total >= minPayloadSize) {
      return false;
    }
    if (Array.isArray(container)) {
      stack.push({ kind: 'array', value: container, index: 0 });
    } else {
      stack.push({
        kind: 'object',
        value: container as Record<string, unknown>,
        keys: Object.keys(container),
        index: 0,
        hasProp: false,
      });
    }
    return true;
  };

  if (!pushContainer(resolvedRoot as object)) {
    return false;
  }

  while (stack.length > 0) {
    const frame = stack[stack.length - 1];
    if (frame.kind === 'array') {
      if (frame.index >= frame.value.length) {
        stack.pop();
        ancestors.delete(frame.value);
        total += 1; // ']'
        if (total >= minPayloadSize) {
          return false;
        }
        continue;
      }

      const idx = frame.index++;
      if (idx > 0) {
        total += 1; // ','
        if (total >= minPayloadSize) {
          return false;
        }
      }

      const elem = resolveJsonValue(frame.value[idx], String(idx));
      if (elem === undefined || typeof elem === 'function' || typeof elem === 'symbol') {
        total += 4; // 'null'
        if (total >= minPayloadSize) {
          return false;
        }
        continue;
      }

      const primitiveBytes = measureJsonPrimitive(elem, minPayloadSize - total);
      if (primitiveBytes !== null) {
        total += primitiveBytes;
        if (total >= minPayloadSize) {
          return false;
        }
        continue;
      }

      if (!pushContainer(elem as object)) {
        return false;
      }
    } else {
      if (frame.index >= frame.keys.length) {
        stack.pop();
        ancestors.delete(frame.value);
        total += 1; // '}'
        if (total >= minPayloadSize) {
          return false;
        }
        continue;
      }

      const key = frame.keys[frame.index++];
      const prop = resolveJsonValue(frame.value[key], key);
      if (prop === undefined || typeof prop === 'function' || typeof prop === 'symbol') {
        continue;
      }

      if (frame.hasProp) {
        total += 1; // ','
        if (total >= minPayloadSize) {
          return false;
        }
      } else {
        frame.hasProp = true;
      }

      total += jsonStringUtf8ByteLength(key, minPayloadSize - total);
      if (total >= minPayloadSize) {
        return false;
      }

      total += 1; // ':'
      if (total >= minPayloadSize) {
        return false;
      }

      const primitiveBytes = measureJsonPrimitive(prop, minPayloadSize - total);
      if (primitiveBytes !== null) {
        total += primitiveBytes;
        if (total >= minPayloadSize) {
          return false;
        }
        continue;
      }

      if (!pushContainer(prop as object)) {
        return false;
      }
    }
  }

  return total < minPayloadSize;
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
      return json === undefined ? 0 : utf8ByteLength(json);
    }
  } catch {
    // If anything fails (e.g., circular references in JSON.stringify),
    // return Infinity to guarantee it's routed to the worker.
    return Infinity;
  }

  return 0;
}

/**
 * Bounded threshold predicate that determines whether a request body's serialized
 * UTF-8 byte length is strictly below `minPayloadSize` without performing full
 * `JSON.stringify` or `TextEncoder.encode` allocations on the main thread.
 *
 * Returns `false` as soon as the accumulated byte count reaches `minPayloadSize`
 * or if any traversal error/cycle occurs, ensuring the request routes to the worker.
 */
export function isRequestBodyBelowThreshold(
  body: unknown,
  minPayloadSize: number,
  serializer?: WorkerSerializer | null,
): boolean {
  if (!(minPayloadSize > 0)) {
    return false;
  }
  if (body === null || body === undefined) {
    return true;
  }

  try {
    if (typeof body === 'string') {
      return utf8ByteLength(body, minPayloadSize) < minPayloadSize;
    }
    if (body instanceof Blob) {
      return body.size < minPayloadSize;
    }
    if (body instanceof ArrayBuffer) {
      return body.byteLength < minPayloadSize;
    }
    if (ArrayBuffer.isView(body)) {
      return body.byteLength < minPayloadSize;
    }
    if (body instanceof URLSearchParams) {
      let total = 0;
      let hasEntry = false;
      for (const [key, value] of body.entries()) {
        if (hasEntry) {
          total += 1; // '&'
          if (total >= minPayloadSize) {
            return false;
          }
        } else {
          hasEntry = true;
        }
        total += formUrlEncodedByteLength(key, minPayloadSize - total);
        if (total >= minPayloadSize) {
          return false;
        }
        total += 1; // '='
        if (total >= minPayloadSize) {
          return false;
        }
        total += formUrlEncodedByteLength(value, minPayloadSize - total);
        if (total >= minPayloadSize) {
          return false;
        }
      }
      return true;
    }
    if (body instanceof FormData) {
      let total = 0;
      for (const [key, value] of body.entries()) {
        total += utf8ByteLength(key, minPayloadSize - total);
        if (total >= minPayloadSize) {
          return false;
        }
        if (value instanceof Blob) {
          total += value.size;
        } else if (typeof value === 'string') {
          total += utf8ByteLength(value, minPayloadSize - total);
        }
        if (total >= minPayloadSize) {
          return false;
        }
      }
      return true;
    }
    if (typeof body === 'object') {
      if (serializer) {
        const serialized = serializer.serialize(body).data;
        if (typeof serialized === 'string') {
          return utf8ByteLength(serialized, minPayloadSize) < minPayloadSize;
        }
        return isRequestBodyBelowThreshold(serialized, minPayloadSize, null);
      }
      return isJsonBelowThreshold(body, minPayloadSize);
    }
    if (typeof body === 'bigint') {
      return isJsonBelowThreshold(body, minPayloadSize);
    }
  } catch {
    // Any traversal error (circular reference, BigInt, throwing getter, etc.)
    // returns false so the request routes to the worker.
    return false;
  }

  return true;
}

interface FallbackChainEntry {
  readonly chain: WorkerInterceptorFn;
  readonly registry: WorkerCacheRegistry;
}

const compiledInvalidationFilters = new WeakMap<
  WorkerHttpCacheInvalidationEvent,
  CompiledCacheInvalidationFilter
>();

/** @internal */
export function getCompiledCacheInvalidationFilter(
  event: WorkerHttpCacheInvalidationEvent,
): CompiledCacheInvalidationFilter | undefined {
  return compiledInvalidationFilters.get(event);
}

function sanitizeCacheInvalidationFilter(filter: CacheInvalidationFilter): {
  readonly sanitized: CacheInvalidationFilter;
  readonly compiled: CompiledCacheInvalidationFilter;
} {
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
  const compiled = compileCacheInvalidationFilter(sanitized);
  return { sanitized, compiled };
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
export class WorkerHttpBackend
  extends HttpBackend
  implements OnDestroy, WorkerHttpBackendCapabilities
{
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
          if (
            this.serializer !== null &&
            req.body !== null &&
            req.body !== undefined &&
            typeof req.body === 'object' &&
            !isBinaryOrFormBody(req.body)
          ) {
            preSerializedBody = this.serializer.serialize(req.body).data;
            hasPreSerializedBody = true;
            bypassWorker = isRequestBodyBelowThreshold(
              preSerializedBody,
              this.minPayloadSize,
              null,
            );
          } else {
            bypassWorker = isRequestBodyBelowThreshold(
              req.body,
              this.minPayloadSize,
              this.serializer,
            );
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
    const { sanitized, compiled } = sanitizeCacheInvalidationFilter(filter);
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
    compiledInvalidationFilters.set(event, compiled);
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
      requestTimeout: config.requestTimeout,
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

  private resolveFallbackTimeout(
    req: HttpRequest<unknown>,
    matchedWorkerId: string | null,
  ): number | null {
    const requestTimeout = req.context.get(WORKER_HTTP_TIMEOUT);
    const rawTimeout =
      requestTimeout !== null
        ? requestTimeout
        : matchedWorkerId !== null
          ? this.configs.find((c) => c.id === matchedWorkerId)?.requestTimeout
          : undefined;
    return rawTimeout !== undefined && rawTimeout > 0 && Number.isFinite(rawTimeout)
      ? rawTimeout
      : null;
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
    const timeoutMs = this.resolveFallbackTimeout(req, specWorkerId);

    if (specs.length === 0) {
      return this.handleDirectFallback(req, base, signal, timeoutMs);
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
      let settled = false;
      let activeSub: Subscription | null = null;
      let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

      const cleanup = (): void => {
        if (timeoutHandle !== undefined) {
          clearTimeout(timeoutHandle);
          timeoutHandle = undefined;
        }
        signal?.removeEventListener('abort', onAbort);
      };

      const failWithError = (error: unknown): void => {
        if (settled || subscriber.closed) return;
        settled = true;
        cleanup();
        const active = activeSub;
        activeSub = null;
        active?.unsubscribe();
        this.emitError(base, error);
        if (req.context.get(WORKER_HTTP_REPORT_TO_BOUNDARY)) {
          this.errorReporter(error);
        }
        subscriber.error(error);
      };

      const onAbort = (): void => {
        failWithError(createAbortHttpError(req, signal));
      };

      const onTimeout = (): void => {
        if (timeoutMs === null) return;
        failWithError(normalizeHttpError(new WorkerHttpTimeoutError(timeoutMs), req));
      };

      if (signal) {
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
      }

      if (timeoutMs !== null) {
        timeoutHandle = setTimeout(onTimeout, timeoutMs);
      }

      const finalNext = (modifiedReq: SerializableRequest): Promise<SerializableResponse> => {
        if (settled || subscriber.closed) {
          return Promise.reject(createAbortError(signal));
        }

        const nextReq = applySerializableRequest(req, serializable, modifiedReq);

        return new Promise<SerializableResponse>((resolve, reject) => {
          let requestSettled = false;
          const sub = fetchBackend.handle(nextReq).subscribe({
            next: (event) => {
              if (settled || subscriber.closed) {
                return;
              }
              if (event instanceof HttpResponse) {
                requestSettled = true;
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
              if (requestSettled) return;
              requestSettled = true;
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
              if (!requestSettled) {
                requestSettled = true;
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
          if (settled || subscriber.closed) return;
          const isOk = res.ok ?? (res.status >= 200 && res.status < 300);
          if (!isOk) {
            failWithError(toHttpErrorResponse(res, req));
            return;
          }
          settled = true;
          cleanup();
          const httpResponse = toHttpResponse(res, req);
          this.emitResponse(base, httpResponse.status);
          subscriber.next(httpResponse);
          subscriber.complete();
        })
        .catch((err: unknown) => {
          if (settled || subscriber.closed) return;
          failWithError(normalizeHttpError(err, req));
        });

      return () => {
        settled = true;
        cleanup();
        const active = activeSub;
        activeSub = null;
        active?.unsubscribe();
      };
    });
  }

  private handleDirectFallback(
    req: HttpRequest<unknown>,
    base: WorkerHttpTelemetryEventBase,
    signal: AbortSignal | null,
    timeoutMs: number | null,
  ): Observable<HttpEvent<unknown>> {
    const fetchBackend = this.fetchBackend!;

    if (!signal && timeoutMs === null) {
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
      let settled = false;
      let sub: Subscription | null = null;
      let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

      const cleanup = (): void => {
        if (timeoutHandle !== undefined) {
          clearTimeout(timeoutHandle);
          timeoutHandle = undefined;
        }
        signal?.removeEventListener('abort', onAbort);
      };

      const failWithError = (err: unknown): void => {
        if (settled || subscriber.closed) return;
        settled = true;
        cleanup();
        const active = sub;
        sub = null;
        active?.unsubscribe();
        this.emitError(base, err);
        if (req.context.get(WORKER_HTTP_REPORT_TO_BOUNDARY)) {
          this.errorReporter(err);
        }
        subscriber.error(err);
      };

      const onAbort = (): void => {
        failWithError(createAbortHttpError(req, signal));
      };

      const onTimeout = (): void => {
        if (timeoutMs === null) return;
        failWithError(normalizeHttpError(new WorkerHttpTimeoutError(timeoutMs), req));
      };

      if (signal) {
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
      }

      sub = fetchBackend.handle(req).subscribe({
        next: (event) => {
          if (settled) return;
          if (event instanceof HttpResponse) {
            this.emitResponse(base, event.status);
          }
          subscriber.next(event);
        },
        error: (err: unknown) => {
          failWithError(err);
        },
        complete: () => {
          if (settled) return;
          settled = true;
          cleanup();
          subscriber.complete();
        },
      });

      if (!settled && timeoutMs !== null) {
        timeoutHandle = setTimeout(onTimeout, timeoutMs);
      }

      return () => {
        settled = true;
        cleanup();
        const active = sub;
        sub = null;
        active?.unsubscribe();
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
