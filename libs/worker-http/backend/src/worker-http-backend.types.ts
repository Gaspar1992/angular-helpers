import type { Provider } from '@angular/core';
import type { HttpContextToken } from '@angular/common/http';
import type { CacheInvalidationFilter } from '@angular-helpers/worker-http/transport';

/**
 * Discriminated union for worker HTTP feature kinds.
 * Mirrors Angular's HttpFeatureKind pattern.
 */
export type WorkerHttpFeatureKind =
  | 'WorkerConfigs'
  | 'WorkerRoutes'
  | 'WorkerFallback'
  | 'WorkerSerialization'
  | 'WorkerInterceptors'
  | 'WorkerContextSerializers'
  | 'Telemetry'
  | 'StreamsPolyfill'
  | 'MinPayloadSize'
  | 'WorkerResourceDefaults';

/**
 * Maps an Angular `HttpContextToken` to a string key in `SerializableRequest.context`
 * so existing main-thread context flags can cross the worker boundary safely.
 */
export interface WorkerContextSerializer<T = unknown> {
  /** Angular `HttpContextToken` to read from `req.context` when present. */
  readonly token: HttpContextToken<T>;
  /** Target key written onto `SerializableRequest.context`. */
  readonly key: string;
  /**
   * Optional transform applied to the token's value before structured-clone
   * validation (e.g. projecting a class instance to a plain value).
   */
  serialize?(value: T): unknown;
}

/**
 * Feature object — mirrors Angular's HttpFeature<K> shape.
 */
export interface WorkerHttpFeature<K extends WorkerHttpFeatureKind> {
  readonly kind: K;
  readonly providers: Provider[];
}

/**
 * Single worker definition.
 */
export interface WorkerConfig {
  /** Unique identifier used for routing / explicit selection */
  id: string;
  /** URL of the worker script (passed to `new Worker(url)`) */
  workerUrl: string | URL;
  /** Maximum worker instances in the pool (default: 1) */
  maxInstances?: number;
  /**
   * Execution mode for the worker.
   *
   * - `'worker'` (default) — Dedicated Web Worker. Each tab has its own worker instance.
   * - `'shared'` — Shared Web Worker. Multiple tabs share the same worker instances.
   */
  mode?: 'worker' | 'shared';
  /**
   * Name for the SharedWorker. Required when `mode: 'shared'` to ensure multiple
   * tabs connect to the same worker instance. If `maxInstances > 1`, names are
   * suffixed with the instance index (e.g. `api-1`, `api-2`).
   */
  name?: string;
  /**
   * Transfer strategy for `postMessage` payloads ('auto', 'manual', 'none').
   * Defaults to 'auto' to enable zero-copy for ArrayBuffer and typed arrays.
   */
  transferDetection?: 'auto' | 'manual' | 'none';
  /**
   * Per-request timeout in milliseconds for requests routed to this worker.
   * Forwarded to `createWorkerTransport` (where omitted defaults to `30000` ms)
   * and honored on main-thread / SSR fallback paths for matched requests.
   * Set to `0` or a non-finite number to disable timeout enforcement.
   */
  requestTimeout?: number;
}

/**
 * URL-pattern to worker auto-routing rule.
 */
export interface WorkerRoute {
  /** URL pattern to match (RegExp or string prefix) */
  pattern: RegExp | string;
  /** Must match a WorkerConfig.id */
  worker: string;
  /** Higher priority = evaluated first (default: 0) */
  priority?: number;
}

/**
 * Fallback strategy when workers are unavailable (SSR, old browsers).
 */
export type WorkerFallbackStrategy = 'main-thread' | 'error';

/**
 * Options for targeting cache invalidation to a specific configured worker
 * (or broadcasting across all active workers and fallback chains when omitted).
 */
export interface CacheInvalidationOptions {
  /**
   * Target a specific configured worker ID (e.g. `'api'`), or `'*'` for the
   * wildcard fallback chain. When omitted, invalidation broadcasts to all active
   * workers and in-process fallback chains.
   */
  worker?: string;
}

/**
 * Main-thread cache invalidation event emitted by `WorkerHttpBackend` after
 * `invalidateCache()` or `clearCache()` finishes evicting worker and fallback caches.
 */
export interface WorkerHttpCacheInvalidationEvent {
  /** Sanitized cache invalidation filter that was applied. */
  readonly filter: CacheInvalidationFilter;
  /** Target worker ID passed to `invalidateCache()`, if scoped to a single worker. */
  readonly worker?: string;
  /** Total number of cache entries evicted across workers and fallback chains. */
  readonly evicted: number;
}

/**
 * Declarative automatic refetch options for `workerHttpResource`.
 */
export interface WorkerHttpResourceRefetchOptions {
  /**
   * Automatically reload when `WorkerHttpBackend.invalidateCache()` or `clearCache()`
   * emits a matching invalidation event.
   * @default true
   */
  refetchOnInvalidate?: boolean;
  /**
   * Automatically reload with one-shot `cacheBypass: true` when the browser window
   * regains focus or the document visibility returns to `'visible'`.
   * @default false
   */
  refetchOnWindowFocus?: boolean;
  /**
   * Automatically reload with one-shot `cacheBypass: true` when the browser regains
   * network connectivity (`window` `'online'` event).
   * @default false
   */
  refetchOnReconnect?: boolean;
  /**
   * Automatically reload with one-shot `cacheBypass: true` on a fixed polling interval
   * in milliseconds. Set to `false` to disable polling.
   * @default false
   */
  refetchInterval?: number | false;
  /**
   * Continue polling on `refetchInterval` while `document.visibilityState === 'hidden'`.
   * When `false`, interval ticks are skipped while the tab is hidden and resume
   * automatically once the tab becomes visible again.
   * @default false
   */
  refetchIntervalInBackground?: boolean;
}

/**
 * Application-wide default options for `workerHttpResource` and
 * `workerHttpInfiniteResource`, configured via `withWorkerResourceDefaults()`.
 */
export interface WorkerHttpResourceDefaults extends WorkerHttpResourceRefetchOptions {
  /**
   * Retain the previously resolved value (or pages snapshot) as placeholder data
   * while loading or reloading requests in both `workerHttpResource` and
   * `workerHttpInfiniteResource`, unless an individual resource specifies
   * its own `placeholderData` option (including `placeholderData: undefined`
   * to opt out).
   * @default false
   */
  keepPreviousData?: boolean;
}

export type {
  CacheInvalidationFilter,
  CacheInvalidationResult,
} from '@angular-helpers/worker-http/transport';

export type {
  SerializableSentEvent,
  SerializableHeaderEvent,
  SerializableDownloadProgressEvent,
  SerializableProgressEvent,
  SerializableRequest,
  SerializableResponse,
  SerializedFormDataBody,
  SerializedFormDataEntry,
  SerializedUrlSearchParamsBody,
} from '@angular-helpers/worker-http/interceptors';
