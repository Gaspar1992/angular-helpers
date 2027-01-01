import { HttpContext } from '@angular/common/http';

import {
  WORKER_HTTP_CONTEXT,
  WORKER_HTTP_SIGNAL,
  WORKER_HTTP_TIMEOUT,
  WORKER_TARGET,
} from './worker-http-tokens';

/**
 * Internal options accepted by `mergeWorkerHttpContext`.
 */
export interface MergeWorkerHttpContextOptions {
  readonly baseContext?: HttpContext;
  readonly requestContext?: HttpContext;
  readonly baseWorkerContext?: Record<string, unknown>;
  readonly requestWorkerContext?: Record<string, unknown>;
  readonly worker?: string | null;
  readonly timeout?: number;
  readonly cacheBypass?: boolean;
  readonly signal?: AbortSignal;
}

/**
 * Result returned by `mergeWorkerHttpContext`.
 */
export interface MergedWorkerHttpContext {
  readonly context: HttpContext;
  readonly workerContext: Record<string, unknown> | undefined;
  readonly injectedCacheBypass: boolean;
}

function copyContextTokens(
  source: HttpContext | undefined,
  target: HttpContext,
  mergedWorkerContext: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!source) {
    return mergedWorkerContext;
  }

  let nextWorkerContext = mergedWorkerContext;
  for (const token of source.keys()) {
    if (token === WORKER_HTTP_CONTEXT) {
      const value = source.get(WORKER_HTTP_CONTEXT);
      if (value && typeof value === 'object') {
        nextWorkerContext = { ...nextWorkerContext, ...value };
      }
    } else {
      target.set(token, source.get(token));
    }
  }

  return nextWorkerContext;
}

/**
 * Clones and merges `HttpContext` tokens and `WORKER_HTTP_CONTEXT` records across
 * base and request layers without mutating any caller-supplied objects.
 *
 * Precedence order (lowest to highest):
 * 1. `baseContext` tokens / `WORKER_HTTP_CONTEXT`
 * 2. `baseWorkerContext`
 * 3. `requestContext` tokens / `WORKER_HTTP_CONTEXT`
 * 4. `requestWorkerContext`
 */
export function mergeWorkerHttpContext(
  options: MergeWorkerHttpContextOptions = {},
): MergedWorkerHttpContext {
  const ctx = new HttpContext();
  let mergedWorkerContext: Record<string, unknown> | undefined;

  mergedWorkerContext = copyContextTokens(options.baseContext, ctx, mergedWorkerContext);

  if (options.baseWorkerContext !== undefined) {
    mergedWorkerContext = { ...mergedWorkerContext, ...options.baseWorkerContext };
  }

  mergedWorkerContext = copyContextTokens(options.requestContext, ctx, mergedWorkerContext);

  if (options.requestWorkerContext !== undefined) {
    mergedWorkerContext = { ...mergedWorkerContext, ...options.requestWorkerContext };
  }

  const injectedCacheBypass =
    Boolean(options.cacheBypass) && mergedWorkerContext?.['cacheBypass'] !== true;
  if (injectedCacheBypass) {
    mergedWorkerContext = { ...mergedWorkerContext, cacheBypass: true };
  }

  if (mergedWorkerContext !== undefined) {
    ctx.set(WORKER_HTTP_CONTEXT, mergedWorkerContext);
  }

  if (options.worker !== undefined) {
    ctx.set(WORKER_TARGET, options.worker);
  } else if (!ctx.has(WORKER_TARGET)) {
    ctx.set(WORKER_TARGET, null);
  }

  if (options.timeout !== undefined) {
    ctx.set(WORKER_HTTP_TIMEOUT, options.timeout);
  }

  if (options.signal !== undefined) {
    ctx.set(WORKER_HTTP_SIGNAL, options.signal);
  }

  return {
    context: ctx,
    workerContext: mergedWorkerContext,
    injectedCacheBypass,
  };
}
