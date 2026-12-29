import type { Observable } from 'rxjs';

/**
 * Configuration for creating a worker transport.
 *
 * IMPORTANT: Angular CLI's esbuild bundler only detects web workers when
 * `new Worker(new URL(...))` appears directly in application source code.
 * For pre-transpiled workers, use `workerUrl` instead.
 */
export interface WorkerTransportConfig {
  /**
   * Factory function that creates a new Worker or SharedWorker instance.
   * The `new Worker(...)` or `new SharedWorker(...)` call MUST be in your app code
   * (not a library) for Angular CLI to bundle the worker correctly.
   *
   * @example
   * ```typescript
   * workerFactory: () => new Worker(new URL('./echo.worker.ts', import.meta.url), { type: 'module' })
   * ```
   */
  workerFactory?: () => Worker | SharedWorker;

  /**
   * URL to a pre-transpiled worker file.
   * Use this when workers are built separately (e.g., with Vite) and distributed
   * as static assets. Resolves against the document's base URI.
   *
   * @example
   * ```typescript
   * workerUrl: 'assets/workers/echo.worker.js'
   * // or with full URL
   * workerUrl: new URL('workers/echo.worker.js', import.meta.url).href
   * ```
   */
  workerUrl?: string | URL;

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
  sharedWorkerName?: string;

  /** Maximum number of worker instances in the pool (default: 1) */
  maxInstances?: number;

  /**
   * Transfer strategy for `postMessage` payloads.
   *
   * - `'none'` (default) — payloads are always structured-cloned, preserving
   *   the caller's access to the original data after post.
   * - `'auto'` — shallowly walks the payload and passes every detected
   *   `Transferable` (ArrayBuffer, MessagePort, ImageBitmap, OffscreenCanvas,
   *   ReadableStream, WritableStream, TransformStream) in the transfer list
   *   of `postMessage`. Large buffers move zero-copy; their `byteLength`
   *   becomes `0` in the main thread after post.
   *
   * The `'manual'` value is reserved for a future API where callers supply
   * their own transfer list per request. It currently behaves like `'none'`.
   */
  transferDetection?: 'auto' | 'manual' | 'none';

  /**
   * Per-request timeout in milliseconds. If the worker does not respond
   * within this window, `execute()` errors with `WorkerHttpTimeoutError`
   * and a cancel message is posted to the worker. Set to `0` or
   * non-finite to disable the timeout entirely. Default: `30000` (30 s).
   */
  requestTimeout?: number;

  /**
   * Interval in milliseconds for sending heartbeat pings to Web Workers.
   * If `<= 0` or omitted, heartbeat monitoring is disabled.
   * @default 0
   */
  heartbeatInterval?: number;

  /**
   * Timeout in milliseconds to wait for a heartbeat pong before declaring the worker crashed/OOM.
   * @default 2000
   */
  heartbeatTimeout?: number;

  /**
   * Optional handshake message posted to every worker as soon as it is
   * created, BEFORE any request. Useful to ship runtime configuration
   * (e.g. interceptor specs) that the worker uses to build its pipeline.
   *
   * The shape is opaque to the transport — the worker is responsible for
   * recognising and acting on it.
   */
  initMessage?: { type: string; [key: string]: unknown };

  /**
   * Enable Safari streams polyfill for transferable ReadableStream/TransformStream
   * support. When `true`, the transport lazy-loads the ponyfill on Safari 16-17
   * to enable stream transfer via postMessage.
   *
   * @default false
   */
  streamsPolyfill?: boolean;
}

/**
 * Structured-clone-safe filter describing which cached responses to evict
 * across worker and fallback caches.
 *
 * Every field is a plain primitive or string array so the payload can safely
 * cross `postMessage` without functions or class instances.
 */
export interface CacheInvalidationFilter {
  /** Evict entries whose canonical URL matches this exact URL. */
  url?: string;
  /** Evict entries whose canonical URL starts with this prefix. */
  urlPrefix?: string;
  /**
   * Regular expression source string matched against the canonical URL.
   * Must be a plain string (not a `RegExp` instance) so the filter stays
   * structured-clone safe across `postMessage`.
   */
  urlPattern?: string;
  /** Optional RegExp flags (e.g. `'i'`) applied with `urlPattern`. */
  urlPatternFlags?: string;
  /** Evict entries tagged with at least one of the specified cache tags. */
  tags?: readonly string[];
  /** When `true`, evict all cached entries regardless of other filter fields. */
  all?: boolean;
}

/**
 * Result returned after cache invalidation finishes across targeted workers
 * and/or fallback chains.
 */
export interface CacheInvalidationResult {
  /** Total number of cache entries evicted across all targeted caches. */
  evicted: number;
}

/**
 * Message sent from main thread to worker.
 */
export interface WorkerMessage<TPayload = unknown> {
  type: 'request' | 'cancel' | 'ping' | 'cache-invalidate';
  requestId: string;
  payload?: TPayload;
  transferables?: Transferable[];
}

/**
 * Batched messages sent from main thread to worker.
 */
export interface WorkerBatchMessage {
  type: 'batch';
  messages: Omit<WorkerMessage, 'transferables'>[];
}

/**
 * Successful response from worker to main thread.
 */
export interface WorkerResponse<TResult = unknown> {
  type: 'response' | 'pong' | 'cache-invalidate-ack';
  requestId: string;
  result: TResult;
  transferables?: Transferable[];
}

/**
 * Non-terminal event message from worker to main thread (e.g. Sent, ResponseHeader, DownloadProgress).
 * Emits on the active request's Observable without settling or completing it.
 */
export interface WorkerEventResponse<TEvent = unknown> {
  type: 'event';
  requestId: string;
  event: TEvent;
}

/**
 * Batched responses from worker to main thread.
 */
export interface WorkerBatchResponse {
  type: 'batch-response';
  responses: Array<
    Omit<WorkerResponse, 'transferables'> | WorkerEventResponse | WorkerErrorResponse
  >;
}

/**
 * Error response from worker to main thread.
 */
export interface WorkerErrorResponse {
  type: 'error';
  requestId: string;
  error: {
    message: string;
    name: string;
    stack?: string;
    status?: number;
    statusText?: string;
  };
}

/**
 * Per-request options accepted by `WorkerTransport.execute()`.
 *
 * - `signal` — external `AbortSignal`. When it fires, the transport posts a
 *   `cancel` message to the worker and rejects the Observable with
 *   `WorkerHttpAbortError`.
 * - `timeout` — overrides the transport-level `requestTimeout` for this single
 *   call. `0` or non-finite disables the timeout for this request.
 */
export interface WorkerExecuteOptions {
  signal?: AbortSignal;
  timeout?: number;
}

/**
 * Typed transport interface for communicating with a web worker.
 * Observable-based: unsubscribing sends a cancel message to the worker.
 */
export interface WorkerTransport<TRequest = unknown, TResponse = unknown> {
  /** Send a request to the worker and get an Observable response */
  execute(request: TRequest, options?: WorkerExecuteOptions): Observable<TResponse>;

  /**
   * Broadcast a `cache-invalidate` control message to every active worker instance
   * and resolve once all instances acknowledge eviction.
   */
  invalidateCache?(filter: CacheInvalidationFilter): Promise<CacheInvalidationResult>;

  /** Terminate all workers and release resources */
  terminate(): void;

  /** Whether the transport has active workers */
  readonly isActive: boolean;

  /** Number of currently active worker instances */
  readonly activeInstances: number;

  /** Observable exposing the status of the worker pool health */
  readonly status$: Observable<'healthy' | 'degraded' | 'unsupported'>;
}
