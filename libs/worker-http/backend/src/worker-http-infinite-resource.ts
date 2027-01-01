import {
  assertInInjectionContext,
  computed,
  DestroyRef,
  effect,
  inject,
  Injector,
  PLATFORM_ID,
  signal,
  untracked,
  type Signal,
} from '@angular/core';
import { isPlatformServer } from '@angular/common';
import {
  HttpBackend,
  HttpClient,
  HttpParams,
  type HttpContext,
  type HttpResourceRequest,
} from '@angular/common/http';
import type { Observable, Subscription } from 'rxjs';

import {
  buildCanonicalRequestUrl,
  compileCacheInvalidationFilter,
  extractCacheTags,
} from '@angular-helpers/worker-http/interceptors';

import { isWorkerHttpBackend } from './worker-http-backend-capabilities';
import type { WorkerHttpResourceRefetchOptions } from './worker-http-backend.types';
import { WorkerHttpClient } from './worker-http-client';
import { mergeWorkerHttpContext } from './worker-http-context-utils';
import type { WorkerHttpResourceRequest } from './worker-http-resource';
import { WORKER_HTTP_RESOURCE_DEFAULTS_TOKEN, WORKER_TARGET } from './worker-http-tokens';

/**
 * Lifecycle status of a `workerHttpInfiniteResource`.
 */
export type WorkerHttpInfiniteResourceStatus =
  | 'idle'
  | 'loading'
  | 'reloading'
  | 'resolved'
  | 'error';

/**
 * Reactive request factory for `workerHttpInfiniteResource`.
 * Receives the current `pageParam` and returns a URL string, a
 * `WorkerHttpResourceRequest`, or `undefined` to keep the resource idle.
 */
export type WorkerHttpInfiniteResourceRequestFactory<TPageParam> = (
  pageParam: TPageParam,
) => string | WorkerHttpResourceRequest | undefined;

/**
 * Options accepted by `workerHttpInfiniteResource`.
 */
export interface WorkerHttpInfiniteResourceOptions<
  TPage,
  TPageParam,
> extends WorkerHttpResourceRefetchOptions {
  /** Page parameter used to fetch the initial page. */
  initialPageParam: TPageParam;
  /**
   * Computes the page parameter for the next page from the most recently loaded page.
   * Return `undefined` or `null` when no additional pages exist.
   */
  getNextPageParam: (
    lastPage: TPage,
    allPages: readonly TPage[],
    lastPageParam: TPageParam,
    allPageParams: readonly TPageParam[],
  ) => TPageParam | null | undefined;
  /**
   * Optional function to compute the page parameter for a previous page (bidirectional
   * pagination or sliding-window back-navigation). Return `undefined` or `null` when
   * no previous page exists.
   */
  getPreviousPageParam?: (
    firstPage: TPage,
    allPages: readonly TPage[],
    firstPageParam: TPageParam,
    allPageParams: readonly TPageParam[],
  ) => TPageParam | null | undefined;
  /**
   * Maximum number of pages retained in memory (sliding window).
   * When exceeded, appending a next page trims from the start and prepending a
   * previous page trims from the end.
   */
  maxPages?: number;
  /**
   * Optional parser/transformer applied to each raw response body before storing
   * the page in `pages()`.
   */
  parse?: (raw: unknown) => TPage;
  /** Target worker ID. Overrides URL-pattern routing for requests made by this resource. */
  worker?: string | null;
  /**
   * Per-request timeout in milliseconds. Overrides the transport-level
   * `requestTimeout` for requests made by this resource. `0` or non-finite
   * disables the timeout.
   */
  timeout?: number;
  /**
   * Optional external `AbortSignal` linked to every in-flight page fetch.
   */
  signal?: AbortSignal;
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
   * Explicit `Injector` to use when calling `workerHttpInfiniteResource` outside
   * an Angular injection context.
   */
  injector?: Injector;
}

/**
 * Reactive handle returned by `workerHttpInfiniteResource`.
 */
export interface WorkerHttpInfiniteResourceRef<TPage, TPageParam> {
  /** Ordered list of currently retained pages. */
  readonly pages: Signal<readonly TPage[]>;
  /** Ordered list of page parameters corresponding 1:1 with `pages()`. */
  readonly pageParams: Signal<readonly TPageParam[]>;
  /** Current lifecycle status of the infinite resource. */
  readonly status: Signal<WorkerHttpInfiniteResourceStatus>;
  /** Latest error thrown while fetching or revalidating a page, if any. */
  readonly error: Signal<unknown>;
  /** Whether the initial load or a full sequential revalidation is in progress. */
  readonly isLoading: Signal<boolean>;
  /** Whether `fetchNextPage()` is currently in flight. */
  readonly isFetchingNextPage: Signal<boolean>;
  /** Whether `fetchPreviousPage()` is currently in flight. */
  readonly isFetchingPreviousPage: Signal<boolean>;
  /** Whether `getNextPageParam` yields another page parameter. */
  readonly hasNextPage: Signal<boolean>;
  /** Whether `getPreviousPageParam` yields a previous page parameter. */
  readonly hasPreviousPage: Signal<boolean>;
  /** Fetches and appends the next page if `hasNextPage()` is `true`. */
  fetchNextPage(): Promise<void>;
  /** Fetches and prepends the previous page if `hasPreviousPage()` is `true`. */
  fetchPreviousPage(): Promise<void>;
  /**
   * Sequentially revalidates all currently loaded pages (or fetches the initial
   * page if none are loaded) and updates `pages()` atomically.
   */
  reload(): Promise<void>;
  /**
   * Cancels all in-flight page fetches and resets the resource back to `'idle'`
   * with empty `pages()` and `pageParams()`.
   */
  reset(): void;
}

interface TrackedPageRequest {
  readonly rawUrl: string;
  readonly canonicalUrl: string;
  readonly worker: string | null;
  readonly tags: readonly string[];
}

interface PageFetchResult<TPage> {
  readonly aborted: boolean;
  readonly page?: TPage;
  readonly tracked?: TrackedPageRequest;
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

function isDefinedPageParam<TPageParam>(param: TPageParam | null | undefined): param is TPageParam {
  return param !== undefined && param !== null;
}

function normalizeMaxPages(maxPages: number | undefined): number | undefined {
  if (typeof maxPages !== 'number' || !Number.isFinite(maxPages) || maxPages < 1) {
    return undefined;
  }
  return Math.floor(maxPages);
}

function observableBodyToPromise<T>(
  source: Observable<T>,
  abortSignal: AbortSignal,
): Promise<{ aborted: true } | { aborted: false; value: T }> {
  if (abortSignal.aborted) {
    return Promise.resolve({ aborted: true });
  }

  return new Promise<{ aborted: true } | { aborted: false; value: T }>((resolve, reject) => {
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
      finish(() => resolve({ aborted: true }));
    };

    abortSignal.addEventListener('abort', onAbort, { once: true });

    const sub = source.subscribe({
      next: (value) => finish(() => resolve({ aborted: false, value })),
      error: (err: unknown) => {
        if (abortSignal.aborted) {
          finish(() => resolve({ aborted: true }));
          return;
        }
        finish(() => reject(err));
      },
      complete: () => finish(() => resolve({ aborted: true })),
    });

    if (settled) {
      sub.unsubscribe();
    } else {
      subscription = sub;
    }
  });
}

/**
 * Creates a standalone, signal-driven infinite pagination resource wired to
 * `WorkerHttpClient`, `WorkerHttpBackend.cacheInvalidations$`, and
 * `WORKER_HTTP_RESOURCE_DEFAULTS_TOKEN`.
 *
 * Supports cursor and offset pagination, optional bidirectional `getPreviousPageParam`,
 * optional `maxPages` sliding-window retention, automatic cancellation via
 * `AbortController` on filter changes / `reset()` / `DestroyRef` cleanup, sequential
 * atomic revalidation on cache invalidations, and SSR-safe browser refetch triggers.
 *
 * @example
 * ```typescript
 * readonly query = signal('angular');
 *
 * readonly feed = workerHttpInfiniteResource<FeedPage, string | null>(
 *   (cursor) => {
 *     const q = this.query();
 *     return q
 *       ? {
 *           url: '/api/feed',
 *           params: cursor ? { q, cursor } : { q },
 *           worker: 'http',
 *           workerContext: { cacheTags: ['feed'] },
 *         }
 *       : undefined;
 *   },
 *   {
 *     initialPageParam: null,
 *     getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
 *   },
 * );
 * ```
 */
export function workerHttpInfiniteResource<TPage, TPageParam>(
  requestFactory: WorkerHttpInfiniteResourceRequestFactory<TPageParam>,
  options: WorkerHttpInfiniteResourceOptions<TPage, TPageParam>,
): WorkerHttpInfiniteResourceRef<TPage, TPageParam> {
  if (!options.injector) {
    assertInInjectionContext(workerHttpInfiniteResource);
  }

  const {
    initialPageParam,
    getNextPageParam,
    getPreviousPageParam,
    maxPages: rawMaxPages,
    parse,
    worker,
    timeout,
    signal: externalSignal,
    context,
    workerContext,
    injector: optInjector,
    refetchOnInvalidate: optRefetchOnInvalidate,
    refetchOnWindowFocus: optRefetchOnWindowFocus,
    refetchOnReconnect: optRefetchOnReconnect,
    refetchInterval: optRefetchInterval,
    refetchIntervalInBackground: optRefetchIntervalInBackground,
  } = options;

  const maxPages = normalizeMaxPages(rawMaxPages);
  const injector = optInjector ?? inject(Injector);
  const destroyRef = injector.get(DestroyRef);
  const workerHttpClient = injector.get(WorkerHttpClient, null, { optional: true });
  const httpClient = workerHttpClient ? null : injector.get(HttpClient);
  const httpBackend = injector.get(HttpBackend, null, { optional: true });
  const platformId = injector.get(PLATFORM_ID, null, { optional: true });
  const defaults = injector.get(WORKER_HTTP_RESOURCE_DEFAULTS_TOKEN, null, { optional: true });

  const refetchOnInvalidate = optRefetchOnInvalidate ?? defaults?.refetchOnInvalidate ?? true;
  const refetchOnWindowFocus = optRefetchOnWindowFocus ?? defaults?.refetchOnWindowFocus ?? false;
  const refetchOnReconnect = optRefetchOnReconnect ?? defaults?.refetchOnReconnect ?? false;
  const refetchInterval = optRefetchInterval ?? defaults?.refetchInterval ?? false;
  const refetchIntervalInBackground =
    optRefetchIntervalInBackground ?? defaults?.refetchIntervalInBackground ?? false;

  const workerBackend = isWorkerHttpBackend(httpBackend) ? httpBackend : null;
  const isServer = platformId !== null && isPlatformServer(platformId);

  const pagesSig = signal<readonly TPage[]>([]);
  const pageParamsSig = signal<readonly TPageParam[]>([]);
  const statusSig = signal<WorkerHttpInfiniteResourceStatus>('idle');
  const errorSig = signal<unknown>(undefined);
  const isFetchingNextPageSig = signal(false);
  const isFetchingPreviousPageSig = signal(false);

  const isLoadingSig = computed(() => {
    const s = statusSig();
    return s === 'loading' || s === 'reloading';
  });

  const hasNextPageSig = computed(() => {
    const currentPages = pagesSig();
    const currentParams = pageParamsSig();
    if (currentPages.length === 0 || currentParams.length === 0) {
      return false;
    }
    const nextParam = getNextPageParam(
      currentPages[currentPages.length - 1],
      currentPages,
      currentParams[currentParams.length - 1],
      currentParams,
    );
    return isDefinedPageParam(nextParam);
  });

  const hasPreviousPageSig = computed(() => {
    if (!getPreviousPageParam) {
      return false;
    }
    const currentPages = pagesSig();
    const currentParams = pageParamsSig();
    if (currentPages.length === 0 || currentParams.length === 0) {
      return false;
    }
    const prevParam = getPreviousPageParam(
      currentPages[0],
      currentPages,
      currentParams[0],
      currentParams,
    );
    return isDefinedPageParam(prevParam);
  });

  let trackedPages: TrackedPageRequest[] = [];
  let generation = 0;
  let destroyed = false;
  const activeControllers = new Set<AbortController>();

  const abortAllActive = (): void => {
    for (const controller of activeControllers) {
      controller.abort();
    }
    activeControllers.clear();
  };

  const executePageRequest = async (
    resolved: string | WorkerHttpResourceRequest,
    cacheBypass: boolean,
  ): Promise<PageFetchResult<TPage>> => {
    const controller = new AbortController();
    activeControllers.add(controller);

    let detachExternal: (() => void) | null = null;
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort(externalSignal.reason);
      } else {
        const onExternalAbort = (): void => {
          controller.abort(externalSignal.reason);
        };
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
        detachExternal = () => externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }

    try {
      if (controller.signal.aborted) {
        return { aborted: true };
      }

      let method = 'GET';
      let url: string;
      let effectiveWorkerOpt: string | null | undefined = worker;
      let effectiveTimeout: number | undefined = timeout;
      let reqContext: HttpContext | undefined;
      let reqWorkerContext: Record<string, unknown> | undefined;
      let restRequest: Record<string, unknown> = {};
      let rawParams: HttpResourceRequest['params'];

      if (typeof resolved === 'string') {
        url = resolved;
      } else {
        const {
          method: reqMethod,
          url: reqUrl,
          worker: reqWorker,
          timeout: reqTimeout,
          context: requestCtx,
          workerContext: requestWorkerCtx,
          ...rest
        } = resolved;
        method = reqMethod ?? 'GET';
        url = reqUrl;
        effectiveWorkerOpt = reqWorker !== undefined ? reqWorker : worker;
        effectiveTimeout = reqTimeout !== undefined ? reqTimeout : timeout;
        reqContext = requestCtx;
        reqWorkerContext = requestWorkerCtx;
        rawParams = rest.params;
        restRequest = rest as Record<string, unknown>;
      }

      const { context: builtContext, workerContext: mergedWorkerContext } = mergeWorkerHttpContext({
        baseContext: context,
        requestContext: reqContext,
        baseWorkerContext: workerContext,
        requestWorkerContext: reqWorkerContext,
        worker: effectiveWorkerOpt,
        timeout: effectiveTimeout,
        cacheBypass,
        signal: controller.signal,
      });

      const explicitWorker = builtContext.get(WORKER_TARGET);
      const effectiveWorker = workerBackend
        ? workerBackend.resolveWorkerTarget(url, explicitWorker)
        : explicitWorker;

      const tracked: TrackedPageRequest = {
        rawUrl: url,
        canonicalUrl: buildCanonicalRequestUrl(url, normalizeRequestParams(rawParams)),
        worker: effectiveWorker,
        tags: extractCacheTags(mergedWorkerContext),
      };

      let body$: Observable<unknown>;
      if (workerHttpClient) {
        body$ = workerHttpClient.request(method, url, {
          ...restRequest,
          worker: effectiveWorkerOpt,
          timeout: effectiveTimeout,
          signal: controller.signal,
          workerContext: mergedWorkerContext,
          context: builtContext,
          observe: 'body',
        });
      } else {
        body$ = httpClient!.request(method, url, {
          ...restRequest,
          context: builtContext,
          observe: 'body',
        });
      }

      const outcome = await observableBodyToPromise(body$, controller.signal);
      if (outcome.aborted) {
        return { aborted: true };
      }

      const page = parse ? parse(outcome.value) : (outcome.value as TPage);
      return { aborted: false, page, tracked };
    } finally {
      detachExternal?.();
      activeControllers.delete(controller);
    }
  };

  const resetToIdle = (): void => {
    generation += 1;
    abortAllActive();
    trackedPages = [];
    pagesSig.set([]);
    pageParamsSig.set([]);
    errorSig.set(undefined);
    isFetchingNextPageSig.set(false);
    isFetchingPreviousPageSig.set(false);
    statusSig.set('idle');
  };

  const loadInitialPage = async (
    resolved: string | WorkerHttpResourceRequest,
    cacheBypass: boolean,
  ): Promise<void> => {
    if (destroyed) {
      return;
    }
    const currentGen = ++generation;
    abortAllActive();
    trackedPages = [];
    pagesSig.set([]);
    pageParamsSig.set([]);
    errorSig.set(undefined);
    isFetchingNextPageSig.set(false);
    isFetchingPreviousPageSig.set(false);
    statusSig.set('loading');

    try {
      const result = await executePageRequest(resolved, cacheBypass);
      if (destroyed || currentGen !== generation || result.aborted) {
        return;
      }
      trackedPages = [result.tracked!];
      pagesSig.set([result.page as TPage]);
      pageParamsSig.set([initialPageParam]);
      errorSig.set(undefined);
      statusSig.set('resolved');
    } catch (err: unknown) {
      if (destroyed || currentGen !== generation) {
        return;
      }
      errorSig.set(err);
      statusSig.set('error');
    }
  };

  const revalidatePages = async (cacheBypass: boolean): Promise<void> => {
    if (destroyed) {
      return;
    }

    const existingParams = untracked(pageParamsSig);
    if (existingParams.length === 0) {
      const initialResolved = untracked(() => requestFactory(initialPageParam));
      if (initialResolved === undefined) {
        resetToIdle();
        return;
      }
      await loadInitialPage(initialResolved, cacheBypass);
      return;
    }

    const targetPageCount = existingParams.length;
    const firstParam = existingParams[0];
    const firstResolved = untracked(() => requestFactory(firstParam));
    if (firstResolved === undefined) {
      resetToIdle();
      return;
    }

    const currentGen = ++generation;
    abortAllActive();
    errorSig.set(undefined);
    isFetchingNextPageSig.set(false);
    isFetchingPreviousPageSig.set(false);
    statusSig.set('reloading');

    const nextPages: TPage[] = [];
    const nextParams: TPageParam[] = [];
    const nextTracked: TrackedPageRequest[] = [];

    try {
      let currentParam: TPageParam = firstParam;
      let currentResolved: string | WorkerHttpResourceRequest | undefined = firstResolved;

      for (let i = 0; i < targetPageCount; i++) {
        if (currentResolved === undefined) {
          break;
        }
        const result = await executePageRequest(currentResolved, cacheBypass);
        if (destroyed || currentGen !== generation || result.aborted) {
          return;
        }

        nextPages.push(result.page as TPage);
        nextParams.push(currentParam);
        nextTracked.push(result.tracked!);

        if (i + 1 < targetPageCount) {
          const computedNext = getNextPageParam(
            nextPages[nextPages.length - 1],
            nextPages,
            nextParams[nextParams.length - 1],
            nextParams,
          );
          if (!isDefinedPageParam(computedNext)) {
            break;
          }
          currentParam = computedNext;
          currentResolved = untracked(() => requestFactory(currentParam));
        }
      }

      if (destroyed || currentGen !== generation) {
        return;
      }

      trackedPages = nextTracked;
      pagesSig.set(nextPages);
      pageParamsSig.set(nextParams);
      errorSig.set(undefined);
      statusSig.set('resolved');
    } catch (err: unknown) {
      if (destroyed || currentGen !== generation) {
        return;
      }
      errorSig.set(err);
      statusSig.set('error');
    }
  };

  const fetchNextPage = async (): Promise<void> => {
    if (destroyed || untracked(isLoadingSig) || untracked(isFetchingNextPageSig)) {
      return;
    }

    const currentPages = untracked(pagesSig);
    const currentParams = untracked(pageParamsSig);
    if (currentPages.length === 0 || currentParams.length === 0) {
      return;
    }

    const nextParam = getNextPageParam(
      currentPages[currentPages.length - 1],
      currentPages,
      currentParams[currentParams.length - 1],
      currentParams,
    );
    if (!isDefinedPageParam(nextParam)) {
      return;
    }

    const resolved = untracked(() => requestFactory(nextParam));
    if (resolved === undefined) {
      return;
    }

    const currentGen = generation;
    isFetchingNextPageSig.set(true);
    errorSig.set(undefined);

    try {
      const result = await executePageRequest(resolved, false);
      if (destroyed || currentGen !== generation || result.aborted) {
        return;
      }

      let updatedPages = [...untracked(pagesSig), result.page as TPage];
      let updatedParams = [...untracked(pageParamsSig), nextParam];
      let updatedTracked = [...trackedPages, result.tracked!];

      if (maxPages !== undefined && updatedPages.length > maxPages) {
        const trimStart = updatedPages.length - maxPages;
        updatedPages = updatedPages.slice(trimStart);
        updatedParams = updatedParams.slice(trimStart);
        updatedTracked = updatedTracked.slice(trimStart);
      }

      trackedPages = updatedTracked;
      pagesSig.set(updatedPages);
      pageParamsSig.set(updatedParams);
      errorSig.set(undefined);
      statusSig.set('resolved');
    } catch (err: unknown) {
      if (destroyed || currentGen !== generation) {
        return;
      }
      errorSig.set(err);
      statusSig.set('error');
    } finally {
      if (!destroyed && currentGen === generation) {
        isFetchingNextPageSig.set(false);
      }
    }
  };

  const fetchPreviousPage = async (): Promise<void> => {
    if (
      destroyed ||
      !getPreviousPageParam ||
      untracked(isLoadingSig) ||
      untracked(isFetchingPreviousPageSig)
    ) {
      return;
    }

    const currentPages = untracked(pagesSig);
    const currentParams = untracked(pageParamsSig);
    if (currentPages.length === 0 || currentParams.length === 0) {
      return;
    }

    const prevParam = getPreviousPageParam(
      currentPages[0],
      currentPages,
      currentParams[0],
      currentParams,
    );
    if (!isDefinedPageParam(prevParam)) {
      return;
    }

    const resolved = untracked(() => requestFactory(prevParam));
    if (resolved === undefined) {
      return;
    }

    const currentGen = generation;
    isFetchingPreviousPageSig.set(true);
    errorSig.set(undefined);

    try {
      const result = await executePageRequest(resolved, false);
      if (destroyed || currentGen !== generation || result.aborted) {
        return;
      }

      let updatedPages = [result.page as TPage, ...untracked(pagesSig)];
      let updatedParams = [prevParam, ...untracked(pageParamsSig)];
      let updatedTracked = [result.tracked!, ...trackedPages];

      if (maxPages !== undefined && updatedPages.length > maxPages) {
        updatedPages = updatedPages.slice(0, maxPages);
        updatedParams = updatedParams.slice(0, maxPages);
        updatedTracked = updatedTracked.slice(0, maxPages);
      }

      trackedPages = updatedTracked;
      pagesSig.set(updatedPages);
      pageParamsSig.set(updatedParams);
      errorSig.set(undefined);
      statusSig.set('resolved');
    } catch (err: unknown) {
      if (destroyed || currentGen !== generation) {
        return;
      }
      errorSig.set(err);
      statusSig.set('error');
    } finally {
      if (!destroyed && currentGen === generation) {
        isFetchingPreviousPageSig.set(false);
      }
    }
  };

  const reload = (): Promise<void> => {
    return revalidatePages(false);
  };

  const reset = (): void => {
    if (destroyed) {
      return;
    }
    resetToIdle();
  };

  // Reactive effect: tracks signals read by requestFactory(initialPageParam).
  effect(
    () => {
      const resolved = requestFactory(initialPageParam);
      untracked(() => {
        if (destroyed) {
          return;
        }
        if (resolved === undefined) {
          resetToIdle();
          return;
        }
        void loadInitialPage(resolved, false);
      });
    },
    { injector },
  );

  const isResourceActive = (): boolean => {
    if (destroyed || trackedPages.length === 0) {
      return false;
    }
    return untracked(() => requestFactory(initialPageParam)) !== undefined;
  };

  const triggerCacheBypassRevalidate = (): boolean => {
    if (!isResourceActive() || untracked(isLoadingSig)) {
      return false;
    }
    void revalidatePages(true);
    return true;
  };

  const cleanups: Array<() => void> = [];

  if (refetchOnInvalidate && workerBackend) {
    const sub = workerBackend.cacheInvalidations$.subscribe((event) => {
      if (destroyed || trackedPages.length === 0) {
        return;
      }
      const compiled = compileCacheInvalidationFilter(event.filter);
      const matchesAnyPage = trackedPages.some((page) => {
        if (event.worker !== undefined) {
          const matchesWorker =
            event.worker === '*'
              ? page.worker === null || page.worker === '*'
              : page.worker === event.worker;
          if (!matchesWorker) {
            return false;
          }
        }
        return compiled.matches({
          url: page.canonicalUrl,
          rawUrl: page.rawUrl,
          tags: page.tags,
        });
      });

      if (matchesAnyPage) {
        void revalidatePages(false);
      }
    });
    cleanups.push(() => sub.unsubscribe());
  }

  if (!isServer) {
    const win = typeof window !== 'undefined' ? window : null;
    const doc = typeof document !== 'undefined' ? document : null;

    if (refetchOnWindowFocus) {
      let focusRefetchPending = false;

      const triggerFocusReload = (): void => {
        if (focusRefetchPending) {
          if (untracked(isLoadingSig)) {
            return;
          }
          focusRefetchPending = false;
        }
        if (triggerCacheBypassRevalidate()) {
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
        triggerCacheBypassRevalidate();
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
        triggerCacheBypassRevalidate();
      }, refetchInterval);
      cleanups.push(() => clearInterval(timerId));
    }
  }

  destroyRef.onDestroy(() => {
    destroyed = true;
    generation += 1;
    abortAllActive();
    for (const cleanup of cleanups) {
      cleanup();
    }
    cleanups.length = 0;
  });

  return {
    pages: pagesSig.asReadonly(),
    pageParams: pageParamsSig.asReadonly(),
    status: statusSig.asReadonly(),
    error: errorSig.asReadonly(),
    isLoading: isLoadingSig,
    isFetchingNextPage: isFetchingNextPageSig.asReadonly(),
    isFetchingPreviousPage: isFetchingPreviousPageSig.asReadonly(),
    hasNextPage: hasNextPageSig,
    hasPreviousPage: hasPreviousPageSig,
    fetchNextPage,
    fetchPreviousPage,
    reload,
    reset,
  };
}
