// @vitest-environment node
import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import { DOCUMENT, provideZonelessChangeDetection } from '@angular/core';
import { HttpBackend, HttpResponse, provideHttpClient, withFetch } from '@angular/common/http';
import { createApplication } from '@angular/platform-browser';
import { platformServer } from '@angular/platform-server';
import { provideServerRendering } from '@angular/ssr';
import { of } from 'rxjs';

import { workerHttpInfiniteResource } from './worker-http-infinite-resource';
import { keepPreviousData } from './worker-http-resource';

interface SsrPage {
  items: string[];
  nextCursor: string | null;
}

describe('workerHttpInfiniteResource (Node / SSR environment without window or document)', () => {
  it('creates, loads pages, and destroys cleanly under isPlatformServer without DOM listeners', async () => {
    expect(typeof window).toBe('undefined');
    expect(typeof document).toBe('undefined');

    const mockBackend: HttpBackend = {
      handle: (req) => {
        if (req.urlWithParams === '/api/ssr-feed') {
          return of(
            new HttpResponse({
              status: 200,
              body: { items: ['ssr-1'], nextCursor: 'c2' },
            }),
          );
        }
        return of(
          new HttpResponse({
            status: 200,
            body: { items: ['ssr-2'], nextCursor: null },
          }),
        );
      },
    };

    const platform = platformServer([
      {
        provide: DOCUMENT,
        useValue: {
          location: { origin: 'http://localhost', href: 'http://localhost/' },
          cookie: '',
        },
      },
    ]);

    try {
      const appRef = await createApplication(
        {
          providers: [
            provideServerRendering(),
            provideZonelessChangeDetection(),
            provideHttpClient(withFetch()),
            { provide: HttpBackend, useValue: mockBackend },
          ],
        },
        { platformRef: platform },
      );

      try {
        const feed = workerHttpInfiniteResource<SsrPage, string | null>(
          (cursor) => (cursor ? `/api/ssr-feed?cursor=${cursor}` : '/api/ssr-feed'),
          {
            injector: appRef.injector,
            initialPageParam: null,
            getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
            placeholderData: keepPreviousData,
            workerContext: { cacheTags: ['ssr-feed'] },
            refetchOnWindowFocus: true,
            refetchOnReconnect: true,
            refetchInterval: 5000,
          },
        );

        appRef.tick();
        await appRef.whenStable();

        expect(feed.status()).toBe('resolved');
        expect(feed.isPlaceholderData()).toBe(false);
        expect(feed.isFetchNextPageError()).toBe(false);
        expect(feed.isFetchPreviousPageError()).toBe(false);
        expect(feed.pages()).toEqual([{ items: ['ssr-1'], nextCursor: 'c2' }]);
        expect(feed.hasNextPage()).toBe(true);

        await feed.fetchNextPage();
        expect(feed.pages()).toEqual([
          { items: ['ssr-1'], nextCursor: 'c2' },
          { items: ['ssr-2'], nextCursor: null },
        ]);
        expect(feed.hasNextPage()).toBe(false);
        expect(feed.isPlaceholderData()).toBe(false);
        expect(feed.isFetchNextPageError()).toBe(false);
        expect(feed.isFetchPreviousPageError()).toBe(false);
      } finally {
        appRef.destroy();
      }
    } finally {
      platform.destroy();
    }
  });
});
