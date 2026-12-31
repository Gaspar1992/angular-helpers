import {
  assertInInjectionContext,
  DestroyRef,
  inject,
  Injector,
  signal,
  type Signal,
} from '@angular/core';
import {
  HttpBackend,
  HttpClient,
  HttpContext,
  type HttpErrorResponse,
  type HttpResponse,
} from '@angular/common/http';
import {
  mutationSignal,
  type MutationSignal,
  type MutationSignalOptions,
} from '@angular-helpers/core';
import type { Observable, Subscription } from 'rxjs';

import { WorkerHttpBackend } from './worker-http-backend';
import type {
  CacheInvalidationFilter,
  CacheInvalidationOptions,
} from './worker-http-backend.types';
import { WorkerHttpClient, type WorkerRequestOptions } from './worker-http-client';
import {
  WORKER_HTTP_CONTEXT,
  WORKER_HTTP_SIGNAL,
  WORKER_HTTP_TIMEOUT,
  WORKER_TARGET,
} from './worker-http-tokens';

/**
 * Shape of a synthetic HTTP 202 response returned by `offlineSyncQueueInterceptor`
 * when a mutating request is enqueued locally while offline.
 */
export interface WorkerHttpOfflineQueuedResponse {
  readonly queued: true;
  readonly queueId: string;
  readonly message?: string;
}

/**
 * Request configuration returned by a `workerHttpMutation` request factory.
 * Supports HTTP method, URL, body, headers, params, and `WorkerRequestOptions`
 * fields (`worker`, `timeout`, `workerContext`, `context`).
 */
export interface WorkerHttpMutationRequest extends Omit<
  WorkerRequestOptions,
  'observe' | 'signal' | 'reportProgress'
> {
  /** HTTP method to send (defaults to `'POST'` when omitted). */
  method?: string;
  /** Target request URL. */
  url: string;
}

/**
 * Factory function mapping mutation input to a declarative `WorkerHttpMutationRequest`.
 */
export type WorkerHttpMutationRequestFactory<TInput> = (input: TInput) => WorkerHttpMutationRequest;

/**
 * Resolved cache invalidation filter specification returned by static config or callback.
 */
export type WorkerHttpMutationCacheInvalidationFilter =
  | CacheInvalidationFilter
  | readonly CacheInvalidationFilter[]
  | null
  | undefined;

/**
 * Declarative cache invalidation rule accepted by `workerHttpMutation`.
 * Accepts a static `CacheInvalidationFilter`, an array of filters, or a callback
 * receiving `(value, input)`.
 */
export type WorkerHttpMutationCacheInvalidation<TResult, TInput> =
  | CacheInvalidationFilter
  | readonly CacheInvalidationFilter[]
  | ((value: TResult, input: TInput) => WorkerHttpMutationCacheInvalidationFilter);

/**
 * Options accepted by `workerHttpMutation`.
 * Composes `@angular-helpers/core`'s `MutationSignalOptions` with worker routing,
 * timeout, context, declarative cache invalidation, and offline-queue controls.
 */
export interface WorkerHttpMutationOptions<
  TResult,
  TError = HttpErrorResponse,
  TInput = unknown,
  TContext = unknown,
> extends MutationSignalOptions<TResult, TError, TInput, TContext> {
  /** Default target worker ID. Overridden by request-level `worker`. */
  worker?: string | null;
  /**
   * Default per-request timeout in milliseconds. Overridden by request-level `timeout`.
   * `0` or non-finite disables the timeout.
   */
  timeout?: number;
  /**
   * Optional `HttpContext` whose tokens are copied into every outgoing request.
   * Caller-supplied `HttpContext` instances are never mutated.
   */
  context?: HttpContext;
  /**
   * Default structured-clone-safe metadata entries merged into `WORKER_HTTP_CONTEXT`.
   * Overridden per-key by request-level `workerContext`.
   */
  workerContext?: Record<string, unknown>;
  /**
   * Declarative cache invalidation filter(s) invoked via `WorkerHttpClient.invalidateCache()`
   * after a successful mutation so subscribed `workerHttpResource` queries reload automatically.
   */
  invalidateCache?: WorkerHttpMutationCacheInvalidation<TResult, TInput>;
  /**
   * Optional `CacheInvalidationOptions` (e.g. `{ worker: 'api' }`) forwarded to
   * `WorkerHttpClient.invalidateCache()`.
   */
  invalidateCacheOptions?: CacheInvalidationOptions;
  /**
   * Whether synthetic HTTP 202 offline-queued responses from `offlineSyncQueueInterceptor`
   * should trigger `invalidateCache`.
   * @default false
   */
  invalidateCacheOnQueued?: boolean;
}

/**
 * Reactive HTTP mutation handle returned by `workerHttpMutation`.
 * Extends `@angular-helpers/core`'s `MutationSignal` with `mutateAsync` and `isQueued`.
 */
export interface WorkerHttpMutation<
  TInput,
  TResult,
  TError = HttpErrorResponse,
> extends MutationSignal<TInput, TResult, TError> {
  /** Whether the latest settled mutation was enqueued offline (synthetic HTTP 202). */
  readonly isQueued: Signal<boolean>;
  /**
   * Triggers the mutation and returns a `Promise` that resolves to the response body
   * or rejects with the error on failure.
   */
  readonly mutateAsync: (
    ...args: TInput extends void ? [input?: TInput] : [input: TInput]
  ) => Promise<TResult>;
}

interface InvocationTracker {
  hasError: boolean;
  error: unknown;
  queued: boolean;
}

function isOfflineQueuedResponse(response: HttpResponse<unknown>): boolean {
  if (response.status !== 202) {
    return false;
  }
  const body = response.body;
  if (!body || typeof body !== 'object') {
    return false;
  }
  const record = body as Record<string, unknown>;
  return (
    record['queued'] === true &&
    typeof record['queueId'] === 'string' &&
    record['queueId'].length > 0
  );
}

function buildMergedContext(
  baseContext: HttpContext | undefined,
  requestContext: HttpContext | undefined,
  baseWorkerContext: Record<string, unknown> | undefined,
  requestWorkerContext: Record<string, unknown> | undefined,
  worker: string | null | undefined,
  timeout: number | undefined,
  signal: AbortSignal,
): { context: HttpContext; workerContext: Record<string, unknown> | undefined } {
  const ctx = new HttpContext();
  let mergedWorkerContext: Record<string, unknown> | undefined;

  if (baseContext) {
    for (const token of baseContext.keys()) {
      if (token === WORKER_HTTP_CONTEXT) {
        const value = baseContext.get(WORKER_HTTP_CONTEXT);
        if (value && typeof value === 'object') {
          mergedWorkerContext = { ...mergedWorkerContext, ...value };
        }
      } else {
        ctx.set(token, baseContext.get(token));
      }
    }
  }

  if (baseWorkerContext !== undefined) {
    mergedWorkerContext = { ...mergedWorkerContext, ...baseWorkerContext };
  }

  if (requestContext) {
    for (const token of requestContext.keys()) {
      if (token === WORKER_HTTP_CONTEXT) {
        const value = requestContext.get(WORKER_HTTP_CONTEXT);
        if (value && typeof value === 'object') {
          mergedWorkerContext = { ...mergedWorkerContext, ...value };
        }
      } else {
        ctx.set(token, requestContext.get(token));
      }
    }
  }

  if (requestWorkerContext !== undefined) {
    mergedWorkerContext = { ...mergedWorkerContext, ...requestWorkerContext };
  }

  if (mergedWorkerContext !== undefined) {
    ctx.set(WORKER_HTTP_CONTEXT, mergedWorkerContext);
  }

  if (worker !== undefined) {
    ctx.set(WORKER_TARGET, worker);
  } else if (!ctx.has(WORKER_TARGET)) {
    ctx.set(WORKER_TARGET, null);
  }

  if (timeout !== undefined) {
    ctx.set(WORKER_HTTP_TIMEOUT, timeout);
  }

  ctx.set(WORKER_HTTP_SIGNAL, signal);

  return { context: ctx, workerContext: mergedWorkerContext };
}

function observableResponseToPromise<T>(
  source: Observable<HttpResponse<T>>,
  abortSignal: AbortSignal,
): Promise<HttpResponse<T> | undefined> {
  if (abortSignal.aborted) {
    return Promise.resolve(undefined);
  }

  return new Promise<HttpResponse<T> | undefined>((resolve, reject) => {
    let settled = false;
    let subscription: Subscription | null = null;

    const finish = (cb: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      abortSignal.removeEventListener('abort', onAbort);
      const activeSub = subscription;
      subscription = null;
      activeSub?.unsubscribe();
      cb();
    };

    const onAbort = (): void => {
      finish(() => resolve(undefined));
    };

    abortSignal.addEventListener('abort', onAbort, { once: true });

    const sub = source.subscribe({
      next: (response) => finish(() => resolve(response)),
      error: (err: unknown) => finish(() => reject(err)),
      complete: () => finish(() => resolve(undefined)),
    });

    if (settled) {
      sub.unsubscribe();
    } else {
      subscription = sub;
    }
  });
}

function normalizeInvalidationFilters<TResult, TInput>(
  spec: WorkerHttpMutationCacheInvalidation<TResult, TInput> | undefined,
  value: TResult,
  input: TInput,
): CacheInvalidationFilter[] {
  if (!spec) {
    return [];
  }
  const resolved = typeof spec === 'function' ? spec(value, input) : spec;
  if (!resolved) {
    return [];
  }
  if (Array.isArray(resolved)) {
    return resolved.filter((item): item is CacheInvalidationFilter => Boolean(item));
  }
  return [resolved as CacheInvalidationFilter];
}

/**
 * Creates a declarative HTTP mutation primitive wired to `WorkerHttpClient`,
 * `WorkerHttpBackend.invalidateCache()`, and `@angular-helpers/core`'s `mutationSignal`.
 *
 * Automatically forwards worker routing, timeout, `workerContext`, and `AbortSignal`
 * cancellation (on superseding calls, `reset()`, and `DestroyRef` teardown) without
 * mutating caller-supplied `HttpContext` instances. On success, invokes declarative
 * `invalidateCache` filters so subscribed `workerHttpResource` queries reload automatically.
 * Detects synthetic HTTP 202 offline-queued responses from `offlineSyncQueueInterceptor`
 * and exposes a readonly `isQueued` signal.
 *
 * @example
 * ```typescript
 * readonly createUser = workerHttpMutation<CreateUserDto, User>(
 *   (dto) => ({
 *     method: 'POST',
 *     url: '/api/users',
 *     body: dto,
 *     worker: 'api',
 *   }),
 *   {
 *     invalidateCache: { tags: ['users'] },
 *   },
 * );
 * ```
 */
export function workerHttpMutation<
  TInput,
  TResult = unknown,
  TError = HttpErrorResponse,
  TContext = unknown,
>(
  requestFactory: WorkerHttpMutationRequestFactory<TInput>,
  options?: WorkerHttpMutationOptions<TResult, TError, TInput, TContext>,
): WorkerHttpMutation<TInput, TResult, TError> {
  if (!options?.injector) {
    assertInInjectionContext(workerHttpMutation);
  }

  const injector = options?.injector ?? inject(Injector);
  const destroyRef = injector.get(DestroyRef);
  const workerHttpClient = injector.get(WorkerHttpClient, null, { optional: true });
  const httpClient = workerHttpClient ? null : injector.get(HttpClient);
  const httpBackend = injector.get(HttpBackend, null, { optional: true });
  const workerBackend = httpBackend instanceof WorkerHttpBackend ? httpBackend : null;

  const isQueuedSig = signal(false);
  let currentTracker: InvocationTracker | null = null;
  let isDestroyed = false;

  destroyRef.onDestroy(() => {
    isDestroyed = true;
    currentTracker = null;
  });

  const invokeCacheInvalidation = async (
    filters: readonly CacheInvalidationFilter[],
  ): Promise<void> => {
    if (filters.length === 0) {
      return;
    }
    const invalidationOptions = options?.invalidateCacheOptions;
    if (workerHttpClient) {
      await Promise.all(
        filters.map((filter) => workerHttpClient.invalidateCache(filter, invalidationOptions)),
      );
      return;
    }
    if (workerBackend) {
      await Promise.all(
        filters.map((filter) => workerBackend.invalidateCache(filter, invalidationOptions)),
      );
    }
  };

  const userOnSuccess = options?.onSuccess;
  const userOnError = options?.onError;
  const userOnSettled = options?.onSettled;
  const hasOnMutate = Boolean(options?.onMutate);

  const mutation = mutationSignal<TInput, TResult, TError, TContext>(
    async (input, { signal: abortSignal }) => {
      const tracker = currentTracker;
      const req = requestFactory(input);
      const {
        method = 'POST',
        url,
        worker: reqWorker,
        timeout: reqTimeout,
        context: reqContext,
        workerContext: reqWorkerContext,
        ...restRequest
      } = req;

      const effectiveWorker = reqWorker !== undefined ? reqWorker : options?.worker;
      const effectiveTimeout = reqTimeout !== undefined ? reqTimeout : options?.timeout;
      const { context: builtContext, workerContext: mergedWorkerContext } = buildMergedContext(
        options?.context,
        reqContext,
        options?.workerContext,
        reqWorkerContext,
        effectiveWorker,
        effectiveTimeout,
        abortSignal,
      );

      let response$: Observable<HttpResponse<TResult>>;
      if (workerHttpClient) {
        response$ = workerHttpClient.request(method, url, {
          ...restRequest,
          worker: effectiveWorker,
          timeout: effectiveTimeout,
          signal: abortSignal,
          workerContext: mergedWorkerContext,
          context: builtContext,
          observe: 'response',
        }) as Observable<HttpResponse<TResult>>;
      } else {
        response$ = httpClient!.request(method, url, {
          ...restRequest,
          context: builtContext,
          observe: 'response',
        } as Record<string, unknown>) as Observable<HttpResponse<TResult>>;
      }

      const response = await observableResponseToPromise(response$, abortSignal);
      if (abortSignal.aborted || !response) {
        return undefined as TResult;
      }

      const queued = isOfflineQueuedResponse(response);
      if (tracker) {
        tracker.queued = queued;
      }

      const body = response.body as TResult;
      const shouldInvalidate = !queued || (options?.invalidateCacheOnQueued ?? false);
      if (shouldInvalidate && options?.invalidateCache) {
        const filters = normalizeInvalidationFilters(options.invalidateCache, body, input);
        if (filters.length > 0 && !abortSignal.aborted) {
          await invokeCacheInvalidation(filters);
        }
      }

      return body;
    },
    {
      injector,
      browserOnly: options?.browserOnly,
      initialValue: options?.initialValue,
      equal: options?.equal,
      onMutate: options?.onMutate,
      onSuccess: (value, input, context) => {
        isQueuedSig.set(currentTracker?.queued ?? false);
        if (!userOnSuccess) {
          return;
        }
        if (hasOnMutate || userOnSuccess.length > 1) {
          userOnSuccess(value, input, context);
        } else {
          (userOnSuccess as (val: TResult) => void)(value);
        }
      },
      onError: (error, input, context) => {
        isQueuedSig.set(false);
        if (currentTracker) {
          currentTracker.hasError = true;
          currentTracker.error = error;
        }
        if (!userOnError) {
          return;
        }
        if (hasOnMutate || userOnError.length > 1) {
          userOnError(error, input, context);
        } else {
          (userOnError as (err: TError) => void)(error);
        }
      },
      onSettled: userOnSettled
        ? (value, error, input, context) => {
            if (hasOnMutate || userOnSettled.length > 2) {
              userOnSettled(value, error, input, context);
            } else {
              (userOnSettled as (val: TResult | undefined, err: TError | undefined) => void)(
                value,
                error,
              );
            }
          }
        : undefined,
    },
  );

  const runMutation = (
    input: TInput | undefined,
  ): { tracker: InvocationTracker; promise: Promise<TResult | undefined> } => {
    const tracker: InvocationTracker = {
      hasError: false,
      error: undefined,
      queued: false,
    };
    if (!isDestroyed) {
      isQueuedSig.set(false);
      currentTracker = tracker;
    }
    const promise = (mutation.mutate as (arg?: TInput) => Promise<TResult | undefined>)(input);
    return { tracker, promise };
  };

  const mutate = (input?: TInput): Promise<TResult | undefined> => {
    return runMutation(input).promise;
  };

  const mutateAsync = async (input?: TInput): Promise<TResult> => {
    const { tracker, promise } = runMutation(input);
    const result = await promise;
    if (tracker.hasError) {
      throw tracker.error;
    }
    return result as TResult;
  };

  const reset = (): void => {
    currentTracker = null;
    isQueuedSig.set(false);
    mutation.reset();
  };

  return {
    status: mutation.status,
    isPending: mutation.isPending,
    value: mutation.value,
    error: mutation.error,
    isQueued: isQueuedSig.asReadonly(),
    mutate: mutate as WorkerHttpMutation<TInput, TResult, TError>['mutate'],
    mutateAsync: mutateAsync as WorkerHttpMutation<TInput, TResult, TError>['mutateAsync'],
    reset,
  };
}
