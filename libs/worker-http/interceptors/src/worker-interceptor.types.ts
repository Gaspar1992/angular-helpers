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
  readonly partialTextDelta?: string;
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

/**
 * Standard per-request `SerializableRequest.context` keys recognized by
 * built-in worker interceptors (`cacheInterceptor`, `retryInterceptor`,
 * and `hmacSigningInterceptor`).
 */
export const WORKER_HTTP_CONTEXT_KEYS = {
  /** Set `true` to bypass cache lookup and storage for a single request. */
  cacheBypass: 'cacheBypass',
  /** Non-negative finite number in ms overriding the cache TTL for a single request (`0` disables caching). */
  cacheTtl: 'cacheTtl',
  /** Array of string tags attached to a cached response for tag-based cache invalidation. */
  cacheTags: 'cacheTags',
  /** Set `true` to disable retries for a single request. */
  retryBypass: 'retryBypass',
  /** Non-negative finite integer overriding `maxRetries` for a single request. */
  retryMaxRetries: 'retryMaxRetries',
  /** Non-negative finite number in ms overriding `initialDelay` for a single request. */
  retryInitialDelay: 'retryInitialDelay',
  /** Boolean overriding `retryOnNetworkError` for a single request. */
  retryOnNetworkError: 'retryOnNetworkError',
  /** Set `true` to skip HMAC signing for a single request. */
  hmacBypass: 'hmacBypass',
  /** Non-empty string overriding the HMAC signature header name for a single request. */
  hmacHeaderName: 'hmacHeaderName',
} as const;

/**
 * Pure-function interceptor that runs inside a web worker.
 *
 * Constraints:
 * - No `inject()` — Angular DI does not exist in the worker
 * - No DOM access — workers have no `document` or `window`
 * - No closures over external mutable state
 * - Must be serialization-safe (bundled at build time, not transferred at runtime)
 */
export type WorkerInterceptorFn = (
  req: SerializableRequest,
  next: (req: SerializableRequest) => Promise<SerializableResponse>,
) => Promise<SerializableResponse>;

/**
 * Configuration for the retry interceptor.
 */
export interface RetryConfig {
  /** Maximum number of retries (default: 3) */
  maxRetries?: number;
  /** Initial delay in ms (default: 1000) */
  initialDelay?: number;
  /** Backoff multiplier (default: 2) */
  backoffMultiplier?: number;
  /** HTTP status codes that should trigger a retry (default: [408, 429, 500, 502, 503, 504]) */
  retryStatusCodes?: number[];
  /** Whether to retry on network errors (fetch throws) (default: true) */
  retryOnNetworkError?: boolean;
}

/**
 * Configuration for the cache interceptor.
 */
export interface CacheConfig {
  /** TTL in ms (default: 60000 = 1 min) */
  ttl?: number;
  /** Maximum number of cached entries (default: 100) */
  maxEntries?: number;
  /** HTTP methods to cache (default: ['GET']) */
  methods?: string[];
  /** Deduplicate concurrent in-flight requests with the same canonical key (default: true) */
  deduplicate?: boolean;
  /**
   * Allow caching credentialed requests (`Authorization`, `Cookie`, `Proxy-Authorization`,
   * or `withCredentials: true`) and responses with `Cache-Control: private` (default: `false`).
   * When enabled, cache keys isolate distinct credentials via a SHA-256 digest.
   */
  allowAuthenticatedCache?: boolean;
  /**
   * Optional list of request header names (case-insensitive) whose normalized values
   * are incorporated into the cache key to safely cache `Vary` responses.
   */
  varyHeaders?: readonly string[];
}

/**
 * Configuration for the HMAC signing interceptor.
 */
export interface HmacInterceptorConfig {
  /** Raw key material for HMAC signing */
  keyMaterial: ArrayBuffer | Uint8Array;
  /** Hash algorithm (default: 'SHA-256') */
  algorithm?: 'SHA-256' | 'SHA-384' | 'SHA-512';
  /** Header name for the signature (default: 'X-HMAC-Signature') */
  headerName?: string;
  /** Function to build the signing payload from the request (default: canonical `${method}:${canonicalUrl}:${body}`) */
  payloadBuilder?: (
    req: SerializableRequest,
  ) => string | Uint8Array | ArrayBuffer | Promise<string | Uint8Array | ArrayBuffer>;
}

/**
 * Configuration for the rate limit interceptor.
 */
export interface RateLimitConfig {
  /** Maximum requests per window (default: 100) */
  maxRequests?: number;
  /** Window size in ms (default: 60000 = 1 min) */
  windowMs?: number;
}

/**
 * Configuration for the logging interceptor.
 */
export interface LoggingConfig {
  /** Custom logger function (default: console.log) */
  logger?: (message: string, data?: unknown) => void;
  /** Whether to include request/response headers in logs (default: false) */
  includeHeaders?: boolean;
}

/**
 * Configuration for the content integrity interceptor.
 */
export interface ContentIntegrityConfig {
  /** Hash algorithm to use (default: 'SHA-256') */
  algorithm?: 'SHA-256' | 'SHA-384' | 'SHA-512';
  /** Response header containing the expected hash (default: 'X-Content-Hash') */
  headerName?: string;
  /** Throw if the integrity header is absent (default: false) */
  requireHash?: boolean;
}
