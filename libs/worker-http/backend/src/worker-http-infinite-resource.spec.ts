import '@angular/compiler';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import {
  ApplicationRef,
  EnvironmentInjector,
  PLATFORM_ID,
  createEnvironmentInjector,
  signal,
} from '@angular/core';
import {
  FetchBackend,
  HttpBackend,
  HttpContext,
  HttpContextToken,
  HttpParams,
  HttpResponse,
  provideHttpClient,
} from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Observable, of } from 'rxjs';
import * as workerInterceptors from '@angular-helpers/worker-http/interceptors';

import {
  workerHttpInfiniteResource,
  type WorkerHttpInfiniteData,
} from './worker-http-infinite-resource';
import { keepPreviousData } from './worker-http-resource';
import { workerHttpMutation } from './worker-http-mutation';
import { WorkerHttpBackend } from './worker-http-backend';
import type { WorkerHttpCacheInvalidationEvent } from './worker-http-backend.types';
import { WorkerHttpClient } from './worker-http-client';
import {
  provideWorkerHttpClient,
  withWorkerFallback,
  withWorkerResourceDefaults,
} from './worker-http-providers';
import {
  WORKER_HTTP_CONTEXT,
  WORKER_HTTP_SIGNAL,
  WORKER_HTTP_TIMEOUT,
  WORKER_TARGET,
} from './worker-http-tokens';

interface CursorPage {
  items: string[];
  nextCursor: string | null;
  prevCursor?: string | null;
}

interface OffsetPage {
  items: number[];
  offset: number;
  hasMore: boolean;
}

const CUSTOM_FLAG = new HttpContextToken<string>(() => 'default');
const SECOND_FLAG = new HttpContextToken<number>(() => 0);

describe('workerHttpInfiniteResource', () => {
  let httpTesting: HttpTestingController;
  let appRef: ApplicationRef;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    httpTesting = TestBed.inject(HttpTestingController);
    appRef = TestBed.inject(ApplicationRef);
  });

  afterEach(() => {
    vi.useRealTimers();
    httpTesting.verify();
  });

  it('supports cursor-based pagination with fetchNextPage and stops when nextCursor is null', async () => {
    const feed = TestBed.runInInjectionContext(() =>
      workerHttpInfiniteResource<CursorPage, string | null>(
        (cursor) => (cursor ? `/api/feed?cursor=${cursor}` : '/api/feed'),
        {
          initialPageParam: null,
          getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
        },
      ),
    );

    TestBed.tick();
    expect(feed.status()).toBe('loading');
    expect(feed.isLoading()).toBe(true);
    expect(feed.hasNextPage()).toBe(false);

    const req1 = httpTesting.expectOne('/api/feed');
    expect(req1.request.method).toBe('GET');
    expect(req1.request.context.get(WORKER_TARGET)).toBeNull();
    req1.flush({ items: ['a', 'b'], nextCursor: 'c2' });
    await appRef.whenStable();

    expect(feed.status()).toBe('resolved');
    expect(feed.isLoading()).toBe(false);
    expect(feed.pages()).toEqual([{ items: ['a', 'b'], nextCursor: 'c2' }]);
    expect(feed.pageParams()).toEqual([null]);
    expect(feed.hasNextPage()).toBe(true);
    expect(feed.hasPreviousPage()).toBe(false);

    const nextPromise = feed.fetchNextPage();
    expect(feed.isFetchingNextPage()).toBe(true);
    expect(feed.isLoading()).toBe(false);

    const req2 = httpTesting.expectOne('/api/feed?cursor=c2');
    req2.flush({ items: ['c', 'd'], nextCursor: null });
    await nextPromise;

    expect(feed.isFetchingNextPage()).toBe(false);
    expect(feed.status()).toBe('resolved');
    expect(feed.pages()).toEqual([
      { items: ['a', 'b'], nextCursor: 'c2' },
      { items: ['c', 'd'], nextCursor: null },
    ]);
    expect(feed.pageParams()).toEqual([null, 'c2']);
    expect(feed.hasNextPage()).toBe(false);

    // Calling fetchNextPage when hasNextPage is false is a no-op
    await feed.fetchNextPage();
    httpTesting.expectNone('/api/feed');
  });

  it('supports offset-based pagination including 0 as a valid pageParam', async () => {
    const feed = TestBed.runInInjectionContext(() =>
      workerHttpInfiniteResource<OffsetPage, number>(
        (offset) => ({
          url: '/api/logs',
          params: { offset: String(offset), limit: '2' },
        }),
        {
          initialPageParam: 0,
          getNextPageParam: (lastPage) => (lastPage.hasMore ? lastPage.offset + 2 : undefined),
          getPreviousPageParam: (firstPage) =>
            firstPage.offset > 0 ? Math.max(0, firstPage.offset - 2) : undefined,
        },
      ),
    );

    TestBed.tick();
    const req0 = httpTesting.expectOne('/api/logs?offset=0&limit=2');
    req0.flush({ items: [1, 2], offset: 0, hasMore: true });
    await appRef.whenStable();

    expect(feed.pageParams()).toEqual([0]);
    expect(feed.hasNextPage()).toBe(true);
    expect(feed.hasPreviousPage()).toBe(false);

    const p1 = feed.fetchNextPage();
    const req2 = httpTesting.expectOne('/api/logs?offset=2&limit=2');
    req2.flush({ items: [3, 4], offset: 2, hasMore: false });
    await p1;

    expect(feed.pageParams()).toEqual([0, 2]);
    expect(feed.pages().flatMap((p) => p.items)).toEqual([1, 2, 3, 4]);
    expect(feed.hasNextPage()).toBe(false);
  });

  it('supports bidirectional pagination with getPreviousPageParam and maxPages sliding window', async () => {
    const feed = TestBed.runInInjectionContext(() =>
      workerHttpInfiniteResource<OffsetPage, number>((page) => `/api/items?page=${page}`, {
        initialPageParam: 1,
        maxPages: 2,
        getNextPageParam: (lastPage) => (lastPage.hasMore ? lastPage.offset + 1 : undefined),
        getPreviousPageParam: (firstPage) =>
          firstPage.offset > 1 ? firstPage.offset - 1 : undefined,
      }),
    );

    TestBed.tick();
    httpTesting.expectOne('/api/items?page=1').flush({ items: [10], offset: 1, hasMore: true });
    await appRef.whenStable();

    const p2 = feed.fetchNextPage();
    httpTesting.expectOne('/api/items?page=2').flush({ items: [20], offset: 2, hasMore: true });
    await p2;

    expect(feed.pageParams()).toEqual([1, 2]);
    expect(feed.hasPreviousPage()).toBe(false);

    // Loading page 3 trims page 1 from the start due to maxPages: 2
    const p3 = feed.fetchNextPage();
    httpTesting.expectOne('/api/items?page=3').flush({ items: [30], offset: 3, hasMore: false });
    await p3;

    expect(feed.pageParams()).toEqual([2, 3]);
    expect(feed.pages().map((p) => p.offset)).toEqual([2, 3]);
    expect(feed.hasNextPage()).toBe(false);
    expect(feed.hasPreviousPage()).toBe(true);

    // Fetching previous page (page 1) prepends page 1 and trims page 3 from the end
    const prevPromise = feed.fetchPreviousPage();
    expect(feed.isFetchingPreviousPage()).toBe(true);
    httpTesting.expectOne('/api/items?page=1').flush({ items: [10], offset: 1, hasMore: true });
    await prevPromise;

    expect(feed.isFetchingPreviousPage()).toBe(false);
    expect(feed.pageParams()).toEqual([1, 2]);
    expect(feed.pages().map((p) => p.offset)).toEqual([1, 2]);
    expect(feed.hasPreviousPage()).toBe(false);
    expect(feed.hasNextPage()).toBe(true);
  });

  it('stays idle when request factory returns undefined and resets reactively on filter signal changes', async () => {
    const query = signal<string | undefined>(undefined);

    const feed = TestBed.runInInjectionContext(() =>
      workerHttpInfiniteResource<CursorPage, string | null>(
        (cursor) => {
          const q = query();
          if (!q) {
            return undefined;
          }
          return cursor ? `/api/search?q=${q}&cursor=${cursor}` : `/api/search?q=${q}`;
        },
        {
          initialPageParam: null,
          getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
        },
      ),
    );

    TestBed.tick();
    expect(feed.status()).toBe('idle');
    expect(feed.isLoading()).toBe(false);
    expect(feed.pages()).toEqual([]);

    query.set('angular');
    TestBed.tick();
    const reqA1 = httpTesting.expectOne('/api/search?q=angular');
    reqA1.flush({ items: ['ng-1'], nextCursor: 'a2' });
    await appRef.whenStable();

    const nextPromise = feed.fetchNextPage();
    const reqA2 = httpTesting.expectOne('/api/search?q=angular&cursor=a2');
    const a2Signal = reqA2.request.context.get(WORKER_HTTP_SIGNAL);
    expect(a2Signal).toBeInstanceOf(AbortSignal);
    expect(a2Signal?.aborted).toBe(false);

    // Filter changes while page 2 is in flight -> cancels page 2 and resets to new query
    query.set('signals');
    TestBed.tick();
    await nextPromise;

    expect(reqA2.cancelled).toBe(true);
    expect(a2Signal?.aborted).toBe(true);
    expect(feed.isFetchingNextPage()).toBe(false);
    expect(feed.pages()).toEqual([]);
    expect(feed.status()).toBe('loading');

    const reqB1 = httpTesting.expectOne('/api/search?q=signals');
    reqB1.flush({ items: ['sig-1'], nextCursor: null });
    await appRef.whenStable();

    expect(feed.pages()).toEqual([{ items: ['sig-1'], nextCursor: null }]);
    expect(feed.pageParams()).toEqual([null]);
    expect(feed.status()).toBe('resolved');

    // Setting filter back to undefined returns to idle and clears pages
    query.set(undefined);
    TestBed.tick();
    expect(feed.status()).toBe('idle');
    expect(feed.pages()).toEqual([]);
    expect(feed.pageParams()).toEqual([]);
  });

  it('aborts in-flight page fetches on reset() and allows reloading afterwards', async () => {
    const feed = TestBed.runInInjectionContext(() =>
      workerHttpInfiniteResource<CursorPage, string | null>(
        (cursor) => (cursor ? `/api/feed?cursor=${cursor}` : '/api/feed'),
        {
          initialPageParam: null,
          getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
        },
      ),
    );

    TestBed.tick();
    const req1 = httpTesting.expectOne('/api/feed');
    const sig1 = req1.request.context.get(WORKER_HTTP_SIGNAL);

    feed.reset();
    expect(req1.cancelled).toBe(true);
    expect(sig1?.aborted).toBe(true);
    expect(feed.status()).toBe('idle');
    expect(feed.pages()).toEqual([]);
    expect(feed.pageParams()).toEqual([]);

    const reloadPromise = feed.reload();
    const req2 = httpTesting.expectOne('/api/feed');
    req2.flush({ items: ['fresh'], nextCursor: null });
    await reloadPromise;

    expect(feed.status()).toBe('resolved');
    expect(feed.pages()).toEqual([{ items: ['fresh'], nextCursor: null }]);
  });

  it('aborts in-flight fetches when injector / DestroyRef is destroyed', async () => {
    const parent = TestBed.inject(EnvironmentInjector);
    const child = createEnvironmentInjector([], parent);

    const feed = workerHttpInfiniteResource<CursorPage, string | null>(
      (cursor) => (cursor ? `/api/feed?cursor=${cursor}` : '/api/feed'),
      {
        injector: child,
        initialPageParam: null,
        getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
      },
    );

    TestBed.tick();
    const req1 = httpTesting.expectOne('/api/feed');
    const abortSig = req1.request.context.get(WORKER_HTTP_SIGNAL);
    expect(abortSig?.aborted).toBe(false);

    child.destroy();

    expect(req1.cancelled).toBe(true);
    expect(abortSig?.aborted).toBe(true);

    // Post-destroy calls are safe no-ops
    await feed.fetchNextPage();
    await feed.reload();
    feed.reset();
    httpTesting.expectNone('/api/feed');
  });

  it('cancels in-flight requests when external options.signal aborts', async () => {
    const externalAc = new AbortController();

    const feed = TestBed.runInInjectionContext(() =>
      workerHttpInfiniteResource<CursorPage, string | null>(() => '/api/feed', {
        initialPageParam: null,
        getNextPageParam: () => undefined,
        signal: externalAc.signal,
      }),
    );

    TestBed.tick();
    const req = httpTesting.expectOne('/api/feed');
    const reqSignal = req.request.context.get(WORKER_HTTP_SIGNAL);
    expect(reqSignal?.aborted).toBe(false);

    externalAc.abort();
    await appRef.whenStable();

    expect(req.cancelled).toBe(true);
    expect(reqSignal?.aborted).toBe(true);
    expect(feed.pages()).toEqual([]);
  });

  it('forwards worker, timeout, workerContext, context without mutating caller HttpContext, and applies parse', async () => {
    const baseContext = new HttpContext().set(CUSTOM_FLAG, 'base').set(SECOND_FLAG, 42);
    const reqContext = new HttpContext().set(CUSTOM_FLAG, 'override');

    const feed = TestBed.runInInjectionContext(() =>
      workerHttpInfiniteResource<{ count: number; next: string | null }, string | null>(
        (cursor) => ({
          url: '/api/metrics',
          params: new HttpParams().set('cursor', cursor ?? 'start'),
          worker: 'worker-b',
          timeout: 1500,
          context: reqContext,
          workerContext: { requestKey: 'r1' },
        }),
        {
          initialPageParam: null,
          getNextPageParam: (lastPage) => lastPage.next ?? undefined,
          worker: 'worker-a',
          timeout: 5000,
          context: baseContext,
          workerContext: { cacheTags: ['metrics'] },
          parse: (raw) => {
            const data = raw as { count: string; next: string | null };
            return { count: Number(data.count), next: data.next };
          },
        },
      ),
    );

    TestBed.tick();
    const req = httpTesting.expectOne('/api/metrics?cursor=start');
    expect(req.request.context).not.toBe(baseContext);
    expect(req.request.context).not.toBe(reqContext);
    expect(req.request.context.get(WORKER_TARGET)).toBe('worker-b');
    expect(req.request.context.get(WORKER_HTTP_TIMEOUT)).toBe(1500);
    expect(req.request.context.get(CUSTOM_FLAG)).toBe('override');
    expect(req.request.context.get(SECOND_FLAG)).toBe(42);
    expect(req.request.context.get(WORKER_HTTP_CONTEXT)).toEqual({
      cacheTags: ['metrics'],
      requestKey: 'r1',
    });

    // Caller contexts remain untouched
    expect(baseContext.has(WORKER_TARGET)).toBe(false);
    expect(reqContext.has(WORKER_TARGET)).toBe(false);
    expect(reqContext.has(SECOND_FLAG)).toBe(false);

    req.flush({ count: '7', next: null });
    await appRef.whenStable();
    expect(feed.pages()).toEqual([{ count: 7, next: null }]);
  });

  it('handles HTTP errors cleanly and recovers on reload()', async () => {
    const feed = TestBed.runInInjectionContext(() =>
      workerHttpInfiniteResource<CursorPage, string | null>(() => '/api/feed', {
        initialPageParam: null,
        getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
      }),
    );

    TestBed.tick();
    const req1 = httpTesting.expectOne('/api/feed');
    req1.flush('boom', { status: 500, statusText: 'Server Error' });
    await appRef.whenStable();

    expect(feed.status()).toBe('error');
    expect(feed.error()).toBeDefined();
    expect(feed.pages()).toEqual([]);

    const reloadPromise = feed.reload();
    const req2 = httpTesting.expectOne('/api/feed');
    req2.flush({ items: ['recovered'], nextCursor: null });
    await reloadPromise;

    expect(feed.status()).toBe('resolved');
    expect(feed.error()).toBeUndefined();
    expect(feed.pages()).toEqual([{ items: ['recovered'], nextCursor: null }]);
  });

  it('honors refetchOnWindowFocus, refetchOnReconnect, and refetchInterval with one-shot cacheBypass', async () => {
    vi.useFakeTimers();

    const feed = TestBed.runInInjectionContext(() =>
      workerHttpInfiniteResource<CursorPage, string | null>(
        (cursor) => (cursor ? `/api/feed?cursor=${cursor}` : '/api/feed'),
        {
          initialPageParam: null,
          getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
          workerContext: { cacheTags: ['feed'] },
          refetchOnWindowFocus: true,
          refetchOnReconnect: true,
          refetchInterval: 5000,
        },
      ),
    );

    TestBed.tick();
    const req1 = httpTesting.expectOne('/api/feed');
    expect(req1.request.context.get(WORKER_HTTP_CONTEXT)).toEqual({ cacheTags: ['feed'] });
    req1.flush({ items: ['v1'], nextCursor: null });
    await appRef.whenStable();

    // Window focus triggers one-shot cacheBypass: true
    window.dispatchEvent(new Event('focus'));
    const focusReq = httpTesting.expectOne('/api/feed');
    expect(focusReq.request.context.get(WORKER_HTTP_CONTEXT)).toEqual({
      cacheTags: ['feed'],
      cacheBypass: true,
    });
    focusReq.flush({ items: ['v2'], nextCursor: null });
    await appRef.whenStable();
    expect(feed.pages()).toEqual([{ items: ['v2'], nextCursor: null }]);

    // Online reconnect triggers one-shot cacheBypass: true
    window.dispatchEvent(new Event('online'));
    const onlineReq = httpTesting.expectOne('/api/feed');
    expect(onlineReq.request.context.get(WORKER_HTTP_CONTEXT)).toEqual({
      cacheTags: ['feed'],
      cacheBypass: true,
    });
    onlineReq.flush({ items: ['v3'], nextCursor: null });
    await appRef.whenStable();
    expect(feed.pages()).toEqual([{ items: ['v3'], nextCursor: null }]);

    // Polling interval triggers one-shot cacheBypass: true
    vi.advanceTimersByTime(5000);
    const intervalReq = httpTesting.expectOne('/api/feed');
    expect(intervalReq.request.context.get(WORKER_HTTP_CONTEXT)).toEqual({
      cacheTags: ['feed'],
      cacheBypass: true,
    });
    intervalReq.flush({ items: ['v4'], nextCursor: null });
    await appRef.whenStable();
    expect(feed.pages()).toEqual([{ items: ['v4'], nextCursor: null }]);

    // Manual reload does NOT carry cacheBypass: true
    const manualPromise = feed.reload();
    const manualReq = httpTesting.expectOne('/api/feed');
    expect(manualReq.request.context.get(WORKER_HTTP_CONTEXT)).toEqual({ cacheTags: ['feed'] });
    manualReq.flush({ items: ['v5'], nextCursor: null });
    await manualPromise;
    expect(feed.pages()).toEqual([{ items: ['v5'], nextCursor: null }]);
  });

  it('deduplicates focus + visibilitychange refetches and skips hidden interval ticks when refetchIntervalInBackground is false', async () => {
    vi.useFakeTimers();

    let visibilityState: DocumentVisibilityState = 'visible';
    const visibilitySpy = vi
      .spyOn(document, 'visibilityState', 'get')
      .mockImplementation(() => visibilityState);

    try {
      const feed = TestBed.runInInjectionContext(() =>
        workerHttpInfiniteResource<CursorPage, string | null>(
          () => ({
            url: '/api/feed',
            params: { tag: ['a', 'b'] },
          }),
          {
            initialPageParam: null,
            getNextPageParam: () => undefined,
            refetchOnWindowFocus: true,
            refetchInterval: 2000,
            refetchIntervalInBackground: false,
          },
        ),
      );

      TestBed.tick();
      httpTesting.expectOne('/api/feed?tag=a&tag=b').flush({ items: ['v1'], nextCursor: null });
      await appRef.whenStable();

      // Focus + visibilitychange while reload is in flight deduplicates into a single request
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
      const req1 = httpTesting.expectOne('/api/feed?tag=a&tag=b');
      req1.flush({ items: ['v2'], nextCursor: null });
      await appRef.whenStable();
      expect(feed.pages()).toEqual([{ items: ['v2'], nextCursor: null }]);

      // Blur and hidden state clear focusRefetchPending, and interval skips while hidden
      window.dispatchEvent(new Event('blur'));
      visibilityState = 'hidden';
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(4000);
      httpTesting.expectNone('/api/feed?tag=a&tag=b');

      // Returning to visible triggers a single refetch
      visibilityState = 'visible';
      document.dispatchEvent(new Event('visibilitychange'));
      const req2 = httpTesting.expectOne('/api/feed?tag=a&tag=b');
      req2.flush({ items: ['v3'], nextCursor: null });
      await appRef.whenStable();
      expect(feed.pages()).toEqual([{ items: ['v3'], nextCursor: null }]);
    } finally {
      visibilitySpy.mockRestore();
    }
  });

  it('handles fetchNextPage, fetchPreviousPage, and reload errors without corrupting loaded pages', async () => {
    const feed = TestBed.runInInjectionContext(() =>
      workerHttpInfiniteResource<OffsetPage, number>((page) => `/api/items?page=${page}`, {
        initialPageParam: 2,
        getNextPageParam: (lastPage) => (lastPage.hasMore ? lastPage.offset + 1 : undefined),
        getPreviousPageParam: (firstPage) =>
          firstPage.offset > 1 ? firstPage.offset - 1 : undefined,
      }),
    );

    TestBed.tick();
    httpTesting.expectOne('/api/items?page=2').flush({ items: [20], offset: 2, hasMore: true });
    await appRef.whenStable();

    // fetchNextPage error preserves loaded pages and sets status to error
    const nextP = feed.fetchNextPage();
    httpTesting
      .expectOne('/api/items?page=3')
      .flush('next-fail', { status: 503, statusText: 'Unavailable' });
    await nextP;
    expect(feed.status()).toBe('error');
    expect(feed.isFetchingNextPage()).toBe(false);
    expect(feed.pages()).toEqual([{ items: [20], offset: 2, hasMore: true }]);

    // fetchPreviousPage error preserves loaded pages and sets status to error
    const prevP = feed.fetchPreviousPage();
    httpTesting
      .expectOne('/api/items?page=1')
      .flush('prev-fail', { status: 500, statusText: 'Server Error' });
    await prevP;
    expect(feed.status()).toBe('error');
    expect(feed.isFetchingPreviousPage()).toBe(false);
    expect(feed.pages()).toEqual([{ items: [20], offset: 2, hasMore: true }]);

    // reload error preserves loaded pages and sets status to error
    const reloadP = feed.reload();
    httpTesting
      .expectOne('/api/items?page=2')
      .flush('reload-fail', { status: 502, statusText: 'Bad Gateway' });
    await reloadP;
    expect(feed.status()).toBe('error');
    expect(feed.isLoading()).toBe(false);
    expect(feed.pages()).toEqual([{ items: [20], offset: 2, hasMore: true }]);
  });

  it('does not attach window/document listeners or intervals under PLATFORM_ID server', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    httpTesting = TestBed.inject(HttpTestingController);
    appRef = TestBed.inject(ApplicationRef);

    const winAddSpy = vi.spyOn(window, 'addEventListener');
    const docAddSpy = vi.spyOn(document, 'addEventListener');
    const intervalSpy = vi.spyOn(globalThis, 'setInterval');

    const feed = TestBed.runInInjectionContext(() =>
      workerHttpInfiniteResource<CursorPage, string | null>(() => '/api/ssr-feed', {
        initialPageParam: null,
        getNextPageParam: () => undefined,
        refetchOnWindowFocus: true,
        refetchOnReconnect: true,
        refetchInterval: 1000,
      }),
    );

    TestBed.tick();
    httpTesting.expectOne('/api/ssr-feed').flush({ items: ['ssr'], nextCursor: null });
    await appRef.whenStable();

    expect(feed.pages()).toEqual([{ items: ['ssr'], nextCursor: null }]);
    expect(winAddSpy).not.toHaveBeenCalled();
    expect(docAddSpy).not.toHaveBeenCalled();
    expect(intervalSpy).not.toHaveBeenCalled();

    winAddSpy.mockRestore();
    docAddSpy.mockRestore();
    intervalSpy.mockRestore();
  });
});

describe('workerHttpInfiniteResource — cacheInvalidations$ & WORKER_HTTP_RESOURCE_DEFAULTS_TOKEN', () => {
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('sequentially revalidates all loaded pages atomically when cacheInvalidations$ matches any page tag or URL', async () => {
    let version = 1;
    const requestedUrls: string[] = [];

    const mockFetchBackend: Partial<FetchBackend> = {
      handle: (req) => {
        requestedUrls.push(req.urlWithParams);
        if (req.urlWithParams === '/api/feed') {
          return of(
            new HttpResponse({
              status: 200,
              body: {
                items: [`p1-v${version}`],
                nextCursor: `c2-v${version}`,
              },
            }),
          );
        }
        return of(
          new HttpResponse({
            status: 200,
            body: {
              items: [`p2-v${version}`],
              nextCursor: null,
            },
          }),
        );
      },
    };

    TestBed.configureTestingModule({
      providers: [
        provideWorkerHttpClient(withWorkerFallback('main-thread')),
        { provide: FetchBackend, useValue: mockFetchBackend },
      ],
    });

    const appRef = TestBed.inject(ApplicationRef);
    const client = TestBed.inject(WorkerHttpClient);
    const backend = TestBed.inject(HttpBackend);
    expect(backend).toBeInstanceOf(WorkerHttpBackend);

    const feed = TestBed.runInInjectionContext(() =>
      workerHttpInfiniteResource<CursorPage, string | null>(
        (cursor) => ({
          url: cursor ? `/api/feed?cursor=${cursor}` : '/api/feed',
          workerContext: { cacheTags: ['feed'] },
        }),
        {
          initialPageParam: null,
          getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
        },
      ),
    );

    TestBed.tick();
    await appRef.whenStable();
    await feed.fetchNextPage();

    expect(feed.pages()).toEqual([
      { items: ['p1-v1'], nextCursor: 'c2-v1' },
      { items: ['p2-v1'], nextCursor: null },
    ]);
    expect(feed.pageParams()).toEqual([null, 'c2-v1']);

    // Simulate mutation invalidating the 'feed' tag
    version = 2;
    requestedUrls.length = 0;
    await client.invalidateCache({ tags: ['feed'] });
    await appRef.whenStable();

    // Sequential revalidation fetched page 1 first, then used fresh cursor c2-v2 for page 2
    expect(requestedUrls).toEqual(['/api/feed', '/api/feed?cursor=c2-v2']);
    expect(feed.pages()).toEqual([
      { items: ['p1-v2'], nextCursor: 'c2-v2' },
      { items: ['p2-v2'], nextCursor: null },
    ]);
    expect(feed.pageParams()).toEqual([null, 'c2-v2']);
    expect(feed.status()).toBe('resolved');
  });

  it('honors WORKER_HTTP_RESOURCE_DEFAULTS_TOKEN via withWorkerResourceDefaults()', async () => {
    let callCount = 0;
    const seenContexts: Array<Record<string, unknown>> = [];

    const mockFetchBackend: Partial<FetchBackend> = {
      handle: (req) => {
        callCount += 1;
        seenContexts.push({ ...req.context.get(WORKER_HTTP_CONTEXT) });
        return of(
          new HttpResponse({
            status: 200,
            body: { items: [`item-${callCount}`], nextCursor: null },
          }),
        );
      },
    };

    TestBed.configureTestingModule({
      providers: [
        provideWorkerHttpClient(
          withWorkerFallback('main-thread'),
          withWorkerResourceDefaults({
            refetchOnInvalidate: false,
            refetchOnWindowFocus: true,
          }),
        ),
        { provide: FetchBackend, useValue: mockFetchBackend },
      ],
    });

    const appRef = TestBed.inject(ApplicationRef);
    const client = TestBed.inject(WorkerHttpClient);

    const feed = TestBed.runInInjectionContext(() =>
      workerHttpInfiniteResource<CursorPage, string | null>(
        () => ({
          url: '/api/defaults-feed',
          workerContext: { cacheTags: ['defaults'] },
        }),
        {
          initialPageParam: null,
          getNextPageParam: () => undefined,
        },
      ),
    );

    TestBed.tick();
    await appRef.whenStable();
    expect(callCount).toBe(1);

    // refetchOnInvalidate defaulted to false -> invalidation must NOT trigger reload
    await client.invalidateCache({ tags: ['defaults'] });
    await appRef.whenStable();
    expect(callCount).toBe(1);

    // refetchOnWindowFocus defaulted to true -> window focus triggers one-shot cacheBypass reload
    window.dispatchEvent(new Event('focus'));
    await appRef.whenStable();
    expect(callCount).toBe(2);
    expect(seenContexts[1]).toEqual({ cacheTags: ['defaults'], cacheBypass: true });
    expect(feed.pages()).toEqual([{ items: ['item-2'], nextCursor: null }]);
  });

  it('revalidates after workerHttpMutation invalidates a tag, stops early when page count shrinks, and respects worker scope', async () => {
    let items: string[] = ['a', 'b', 'c', 'd'];
    const requestedUrls: string[] = [];

    const mockFetchBackend: Partial<FetchBackend> = {
      handle: (req) => {
        requestedUrls.push(`${req.method} ${req.urlWithParams}`);
        if (req.method === 'DELETE') {
          items = ['a', 'b'];
          return of(new HttpResponse({ status: 200, body: { deleted: true } }));
        }
        const cursor = req.params.get('cursor');
        if (!cursor) {
          return of(
            new HttpResponse({
              status: 200,
              body: {
                items: items.slice(0, 2),
                nextCursor: items.length > 2 ? 'page-2' : null,
              },
            }),
          );
        }
        return of(
          new HttpResponse({
            status: 200,
            body: {
              items: items.slice(2),
              nextCursor: null,
            },
          }),
        );
      },
    };

    TestBed.configureTestingModule({
      providers: [
        provideWorkerHttpClient(withWorkerFallback('main-thread')),
        { provide: FetchBackend, useValue: mockFetchBackend },
      ],
    });

    const appRef = TestBed.inject(ApplicationRef);
    const client = TestBed.inject(WorkerHttpClient);

    const feed = TestBed.runInInjectionContext(() =>
      workerHttpInfiniteResource<CursorPage, string | null>(
        (cursor) => ({
          url: '/api/posts',
          params: cursor ? { cursor } : undefined,
          worker: 'api',
          workerContext: { cacheTags: ['posts'] },
        }),
        {
          initialPageParam: null,
          getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
        },
      ),
    );

    const deletePost = TestBed.runInInjectionContext(() =>
      workerHttpMutation<string, { deleted: boolean }>(
        (id) => ({
          method: 'DELETE',
          url: `/api/posts/${id}`,
          worker: 'api',
        }),
        {
          invalidateCache: { tags: ['posts'] },
          invalidateCacheOptions: { worker: 'api' },
        },
      ),
    );

    TestBed.tick();
    await appRef.whenStable();
    await feed.fetchNextPage();
    expect(feed.pages()).toHaveLength(2);

    // Invalidating a different worker must NOT trigger revalidation
    requestedUrls.length = 0;
    await client.invalidateCache({ tags: ['posts'] }, { worker: 'other-worker' });
    await appRef.whenStable();
    expect(requestedUrls).toEqual([]);

    // Mutation deletes items and invalidates 'posts' on worker 'api' -> shrinks from 2 pages to 1
    await deletePost.mutateAsync('c');
    await appRef.whenStable();

    expect(requestedUrls).toEqual(['DELETE /api/posts/c', 'GET /api/posts']);
    expect(feed.pages()).toEqual([{ items: ['a', 'b'], nextCursor: null }]);
    expect(feed.pageParams()).toEqual([null]);
    expect(feed.hasNextPage()).toBe(false);
  });

  it('coalesces 10 burst cacheInvalidations$ events in the same tick on a 3-page resource into 3 requests and 0 aborts', async () => {
    let version = 1;
    let abortedCount = 0;
    const requestedUrls: string[] = [];

    const mockFetchBackend: Partial<FetchBackend> = {
      handle: (req) => {
        requestedUrls.push(req.urlWithParams);
        const cursor = req.params.get('cursor');
        return new Observable((subscriber) => {
          let completed = false;
          const timer = setTimeout(() => {
            completed = true;
            if (!cursor) {
              subscriber.next(
                new HttpResponse({
                  status: 200,
                  body: { items: [`p1-v${version}`], nextCursor: `c2-v${version}` },
                }),
              );
            } else if (cursor.startsWith('c2-')) {
              subscriber.next(
                new HttpResponse({
                  status: 200,
                  body: { items: [`p2-v${version}`], nextCursor: `c3-v${version}` },
                }),
              );
            } else {
              subscriber.next(
                new HttpResponse({
                  status: 200,
                  body: { items: [`p3-v${version}`], nextCursor: null },
                }),
              );
            }
            subscriber.complete();
          }, 0);
          return () => {
            clearTimeout(timer);
            if (!completed) {
              abortedCount += 1;
            }
          };
        });
      },
    };

    TestBed.configureTestingModule({
      providers: [
        provideWorkerHttpClient(withWorkerFallback('main-thread')),
        { provide: FetchBackend, useValue: mockFetchBackend },
      ],
    });

    const appRef = TestBed.inject(ApplicationRef);
    const client = TestBed.inject(WorkerHttpClient);

    const feed = TestBed.runInInjectionContext(() =>
      workerHttpInfiniteResource<CursorPage, string | null>(
        (cursor) => ({
          url: '/api/burst-feed',
          params: cursor ? { cursor } : undefined,
          workerContext: { cacheTags: ['burst'] },
        }),
        {
          initialPageParam: null,
          getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
        },
      ),
    );

    TestBed.tick();
    await new Promise((r) => setTimeout(r, 15));
    await appRef.whenStable();
    await feed.fetchNextPage();
    await feed.fetchNextPage();
    expect(feed.pages()).toHaveLength(3);

    version = 2;
    requestedUrls.length = 0;
    abortedCount = 0;

    // Emit 10 matching invalidations in the same tick
    await Promise.all(
      Array.from({ length: 10 }, () => client.invalidateCache({ tags: ['burst'] })),
    );
    await new Promise((r) => setTimeout(r, 30));
    await appRef.whenStable();

    expect(abortedCount).toBe(0);
    expect(requestedUrls).toEqual([
      '/api/burst-feed',
      '/api/burst-feed?cursor=c2-v2',
      '/api/burst-feed?cursor=c3-v2',
    ]);
    expect(feed.pages()).toEqual([
      { items: ['p1-v2'], nextCursor: 'c2-v2' },
      { items: ['p2-v2'], nextCursor: 'c3-v2' },
      { items: ['p3-v2'], nextCursor: null },
    ]);
    expect(feed.status()).toBe('resolved');
  });

  it('triggers separate revalidation cycles for invalidations separated by macrotasks', async () => {
    let version = 1;
    const requestedUrls: string[] = [];

    const mockFetchBackend: Partial<FetchBackend> = {
      handle: (req) => {
        requestedUrls.push(req.urlWithParams);
        return of(
          new HttpResponse({
            status: 200,
            body: { items: [`v${version}`], nextCursor: null },
          }),
        );
      },
    };

    TestBed.configureTestingModule({
      providers: [
        provideWorkerHttpClient(withWorkerFallback('main-thread')),
        { provide: FetchBackend, useValue: mockFetchBackend },
      ],
    });

    const appRef = TestBed.inject(ApplicationRef);
    const client = TestBed.inject(WorkerHttpClient);

    const feed = TestBed.runInInjectionContext(() =>
      workerHttpInfiniteResource<CursorPage, string | null>(
        () => ({
          url: '/api/macro-feed',
          workerContext: { cacheTags: ['macro'] },
        }),
        {
          initialPageParam: null,
          getNextPageParam: () => undefined,
        },
      ),
    );

    TestBed.tick();
    await appRef.whenStable();
    expect(feed.pages()).toEqual([{ items: ['v1'], nextCursor: null }]);

    requestedUrls.length = 0;
    version = 2;
    await client.invalidateCache({ tags: ['macro'] });
    await new Promise((r) => setTimeout(r, 0));
    await appRef.whenStable();
    expect(feed.pages()).toEqual([{ items: ['v2'], nextCursor: null }]);

    version = 3;
    await client.invalidateCache({ tags: ['macro'] });
    await new Promise((r) => setTimeout(r, 0));
    await appRef.whenStable();

    expect(requestedUrls).toEqual(['/api/macro-feed', '/api/macro-feed']);
    expect(feed.pages()).toEqual([{ items: ['v3'], nextCursor: null }]);
  });

  it('reuses precompiled backend filters across mounted resources and falls back to compileCacheInvalidationFilter for synthetic events', async () => {
    let version = 1;

    const mockFetchBackend: Partial<FetchBackend> = {
      handle: (req) =>
        of(
          new HttpResponse({
            status: 200,
            body: { items: [`${req.url}-v${version}`], nextCursor: null },
          }),
        ),
    };

    TestBed.configureTestingModule({
      providers: [
        provideWorkerHttpClient(withWorkerFallback('main-thread')),
        { provide: FetchBackend, useValue: mockFetchBackend },
      ],
    });

    const appRef = TestBed.inject(ApplicationRef);
    const client = TestBed.inject(WorkerHttpClient);
    const backend = TestBed.inject(HttpBackend) as WorkerHttpBackend;

    const feeds = Array.from({ length: 5 }, (_, idx) =>
      TestBed.runInInjectionContext(() =>
        workerHttpInfiniteResource<CursorPage, string | null>(
          () => ({
            url: `/api/shared-filter/${idx}`,
            workerContext: { cacheTags: ['shared-filter'] },
          }),
          {
            initialPageParam: null,
            getNextPageParam: () => undefined,
          },
        ),
      ),
    );

    TestBed.tick();
    await appRef.whenStable();

    const compileSpy = vi.spyOn(workerInterceptors, 'compileCacheInvalidationFilter');

    // Backend invalidateCache compiles the filter once in WorkerHttpBackend and shares it
    // across all 5 mounted infinite resources (0 fallback compilations per resource instance).
    version = 2;
    await client.invalidateCache({ urlPattern: '^/api/shared-filter/\\d+$' });
    await appRef.whenStable();

    expect(compileSpy).toHaveBeenCalledTimes(1);
    for (let i = 0; i < feeds.length; i++) {
      expect(feeds[i].pages()).toEqual([
        { items: [`/api/shared-filter/${i}-v2`], nextCursor: null },
      ]);
    }

    // Synthetic event emitted directly on cacheInvalidationsSubject (absent from WeakMap)
    // falls back to compileCacheInvalidationFilter and still revalidates.
    compileSpy.mockClear();
    version = 3;
    const subject = (
      backend as unknown as {
        cacheInvalidationsSubject: { next(event: WorkerHttpCacheInvalidationEvent): void };
      }
    ).cacheInvalidationsSubject;

    subject.next({ filter: { tags: ['shared-filter'] }, evicted: 1 });
    await Promise.resolve();
    await appRef.whenStable();

    expect(compileSpy).toHaveBeenCalledTimes(feeds.length);
    for (let i = 0; i < feeds.length; i++) {
      expect(feeds[i].pages()).toEqual([
        { items: [`/api/shared-filter/${i}-v3`], nextCursor: null },
      ]);
    }

    compileSpy.mockRestore();
  });

  it('skips scheduled revalidation when injector is destroyed or resource is reset before microtask flush', async () => {
    const requestedUrls: string[] = [];

    const mockFetchBackend: Partial<FetchBackend> = {
      handle: (req) => {
        requestedUrls.push(req.urlWithParams);
        return of(
          new HttpResponse({
            status: 200,
            body: { items: [req.url], nextCursor: null },
          }),
        );
      },
    };

    TestBed.configureTestingModule({
      providers: [
        provideWorkerHttpClient(withWorkerFallback('main-thread')),
        { provide: FetchBackend, useValue: mockFetchBackend },
      ],
    });

    const appRef = TestBed.inject(ApplicationRef);
    const backend = TestBed.inject(HttpBackend) as WorkerHttpBackend;
    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);

    workerHttpInfiniteResource<CursorPage, string | null>(
      () => ({
        url: '/api/ephemeral-feed',
        workerContext: { cacheTags: ['cancel-me'] },
      }),
      {
        injector: childInjector,
        initialPageParam: null,
        getNextPageParam: () => undefined,
      },
    );

    const resetFeed = TestBed.runInInjectionContext(() =>
      workerHttpInfiniteResource<CursorPage, string | null>(
        () => ({
          url: '/api/reset-feed',
          workerContext: { cacheTags: ['cancel-me'] },
        }),
        {
          initialPageParam: null,
          getNextPageParam: () => undefined,
        },
      ),
    );

    const survivingFeed = TestBed.runInInjectionContext(() =>
      workerHttpInfiniteResource<CursorPage, string | null>(
        () => ({
          url: '/api/surviving-feed',
          workerContext: { cacheTags: ['cancel-me'] },
        }),
        {
          initialPageParam: null,
          getNextPageParam: () => undefined,
        },
      ),
    );

    TestBed.tick();
    await appRef.whenStable();
    requestedUrls.length = 0;

    const subject = (
      backend as unknown as {
        cacheInvalidationsSubject: { next(event: WorkerHttpCacheInvalidationEvent): void };
      }
    ).cacheInvalidationsSubject;

    // Schedule microtask reload on all 3 feeds, then destroy one and reset another before flush
    subject.next({ filter: { tags: ['cancel-me'] }, evicted: 1 });
    childInjector.destroy();
    resetFeed.reset();

    await Promise.resolve();
    await appRef.whenStable();

    expect(requestedUrls).toEqual(['/api/surviving-feed']);
    expect(resetFeed.status()).toBe('idle');
    expect(survivingFeed.status()).toBe('resolved');
  });

  it('does not schedule a microtask reload for non-matching worker, tag, or URL invalidations', async () => {
    const requestedUrls: string[] = [];

    const mockFetchBackend: Partial<FetchBackend> = {
      handle: (req) => {
        requestedUrls.push(req.urlWithParams);
        return of(
          new HttpResponse({
            status: 200,
            body: { items: ['ok'], nextCursor: null },
          }),
        );
      },
    };

    TestBed.configureTestingModule({
      providers: [
        provideWorkerHttpClient(withWorkerFallback('main-thread')),
        { provide: FetchBackend, useValue: mockFetchBackend },
      ],
    });

    const appRef = TestBed.inject(ApplicationRef);
    const client = TestBed.inject(WorkerHttpClient);

    const feed = TestBed.runInInjectionContext(() =>
      workerHttpInfiniteResource<CursorPage, string | null>(
        () => ({
          url: '/api/scoped-feed',
          worker: 'api',
          workerContext: { cacheTags: ['scoped'] },
        }),
        {
          initialPageParam: null,
          getNextPageParam: () => undefined,
        },
      ),
    );

    TestBed.tick();
    await appRef.whenStable();
    requestedUrls.length = 0;

    // Non-matching worker, non-matching tag, and non-matching URL must not schedule reload
    await Promise.all([
      client.invalidateCache({ tags: ['scoped'] }, { worker: 'other' }),
      client.invalidateCache({ tags: ['unrelated'] }, { worker: 'api' }),
      client.invalidateCache({ urlPrefix: '/api/other' }, { worker: 'api' }),
    ]);
    await appRef.whenStable();
    expect(requestedUrls).toEqual([]);

    // Subsequent matching invalidation still schedules and runs cleanly
    await client.invalidateCache({ tags: ['scoped'] }, { worker: 'api' });
    await appRef.whenStable();
    expect(requestedUrls).toEqual(['/api/scoped-feed']);
    expect(feed.status()).toBe('resolved');
  });
});

describe('workerHttpInfiniteResource — placeholderData and directional page-error flags', () => {
  let httpTesting: HttpTestingController;
  let appRef: ApplicationRef;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    httpTesting = TestBed.inject(HttpTestingController);
    appRef = TestBed.inject(ApplicationRef);
  });

  afterEach(() => {
    httpTesting.verify();
    TestBed.resetTestingModule();
  });

  it('reports isPlaceholderData, isFetchNextPageError, and isFetchPreviousPageError as false by default', async () => {
    const feed = TestBed.runInInjectionContext(() =>
      workerHttpInfiniteResource<CursorPage, string | null>(
        (cursor) => (cursor ? `/api/feed?cursor=${cursor}` : '/api/feed'),
        {
          initialPageParam: null,
          getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
        },
      ),
    );

    TestBed.tick();
    expect(feed.status()).toBe('loading');
    expect(feed.isPlaceholderData()).toBe(false);
    expect(feed.isFetchNextPageError()).toBe(false);
    expect(feed.isFetchPreviousPageError()).toBe(false);

    httpTesting.expectOne('/api/feed').flush({ items: ['a'], nextCursor: null });
    await appRef.whenStable();

    expect(feed.status()).toBe('resolved');
    expect(feed.isPlaceholderData()).toBe(false);
    expect(feed.isFetchNextPageError()).toBe(false);
    expect(feed.isFetchPreviousPageError()).toBe(false);
  });

  it('retains previous pages and pageParams with placeholderData: keepPreviousData during reactive filter changes', async () => {
    const query = signal<string | undefined>('angular');

    const feed = TestBed.runInInjectionContext(() =>
      workerHttpInfiniteResource<CursorPage, string | null>(
        (cursor) => {
          const q = query();
          if (!q) {
            return undefined;
          }
          return cursor ? `/api/feed?q=${q}&cursor=${cursor}` : `/api/feed?q=${q}`;
        },
        {
          initialPageParam: null,
          getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
          placeholderData: keepPreviousData,
        },
      ),
    );

    // Initial load has no previous data
    TestBed.tick();
    expect(feed.status()).toBe('loading');
    expect(feed.isPlaceholderData()).toBe(false);
    expect(feed.pages()).toEqual([]);
    expect(feed.pageParams()).toEqual([]);

    httpTesting.expectOne('/api/feed?q=angular').flush({ items: ['ng-1'], nextCursor: 'c2' });
    await appRef.whenStable();

    // Load a second page so multi-page snapshot is retained on filter change
    const nextP = feed.fetchNextPage();
    httpTesting
      .expectOne('/api/feed?q=angular&cursor=c2')
      .flush({ items: ['ng-2'], nextCursor: 'c3' });
    await nextP;

    expect(feed.pages()).toEqual([
      { items: ['ng-1'], nextCursor: 'c2' },
      { items: ['ng-2'], nextCursor: 'c3' },
    ]);
    expect(feed.pageParams()).toEqual([null, 'c2']);
    expect(feed.isPlaceholderData()).toBe(false);

    // Filter change keeps previous 2 pages visible while loading
    query.set('signals');
    TestBed.tick();

    expect(feed.status()).toBe('loading');
    expect(feed.isLoading()).toBe(true);
    expect(feed.isPlaceholderData()).toBe(true);
    expect(feed.pages()).toEqual([
      { items: ['ng-1'], nextCursor: 'c2' },
      { items: ['ng-2'], nextCursor: 'c3' },
    ]);
    expect(feed.pageParams()).toEqual([null, 'c2']);

    // Rapid second filter change while still loading keeps previous snapshot without flashing empty
    const reqSignals = httpTesting.expectOne('/api/feed?q=signals');
    query.set('workers');
    TestBed.tick();
    expect(reqSignals.cancelled).toBe(true);
    expect(feed.isPlaceholderData()).toBe(true);
    expect(feed.pages()).toEqual([
      { items: ['ng-1'], nextCursor: 'c2' },
      { items: ['ng-2'], nextCursor: 'c3' },
    ]);

    // Resolving updates pages atomically and clears isPlaceholderData
    httpTesting.expectOne('/api/feed?q=workers').flush({ items: ['w-1'], nextCursor: null });
    await appRef.whenStable();

    expect(feed.status()).toBe('resolved');
    expect(feed.isPlaceholderData()).toBe(false);
    expect(feed.pages()).toEqual([{ items: ['w-1'], nextCursor: null }]);
    expect(feed.pageParams()).toEqual([null]);

    // Transitioning to idle clears placeholder state and previous data
    query.set('next-filter');
    TestBed.tick();
    const reqNext = httpTesting.expectOne('/api/feed?q=next-filter');
    expect(feed.isPlaceholderData()).toBe(true);

    query.set(undefined);
    TestBed.tick();
    expect(reqNext.cancelled).toBe(true);
    expect(feed.status()).toBe('idle');
    expect(feed.isPlaceholderData()).toBe(false);
    expect(feed.pages()).toEqual([]);
    expect(feed.pageParams()).toEqual([]);
  });

  it('clears placeholder state when loadInitialPage errors or reset() is called', async () => {
    const query = signal('first');

    const feed = TestBed.runInInjectionContext(() =>
      workerHttpInfiniteResource<CursorPage, string | null>(() => `/api/feed?q=${query()}`, {
        initialPageParam: null,
        getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
        placeholderData: keepPreviousData,
      }),
    );

    TestBed.tick();
    httpTesting.expectOne('/api/feed?q=first').flush({ items: ['f1'], nextCursor: null });
    await appRef.whenStable();

    // Trigger filter change -> error clears placeholder and leaves directional flags false
    query.set('broken');
    TestBed.tick();
    expect(feed.isPlaceholderData()).toBe(true);
    expect(feed.pages()).toEqual([{ items: ['f1'], nextCursor: null }]);

    httpTesting
      .expectOne('/api/feed?q=broken')
      .flush('boom', { status: 500, statusText: 'Server Error' });
    await appRef.whenStable();

    expect(feed.status()).toBe('error');
    expect(feed.error()).toBeDefined();
    expect(feed.isPlaceholderData()).toBe(false);
    expect(feed.isFetchNextPageError()).toBe(false);
    expect(feed.isFetchPreviousPageError()).toBe(false);
    expect(feed.pages()).toEqual([]);
    expect(feed.pageParams()).toEqual([]);

    // Recover, trigger another filter change, then reset() while placeholder is active
    query.set('recovered');
    TestBed.tick();
    httpTesting.expectOne('/api/feed?q=recovered').flush({ items: ['r1'], nextCursor: null });
    await appRef.whenStable();

    query.set('pending');
    TestBed.tick();
    const pendingReq = httpTesting.expectOne('/api/feed?q=pending');
    expect(feed.isPlaceholderData()).toBe(true);

    feed.reset();
    expect(pendingReq.cancelled).toBe(true);
    expect(feed.status()).toBe('idle');
    expect(feed.isPlaceholderData()).toBe(false);
    expect(feed.pages()).toEqual([]);
    expect(feed.pageParams()).toEqual([]);
  });

  it('supports static placeholderData snapshots, selector callbacks, and 1:1 pages/pageParams sync', async () => {
    const query = signal('a');
    const seenPrevious: Array<WorkerHttpInfiniteData<CursorPage, string | null> | undefined> = [];

    const initialPlaceholder: WorkerHttpInfiniteData<CursorPage, string | null> = {
      pages: [
        { items: ['skeleton-1'], nextCursor: 's2' },
        { items: ['skeleton-2'], nextCursor: null },
      ],
      // Intentionally shorter pageParams to verify 1:1 synchronization guard
      pageParams: [null],
    };

    const feed = TestBed.runInInjectionContext(() =>
      workerHttpInfiniteResource<CursorPage, string | null>(() => `/api/feed?q=${query()}`, {
        initialPageParam: null,
        getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
        placeholderData: (previousData) => {
          seenPrevious.push(previousData);
          return previousData ?? initialPlaceholder;
        },
      }),
    );

    TestBed.tick();
    expect(feed.isPlaceholderData()).toBe(true);
    expect(feed.pages()).toEqual([{ items: ['skeleton-1'], nextCursor: 's2' }]);
    expect(feed.pageParams()).toEqual([null]);
    expect(feed.pages().length).toBe(feed.pageParams().length);
    expect(seenPrevious).toEqual([undefined]);

    httpTesting.expectOne('/api/feed?q=a').flush({ items: ['real-a'], nextCursor: null });
    await appRef.whenStable();
    expect(feed.isPlaceholderData()).toBe(false);

    query.set('b');
    TestBed.tick();
    expect(feed.isPlaceholderData()).toBe(true);
    expect(feed.pages()).toEqual([{ items: ['real-a'], nextCursor: null }]);
    expect(feed.pageParams()).toEqual([null]);
    expect(seenPrevious[1]).toEqual({
      pages: [{ items: ['real-a'], nextCursor: null }],
      pageParams: [null],
    });

    httpTesting.expectOne('/api/feed?q=b').flush({ items: ['real-b'], nextCursor: null });
    await appRef.whenStable();
    expect(feed.isPlaceholderData()).toBe(false);
    expect(feed.pages()).toEqual([{ items: ['real-b'], nextCursor: null }]);

    // Static object placeholderData
    const staticSnapshot: WorkerHttpInfiniteData<CursorPage, string | null> = {
      pages: [{ items: ['static'], nextCursor: null }],
      pageParams: [null],
    };
    const staticFeed = TestBed.runInInjectionContext(() =>
      workerHttpInfiniteResource<CursorPage, string | null>(() => '/api/static-feed', {
        initialPageParam: null,
        getNextPageParam: () => undefined,
        placeholderData: staticSnapshot,
      }),
    );

    TestBed.tick();
    expect(staticFeed.isPlaceholderData()).toBe(true);
    expect(staticFeed.pages()).toEqual(staticSnapshot.pages);
    expect(staticFeed.pageParams()).toEqual(staticSnapshot.pageParams);

    httpTesting.expectOne('/api/static-feed').flush({ items: ['loaded'], nextCursor: null });
    await appRef.whenStable();
    expect(staticFeed.isPlaceholderData()).toBe(false);
    expect(staticFeed.pages()).toEqual([{ items: ['loaded'], nextCursor: null }]);
  });

  it('blocks fetchNextPage() and fetchPreviousPage() while isPlaceholderData() is true', async () => {
    const query = signal('first');

    const feed = TestBed.runInInjectionContext(() =>
      workerHttpInfiniteResource<OffsetPage, number>(
        (page) => `/api/items?q=${query()}&page=${page}`,
        {
          initialPageParam: 2,
          getNextPageParam: (lastPage) => (lastPage.hasMore ? lastPage.offset + 1 : undefined),
          getPreviousPageParam: (firstPage) =>
            firstPage.offset > 1 ? firstPage.offset - 1 : undefined,
          placeholderData: keepPreviousData,
        },
      ),
    );

    TestBed.tick();
    httpTesting
      .expectOne('/api/items?q=first&page=2')
      .flush({ items: [20], offset: 2, hasMore: true });
    await appRef.whenStable();

    query.set('second');
    TestBed.tick();
    expect(feed.isPlaceholderData()).toBe(true);
    expect(feed.hasNextPage()).toBe(true);
    expect(feed.hasPreviousPage()).toBe(true);

    // Calling pagination methods while placeholder is active must perform no HTTP requests
    await feed.fetchNextPage();
    await feed.fetchPreviousPage();
    httpTesting.expectNone('/api/items?q=second&page=3');
    httpTesting.expectNone('/api/items?q=second&page=1');

    httpTesting
      .expectOne('/api/items?q=second&page=2')
      .flush({ items: [200], offset: 2, hasMore: true });
    await appRef.whenStable();

    expect(feed.isPlaceholderData()).toBe(false);
    expect(feed.pages()).toEqual([{ items: [200], offset: 2, hasMore: true }]);
  });

  it('applies keepPreviousData from withWorkerResourceDefaults unless opted out with placeholderData: undefined', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        ...withWorkerResourceDefaults({ keepPreviousData: true }).providers,
      ],
    });
    httpTesting = TestBed.inject(HttpTestingController);
    appRef = TestBed.inject(ApplicationRef);

    const query = signal('v1');

    const inheritedFeed = TestBed.runInInjectionContext(() =>
      workerHttpInfiniteResource<CursorPage, string | null>(() => `/api/inherited?q=${query()}`, {
        initialPageParam: null,
        getNextPageParam: () => undefined,
      }),
    );

    const optOutFeed = TestBed.runInInjectionContext(() =>
      workerHttpInfiniteResource<CursorPage, string | null>(() => `/api/opt-out?q=${query()}`, {
        initialPageParam: null,
        getNextPageParam: () => undefined,
        placeholderData: undefined,
      }),
    );

    TestBed.tick();
    httpTesting.expectOne('/api/inherited?q=v1').flush({ items: ['i-1'], nextCursor: null });
    httpTesting.expectOne('/api/opt-out?q=v1').flush({ items: ['o-1'], nextCursor: null });
    await appRef.whenStable();

    query.set('v2');
    TestBed.tick();

    expect(inheritedFeed.isPlaceholderData()).toBe(true);
    expect(inheritedFeed.pages()).toEqual([{ items: ['i-1'], nextCursor: null }]);
    expect(inheritedFeed.pageParams()).toEqual([null]);

    expect(optOutFeed.isPlaceholderData()).toBe(false);
    expect(optOutFeed.pages()).toEqual([]);
    expect(optOutFeed.pageParams()).toEqual([]);

    httpTesting.expectOne('/api/inherited?q=v2').flush({ items: ['i-2'], nextCursor: null });
    httpTesting.expectOne('/api/opt-out?q=v2').flush({ items: ['o-2'], nextCursor: null });
    await appRef.whenStable();

    expect(inheritedFeed.isPlaceholderData()).toBe(false);
    expect(inheritedFeed.pages()).toEqual([{ items: ['i-2'], nextCursor: null }]);
    expect(optOutFeed.pages()).toEqual([{ items: ['o-2'], nextCursor: null }]);
  });

  it('tracks isFetchNextPageError and isFetchPreviousPageError independently and clears them on retry, filter change, or reset', async () => {
    const filter = signal('all');

    const feed = TestBed.runInInjectionContext(() =>
      workerHttpInfiniteResource<OffsetPage, number>(
        (page) => `/api/items?filter=${filter()}&page=${page}`,
        {
          initialPageParam: 2,
          getNextPageParam: (lastPage) => (lastPage.hasMore ? lastPage.offset + 1 : undefined),
          getPreviousPageParam: (firstPage) =>
            firstPage.offset > 1 ? firstPage.offset - 1 : undefined,
        },
      ),
    );

    TestBed.tick();
    httpTesting
      .expectOne('/api/items?filter=all&page=2')
      .flush({ items: [20], offset: 2, hasMore: true });
    await appRef.whenStable();

    // 1. fetchNextPage failure sets isFetchNextPageError only
    const nextFailP = feed.fetchNextPage();
    httpTesting
      .expectOne('/api/items?filter=all&page=3')
      .flush('next-err', { status: 503, statusText: 'Unavailable' });
    await nextFailP;

    expect(feed.status()).toBe('error');
    expect(feed.error()).toBeDefined();
    expect(feed.isFetchNextPageError()).toBe(true);
    expect(feed.isFetchPreviousPageError()).toBe(false);
    expect(feed.pages()).toEqual([{ items: [20], offset: 2, hasMore: true }]);

    // 2. Retrying fetchNextPage clears isFetchNextPageError immediately while in flight
    const nextRetryP = feed.fetchNextPage();
    expect(feed.isFetchNextPageError()).toBe(false);
    expect(feed.isFetchPreviousPageError()).toBe(false);
    httpTesting
      .expectOne('/api/items?filter=all&page=3')
      .flush({ items: [30], offset: 3, hasMore: true });
    await nextRetryP;

    expect(feed.status()).toBe('resolved');
    expect(feed.isFetchNextPageError()).toBe(false);
    expect(feed.isFetchPreviousPageError()).toBe(false);
    expect(feed.pages()).toEqual([
      { items: [20], offset: 2, hasMore: true },
      { items: [30], offset: 3, hasMore: true },
    ]);

    // 3. fetchPreviousPage failure sets isFetchPreviousPageError only
    const prevFailP = feed.fetchPreviousPage();
    httpTesting
      .expectOne('/api/items?filter=all&page=1')
      .flush('prev-err', { status: 500, statusText: 'Server Error' });
    await prevFailP;

    expect(feed.status()).toBe('error');
    expect(feed.error()).toBeDefined();
    expect(feed.isFetchPreviousPageError()).toBe(true);
    expect(feed.isFetchNextPageError()).toBe(false);
    expect(feed.pages()).toEqual([
      { items: [20], offset: 2, hasMore: true },
      { items: [30], offset: 3, hasMore: true },
    ]);

    // 4. Retrying fetchPreviousPage clears isFetchPreviousPageError immediately
    const prevRetryP = feed.fetchPreviousPage();
    expect(feed.isFetchPreviousPageError()).toBe(false);
    httpTesting
      .expectOne('/api/items?filter=all&page=1')
      .flush({ items: [10], offset: 1, hasMore: true });
    await prevRetryP;
    expect(feed.status()).toBe('resolved');
    expect(feed.isFetchPreviousPageError()).toBe(false);

    // 5. reload() failure keeps both directional error flags false
    const reloadFailP = feed.reload();
    httpTesting
      .expectOne('/api/items?filter=all&page=1')
      .flush('reload-err', { status: 502, statusText: 'Bad Gateway' });
    await reloadFailP;
    expect(feed.status()).toBe('error');
    expect(feed.isFetchNextPageError()).toBe(false);
    expect(feed.isFetchPreviousPageError()).toBe(false);

    // 6. Changing filter clears directional error flags immediately
    const nextFail2P = feed.fetchNextPage();
    httpTesting
      .expectOne('/api/items?filter=all&page=4')
      .flush('next-err-2', { status: 500, statusText: 'Server Error' });
    await nextFail2P;
    expect(feed.isFetchNextPageError()).toBe(true);

    filter.set('featured');
    TestBed.tick();
    expect(feed.isFetchNextPageError()).toBe(false);
    expect(feed.isFetchPreviousPageError()).toBe(false);
    httpTesting
      .expectOne('/api/items?filter=featured&page=2')
      .flush({ items: [200], offset: 2, hasMore: true });
    await appRef.whenStable();

    // 7. reset() clears directional error flags immediately
    const nextFail3P = feed.fetchNextPage();
    httpTesting
      .expectOne('/api/items?filter=featured&page=3')
      .flush('next-err-3', { status: 500, statusText: 'Server Error' });
    await nextFail3P;
    expect(feed.isFetchNextPageError()).toBe(true);

    feed.reset();
    expect(feed.status()).toBe('idle');
    expect(feed.isFetchNextPageError()).toBe(false);
    expect(feed.isFetchPreviousPageError()).toBe(false);
  });
});
