import type {
  AiInterceptorFn,
  AiInterceptorOperation,
  AiInterceptorRequest,
} from '../models/ai.types';
import {
  isAsyncIterableValue,
  isStreamingAiOperation,
  isThenableValue,
} from './ai-interceptor-helpers';

const DEFAULT_TTL_MS = 60_000;
const DEFAULT_MAX_ENTRIES = 100;
const DEFAULT_CACHEABLE_OPERATIONS: readonly AiInterceptorOperation[] = [
  'prompt',
  'promptStreaming',
  'promptStructured',
  'promptStructuredStreaming',
];

interface UnaryCacheEntry {
  readonly kind: 'unary';
  readonly value: unknown;
  readonly expiresAt: number;
}

interface StreamCacheEntry {
  readonly kind: 'stream';
  readonly chunks: readonly unknown[];
  readonly expiresAt: number;
}

type CacheEntry = UnaryCacheEntry | StreamCacheEntry;

/** Options for `createAiCacheInterceptor()`. */
export interface AiCacheInterceptorOptions {
  /** Time-to-live in milliseconds for cached responses. Defaults to `60000` (60s). */
  readonly ttlMs?: number;
  /** Maximum number of entries retained in the in-memory LRU cache. Defaults to `100`. */
  readonly maxEntries?: number;
  /** Operations eligible for caching. Defaults to prompt and structured prompt operations. */
  readonly operations?: readonly AiInterceptorOperation[];
  /**
   * Custom cache key generator. Returning `null` or `undefined` bypasses caching for the request.
   */
  readonly keyFn?: (request: AiInterceptorRequest) => string | null | undefined;
  /** Optional clock returning milliseconds (defaults to `Date.now`). */
  readonly now?: () => number;
  /** Optional observer called on a cache hit before replaying the cached response. */
  readonly onHit?: (key: string, request: AiInterceptorRequest) => void;
  /** Optional observer called on a cache miss before forwarding to `next()`. */
  readonly onMiss?: (key: string, request: AiInterceptorRequest) => void;
}

function containsBinaryValue(value: unknown, depth = 0): boolean {
  if (value === null || typeof value !== 'object' || depth > 5) {
    return false;
  }
  if (
    value instanceof ArrayBuffer ||
    ArrayBuffer.isView(value) ||
    (typeof Blob !== 'undefined' && value instanceof Blob)
  ) {
    return true;
  }
  if (Array.isArray(value)) {
    return value.some((item) => containsBinaryValue(item, depth + 1));
  }
  return Object.values(value).some((item) => containsBinaryValue(item, depth + 1));
}

function defaultCacheKey(request: AiInterceptorRequest): string | null {
  if (containsBinaryValue(request.input)) {
    return null;
  }
  try {
    return JSON.stringify({
      op: request.operation,
      providerId: request.providerId,
      model: request.model ?? null,
      input: request.input,
      schema: request.responseConstraint ?? null,
      embeddingOptions: request.embeddingOptions ?? null,
    });
  } catch {
    return null;
  }
}

/**
 * Creates a tree-shakable functional `AiInterceptorFn` that caches unary and streaming AI
 * responses in an in-memory TTL + LRU cache, short-circuiting downstream provider calls on
 * cache hits and respecting `AbortSignal` during cached stream replays.
 */
export function createAiCacheInterceptor(options: AiCacheInterceptorOptions = {}): AiInterceptorFn {
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  const maxEntries = Math.max(0, Math.floor(options.maxEntries ?? DEFAULT_MAX_ENTRIES));
  const allowedOps: ReadonlySet<AiInterceptorOperation> = new Set(
    options.operations ?? DEFAULT_CACHEABLE_OPERATIONS,
  );
  const keyFn = options.keyFn ?? defaultCacheKey;
  const clock = options.now ?? Date.now;
  const cache = new Map<string, CacheEntry>();

  const getValidEntry = (key: string): CacheEntry | undefined => {
    const entry = cache.get(key);
    if (!entry) {
      return undefined;
    }
    if (clock() >= entry.expiresAt) {
      cache.delete(key);
      return undefined;
    }
    // Refresh LRU recency order.
    cache.delete(key);
    cache.set(key, entry);
    return entry;
  };

  const setEntry = (key: string, entry: CacheEntry): void => {
    if (maxEntries <= 0 || ttlMs <= 0) {
      return;
    }
    if (cache.has(key)) {
      cache.delete(key);
    } else if (cache.size >= maxEntries) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey !== undefined) {
        cache.delete(oldestKey);
      }
    }
    cache.set(key, entry);
  };

  return (request, next) => {
    if (maxEntries <= 0 || ttlMs <= 0 || !allowedOps.has(request.operation)) {
      return next(request);
    }

    const key = keyFn(request);
    if (key === null || key === undefined) {
      return next(request);
    }

    const isStream = isStreamingAiOperation(request.operation);
    const hit = getValidEntry(key);

    if (!isStream) {
      if (hit && hit.kind === 'unary') {
        options.onHit?.(key, request);
        return Promise.resolve(hit.value);
      }
      options.onMiss?.(key, request);
      return Promise.resolve(next(request)).then((value) => {
        if (!request.signal?.aborted) {
          setEntry(key, {
            kind: 'unary',
            value,
            expiresAt: clock() + ttlMs,
          });
        }
        return value;
      });
    }

    if (hit && hit.kind === 'stream') {
      options.onHit?.(key, request);
      const cachedChunks = hit.chunks;
      return {
        async *[Symbol.asyncIterator](): AsyncIterator<unknown> {
          for (const chunk of cachedChunks) {
            if (request.signal?.aborted) {
              return;
            }
            yield chunk;
          }
        },
      };
    }

    options.onMiss?.(key, request);
    return {
      async *[Symbol.asyncIterator](): AsyncIterator<unknown> {
        const raw = next(request);
        const resolved = isThenableValue(raw) ? await raw : raw;

        if (!isAsyncIterableValue(resolved)) {
          if (resolved !== undefined) {
            if (!request.signal?.aborted) {
              setEntry(key, {
                kind: 'stream',
                chunks: [resolved],
                expiresAt: clock() + ttlMs,
              });
            }
            yield resolved;
          }
          return;
        }

        const chunks: unknown[] = [];
        const iterator = resolved[Symbol.asyncIterator]();
        let completed = false;
        try {
          while (true) {
            if (request.signal?.aborted) {
              return;
            }
            const step = await iterator.next();
            if (step.done) {
              completed = true;
              return;
            }
            chunks.push(step.value);
            yield step.value;
          }
        } finally {
          if (typeof iterator.return === 'function') {
            await iterator.return();
          }
          if (completed && !request.signal?.aborted) {
            setEntry(key, {
              kind: 'stream',
              chunks,
              expiresAt: clock() + ttlMs,
            });
          }
        }
      },
    };
  };
}
