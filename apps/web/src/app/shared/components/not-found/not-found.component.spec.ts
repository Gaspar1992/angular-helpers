import { Component, DOCUMENT, PLATFORM_ID, RESPONSE_INIT } from '@angular/core';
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
    expect(extractUrlTokens('/es')).toEqual([]);
    expect(extractUrlTokens('/es/unknown')).toEqual([]);
    expect(extractUrlTokens('/es/blog/missing')).toEqual([]);
    expect(extractUrlTokens('/es/pagina-inexistente')).toEqual(['pagina', 'inexistente']);
    expect(extractUrlTokens('/escape/blog')).toEqual(['escape']);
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
    expect(buildSuggestionQueries('/es')).toEqual([]);
    expect(buildSuggestionQueries('/es/unknown')).toEqual([]);
    expect(buildSuggestionQueries('/es/blog/missing')).toEqual([]);

    expect(getFallbackSuggestionQuery('/docs/invalid-pkg')).toBe('core');
    expect(getFallbackSuggestionQuery('/demo/unknown-demo')).toBe('browser');
    expect(getFallbackSuggestionQuery('/blog/missing-post')).toBe('angular');
    expect(getFallbackSuggestionQuery('/es/blog/missing-post')).toBe('angular');
    expect(getFallbackSuggestionQuery('/es/demo/unknown-demo')).toBe('browser');
    expect(getFallbackSuggestionQuery('/es/docs/invalid-pkg')).toBe('core');
    expect(getFallbackSuggestionQuery('/es')).toBe('inject');
    expect(getFallbackSuggestionQuery('/es/unknown')).toBe('inject');
    expect(getFallbackSuggestionQuery('/escape/blog')).toBe('inject');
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

    const spanishLabels = {
      docs: 'Documentación',
      demo: 'Demos',
      blog: 'Blog',
    };
    expect(formatSuggestionBadge(MOCK_RESULTS[0], spanishLabels)).toBe('Documentación · Core');
    expect(formatSuggestionBadge(MOCK_RESULTS[2], spanishLabels)).toBe('Demos');
    expect(formatSuggestionBadge(MOCK_RESULTS[3], spanishLabels)).toBe('Blog');
    expect(
      formatSuggestionBadge(
        {
          type: 'docs',
          title: 'Docs',
          description: '',
          url: '/docs',
          icon: '',
        },
        spanishLabels,
      ),
    ).toBe('Documentación');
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

  it('forwards queryParams for fnVersion docs and Browser Web API demos and deduplicates entries sharing a URL path', async () => {
    const queryParamResults: SearchResult[] = [
      {
        id: 'docs:clipboard:service',
        type: 'docs',
        kind: 'service',
        title: 'ClipboardService',
        description: 'Clipboard service docs.',
        url: '/docs/browser-web-apis/clipboard',
        icon: '📋',
      },
      {
        id: 'docs:clipboard:fn',
        type: 'docs',
        kind: 'function',
        title: 'injectClipboard',
        description: 'Functional clipboard helper.',
        url: '/docs/browser-web-apis/clipboard',
        queryParams: { variant: 'fn' },
        icon: '⚡',
      },
      {
        type: 'demo',
        kind: 'demo',
        title: 'Clipboard Demo',
        description: 'Interactive clipboard demo.',
        url: '/demo/browser-apis',
        queryParams: { tab: 'clipboard', service: 'clipboard' },
        icon: '🌐',
      },
      {
        type: 'demo',
        kind: 'demo',
        title: 'Battery Demo',
        description: 'Interactive battery demo.',
        url: '/demo/browser-apis',
        queryParams: { tab: 'sensors', service: 'battery' },
        icon: '🔋',
      },
    ];
    searchSuggestionsMock.mockResolvedValue(queryParamResults);

    const fixture = TestBed.createComponent(NotFoundComponent);
    fixture.componentRef.setInput('requestedPathOverride', '/docs/clipboard-missing');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(el.querySelectorAll('[data-testid="suggested-match-row"]').length).toBe(4);
    });

    const hrefs = Array.from(
      el.querySelectorAll<HTMLAnchorElement>('[data-testid="suggested-match-row"]'),
    ).map((anchor) => anchor.getAttribute('href'));

    expect(hrefs).toEqual([
      '/docs/browser-web-apis/clipboard',
      '/docs/browser-web-apis/clipboard?variant=fn',
      '/demo/browser-apis?tab=clipboard&service=clipboard',
      '/demo/browser-apis?tab=sensors&service=battery',
    ]);
  });

  it('preserves ?v=21 on /docs recovery and suggestion links without overwriting item queryParams or leaking to non-docs links', async () => {
    @Component({
      imports: [RouterOutlet],
      template: '<router-outlet />',
    })
    class HostComponent {}

    const mixedResults: SearchResult[] = [
      {
        id: 'docs:clipboard:fn',
        type: 'docs',
        kind: 'function',
        title: 'injectClipboard',
        description: 'Functional clipboard helper.',
        url: '/docs/browser-web-apis/clipboard',
        queryParams: { variant: 'fn' },
        icon: '⚡',
      },
      {
        id: 'docs:core:overview',
        type: 'docs',
        kind: 'guide',
        title: 'Core Overview',
        description: 'Core utilities.',
        url: '/docs/core',
        icon: '📦',
      },
      {
        id: 'demo:clipboard',
        type: 'demo',
        kind: 'demo',
        title: 'Clipboard Demo',
        description: 'Interactive clipboard demo.',
        url: '/demo/browser-apis',
        queryParams: { tab: 'clipboard', service: 'clipboard' },
        icon: '🌐',
      },
      {
        id: 'blog:signals',
        type: 'blog',
        kind: 'blog',
        title: 'Modern Angular Signals',
        description: 'Engineering blog post.',
        url: '/blog/modern-angular',
        icon: '📝',
      },
    ];
    searchSuggestionsMock.mockResolvedValue(mixedResults);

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

    await router.navigateByUrl('/docs/missing-api?v=21');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('a[href="/docs?v=21"]')).not.toBeNull();
    expect(el.querySelector('a[href="/demo"]')).not.toBeNull();
    expect(el.querySelector('a[href="/blog"]')).not.toBeNull();

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(el.querySelectorAll('[data-testid="suggested-match-row"]').length).toBe(4);
    });

    const hrefs = Array.from(
      el.querySelectorAll<HTMLAnchorElement>('[data-testid="suggested-match-row"]'),
    ).map((anchor) => anchor.getAttribute('href'));

    expect(hrefs).toEqual([
      '/docs/browser-web-apis/clipboard?v=21&variant=fn',
      '/docs/core?v=21',
      '/demo/browser-apis?tab=clipboard&service=clipboard',
      '/blog/modern-angular',
    ]);

    fixture.destroy();
  });

  it('renders Spanish copy, /es and /es/blog links, localized badges, and localized SEO metadata on Spanish 404 routes', async () => {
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
    const title = TestBed.inject(Title);
    const meta = TestBed.inject(Meta);
    const doc = TestBed.inject(DOCUMENT);
    const fixture = TestBed.createComponent(HostComponent);

    await router.navigateByUrl('/es/pagina-inexistente');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const root = el.querySelector('[data-testid="not-found-view"]');
    expect(root?.getAttribute('lang')).toBe('es');
    expect(el.querySelector('#not-found-heading')?.textContent?.trim()).toBe(
      'Página no encontrada',
    );
    expect(el.querySelector('[data-testid="not-found-search-btn"]')?.textContent?.trim()).toBe(
      'Buscar documentación',
    );
    expect(el.querySelector('[data-testid="not-found-home-link"]')?.getAttribute('href')).toBe(
      '/es',
    );
    expect(el.querySelector('[data-testid="not-found-home-link"]')?.textContent?.trim()).toBe(
      'Volver al inicio',
    );
    expect(el.querySelector('a[href="/es/blog"]')).not.toBeNull();
    expect(el.querySelector('a[href="/blog?lang=es"]')).toBeNull();
    expect(el.querySelector('nav')?.getAttribute('aria-label')).toBe('Destinos de recuperación');
    expect(el.querySelector('#suggested-matches-heading')?.textContent?.trim()).toBe(
      'Coincidencias sugeridas',
    );

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(el.querySelectorAll('[data-testid="suggested-match-row"]').length).toBe(4);
    });

    expect(searchSuggestionsMock).toHaveBeenCalledWith('pagina inexistente', 4);
    expect(searchSuggestionsMock).not.toHaveBeenCalledWith('es', 4);
    const rows = Array.from(el.querySelectorAll('[data-testid="suggested-match-row"]'));
    expect(rows[0]?.textContent).toContain('Documentación · Core');
    expect(rows[2]?.textContent).toContain('Demos');
    expect(rows[3]?.textContent).toContain('Blog');

    expect(title.getTitle()).toBe('Página no encontrada — Angular Helpers');
    expect(meta.getTag('property="og:locale"')?.content).toBe('es_ES');
    expect(meta.getTag('name="robots"')?.content).toBe('noindex, nofollow');
    expect(doc.documentElement.getAttribute('lang')).toBe('es');

    fixture.destroy();
  });

  it('reactively updates version params, locale copy, links, and SEO metadata across consecutive 404 navigations', async () => {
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
    const title = TestBed.inject(Title);
    const meta = TestBed.inject(Meta);
    const doc = TestBed.inject(DOCUMENT);
    const fixture = TestBed.createComponent(HostComponent);

    await router.navigateByUrl('/docs/missing?v=21');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const mountedHost = el.querySelector('app-not-found');
    expect(el.querySelector('[data-testid="not-found-view"]')?.getAttribute('lang')).toBe('en');
    expect(el.querySelector('#not-found-heading')?.textContent?.trim()).toBe('Page not found');
    expect(el.querySelector('a[href="/docs?v=21"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="not-found-home-link"]')?.getAttribute('href')).toBe('/');
    expect(title.getTitle()).toBe('Not Found — Angular Helpers');
    expect(doc.documentElement.getAttribute('lang')).toBe('en');

    await router.navigateByUrl('/es/missing');
    fixture.detectChanges();

    expect(el.querySelector('app-not-found')).toBe(mountedHost);
    expect(el.querySelector('[data-testid="not-found-view"]')?.getAttribute('lang')).toBe('es');
    expect(el.querySelector('#not-found-heading')?.textContent?.trim()).toBe(
      'Página no encontrada',
    );
    expect(el.querySelector('a[href="/docs"]')).not.toBeNull();
    expect(el.querySelector('a[href="/docs?v=21"]')).toBeNull();
    expect(el.querySelector('[data-testid="not-found-home-link"]')?.getAttribute('href')).toBe(
      '/es',
    );
    expect(el.querySelector('a[href="/es/blog"]')).not.toBeNull();
    expect(el.querySelector('a[href="/blog?lang=es"]')).toBeNull();
    expect(title.getTitle()).toBe('Página no encontrada — Angular Helpers');
    expect(meta.getTag('property="og:locale"')?.content).toBe('es_ES');
    expect(doc.documentElement.getAttribute('lang')).toBe('es');

    fixture.destroy();
  });

  it('skips querying "es" and falls back to section suggestions on /es/blog/missing', async () => {
    @Component({
      imports: [RouterOutlet],
      template: '<router-outlet />',
    })
    class HostComponent {}

    searchSuggestionsMock.mockImplementation((query: string) =>
      Promise.resolve(query === 'angular' ? [MOCK_RESULTS[3], MOCK_RESULTS[0]] : []),
    );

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

    await router.navigateByUrl('/es/blog/missing');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(el.querySelectorAll('[data-testid="suggested-match-row"]').length).toBe(2);
    });

    expect(searchSuggestionsMock).toHaveBeenCalledTimes(1);
    expect(searchSuggestionsMock).toHaveBeenCalledWith('angular', 4);
    expect(searchSuggestionsMock).not.toHaveBeenCalledWith('es', 4);
    const rows = Array.from(el.querySelectorAll('[data-testid="suggested-match-row"]'));
    expect(rows[0]?.textContent).toContain('Blog');
    expect(rows[1]?.textContent).toContain('Documentación · Core');

    fixture.destroy();
  });
});
