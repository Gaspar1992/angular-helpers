import {
  HttpContext,
  httpResource,
  type HttpResourceOptions,
  type HttpResourceRef,
  type HttpResourceRequest,
} from '@angular/common/http';

import { WORKER_HTTP_TIMEOUT, WORKER_TARGET } from './worker-http-tokens';

/**
 * Request configuration accepted by `workerHttpResource` reactive factories.
 * Extends Angular's `HttpResourceRequest` with typed worker routing and timeout options.
 */
export interface WorkerHttpResourceRequest extends HttpResourceRequest {
  /** Target worker ID. Overrides URL-pattern routing and resource-level `worker` option. */
  worker?: string | null;
  /**
   * Per-request timeout in milliseconds. Overrides the transport-level
   * `requestTimeout` and resource-level `timeout` option. `0` or non-finite
   * disables the timeout for this request only.
   */
  timeout?: number;
}

/**
 * Input accepted by `workerHttpResource`: either a static URL string or a
 * reactive factory returning a URL string, a `WorkerHttpResourceRequest`, or
 * `undefined` (to keep the resource idle).
 */
export type WorkerHttpResourceRequestInput =
  | string
  | (() => string | WorkerHttpResourceRequest | undefined);

/**
 * Options accepted by `workerHttpResource`.
 * Extends Angular's `HttpResourceOptions` with typed worker routing, timeout, and context options.
 */
export interface WorkerHttpResourceOptions<TResult, TRaw = unknown> extends HttpResourceOptions<
  TResult,
  TRaw
> {
  /** Target worker ID. Overrides URL-pattern routing for requests made by this resource. */
  worker?: string | null;
  /**
   * Per-request timeout in milliseconds. Overrides the transport-level
   * `requestTimeout` for requests made by this resource. `0` or non-finite
   * disables the timeout.
   */
  timeout?: number;
  /**
   * Optional `HttpContext` whose tokens are copied into every outgoing request.
   * Caller-supplied `HttpContext` instances are never mutated.
   */
  context?: HttpContext;
}

function buildWorkerContext(
  baseContext: HttpContext | undefined,
  requestContext: HttpContext | undefined,
  worker: string | null | undefined,
  timeout: number | undefined,
): HttpContext {
  const ctx = new HttpContext();

  if (baseContext) {
    for (const token of baseContext.keys()) {
      ctx.set(token, baseContext.get(token));
    }
  }

  if (requestContext) {
    for (const token of requestContext.keys()) {
      ctx.set(token, requestContext.get(token));
    }
  }

  if (worker !== undefined) {
    ctx.set(WORKER_TARGET, worker);
  } else if (!ctx.has(WORKER_TARGET)) {
    ctx.set(WORKER_TARGET, null);
  }

  if (timeout !== undefined) {
    ctx.set(WORKER_HTTP_TIMEOUT, timeout);
  }

  return ctx;
}

/**
 * Creates an Angular `httpResource` pre-configured for `@angular-helpers/worker-http`.
 *
 * Automatically merges `WORKER_TARGET` and `WORKER_HTTP_TIMEOUT` into a fresh
 * `HttpContext` without mutating any caller-supplied context, while preserving
 * all other `httpResource` reactivity and options.
 *
 * @example
 * ```typescript
 * readonly users = workerHttpResource<User[]>('/api/users', {
 *   worker: 'http',
 *   timeout: 5000,
 * });
 *
 * readonly user = workerHttpResource<User>(
 *   () => {
 *     const id = this.userId();
 *     return id ? { url: `/api/users/${id}`, worker: 'http' } : undefined;
 *   },
 * );
 * ```
 */
export function workerHttpResource<TResult = unknown>(
  request: WorkerHttpResourceRequestInput,
  options: WorkerHttpResourceOptions<TResult, unknown> & {
    defaultValue: NoInfer<TResult>;
  },
): HttpResourceRef<TResult>;
export function workerHttpResource<TResult = unknown>(
  request: WorkerHttpResourceRequestInput,
  options?: WorkerHttpResourceOptions<TResult, unknown>,
): HttpResourceRef<TResult | undefined>;
export function workerHttpResource<TResult = unknown>(
  request: WorkerHttpResourceRequestInput,
  options?: WorkerHttpResourceOptions<TResult, unknown>,
): HttpResourceRef<TResult | undefined> {
  const { worker, timeout, context, ...resourceOptions } = options ?? {};

  const requestFactory = (): HttpResourceRequest | undefined => {
    const resolved = typeof request === 'function' ? request() : request;
    if (resolved === undefined) {
      return undefined;
    }

    if (typeof resolved === 'string') {
      return {
        url: resolved,
        context: buildWorkerContext(context, undefined, worker, timeout),
      };
    }

    const {
      worker: reqWorker,
      timeout: reqTimeout,
      context: reqContext,
      ...restRequest
    } = resolved;

    const effectiveWorker = reqWorker !== undefined ? reqWorker : worker;
    const effectiveTimeout = reqTimeout !== undefined ? reqTimeout : timeout;

    return {
      ...restRequest,
      context: buildWorkerContext(context, reqContext, effectiveWorker, effectiveTimeout),
    };
  };

  return httpResource<TResult>(requestFactory, resourceOptions);
}
