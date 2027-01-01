import {
  DestroyRef,
  Injector,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  signal,
  untracked,
  type EffectRef,
  type Resource,
  type Signal,
  type WritableSignal,
} from '@angular/core';
import { isPlatformServer } from '@angular/common';
import {
  HttpBackend,
  type HttpContext,
  HttpParams,
  httpResource,
  type HttpResourceOptions,
  type HttpResourceRef,
  type HttpResourceRequest,
} from '@angular/common/http';

import {
  buildCanonicalRequestUrl,
  compileCacheInvalidationFilter,
  extractCacheTags,
} from '@angular-helpers/worker-http/interceptors';
import { getCompiledCacheInvalidationFilter } from './worker-http-backend';
import { isWorkerHttpBackend } from './worker-http-backend-capabilities';
import type { WorkerHttpResourceRefetchOptions } from './worker-http-backend.types';
import { mergeWorkerHttpContext } from './worker-http-context-utils';
import { WORKER_HTTP_RESOURCE_DEFAULTS_TOKEN, WORKER_TARGET } from './worker-http-tokens';

/**
 * Request configuration accepted by `workerHttpResource` reactive factories.
 * Extends Angular's `HttpResourceRequest` with typed worker routing, timeout,
 * and `workerContext` options.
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
  /**
   * Structured-clone-safe metadata entries forwarded into `SerializableRequest.context`
   * for worker and fallback interceptors (merged into `WORKER_HTTP_CONTEXT`).
   */
  workerContext?: Record<string, unknown>;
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
 * Identity helper for `WorkerHttpResourceOptions.placeholderData` that retains
 * the previously resolved value while the next request is loading or reloading.
 *
 * Mirrors TanStack Query's `keepPreviousData` helper for paginated and filtered views.
 *
 * @example
 * ```typescript
 * readonly items = workerHttpResource<Item[]>(
 *   () => `/api/items?page=${this.page()}`,
 *   { placeholderData: keepPreviousData },
 * );
 * ```
 */
export function keepPreviousData<T>(previousData: T | undefined): T | undefined {
  return previousData;
}

/**
 * Extended `HttpResourceRef` returned by `workerHttpResource`.
 * Preserves all Angular `HttpResourceRef` signals and methods while exposing
 * `isPlaceholderData` to indicate when `value()` is serving placeholder data.
 */
export interface WorkerHttpResourceRef<TResult> extends HttpResourceRef<TResult> {
  /**
   * Whether `value()` is currently serving placeholder data (from `placeholderData`
   * or `keepPreviousData`) while a request is loading or reloading.
   */
  readonly isPlaceholderData: Signal<boolean>;
  hasValue(
    this: TResult extends undefined ? this : never,
  ): this is WorkerHttpResourceRef<Exclude<TResult, undefined>>;
  hasValue(): boolean;
}

/**
 * Options accepted by `workerHttpResource`.
 * Extends Angular's `HttpResourceOptions` with typed worker routing, timeout,
 * context, `workerContext`, placeholder data, and declarative refetch options.
 */
export interface WorkerHttpResourceOptions<TResult, TRaw = unknown>
  extends HttpResourceOptions<TResult, TRaw>, WorkerHttpResourceRefetchOptions {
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
  /**
   * Structured-clone-safe metadata entries forwarded into `SerializableRequest.context`
   * for worker and fallback interceptors (merged into `WORKER_HTTP_CONTEXT`).
   */
  workerContext?: Record<string, unknown>;
  /**
   * Placeholder value or selector function shown while the resource is in
   * `'loading'` or `'reloading'` state. Pass `keepPreviousData` to retain
   * the previous response during pagination or filter changes, or pass
   * `undefined` explicitly to opt out of `withWorkerResourceDefaults({ keepPreviousData: true })`.
   */
  placeholderData?: TResult | ((previousData: TResult | undefined) => TResult | undefined);
}

interface TrackedResourceRequest {
  readonly rawUrl: string;
  readonly canonicalUrl: string;
  readonly worker: string | null;
  readonly tags: readonly string[];
}

function normalizeRequestParams(
  params: HttpResourceRequest['params'],
): Record<string, readonly string[]> | undefined {
  if (!params) {
    return undefined;
  }

  const normalized: Record<string, string[]> = {};
  if (params instanceof HttpParams) {
    for (const key of params.keys()) {
      const values = params.getAll(key);
      if (values) {
        normalized[key] = values;
      }
    }
    return normalized;
  }

  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) {
      normalized[key] = value.map(String);
    } else {
      normalized[key] = [String(value)];
    }
  }
  return normalized;
}

type HttpResourceDelegate<TRaw> = <TResult = TRaw>(
  request: () => HttpResourceRequest | undefined,
  options?: HttpResourceOptions<TResult, TRaw>,
) => HttpResourceRef<TResult | undefined>;

/**
 * Callable type of `workerHttpResource`, supporting JSON requests as well as
 * `.text()`, `.blob()`, and `.arrayBuffer()` sub-constructors matching Angular's
 * `HttpResourceFn`.
 */
export interface WorkerHttpResourceFn {
  /**
   * Creates an Angular `httpResource` pre-configured for `@angular-helpers/worker-http`
   * that parses responses as JSON and uses `defaultValue` while idle or loading.
   */
  <TResult = unknown>(
    request: WorkerHttpResourceRequestInput,
    options: WorkerHttpResourceOptions<TResult, unknown> & {
      defaultValue: NoInfer<TResult>;
    },
  ): WorkerHttpResourceRef<TResult>;
  /**
   * Creates an Angular `httpResource` pre-configured for `@angular-helpers/worker-http`
   * that parses responses as JSON.
   */
  <TResult = unknown>(
    request: WorkerHttpResourceRequestInput,
    options?: WorkerHttpResourceOptions<TResult, unknown>,
  ): WorkerHttpResourceRef<TResult | undefined>;

  /**
   * Creates a `workerHttpResource` that parses the response as plain text (`string`).
   */
  text: {
    <TResult = string>(
      request: WorkerHttpResourceRequestInput,
      options: WorkerHttpResourceOptions<TResult, string> & {
        defaultValue: NoInfer<TResult>;
      },
    ): WorkerHttpResourceRef<TResult>;
    <TResult = string>(
      request: WorkerHttpResourceRequestInput,
      options?: WorkerHttpResourceOptions<TResult, string>,
    ): WorkerHttpResourceRef<TResult | undefined>;
  };

  /**
   * Creates a `workerHttpResource` that parses the response as a `Blob`.
   */
  blob: {
    <TResult = Blob>(
      request: WorkerHttpResourceRequestInput,
      options: WorkerHttpResourceOptions<TResult, Blob> & {
        defaultValue: NoInfer<TResult>;
      },
    ): WorkerHttpResourceRef<TResult>;
    <TResult = Blob>(
      request: WorkerHttpResourceRequestInput,
      options?: WorkerHttpResourceOptions<TResult, Blob>,
    ): WorkerHttpResourceRef<TResult | undefined>;
  };

  /**
   * Creates a `workerHttpResource` that parses the response as an `ArrayBuffer`.
   */
  arrayBuffer: {
    <TResult = ArrayBuffer>(
      request: WorkerHttpResourceRequestInput,
      options: WorkerHttpResourceOptions<TResult, ArrayBuffer> & {
        defaultValue: NoInfer<TResult>;
      },
    ): WorkerHttpResourceRef<TResult>;
    <TResult = ArrayBuffer>(
      request: WorkerHttpResourceRequestInput,
      options?: WorkerHttpResourceOptions<TResult, ArrayBuffer>,
    ): WorkerHttpResourceRef<TResult | undefined>;
  };
}

function makeWorkerHttpResource<TRaw>(delegate: HttpResourceDelegate<TRaw>): {
  <TResult = TRaw>(
    request: WorkerHttpResourceRequestInput,
    options: WorkerHttpResourceOptions<TResult, TRaw> & {
      defaultValue: NoInfer<TResult>;
    },
  ): WorkerHttpResourceRef<TResult>;
  <TResult = TRaw>(
    request: WorkerHttpResourceRequestInput,
    options?: WorkerHttpResourceOptions<TResult, TRaw>,
  ): WorkerHttpResourceRef<TResult | undefined>;
} {
  function workerResource<TResult = TRaw>(
    request: WorkerHttpResourceRequestInput,
    options: WorkerHttpResourceOptions<TResult, TRaw> & {
      defaultValue: NoInfer<TResult>;
    },
  ): WorkerHttpResourceRef<TResult>;
  function workerResource<TResult = TRaw>(
    request: WorkerHttpResourceRequestInput,
    options?: WorkerHttpResourceOptions<TResult, TRaw>,
  ): WorkerHttpResourceRef<TResult | undefined>;
  function workerResource<TResult = TRaw>(
    request: WorkerHttpResourceRequestInput,
    options?: WorkerHttpResourceOptions<TResult, TRaw>,
  ): WorkerHttpResourceRef<TResult | undefined> {
    const hasExplicitPlaceholderData = options !== undefined && 'placeholderData' in options;
    const {
      worker,
      timeout,
      context,
      workerContext,
      placeholderData: optPlaceholderData,
      refetchOnInvalidate: optRefetchOnInvalidate,
      refetchOnWindowFocus: optRefetchOnWindowFocus,
      refetchOnReconnect: optRefetchOnReconnect,
      refetchInterval: optRefetchInterval,
      refetchIntervalInBackground: optRefetchIntervalInBackground,
      ...resourceOptions
    } = options ?? {};

    const injector = resourceOptions.injector ?? inject(Injector);
    const destroyRef = injector.get(DestroyRef);
    const httpBackend = injector.get(HttpBackend, null, { optional: true });
    const platformId = injector.get(PLATFORM_ID, null, { optional: true });
    const defaults = injector.get(WORKER_HTTP_RESOURCE_DEFAULTS_TOKEN, null, { optional: true });

    const effectivePlaceholderData = hasExplicitPlaceholderData
      ? optPlaceholderData
      : defaults?.keepPreviousData
        ? keepPreviousData<TResult>
        : undefined;

    const refetchOnInvalidate = optRefetchOnInvalidate ?? defaults?.refetchOnInvalidate ?? true;
    const refetchOnWindowFocus = optRefetchOnWindowFocus ?? defaults?.refetchOnWindowFocus ?? false;
    const refetchOnReconnect = optRefetchOnReconnect ?? defaults?.refetchOnReconnect ?? false;
    const refetchInterval = optRefetchInterval ?? defaults?.refetchInterval ?? false;
    const refetchIntervalInBackground =
      optRefetchIntervalInBackground ?? defaults?.refetchIntervalInBackground ?? false;

    const workerBackend = isWorkerHttpBackend(httpBackend) ? httpBackend : null;
    const isServer = platformId !== null && isPlatformServer(platformId);

    const reloadTick = signal(0);
    let pendingCacheBypass = false;
    let lastRequestHadCacheBypass = false;
    let latestRequest: TrackedResourceRequest | null = null;
    let destroyed = false;

    const requestFactory = (): HttpResourceRequest | undefined => {
      // Establish reactive dependency so one-shot cacheBypass reloads rebuild the HttpRequest.
      reloadTick();

      const resolved = typeof request === 'function' ? request() : request;
      if (resolved === undefined) {
        pendingCacheBypass = false;
        lastRequestHadCacheBypass = false;
        latestRequest = null;
        return undefined;
      }

      const useCacheBypass = pendingCacheBypass;
      pendingCacheBypass = false;

      if (typeof resolved === 'string') {
        const {
          context: builtContext,
          workerContext: mergedWorkerCtx,
          injectedCacheBypass,
        } = mergeWorkerHttpContext({
          baseContext: context,
          baseWorkerContext: workerContext,
          worker,
          timeout,
          cacheBypass: useCacheBypass,
        });
        lastRequestHadCacheBypass = injectedCacheBypass;

        const explicitWorker = builtContext.get(WORKER_TARGET);
        const effectiveWorker = workerBackend
          ? workerBackend.resolveWorkerTarget(resolved, explicitWorker)
          : explicitWorker;

        latestRequest = {
          rawUrl: resolved,
          canonicalUrl: buildCanonicalRequestUrl(resolved),
          worker: effectiveWorker,
          tags: extractCacheTags(mergedWorkerCtx),
        };

        return {
          url: resolved,
          context: builtContext,
        };
      }

      const {
        worker: reqWorker,
        timeout: reqTimeout,
        context: reqContext,
        workerContext: reqWorkerContext,
        ...restRequest
      } = resolved;

      const effectiveWorkerOpt = reqWorker !== undefined ? reqWorker : worker;
      const effectiveTimeout = reqTimeout !== undefined ? reqTimeout : timeout;
      const {
        context: builtContext,
        workerContext: mergedWorkerCtx,
        injectedCacheBypass,
      } = mergeWorkerHttpContext({
        baseContext: context,
        requestContext: reqContext,
        baseWorkerContext: workerContext,
        requestWorkerContext: reqWorkerContext,
        worker: effectiveWorkerOpt,
        timeout: effectiveTimeout,
        cacheBypass: useCacheBypass,
      });
      lastRequestHadCacheBypass = injectedCacheBypass;

      const explicitWorker = builtContext.get(WORKER_TARGET);
      const effectiveWorker = workerBackend
        ? workerBackend.resolveWorkerTarget(restRequest.url, explicitWorker)
        : explicitWorker;

      latestRequest = {
        rawUrl: restRequest.url,
        canonicalUrl: buildCanonicalRequestUrl(
          restRequest.url,
          normalizeRequestParams(restRequest.params),
        ),
        worker: effectiveWorker,
        tags: extractCacheTags(mergedWorkerCtx),
      };

      return {
        ...restRequest,
        context: builtContext,
      };
    };

    const resourceRef = delegate<TResult>(requestFactory, resourceOptions);

    const isResourceActive = (): boolean => {
      if (destroyed || latestRequest === null) {
        return false;
      }
      if (typeof request === 'function') {
        return untracked(() => request()) !== undefined;
      }
      return true;
    };

    const originalReload = resourceRef.reload.bind(resourceRef);
    resourceRef.reload = (): boolean => {
      if (lastRequestHadCacheBypass) {
        if (destroyed) {
          return false;
        }
        const current = typeof request === 'function' ? untracked(() => request()) : request;
        if (current === undefined) {
          return false;
        }
        pendingCacheBypass = false;
        reloadTick.update((n) => n + 1);
        return true;
      }
      return originalReload();
    };

    const triggerCacheBypassReload = (): boolean => {
      if (!isResourceActive()) {
        return false;
      }
      if (pendingCacheBypass || untracked(() => resourceRef.isLoading())) {
        return false;
      }
      pendingCacheBypass = true;
      reloadTick.update((n) => n + 1);
      return true;
    };

    const cleanups: Array<() => void> = [];
    let returnedRef: WorkerHttpResourceRef<TResult | undefined> | undefined;

    if (refetchOnInvalidate && workerBackend) {
      let invalidationReloadScheduled = false;

      const scheduleInvalidationReload = (): void => {
        if (invalidationReloadScheduled) {
          return;
        }
        invalidationReloadScheduled = true;
        queueMicrotask(() => {
          invalidationReloadScheduled = false;
          if (!isResourceActive()) {
            return;
          }
          (returnedRef ?? resourceRef).reload();
        });
      };

      const sub = workerBackend.cacheInvalidations$.subscribe((event) => {
        if (!isResourceActive() || latestRequest === null) {
          return;
        }
        if (event.worker !== undefined) {
          const matchesWorker =
            event.worker === '*'
              ? latestRequest.worker === null || latestRequest.worker === '*'
              : latestRequest.worker === event.worker;
          if (!matchesWorker) {
            return;
          }
        }

        const compiled =
          getCompiledCacheInvalidationFilter(event) ?? compileCacheInvalidationFilter(event.filter);
        if (
          compiled.matches({
            url: latestRequest.canonicalUrl,
            rawUrl: latestRequest.rawUrl,
            tags: latestRequest.tags,
          })
        ) {
          scheduleInvalidationReload();
        }
      });
      cleanups.push(() => {
        invalidationReloadScheduled = false;
        sub.unsubscribe();
      });
    }

    if (!isServer) {
      const win = typeof window !== 'undefined' ? window : null;
      const doc = typeof document !== 'undefined' ? document : null;

      if (refetchOnWindowFocus) {
        let focusRefetchPending = false;

        const triggerFocusReload = (): void => {
          if (focusRefetchPending) {
            if (pendingCacheBypass || untracked(() => resourceRef.isLoading())) {
              return;
            }
            focusRefetchPending = false;
          }
          if (triggerCacheBypassReload()) {
            focusRefetchPending = true;
          }
        };

        if (win && typeof win.addEventListener === 'function') {
          const onFocus = (): void => {
            triggerFocusReload();
          };
          const onBlur = (): void => {
            focusRefetchPending = false;
          };
          win.addEventListener('focus', onFocus);
          win.addEventListener('blur', onBlur);
          cleanups.push(() => {
            win.removeEventListener('focus', onFocus);
            win.removeEventListener('blur', onBlur);
          });
        }

        if (doc && typeof doc.addEventListener === 'function') {
          const onVisibilityChange = (): void => {
            if (doc.visibilityState === 'hidden') {
              focusRefetchPending = false;
              return;
            }
            if (doc.visibilityState === 'visible') {
              triggerFocusReload();
            }
          };
          doc.addEventListener('visibilitychange', onVisibilityChange);
          cleanups.push(() => doc.removeEventListener('visibilitychange', onVisibilityChange));
        }
      }

      if (refetchOnReconnect && win && typeof win.addEventListener === 'function') {
        const onOnline = (): void => {
          triggerCacheBypassReload();
        };
        win.addEventListener('online', onOnline);
        cleanups.push(() => win.removeEventListener('online', onOnline));
      }

      if (
        typeof refetchInterval === 'number' &&
        Number.isFinite(refetchInterval) &&
        refetchInterval > 0
      ) {
        const timerId = setInterval(() => {
          if (!refetchIntervalInBackground && doc?.visibilityState === 'hidden') {
            return;
          }
          triggerCacheBypassReload();
        }, refetchInterval);
        cleanups.push(() => clearInterval(timerId));
      }
    }

    destroyRef.onDestroy(() => {
      destroyed = true;
      for (const cleanup of cleanups) {
        cleanup();
      }
      cleanups.length = 0;
    });

    if (effectivePlaceholderData === undefined) {
      const isPlaceholderData = computed(() => false);
      const wrappedNoPlaceholder = Object.assign(
        {
          value: resourceRef.value,
          status: resourceRef.status,
          error: resourceRef.error,
          isLoading: resourceRef.isLoading,
          headers: resourceRef.headers,
          statusCode: resourceRef.statusCode,
          progress: resourceRef.progress,
          isPlaceholderData,
          hasValue: resourceRef.hasValue.bind(resourceRef) as WorkerHttpResourceRef<
            TResult | undefined
          >['hasValue'],
          reload: resourceRef.reload.bind(resourceRef),
          set: resourceRef.set.bind(resourceRef),
          update: resourceRef.update.bind(resourceRef),
          asReadonly: resourceRef.asReadonly.bind(resourceRef),
          destroy: resourceRef.destroy.bind(resourceRef),
        },
        'snapshot' in resourceRef ? { snapshot: resourceRef.snapshot } : {},
      ) as WorkerHttpResourceRef<TResult | undefined>;
      returnedRef = wrappedNoPlaceholder;
      return wrappedNoPlaceholder;
    }

    let lastResolvedValue: TResult | undefined;

    const placeholderState = computed<{ active: true; value: TResult } | { active: false }>(() => {
      const status = resourceRef.status();
      if (status === 'resolved' || status === 'local') {
        lastResolvedValue = resourceRef.value();
        return { active: false };
      }
      if (status === 'idle' || status === 'error') {
        lastResolvedValue = undefined;
        return { active: false };
      }
      // status === 'loading' || status === 'reloading'
      const candidate =
        typeof effectivePlaceholderData === 'function'
          ? (
              effectivePlaceholderData as (previousData: TResult | undefined) => TResult | undefined
            )(lastResolvedValue)
          : effectivePlaceholderData;
      if (candidate !== undefined) {
        return { active: true, value: candidate };
      }
      return { active: false };
    });

    const trackerEffect: EffectRef = effect(
      () => {
        placeholderState();
      },
      { injector },
    );
    const cleanupPlaceholder = (): void => {
      trackerEffect.destroy();
      lastResolvedValue = undefined;
    };
    cleanups.push(cleanupPlaceholder);

    const isPlaceholderData = computed(() => placeholderState().active);

    const readonlyValue = computed<TResult | undefined>(() => {
      const state = placeholderState();
      if (state.active) {
        return state.value;
      }
      return resourceRef.value();
    });

    const writableValue = Object.assign(
      computed<TResult | undefined>(() => readonlyValue()),
      {
        set: (value: TResult | undefined): void => {
          resourceRef.set(value as TResult);
        },
        update: (updater: (value: TResult | undefined) => TResult | undefined): void => {
          const next = updater(untracked(readonlyValue));
          resourceRef.set(next as TResult);
        },
        asReadonly: (): Signal<TResult | undefined> => readonlyValue,
      },
    ) as WritableSignal<TResult | undefined>;

    const hasValue = ((): boolean => {
      if (placeholderState().active) {
        return true;
      }
      return resourceRef.hasValue();
    }) as WorkerHttpResourceRef<TResult | undefined>['hasValue'];

    const wrappedRef = Object.assign(
      {
        value: writableValue,
        status: resourceRef.status,
        error: resourceRef.error,
        isLoading: resourceRef.isLoading,
        headers: resourceRef.headers,
        statusCode: resourceRef.statusCode,
        progress: resourceRef.progress,
        isPlaceholderData,
        hasValue,
        reload: resourceRef.reload.bind(resourceRef),
        set: (value: TResult | undefined): void => {
          resourceRef.set(value as TResult);
        },
        update: (updater: (value: TResult | undefined) => TResult | undefined): void => {
          const next = updater(untracked(readonlyValue));
          resourceRef.set(next as TResult);
        },
        asReadonly: (): Resource<TResult | undefined> => {
          const baseReadonly = resourceRef.asReadonly();
          return Object.assign(
            {
              value: readonlyValue,
              status: resourceRef.status,
              error: resourceRef.error,
              isLoading: resourceRef.isLoading,
              hasValue,
            },
            'snapshot' in baseReadonly ? { snapshot: baseReadonly.snapshot } : {},
          ) as Resource<TResult | undefined>;
        },
        destroy: (): void => {
          cleanupPlaceholder();
          resourceRef.destroy();
        },
      },
      'snapshot' in resourceRef ? { snapshot: resourceRef.snapshot } : {},
    ) as WorkerHttpResourceRef<TResult | undefined>;

    returnedRef = wrappedRef;
    return wrappedRef;
  }

  return workerResource;
}

/**
 * Creates an Angular `httpResource` pre-configured for `@angular-helpers/worker-http`.
 *
 * Automatically merges `WORKER_TARGET`, `WORKER_HTTP_TIMEOUT`, and `WORKER_HTTP_CONTEXT`
 * into a fresh `HttpContext` without mutating any caller-supplied context, while
 * supporting automatic refetching on cache invalidation, window focus, network
 * reconnect, and polling intervals.
 *
 * Data is parsed as JSON by default — use `workerHttpResource.text()`,
 * `workerHttpResource.blob()`, or `workerHttpResource.arrayBuffer()` for other
 * response formats.
 *
 * @example
 * ```typescript
 * readonly users = workerHttpResource<User[]>('/api/users', {
 *   worker: 'http',
 *   timeout: 5000,
 *   workerContext: { cacheTags: ['users'] },
 *   refetchOnWindowFocus: true,
 * });
 *
 * readonly readme = workerHttpResource.text('/assets/README.md', {
 *   worker: 'http',
 *   defaultValue: '',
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
export const workerHttpResource: WorkerHttpResourceFn = Object.assign(
  makeWorkerHttpResource<unknown>(httpResource),
  {
    text: makeWorkerHttpResource<string>(httpResource.text),
    blob: makeWorkerHttpResource<Blob>(httpResource.blob),
    arrayBuffer: makeWorkerHttpResource<ArrayBuffer>(httpResource.arrayBuffer),
  },
);
