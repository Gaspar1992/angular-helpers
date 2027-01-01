import { InjectionToken } from '@angular/core';
import { HttpContextToken } from '@angular/common/http';

import type {
  WorkerConfig,
  WorkerContextSerializer,
  WorkerFallbackStrategy,
  WorkerHttpResourceDefaults,
  WorkerRoute,
} from './worker-http-backend.types';
import type { WorkerSerializer } from '@angular-helpers/worker-http/serializer';
import type { WorkerInterceptorSpec } from '@angular-helpers/worker-http/interceptors';
import type { WorkerHttpTelemetry } from './worker-http-telemetry';

/**
 * Per-worker interceptor specs map. Key is the worker id from
 * `WorkerConfig.id`, plus the special `'*'` wildcard that applies to every
 * worker. Specs from `'*'` are prepended to the worker-specific specs at
 * resolve time.
 */
export type WorkerInterceptorSpecsMap = Readonly<Record<string, readonly WorkerInterceptorSpec[]>>;

/**
 * Per-request HttpContextToken that carries the target worker ID.
 *
 * `null` → use URL-pattern auto-routing (or main-thread fallback if no route matches).
 *
 * @example
 * ```typescript
 * // With WorkerHttpClient (recommended)
 * this.http.get('/api/data', { worker: 'secure' });
 *
 * // With standard HttpClient (power user)
 * this.http.get('/api/data', {
 *   context: new HttpContext().set(WORKER_TARGET, 'secure'),
 * });
 * ```
 */
export const WORKER_TARGET = new HttpContextToken<string | null>(() => null);

/**
 * Per-request HttpContextToken carrying an external `AbortSignal`.
 *
 * When the signal fires, the backend posts a `cancel` message to the worker
 * and the request errors with `WorkerHttpAbortError` (wrapped by Angular into
 * `HttpErrorResponse`).
 *
 * @example
 * ```typescript
 * const ac = new AbortController();
 * this.http.get('/api/users', { signal: ac.signal });
 * // later
 * ac.abort();
 * ```
 */
export const WORKER_HTTP_SIGNAL = new HttpContextToken<AbortSignal | null>(() => null);

/**
 * Per-request HttpContextToken carrying a timeout in milliseconds.
 *
 * When set, overrides the transport-level `requestTimeout` for this single
 * call. `0` or non-finite disables the timeout for this request only.
 *
 * On expiry the request errors with `WorkerHttpTimeoutError`.
 */
export const WORKER_HTTP_TIMEOUT = new HttpContextToken<number | null>(() => null);

/**
 * Per-request HttpContextToken carrying structured-clone-safe metadata entries
 * to forward into `SerializableRequest.context` across the worker boundary
 * (and into in-process fallback interceptors).
 *
 * @example
 * ```typescript
 * this.http.get('/api/data', {
 *   context: new HttpContext().set(WORKER_HTTP_CONTEXT, { cacheBypass: true }),
 * });
 * ```
 */
export const WORKER_HTTP_CONTEXT = new HttpContextToken<Record<string, unknown>>(() => ({}));

/**
 * Registered `HttpContextToken` → `SerializableRequest.context` mappers
 * provided via `withWorkerContextSerializers()`.
 */
export const WORKER_HTTP_CONTEXT_SERIALIZERS_TOKEN = new InjectionToken<
  readonly WorkerContextSerializer[]
>('WorkerHttpContextSerializers', {
  factory: () => [],
});

/**
 * Registered worker definitions provided via `withWorkerConfigs()`.
 */
export const WORKER_HTTP_CONFIGS_TOKEN = new InjectionToken<WorkerConfig[]>('WorkerHttpConfigs', {
  factory: () => [],
});

/**
 * URL-pattern routing rules provided via `withWorkerRoutes()`.
 */
export const WORKER_HTTP_ROUTES_TOKEN = new InjectionToken<WorkerRoute[]>('WorkerHttpRoutes', {
  factory: () => [],
});

/**
 * Fallback strategy provided via `withWorkerFallback()`.
 * Defaults to `'main-thread'` (safe for SSR / unsupported environments).
 */
export const WORKER_HTTP_FALLBACK_TOKEN = new InjectionToken<WorkerFallbackStrategy>(
  'WorkerHttpFallback',
  { factory: () => 'main-thread' as WorkerFallbackStrategy },
);

/**
 * Optional serializer for crossing the worker boundary.
 * Provided via `withWorkerSerialization()`. Defaults to `null` (structured clone).
 *
 * When set, `WorkerHttpBackend` serializes the request body before `postMessage`
 * using this serializer. The worker-side `createWorkerPipeline()` receives the
 * serialized form — add a worker interceptor to deserialize it if needed.
 */
export const WORKER_HTTP_SERIALIZER_TOKEN = new InjectionToken<WorkerSerializer | null>(
  'WorkerHttpSerializer',
  { factory: () => null },
);

/**
 * Per-worker interceptor specs provided via `withWorkerInterceptors()`.
 * Defaults to an empty map (no interceptors).
 */
export const WORKER_HTTP_INTERCEPTORS_TOKEN = new InjectionToken<WorkerInterceptorSpecsMap>(
  'WorkerHttpInterceptors',
  { factory: () => ({}) },
);

/**
 * Telemetry subscribers registered via `withTelemetry()`.
 *
 * Multi-provider token — each `withTelemetry(...)` call appends one
 * subscriber. All subscribers are invoked on every emission; a throwing
 * subscriber is isolated (the backend swallows the error so it never
 * affects the HTTP request).
 */
export const WORKER_HTTP_TELEMETRY_TOKEN = new InjectionToken<readonly WorkerHttpTelemetry[]>(
  'WorkerHttpTelemetry',
  { factory: () => [] },
);

/**
 * Enable Safari streams polyfill for transferable ReadableStream/TransformStream
 * support in workers. Provided via `withWorkerStreamsPolyfill()`.
 * Defaults to `false` (native streams only).
 *
 * When enabled, the transport dynamically imports `@angular-helpers/worker-http/streams-polyfill`
 * on Safari 16-17 to enable stream transfer via postMessage.
 */
export const WORKER_HTTP_STREAMS_POLYFILL_TOKEN = new InjectionToken<boolean>(
  'WorkerHttpStreamsPolyfill',
  { factory: () => false },
);

/**
 * Minimum payload size (in bytes) to route requests to the Web Worker.
 * If the payload is smaller than this threshold, it bypasses the worker.
 */
export const WORKER_HTTP_MIN_PAYLOAD_SIZE_TOKEN = new InjectionToken<number | null>(
  'WorkerHttpMinPayloadSize',
  { factory: () => null },
);

/**
 * Per-request HttpContextToken to declaratively report critical HTTP errors
 * to the nearest Angular ErrorBoundary or ErrorHandler.
 */
export const WORKER_HTTP_REPORT_TO_BOUNDARY = new HttpContextToken<boolean>(() => false);

/**
 * Application-wide default options for `workerHttpResource`,
 * configured via `withWorkerResourceDefaults()`.
 */
export const WORKER_HTTP_RESOURCE_DEFAULTS_TOKEN = new InjectionToken<
  Readonly<Required<WorkerHttpResourceDefaults>>
>('WorkerHttpResourceDefaults', {
  factory: () => ({
    refetchOnInvalidate: true,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchInterval: false,
    refetchIntervalInBackground: false,
    keepPreviousData: false,
  }),
});
