import type { WorkerHttpLogger } from './worker-http-logger';

export interface OfflineCacheConfig {
  /** Cache strategy: 'network-first' (default) or 'cache-first' (stale-while-revalidate) */
  strategy?: 'network-first' | 'cache-first';
  /** Partition name in Cache API (default: 'ah-http-offline-cache') */
  cacheName?: string;
  /** Cache Time to Live (TTL) in milliseconds (default: 24 hours) */
  ttl?: number;
  /** Custom header to completely bypass this offline cache */
  bypassHeader?: string;
  /** Optional logger for cache write errors (default: silent no-op logger) */
  logger?: WorkerHttpLogger;
  /** Deduplicate concurrent in-flight requests and background revalidations (default: true) */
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
