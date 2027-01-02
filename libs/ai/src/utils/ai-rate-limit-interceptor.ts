import type { AiInterceptorFn, AiInterceptorRequest } from '../models/ai.types';
import { createAbortErrorFromReason, sleepWithAbort } from './abort-utils';
import {
  isAsyncIterableValue,
  isStreamingAiOperation,
  isThenableValue,
} from './ai-interceptor-helpers';

const DEFAULT_WINDOW_MS = 60_000;

/**
 * Error thrown by `createAiRateLimitInterceptor()` when `strategy: 'reject'` is configured
 * and a request exceeds the configured rate or concurrency limit.
 */
export class AiRateLimitError extends Error {
  readonly status = 429;
  readonly retryAfterMs: number;

  constructor(message: string, retryAfterMs: number) {
    super(message);
    this.name = 'AiRateLimitError';
    this.retryAfterMs = retryAfterMs;
  }
}

/** Metadata emitted to `AiRateLimitInterceptorOptions.onRateLimited` when a request is throttled. */
export interface AiRateLimitEvent {
  readonly key: string;
  readonly waitMs: number;
  readonly strategy: 'queue' | 'reject';
  readonly request: AiInterceptorRequest;
}

/** Options for `createAiRateLimitInterceptor()`. */
export interface AiRateLimitInterceptorOptions {
  /** Maximum number of requests permitted within `windowMs`. */
  readonly maxRequests?: number;
  /** Sliding-window duration in milliseconds for `maxRequests`. Defaults to `60000` (60s). */
  readonly windowMs?: number;
  /** Maximum number of concurrent in-flight requests permitted simultaneously. */
  readonly maxConcurrent?: number;
  /**
   * Behavior when a request hits the configured limit:
   * - `'queue'` (default): waits until a slot/window opens (abortable via `request.signal`).
   * - `'reject'`: immediately throws `AiRateLimitError`.
   */
  readonly strategy?: 'queue' | 'reject';
  /** Optional bucket key selector (e.g. per provider). Defaults to a single shared bucket. */
  readonly keyFn?: (request: AiInterceptorRequest) => string;
  /** Optional clock returning milliseconds (defaults to `Date.now`). */
  readonly now?: () => number;
  /** Optional sleep implementation for testing or custom scheduling. */
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** Observer callback invoked whenever a request is delayed or rejected by the limiter. */
  readonly onRateLimited?: (event: AiRateLimitEvent) => void;
}

interface BucketState {
  timestamps: number[];
  activeCount: number;
  waiters: Array<() => void>;
}

function waitForConcurrencySlot(bucket: BucketState, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortErrorFromReason(signal.reason));
  }
  return new Promise<void>((resolve, reject) => {
    const wake = (): void => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    };
    const onAbort = (): void => {
      const idx = bucket.waiters.indexOf(wake);
      if (idx >= 0) {
        bucket.waiters.splice(idx, 1);
      }
      reject(createAbortErrorFromReason(signal?.reason));
    };
    bucket.waiters.push(wake);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Creates a tree-shakable functional `AiInterceptorFn` that enforces sliding-window rate limits
 * (`maxRequests` per `windowMs`) and/or in-flight concurrency limits (`maxConcurrent`), while
 * honoring `AbortSignal` cancellation during queued waits.
 */
export function createAiRateLimitInterceptor(
  options: AiRateLimitInterceptorOptions,
): AiInterceptorFn {
  const maxRequests =
    options.maxRequests !== undefined ? Math.max(1, Math.floor(options.maxRequests)) : undefined;
  const windowMs = Math.max(1, options.windowMs ?? DEFAULT_WINDOW_MS);
  const maxConcurrent =
    options.maxConcurrent !== undefined
      ? Math.max(1, Math.floor(options.maxConcurrent))
      : undefined;
  const strategy = options.strategy ?? 'queue';
  const keyFn = options.keyFn ?? (() => 'default');
  const clock = options.now ?? Date.now;
  const sleep = options.sleep ?? sleepWithAbort;
  const buckets = new Map<string, BucketState>();

  const getBucket = (key: string): BucketState => {
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { timestamps: [], activeCount: 0, waiters: [] };
      buckets.set(key, bucket);
    }
    return bucket;
  };

  const releaseSlot = (bucket: BucketState): void => {
    bucket.activeCount = Math.max(0, bucket.activeCount - 1);
    const nextWaiter = bucket.waiters.shift();
    if (nextWaiter) {
      nextWaiter();
    }
  };

  const acquireSlot = async (
    bucket: BucketState,
    key: string,
    request: AiInterceptorRequest,
  ): Promise<void> => {
    while (true) {
      if (request.signal?.aborted) {
        throw createAbortErrorFromReason(request.signal.reason);
      }

      if (maxConcurrent !== undefined && bucket.activeCount >= maxConcurrent) {
        options.onRateLimited?.({ key, waitMs: 0, strategy, request });
        if (strategy === 'reject') {
          throw new AiRateLimitError(
            `AI request rejected: concurrency limit of ${maxConcurrent} active requests exceeded.`,
            0,
          );
        }
        await waitForConcurrencySlot(bucket, request.signal);
        continue;
      }

      if (maxRequests !== undefined) {
        const currentTime = clock();
        const cutoff = currentTime - windowMs;
        while (bucket.timestamps.length > 0 && bucket.timestamps[0] <= cutoff) {
          bucket.timestamps.shift();
        }
        if (bucket.timestamps.length >= maxRequests) {
          const waitMs = Math.max(1, bucket.timestamps[0] + windowMs - currentTime);
          options.onRateLimited?.({ key, waitMs, strategy, request });
          if (strategy === 'reject') {
            throw new AiRateLimitError(
              `AI request rejected: rate limit of ${maxRequests} requests per ${windowMs}ms exceeded. Retry after ${waitMs}ms.`,
              waitMs,
            );
          }
          await sleep(waitMs, request.signal);
          continue;
        }
        bucket.timestamps.push(currentTime);
      }

      bucket.activeCount += 1;
      return;
    }
  };

  return (request, next) => {
    const key = keyFn(request);
    const bucket = getBucket(key);

    if (!isStreamingAiOperation(request.operation)) {
      return (async (): Promise<unknown> => {
        await acquireSlot(bucket, key, request);
        try {
          return await Promise.resolve(next(request));
        } finally {
          releaseSlot(bucket);
        }
      })();
    }

    return {
      async *[Symbol.asyncIterator](): AsyncIterator<unknown> {
        await acquireSlot(bucket, key, request);
        let iterator: AsyncIterator<unknown> | undefined;
        try {
          const raw = next(request);
          const resolved = isThenableValue(raw) ? await raw : raw;
          if (!isAsyncIterableValue(resolved)) {
            if (resolved !== undefined) {
              yield resolved;
            }
            return;
          }
          iterator = resolved[Symbol.asyncIterator]();
          while (true) {
            if (request.signal?.aborted) {
              return;
            }
            const step = await iterator.next();
            if (step.done) {
              return;
            }
            yield step.value;
          }
        } finally {
          if (iterator && typeof iterator.return === 'function') {
            await iterator.return();
          }
          releaseSlot(bucket);
        }
      },
    };
  };
}
