import { Component, PLATFORM_ID, RESPONSE_INIT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Meta, Title } from '@angular/platform-browser';
import { provideRouter, Router, RouterOutlet } from '@angular/router';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { SearchService, type SearchResult } from '../../../core/services/search.service';
import { NotFoundComponent } from './not-found.component';
import {
  buildSuggestionQueries,
  extractUrlTokens,
  formatSuggestionBadge,
  getFallbackSuggestionQuery,
  normalizeDisplayPath,
} from './not-found.utils';

const MOCK_RESULTS: SearchResult[] = [
  {
    type: 'docs',
    kind: 'function',
    title: 'injectErrorBoundaryReporter',
    description: 'Reports error boundary failures.',
    url: '/docs/core/inject-error-boundary-reporter',
    icon: '⚡',
  },
  {
    type: 'docs',
    kind: 'guide',
    title: 'Core Overview',
    description: 'Core utilities and error handling.',
    url: '/docs/core',
    icon: '📦',
  },
  {
    type: 'demo',
    kind: 'demo',
    title: 'Browser Web APIs',
    description: 'Interactive demos.',
    url: '/demo/browser-apis',
    icon: '🌐',
  },
  {
    type: 'blog',
    kind: 'blog',
    title: 'Modern Angular Signals',
    description: 'Engineering blog post.',
    url: '/blog/modern-angular',
    icon: '📝',
  },
];

describe('not-found.utils', () => {
  it('normalizes display paths by stripping query params and hash fragments', () => {
    expect(normalizeDisplayPath('/docs/core/inject-error-boundary?v=22#top')).toBe(
      '/docs/core/inject-error-boundary',
    );
    expect(normalizeDisplayPath('unknown-path')).toBe('/unknown-path');
    expect(normalizeDisplayPath('/docs/%E0%A4%A')).toBe('/docs/%E0%A4%A');
    expect(normalizeDisplayPath('')).toBe('/');
    expect(normalizeDisplayPath('?foo=bar')).toBe('/');
  });

  it('extracts meaningful deduplicated tokens and filters generic route noise', () => {
    expect(extractUrlTokens('/docs/core/inject-error-boundary')).toEqual([
      'core',
      'inject',
      'error',
      'boundary',
    ]);
    expect(extractUrlTokens('/demo/unknown-page/404')).toEqual([]);
    expect(extractUrlTokens('/docs/browser-web-apis/injectClipboard')).toEqual([
      'browser',
      'web',
      'apis',
      'inject',
      'clipboard',
    ]);
  });

  it('builds prioritized queries and section fallbacks', () => {
    const queries = buildSuggestionQueries('/docs/core/inject-error-boundary');
    expect(queries[0]).toBe('core inject error boundary');
    expect(queries).toContain('inject error boundary');
    expect(queries).toContain('boundary');

    expect(getFallbackSuggestionQuery('/docs/invalid-pkg')).toBe('core');
    expect(getFallbackSuggestionQuery('/demo/unknown-demo')).toBe('browser');
    expect(getFallbackSuggestionQuery('/blog/missing-post')).toBe('angular');
    expect(getFallbackSuggestionQuery('/random-path')).toBe('inject');
  });

  it('formats section badges for docs, demo, and blog results', () => {
    expect(formatSuggestionBadge(MOCK_RESULTS[0])).toBe('Docs · Core');
    expect(formatSuggestionBadge(MOCK_RESULTS[2])).toBe('Demo');
    expect(formatSuggestionBadge(MOCK_RESULTS[3])).toBe('Blog');
    expect(
      formatSuggestionBadge({
        type: 'docs',
        title: 'Docs',
        description: '',
        url: '/docs',
        icon: '',
      }),
    ).toBe('Docs');
  });
});

describe('NotFoundComponent', () => {
  let searchSuggestionsMock: ReturnType<typeof vi.fn>;
  let searchOpenMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    searchSuggestionsMock = vi.fn().mockResolvedValue(MOCK_RESULTS);
    searchOpenMock = vi.fn();

    TestBed.configureTestingModule({
      imports: [NotFoundComponent],
      providers: [
        provideRouter([]),
        {
          provide: SearchService,
          useValue: {
            open: searchOpenMock,
            searchSuggestions: searchSuggestionsMock,
          },
        },
      ],
    });
  });

  it('renders requested path, SEO not-found metadata, navigation links, and streamed suggestions', async () => {
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'url', 'get').mockReturnValue('/docs/core/inject-error-boundary');

    const fixture = TestBed.createComponent(NotFoundComponent);
    fixture.detectChanges();

    // Main content renders immediately without waiting for suggestions
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('main#main-content')).not.toBeNull();
    expect(el.querySelector('[data-testid="requested-url-pill"]')?.textContent?.trim()).toBe(
      '/docs/core/inject-error-boundary',
    );
    expect(el.querySelector('a[href="/"]')).not.toBeNull();
    expect(el.querySelector('a[href="/docs"]')).not.toBeNull();
    expect(el.querySelector('a[href="/demo"]')).not.toBeNull();
    expect(el.querySelector('a[href="/blog"]')).not.toBeNull();

    // SEO metadata sets Not Found title and noindex robots tag
    const title = TestBed.inject(Title);
    const meta = TestBed.inject(Meta);
    expect(title.getTitle()).toBe('Not Found — Angular Helpers');
    expect(meta.getTag('name="robots"')?.content).toBe('noindex, nofollow');

    // Wait for async suggestions to stream in
    await vi.waitFor(() => {
      fixture.detectChanges();
      const rows = el.querySelectorAll('[data-testid="suggested-match-row"]');
      expect(rows.length).toBe(4);
    });

    expect(searchSuggestionsMock).toHaveBeenCalledWith('core inject error boundary', 4);
    const firstRow = el.querySelector('[data-testid="suggested-match-row"]');
    expect(firstRow?.textContent).toContain('injectErrorBoundaryReporter');
    expect(firstRow?.textContent).toContain('Docs · Core');

    // Clicking Search Docs triggers SearchService.open()
    const searchBtn = el.querySelector<HTMLButtonElement>('[data-testid="not-found-search-btn"]');
    searchBtn?.click();
    expect(searchOpenMock).toHaveBeenCalledTimes(1);

    // Destroying clears robots meta tag
    fixture.destroy();
    expect(meta.getTag('name="robots"')).toBeNull();
  });

  it('omits duplicate <main> landmark when scoped is true and supports requestedPathOverride', async () => {
    const fixture = TestBed.createComponent(NotFoundComponent);
    fixture.componentRef.setInput('scoped', true);
    fixture.componentRef.setInput('requestedPathOverride', '/docs/invalid-pkg');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('main')).toBeNull();
    expect(el.querySelector('[data-testid="requested-url-pill"]')?.textContent?.trim()).toBe(
      '/docs/invalid-pkg',
    );
  });

  it('falls back to section suggestions when token queries return no results', async () => {
    searchSuggestionsMock.mockImplementation((query: string) =>
      Promise.resolve(query === 'browser' ? [MOCK_RESULTS[2]] : []),
    );

    const fixture = TestBed.createComponent(NotFoundComponent);
    fixture.componentRef.setInput('requestedPathOverride', '/demo/missing-widget');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(el.querySelectorAll('[data-testid="suggested-match-row"]').length).toBe(1);
    });

    expect(searchSuggestionsMock).toHaveBeenCalledWith('widget', 4);
    expect(searchSuggestionsMock).toHaveBeenCalledWith('browser', 4);
  });

  it('caps fallback suggestions at 4 items and deduplicates results', async () => {
    const extraResult: SearchResult = {
      type: 'docs',
      kind: 'guide',
      title: 'Security Overview',
      description: 'Security utilities.',
      url: '/docs/security',
      icon: '🔒',
    };
    searchSuggestionsMock.mockImplementation((query: string) =>
      Promise.resolve(query === 'inject' ? [...MOCK_RESULTS, extraResult] : []),
    );

    const fixture = TestBed.createComponent(NotFoundComponent);
    fixture.componentRef.setInput('requestedPathOverride', '/');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(el.querySelectorAll('[data-testid="suggested-match-row"]').length).toBe(4);
    });
  });

  it('sets HTTP 404 on RESPONSE_INIT and skips browser suggestion loading on server platform', () => {
    const responseInit: ResponseInit = { status: 200 };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [NotFoundComponent],
      providers: [
        provideRouter([]),
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: RESPONSE_INIT, useValue: responseInit },
        {
          provide: SearchService,
          useValue: {
            open: searchOpenMock,
            searchSuggestions: searchSuggestionsMock,
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(NotFoundComponent);
    fixture.componentRef.setInput('requestedPathOverride', '/missing-ssr');
    fixture.detectChanges();

    expect(responseInit.status).toBe(404);
    expect(searchSuggestionsMock).not.toHaveBeenCalled();

    fixture.destroy();
  });

  it('updates requestedPath and refreshes suggestions across consecutive 404 navigations while mounted', async () => {
    @Component({
      imports: [RouterOutlet],
      template: '<router-outlet />',
    })
    class HostComponent {}

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        provideRouter([{ path: '**', component: NotFoundComponent }]),
        {
          provide: SearchService,
          useValue: {
            open: searchOpenMock,
            searchSuggestions: searchSuggestionsMock,
          },
        },
      ],
    });

    const router = TestBed.inject(Router);
    const fixture = TestBed.createComponent(HostComponent);

    await router.navigateByUrl('/docs/missing-first');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const firstNotFoundEl = el.querySelector('app-not-found');
    expect(firstNotFoundEl).not.toBeNull();
    expect(el.querySelector('[data-testid="requested-url-pill"]')?.textContent?.trim()).toBe(
      '/docs/missing-first',
    );

    await vi.waitFor(() => {
      expect(searchSuggestionsMock).toHaveBeenCalledWith('first', 4);
    });

    searchSuggestionsMock.mockClear();
    searchSuggestionsMock.mockResolvedValue([MOCK_RESULTS[3]]);

    await router.navigateByUrl('/blog/missing-second');
    fixture.detectChanges();

    // Same NotFoundComponent host stays mounted across consecutive wildcard 404 navigations
    expect(el.querySelector('app-not-found')).toBe(firstNotFoundEl);
    expect(el.querySelector('[data-testid="requested-url-pill"]')?.textContent?.trim()).toBe(
      '/blog/missing-second',
    );

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(searchSuggestionsMock).toHaveBeenCalledWith('second', 4);
      const rows = el.querySelectorAll('[data-testid="suggested-match-row"]');
      expect(rows.length).toBe(1);
      expect(rows[0]?.textContent).toContain('Modern Angular Signals');
    });

    fixture.destroy();
  });
});
