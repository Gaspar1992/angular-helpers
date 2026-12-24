import type { Provider } from '@angular/core';
import type { HttpContextToken } from '@angular/common/http';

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
  | 'MinPayloadSize';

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
 * Structured-clone-safe entry for a serialized `FormData` body.
 */
export interface SerializedFormDataEntry {
  readonly name: string;
  readonly value: string | Blob;
  readonly filename?: string;
}

/**
 * Structured-clone-safe descriptor for a `FormData` request body.
 */
export interface SerializedFormDataBody {
  readonly __workerHttpBodyType: 'form-data';
  readonly entries: readonly SerializedFormDataEntry[];
}

/**
 * Structured-clone-safe descriptor for a `URLSearchParams` request body.
 */
export interface SerializedUrlSearchParamsBody {
  readonly __workerHttpBodyType: 'url-search-params';
  readonly value: string;
}

/**
 * Non-terminal progress event emitted by the worker when `reportProgress` is enabled.
 */
export interface SerializableSentEvent {
  readonly kind: 'sent';
}

export interface SerializableHeaderEvent {
  readonly kind: 'response-header';
  readonly status: number;
  readonly statusText: string;
  readonly headers: Record<string, string[]>;
  readonly url: string;
}

export interface SerializableDownloadProgressEvent {
  readonly kind: 'download-progress';
  readonly loaded: number;
  readonly total?: number;
  readonly partialText?: string;
}

export type SerializableProgressEvent =
  | SerializableSentEvent
  | SerializableHeaderEvent
  | SerializableDownloadProgressEvent;

/**
 * Serializable HTTP request — POJO version of Angular's HttpRequest.
 * Structured-clone safe: no classes, no functions, no prototype chains.
 */
export interface SerializableRequest {
  method: string;
  url: string;
  headers: Record<string, string[]>;
  params: Record<string, string[]>;
  body: unknown;
  responseType: 'json' | 'text' | 'blob' | 'arraybuffer';
  withCredentials: boolean;
  reportProgress?: boolean;
  context: Record<string, unknown>;
}

/**
 * Serializable HTTP response — POJO version of Angular's HttpResponse.
 */
export interface SerializableResponse {
  status: number;
  statusText: string;
  headers: Record<string, string[]>;
  body: unknown;
  url: string;
  /**
   * Explicitly indicates whether the response succeeded.
   * When omitted, defaults to `status >= 200 && status < 300`.
   * Set to `false` on 2xx JSON parse failures so `WorkerHttpBackend` emits `HttpErrorResponse`.
   */
  ok?: boolean;
}
