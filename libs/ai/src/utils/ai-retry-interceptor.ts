import type { AiInterceptorFn, AiInterceptorRequest } from '../models/ai.types';
import { createAbortErrorFromReason, isAbortError, sleepWithAbort } from './abort-utils';
import {
  isAsyncIterableValue,
  isStreamingAiOperation,
  isThenableValue,
} from './ai-interceptor-helpers';

const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_INITIAL_DELAY_MS = 500;
const DEFAULT_MAX_DELAY_MS = 30_000;
const DEFAULT_BACKOFF_FACTOR = 2;

/** Metadata emitted to `AiRetryInterceptorOptions.onRetry` before sleeping for a retry attempt. */
export interface AiRetryEvent {
  /** 1-based retry attempt number (`1..maxRetries`). */
  readonly attempt: number;
  readonly maxRetries: number;
  readonly delayMs: number;
  readonly error: unknown;
  readonly request: AiInterceptorRequest;
}

/** Options for `createAiRetryInterceptor()`. */
export interface AiRetryInterceptorOptions {
  /** Maximum number of retry attempts after the initial call fails. Defaults to `2`. */
  readonly maxRetries?: number;
  /** Base backoff delay in milliseconds before the first retry. Defaults to `500`. */
  readonly initialDelayMs?: number;
  /** Upper bound in milliseconds for any computed backoff or `Retry-After` delay. Defaults to `30000`. */
  readonly maxDelayMs?: number;
  /** Exponential multiplier applied per retry attempt. Defaults to `2`. */
  readonly backoffFactor?: number;
  /**
   * Optional jitter applied to backoff delays.
   * - `true`: full jitter (`0..delayMs`)
   * - number in `(0, 1]`: randomized jitter factor around the computed delay
   * Defaults to `false`.
   */
  readonly jitter?: boolean | number;
  /** Optional explicit HTTP status codes eligible for retry. Defaults to `429` and `500–599`. */
  readonly retryableStatusCodes?: readonly number[];
  /** Custom predicate overriding the default HTTP 429 / 5xx retry classifier. */
  readonly shouldRetry?: (
    error: unknown,
    attempt: number,
    request: AiInterceptorRequest,
  ) => boolean;
  /** Observer callback invoked before waiting for each retry attempt. */
  readonly onRetry?: (event: AiRetryEvent) => void;
  /** Optional deterministic RNG returning `[0, 1)` when jitter is enabled. Defaults to `Math.random`. */
  readonly random?: () => number;
  /** Optional sleep implementation for testing or custom scheduling. */
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

function extractHttpStatus(error: unknown, depth = 0): number | undefined {
  if (typeof error !== 'object' || error === null || depth > 1) {
    return undefined;
  }
  const record = error as Record<string, unknown>;
  if (typeof record['status'] === 'number' && Number.isFinite(record['status'])) {
    return record['status'];
  }
  if (typeof record['statusCode'] === 'number' && Number.isFinite(record['statusCode'])) {
    return record['statusCode'];
  }
  const response = record['response'];
  if (typeof response === 'object' && response !== null) {
    const respStatus = (response as Record<string, unknown>)['status'];
    if (typeof respStatus === 'number' && Number.isFinite(respStatus)) {
      return respStatus;
    }
  }
  if ('cause' in record && record['cause'] !== undefined) {
    return extractHttpStatus(record['cause'], depth + 1);
  }
  return undefined;
}

function extractRetryAfterMs(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  const headers = (error as Record<string, unknown>)['headers'];
  if (typeof headers !== 'object' || headers === null) {
    return undefined;
  }

  let retryAfterMsRaw: string | null | undefined;
  let retryAfterRaw: string | null | undefined;

  if (typeof (headers as Headers).get === 'function') {
    retryAfterMsRaw = (headers as Headers).get('retry-after-ms');
    retryAfterRaw = (headers as Headers).get('retry-after');
  } else {
    const record = headers as Record<string, unknown>;
    for (const [k, v] of Object.entries(record)) {
      if (typeof v !== 'string') {
        continue;
      }
      const lower = k.toLowerCase();
      if (lower === 'retry-after-ms') {
        retryAfterMsRaw = v;
      } else if (lower === 'retry-after') {
        retryAfterRaw = v;
      }
    }
  }

  if (typeof retryAfterMsRaw === 'string' && retryAfterMsRaw.trim().length > 0) {
    const parsedMs = Number(retryAfterMsRaw.trim());
    if (Number.isFinite(parsedMs) && parsedMs >= 0) {
      return Math.ceil(parsedMs);
    }
  }

  if (typeof retryAfterRaw === 'string' && retryAfterRaw.trim().length > 0) {
    const trimmed = retryAfterRaw.trim();
    if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
      const seconds = Number(trimmed);
      if (Number.isFinite(seconds) && seconds >= 0) {
        return Math.ceil(seconds * 1000);
      }
    }
    const parsedDate = Date.parse(trimmed);
    if (Number.isFinite(parsedDate)) {
      return Math.max(0, parsedDate - Date.now());
    }
  }

  return undefined;
}

function defaultShouldRetry(
  error: unknown,
  retryableStatusCodes: readonly number[] | undefined,
): boolean {
  if (isAbortError(error)) {
    return false;
  }
  const status = extractHttpStatus(error);
  if (status === undefined) {
    return false;
  }
  if (retryableStatusCodes) {
    return retryableStatusCodes.includes(status);
  }
  return status === 429 || (status >= 500 && status <= 599);
}

function computeDelayMs(
  attemptIndex: number,
  error: unknown,
  initialDelayMs: number,
  maxDelayMs: number,
  backoffFactor: number,
  jitter: boolean | number,
  random: () => number,
): number {
  const retryAfterMs = extractRetryAfterMs(error);
  const exponentialDelay = initialDelayMs * backoffFactor ** attemptIndex;
  const rawDelay = retryAfterMs !== undefined ? retryAfterMs : exponentialDelay;
  const capped = Math.min(maxDelayMs, Math.max(0, rawDelay));

  if (jitter === true) {
    return Math.round(capped * random());
  }
  if (typeof jitter === 'number' && Number.isFinite(jitter) && jitter > 0) {
    const ratio = Math.min(1, jitter);
    const spread = capped * ratio;
    const min = Math.max(0, capped - spread);
    return Math.round(min + random() * (capped - min));
  }
  return Math.round(capped);
}

/**
 * Creates a tree-shakable functional `AiInterceptorFn` that retries transient HTTP 429
 * and 5xx failures with exponential backoff while respecting `AbortSignal` cancellation.
 *
 * For streaming operations, retries are only attempted when an error occurs before the
 * first chunk is yielded to the consumer.
 */
export function createAiRetryInterceptor(options: AiRetryInterceptorOptions = {}): AiInterceptorFn {
  const maxRetries = Math.max(0, Math.floor(options.maxRetries ?? DEFAULT_MAX_RETRIES));
  const initialDelayMs = Math.max(0, options.initialDelayMs ?? DEFAULT_INITIAL_DELAY_MS);
  const maxDelayMs = Math.max(0, options.maxDelayMs ?? DEFAULT_MAX_DELAY_MS);
  const backoffFactor = Math.max(1, options.backoffFactor ?? DEFAULT_BACKOFF_FACTOR);
  const jitter = options.jitter ?? false;
  const random = options.random ?? Math.random;
  const sleep = options.sleep ?? sleepWithAbort;

  const canRetry = (error: unknown, attempt: number, request: AiInterceptorRequest): boolean => {
    if (request.signal?.aborted || isAbortError(error)) {
      return false;
    }
    if (options.shouldRetry) {
      return options.shouldRetry(error, attempt, request);
    }
    return defaultShouldRetry(error, options.retryableStatusCodes);
  };

  return (request, next) => {
    if (!isStreamingAiOperation(request.operation)) {
      return (async (): Promise<unknown> => {
        for (let attempt = 0; ; attempt += 1) {
          if (request.signal?.aborted) {
            throw createAbortErrorFromReason(request.signal.reason);
          }
          try {
            return await Promise.resolve().then(() => next(request));
          } catch (error) {
            const nextAttempt = attempt + 1;
            if (nextAttempt > maxRetries || !canRetry(error, nextAttempt, request)) {
              throw error;
            }
            const delayMs = computeDelayMs(
              attempt,
              error,
              initialDelayMs,
              maxDelayMs,
              backoffFactor,
              jitter,
              random,
            );
            options.onRetry?.({
              attempt: nextAttempt,
              maxRetries,
              delayMs,
              error,
              request,
            });
            await sleep(delayMs, request.signal);
          }
        }
      })();
    }

    return {
      async *[Symbol.asyncIterator](): AsyncIterator<unknown> {
        for (let attempt = 0; ; attempt += 1) {
          if (request.signal?.aborted) {
            throw createAbortErrorFromReason(request.signal.reason);
          }

          let hasYielded = false;
          let iterator: AsyncIterator<unknown> | undefined;
          try {
            const raw = next(request);
            const resolved = isThenableValue(raw) ? await raw : raw;

            if (!isAsyncIterableValue(resolved)) {
              if (resolved !== undefined) {
                hasYielded = true;
                yield resolved;
              }
              return;
            }

            iterator = resolved[Symbol.asyncIterator]();
            while (true) {
              if (request.signal?.aborted) {
                throw createAbortErrorFromReason(request.signal.reason);
              }
              const step = await iterator.next();
              if (step.done) {
                return;
              }
              hasYielded = true;
              yield step.value;
            }
          } catch (error) {
            const nextAttempt = attempt + 1;
            if (hasYielded || nextAttempt > maxRetries || !canRetry(error, nextAttempt, request)) {
              throw error;
            }
            const delayMs = computeDelayMs(
              attempt,
              error,
              initialDelayMs,
              maxDelayMs,
              backoffFactor,
              jitter,
              random,
            );
            options.onRetry?.({
              attempt: nextAttempt,
              maxRetries,
              delayMs,
              error,
              request,
            });
            await sleep(delayMs, request.signal);
          } finally {
            if (iterator && typeof iterator.return === 'function') {
              await iterator.return();
            }
          }
        }
      },
    };
  };
}
