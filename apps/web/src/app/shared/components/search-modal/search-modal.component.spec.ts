import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { SearchModalComponent } from './search-modal.component';
import { SearchService, type SearchResult } from '../../../core/services/search.service';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { DocsHistoryService } from '../../../docs/services/docs-history.service';
import { AngularVersion, DocsVersionService } from '../../../docs/services/docs-version.service';

describe('SearchModalComponent', () => {
  const isOpen = signal(true);
  const query = signal('storage');
  const searching = signal(false);
  const settledQuery = signal('storage');
  const results = signal<SearchResult[]>([
    {
      type: 'docs',
      title: 'Storage',
      description: 'Worker storage package',
      url: '/docs/storage',
      icon: '💾',
    },
    {
      type: 'demo',
      title: 'Storage Demo',
      description: 'Interactive storage demo',
      url: '/demo/storage',
      icon: '🧪',
    },
  ]);

  let announceSpy: ReturnType<typeof vi.fn>;
  let closeSpy: ReturnType<typeof vi.fn>;
  const originalResizeObserver = globalThis.ResizeObserver;

  function mockHorizontalScrollMetrics(
    el: HTMLElement,
    metrics: { clientWidth: number; scrollWidth: number; scrollLeft: number },
  ): void {
    Object.defineProperty(el, 'clientWidth', {
      configurable: true,
      value: metrics.clientWidth,
    });
    Object.defineProperty(el, 'scrollWidth', {
      configurable: true,
      value: metrics.scrollWidth,
    });
    Object.defineProperty(el, 'scrollLeft', {
      configurable: true,
      writable: true,
      value: metrics.scrollLeft,
    });
  }

  afterEach(() => {
    if (originalResizeObserver === undefined) {
      delete (globalThis as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
    } else {
      globalThis.ResizeObserver = originalResizeObserver;
    }
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    isOpen.set(true);
    query.set('storage');
    searching.set(false);
    settledQuery.set('storage');
    results.set([
      {
        type: 'docs',
        title: 'Storage',
        description: 'Worker storage package',
        url: '/docs/storage',
        icon: '💾',
      },
      {
        type: 'demo',
        title: 'Storage Demo',
        description: 'Interactive storage demo',
        url: '/demo/storage',
        icon: '🧪',
      },
    ]);
    announceSpy = vi.fn();
    closeSpy = vi.fn(() => isOpen.set(false));

    TestBed.configureTestingModule({
      imports: [SearchModalComponent],
      providers: [
        provideRouter([]),
        {
          provide: SearchService,
          useValue: {
            isOpen,
            query,
            searching,
            settledQuery,
            results,
            close: closeSpy,
          },
        },
        {
          provide: LiveAnnouncerService,
          useValue: {
            announce: announceSpy,
            clear: vi.fn(),
          },
        },
        {
          provide: DocsHistoryService,
          useValue: {
            historyItems: signal([]),
            clearHistory: vi.fn(),
          },
        },
      ],
    });
  });

  it('renders only role="option" elements inside role="listbox" and announces result counts', () => {
    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();

    const listbox = fixture.nativeElement.querySelector('[role="listbox"]') as HTMLElement;
    expect(listbox).toBeTruthy();

    const directChildren = Array.from(listbox.children) as HTMLElement[];
    expect(directChildren.length).toBe(2);
    expect(directChildren.every((el) => el.getAttribute('role') === 'option')).toBe(true);

    expect(announceSpy).toHaveBeenCalledWith('Found 2 results for storage');
  });

  it('announces empty state when query yields no results', () => {
    results.set([]);
    query.set('zzzz-missing');
    settledQuery.set('zzzz-missing');

    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[role="listbox"]')).toBeNull();
    expect(announceSpy).toHaveBeenCalledWith('No results for "zzzz-missing"');
  });

  it('hides empty state and suppresses announcements while a query is pending', () => {
    results.set([]);
    query.set('angular');
    searching.set(false);
    settledQuery.set('');

    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();

    const textWhileDebouncing = fixture.nativeElement.textContent as string;
    expect(fixture.nativeElement.querySelector('[data-search-loading]')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('.search-progress-bar')).toBeTruthy();
    expect(textWhileDebouncing).not.toContain('No results for');
    expect(textWhileDebouncing).not.toContain('Suggested searches');
    expect(announceSpy).not.toHaveBeenCalled();

    // Also stays in loading state while worker is actively searching
    searching.set(true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-search-loading]')).toBeTruthy();
    expect(fixture.nativeElement.textContent).not.toContain('No results for');
    expect(announceSpy).not.toHaveBeenCalled();

    // Once query settles with empty results, empty state renders and announces
    searching.set(false);
    settledQuery.set('angular');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-search-loading]')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('No results for "angular"');
    expect(announceSpy).toHaveBeenCalledWith('No results for "angular"');
  });

  it('announces singular result count and skips announcing while searching or closed or empty', () => {
    results.set([
      {
        type: 'blog',
        title: 'Blog Post',
        description: 'Release notes',
        url: '/blog/release',
        icon: '📝',
      },
    ]);
    query.set('release');
    settledQuery.set('release');

    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();
    expect(announceSpy).toHaveBeenCalledWith('Found 1 result for release');

    announceSpy.mockClear();
    searching.set(true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.search-progress-bar')).toBeTruthy();
    expect(announceSpy).not.toHaveBeenCalled();

    searching.set(false);
    query.set('   ');
    fixture.detectChanges();
    expect(announceSpy).not.toHaveBeenCalled();

    isOpen.set(false);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="dialog"]')).toBeNull();
  });

  it('handles input events, backdrop clicks, and window Escape keydown', () => {
    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();

    const input = fixture.nativeElement.querySelector('input[role="combobox"]') as HTMLInputElement;
    input.value = 'worker';
    input.dispatchEvent(new Event('input'));
    expect(query()).toBe('worker');

    // Non-Escape key does not close
    const otherKey = new KeyboardEvent('keydown', { key: 'a', cancelable: true });
    window.dispatchEvent(otherKey);
    expect(closeSpy).not.toHaveBeenCalled();

    // Clicking inside modal container does not close
    const dialog = fixture.nativeElement.querySelector('[role="dialog"]') as HTMLElement;
    const inner = fixture.nativeElement.querySelector('#search-modal-title') as HTMLElement;
    inner.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(closeSpy).not.toHaveBeenCalled();

    // Clicking directly on backdrop closes
    dialog.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    fixture.detectChanges();
    expect(closeSpy).toHaveBeenCalledTimes(1);

    // Window Escape when closed is a no-op
    closeSpy.mockClear();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(closeSpy).not.toHaveBeenCalled();

    // Window Escape when open closes and prevents default
    isOpen.set(true);
    fixture.detectChanges();
    const escEvent = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    window.dispatchEvent(escEvent);
    expect(escEvent.defaultPrevented).toBe(true);
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('navigates results with wrap-around, selects active result, and maps badge classes', () => {
    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();
    const comp = fixture.componentInstance;

    expect(comp.activeIndex()).toBe(0);
    comp.navigateResults(1);
    expect(comp.activeIndex()).toBe(1);
    comp.navigateResults(1);
    expect(comp.activeIndex()).toBe(0);
    comp.navigateResults(-1);
    expect(comp.activeIndex()).toBe(1);

    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    comp.selectActiveResult();
    expect(navigateSpy).toHaveBeenCalledWith(['/demo/storage'], {});
    expect(closeSpy).toHaveBeenCalledTimes(1);

    // No-op when results are empty
    closeSpy.mockClear();
    results.set([]);
    comp.navigateResults(1);
    comp.selectActiveResult();
    expect(closeSpy).not.toHaveBeenCalled();

    expect(comp.getTypeClass('docs')).toBe('badge-primary');
    expect(comp.getTypeClass('blog')).toBe('badge-secondary');
    expect(comp.getTypeClass('demo')).toBe('badge-accent');
    expect(comp.getTypeClass('unknown' as SearchResult['type'])).toBe('');
  });

  it('binds fragment on search result links and passes fragment to router.navigate on Enter', () => {
    results.set([
      {
        id: 'guide:getting-started:compatibility',
        type: 'docs',
        kind: 'guide',
        category: 'guides',
        title: 'Compatibility & Peers',
        description: 'Peer dependencies matrix.',
        url: '/docs/getting-started',
        fragment: 'compatibility',
        icon: '📘',
      },
    ]);
    query.set('peer dependencies');
    settledQuery.set('peer dependencies');

    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();

    const anchor = fixture.nativeElement.querySelector(
      '#search-results-list a[role="option"]',
    ) as HTMLAnchorElement;
    expect(anchor).toBeTruthy();
    expect(anchor.getAttribute('href')).toBe('/docs/getting-started#compatibility');

    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    fixture.componentInstance.selectActiveResult();
    expect(navigateSpy).toHaveBeenCalledWith(['/docs/getting-started'], {
      fragment: 'compatibility',
    });
  });

  it('renders recent history when query is empty and history items exist', () => {
    const clearHistory = vi.fn();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [SearchModalComponent],
      providers: [
        provideRouter([]),
        {
          provide: SearchService,
          useValue: {
            isOpen: signal(true),
            query: signal(''),
            searching: signal(false),
            settledQuery: signal(''),
            results: signal([]),
            close: closeSpy,
          },
        },
        {
          provide: LiveAnnouncerService,
          useValue: {
            announce: announceSpy,
            clear: vi.fn(),
          },
        },
        {
          provide: DocsHistoryService,
          useValue: {
            historyItems: signal([{ label: 'Storage', route: '/docs/storage' }]),
            clearHistory,
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();

    const clearBtn = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
    expect(clearBtn.textContent?.trim()).toBe('Clear history');
    clearBtn.click();
    expect(clearHistory).toHaveBeenCalledTimes(1);
  });

  it('filters results by category chip, resets activeIndex to 0, and supports clearing query', () => {
    results.set([
      {
        id: 'fn:battery',
        type: 'docs',
        kind: 'function',
        category: 'functions',
        title: 'injectBattery()',
        subtitle: '@angular-helpers/browser-web-apis',
        description: 'Reactive battery signal',
        snippet: 'Reactive battery signal',
        url: '/docs/browser-web-apis/battery',
        icon: '🌐',
      },
      {
        id: 'svc:battery',
        type: 'docs',
        kind: 'service',
        category: 'services',
        title: 'BatteryService',
        subtitle: '@angular-helpers/browser-web-apis',
        description: 'Battery Status API service',
        snippet: 'Battery Status API service',
        url: '/docs/browser-web-apis/battery',
        icon: '🌐',
      },
      {
        id: 'method:battery',
        type: 'docs',
        kind: 'method',
        category: 'methods',
        title: 'watchBatteryInfo()',
        subtitle: 'BatteryService · browser-web-apis',
        description: 'Returns Observable<BatteryInfo>',
        snippet: 'Returns Observable<BatteryInfo>',
        url: '/docs/browser-web-apis/battery',
        icon: '🌐',
      },
      {
        id: 'demo:battery',
        type: 'demo',
        kind: 'demo',
        category: 'demos',
        title: 'Battery Status Demo',
        subtitle: 'Interactive Playground · System',
        description: 'Live demo of battery events',
        snippet: 'Live demo of battery events',
        url: '/demo/browser-apis',
        icon: '🌐',
      },
    ]);
    query.set('battery');
    settledQuery.set('battery');

    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();
    const comp = fixture.componentInstance;

    // Highlighted mark elements rendered safely via template loop
    const marks = fixture.nativeElement.querySelectorAll('mark');
    expect(marks.length).toBeGreaterThan(0);

    // Move activeIndex to 2, then click Methods chip -> activeIndex resets to 0
    comp.navigateResults(2);
    expect(comp.activeIndex()).toBe(2);

    const buttons = Array.from(
      fixture.nativeElement.querySelectorAll('button'),
    ) as HTMLButtonElement[];
    const methodsChip = buttons.find((b) => b.textContent?.trim() === 'Methods');
    expect(methodsChip).toBeTruthy();
    methodsChip?.click();
    fixture.detectChanges();

    expect(comp.selectedCategory()).toBe('methods');
    expect(comp.activeIndex()).toBe(0);
    expect(comp.filteredResults().length).toBe(1);
    expect(comp.filteredResults()[0].title).toBe('watchBatteryInfo()');

    // Selecting Guides & Blog shows zero-result filter recovery with "Show all results"
    const guidesChip = buttons.find((b) => b.textContent?.trim() === 'Guides & Blog');
    guidesChip?.click();
    fixture.detectChanges();
    expect(comp.filteredResults().length).toBe(0);
    expect(fixture.nativeElement.textContent).toContain('Show all results');

    // Clear query button resets query and category
    const clearQueryBtn = fixture.nativeElement.querySelector(
      'button[aria-label="Clear search query"]',
    ) as HTMLButtonElement;
    expect(clearQueryBtn).toBeTruthy();
    clearQueryBtn.click();
    fixture.detectChanges();
    expect(query()).toBe('');
    expect(comp.selectedCategory()).toBe('all');
  });

  it('renders suggested searches and 9 package quick-jump links on zero-result queries', () => {
    results.set([]);
    query.set('zzzz-unmatched-symbol');
    settledQuery.set('zzzz-unmatched-symbol');

    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('No results for "zzzz-unmatched-symbol"');
    expect(text).toContain('Suggested searches');
    expect(text).toContain('Browse packages');

    // Clicking a suggested query chip updates query
    const suggestionBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: any) => b.textContent?.trim() === 'injectBattery',
    ) as HTMLButtonElement | undefined;
    expect(suggestionBtn).toBeTruthy();
    suggestionBtn?.click();
    expect(query()).toBe('injectBattery');

    // Reset back to unmatched to check package links
    query.set('zzzz-unmatched-symbol');
    fixture.detectChanges();
    const packageLinks = fixture.nativeElement.querySelectorAll(
      'a[href^="/docs/"]:not([href="/docs/api"])',
    );
    expect(packageLinks.length).toBe(10);
  });

  it('filters results by package pills combined with category chips and links to /docs/api in footer', () => {
    results.set([
      {
        id: 'fn:core:inject-platform',
        type: 'docs',
        kind: 'function',
        category: 'functions',
        packageId: 'core',
        title: 'injectPlatform()',
        description: 'Platform helper',
        url: '/docs/core/inject-platform',
        icon: '⚡',
      },
      {
        id: 'fn:storage:inject-storage',
        type: 'docs',
        kind: 'function',
        category: 'functions',
        packageId: 'storage',
        title: 'injectStorage()',
        description: 'Storage helper',
        url: '/docs/storage/inject-storage',
        icon: '💾',
      },
      {
        id: 'demo:storage',
        type: 'demo',
        kind: 'demo',
        category: 'demos',
        packageId: 'storage',
        title: 'Storage Demo',
        description: 'Interactive storage demo',
        url: '/demo/storage',
        icon: '💾',
      },
    ]);
    query.set('inject');
    settledQuery.set('inject');

    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const pkgGroup = el.querySelector('[data-testid="search-package-filters"]');
    // All Packages + 10 packages = 11 pills
    expect(pkgGroup?.querySelectorAll('button').length).toBe(11);

    // Filter by storage package
    const storagePill = el.querySelector('[data-testid="search-pkg-storage"]') as HTMLButtonElement;
    storagePill.click();
    fixture.detectChanges();
    expect(storagePill.getAttribute('aria-pressed')).toBe('true');
    expect(fixture.componentInstance.filteredResults().length).toBe(2);

    // Combine with Functions category
    fixture.componentInstance.selectCategory('functions');
    fixture.detectChanges();
    expect(fixture.componentInstance.filteredResults().map((r) => r.title)).toEqual([
      'injectStorage()',
    ]);

    // Filter to a package with 0 matches -> reset button restores all results
    const securityPill = el.querySelector(
      '[data-testid="search-pkg-security"]',
    ) as HTMLButtonElement;
    securityPill.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.filteredResults().length).toBe(0);
    const showAllBtn = Array.from(el.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Show all results',
    ) as HTMLButtonElement | undefined;
    expect(showAllBtn).toBeTruthy();
    showAllBtn?.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.filteredResults().length).toBe(3);

    // Footer includes API Explorer link
    const footerExplorerLink = el.querySelector(
      '[data-testid="search-modal-api-explorer-link"]',
    ) as HTMLAnchorElement | null;
    expect(footerExplorerLink).toBeTruthy();
    expect(footerExplorerLink?.getAttribute('href')).toBe('/docs/api');
  });

  it('passes queryParams on result links and when selecting an active function result', () => {
    results.set([
      {
        id: 'fn:browser-web-apis:clipboard:injectClipboard',
        type: 'docs',
        kind: 'function',
        category: 'functions',
        title: 'injectClipboard()',
        subtitle: '@angular-helpers/browser-web-apis',
        description: 'Reactive clipboard function',
        url: '/docs/browser-web-apis/clipboard',
        queryParams: { variant: 'fn' },
        icon: '🌐',
      },
    ]);
    query.set('injectClipboard');
    settledQuery.set('injectclipboard');

    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();

    const link = fixture.nativeElement.querySelector('a[role="option"]') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/docs/browser-web-apis/clipboard?variant=fn');

    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    fixture.componentInstance.selectActiveResult();
    expect(navigateSpy).toHaveBeenCalledWith(['/docs/browser-web-apis/clipboard'], {
      queryParams: { variant: 'fn' },
    });
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('shows all 10 v21 packages including yjs and testing in filter chips and quick-jump cards, and resets unavailable selectedPackage', () => {
    const versionService = TestBed.inject(DocsVersionService);
    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();
    const comp = fixture.componentInstance;

    // Select yjs while in v22
    comp.selectPackage('yjs');
    expect(comp.selectedPackage()).toBe('yjs');

    // Switch to v21 -> yjs and testing remain available in v21
    versionService.setVersion(AngularVersion.v21);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const pkgGroup = el.querySelector('[data-testid="search-package-filters"]');
    // All Packages + 10 v21 packages = 11 pills
    expect(pkgGroup?.querySelectorAll('button').length).toBe(11);
    expect(el.querySelector('[data-testid="search-pkg-yjs"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="search-pkg-testing"]')).not.toBeNull();
    expect(comp.selectedPackage()).toBe('yjs');

    // Selecting an unavailable package resets to 'all' when version changes
    comp.selectPackage('unavailable-pkg');
    expect(comp.selectedPackage()).toBe('unavailable-pkg');
    versionService.setVersion(AngularVersion.v22);
    fixture.detectChanges();
    expect(comp.selectedPackage()).toBe('all');

    // Switch back to v21 and verify selecting a supported package stays selected
    versionService.setVersion(AngularVersion.v21);
    fixture.detectChanges();
    comp.selectPackage('storage');
    expect(comp.selectedPackage()).toBe('storage');

    // Quick-jump package links on zero-result query show all 10 v21 packages
    results.set([]);
    query.set('zzzz-unmatched-v21');
    settledQuery.set('zzzz-unmatched-v21');
    fixture.detectChanges();

    const packageLinks = Array.from(
      el.querySelectorAll<HTMLAnchorElement>('a[href^="/docs/"]:not([href^="/docs/api"])'),
    );
    expect(packageLinks.length).toBe(10);
    expect(packageLinks.some((a) => a.getAttribute('href')?.startsWith('/docs/yjs'))).toBe(true);
    expect(packageLinks.some((a) => a.getAttribute('href')?.startsWith('/docs/testing'))).toBe(
      true,
    );
  });

  it('preserves ?v=21 across search results, quick-jump links, recent history, and footer links', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/?v=21');

    results.set([
      {
        id: 'fn:storage:inject-storage-signal',
        type: 'docs',
        kind: 'function',
        category: 'functions',
        title: 'injectStorageSignal()',
        description: 'Reactive storage signal',
        url: '/docs/storage/inject-storage-signal',
        queryParams: { variant: 'fn' },
        icon: '💾',
      },
    ]);
    query.set('storage');
    settledQuery.set('storage');

    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    const resultLink = el.querySelector('a[role="option"]') as HTMLAnchorElement;
    expect(resultLink.getAttribute('href')).toBe(
      '/docs/storage/inject-storage-signal?v=21&variant=fn',
    );

    const footerApiLink = el.querySelector(
      '[data-testid="search-modal-api-explorer-link"]',
    ) as HTMLAnchorElement;
    expect(footerApiLink.getAttribute('href')).toBe('/docs/api?v=21');

    const footerDocsLink = el.querySelector<HTMLAnchorElement>(
      '[data-testid="search-modal-full-docs-link"]',
    );
    expect(footerDocsLink?.getAttribute('href')).toBe('/docs?v=21');

    // Quick-jump package links preserve ?v=21
    results.set([]);
    query.set('zzzz-empty');
    settledQuery.set('zzzz-empty');
    fixture.detectChanges();

    const quickJumpLinks = Array.from(
      el.querySelectorAll<HTMLAnchorElement>('a[href^="/docs/"]:not([href^="/docs/api"])'),
    );
    expect(quickJumpLinks.length).toBe(10);
    expect(quickJumpLinks.every((a) => a.getAttribute('href')?.includes('v=21'))).toBe(true);
  });

  it('preserves ?v=21 on recent history links', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [SearchModalComponent],
      providers: [
        provideRouter([]),
        {
          provide: SearchService,
          useValue: {
            isOpen: signal(true),
            query: signal(''),
            searching: signal(false),
            settledQuery: signal(''),
            results: signal([]),
            close: closeSpy,
          },
        },
        {
          provide: LiveAnnouncerService,
          useValue: {
            announce: announceSpy,
            clear: vi.fn(),
          },
        },
        {
          provide: DocsHistoryService,
          useValue: {
            historyItems: signal([{ label: 'Storage', route: '/docs/storage' }]),
            clearHistory: vi.fn(),
          },
        },
      ],
    });

    const router = TestBed.inject(Router);
    await router.navigateByUrl('/?v=21');

    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();

    const historyLink = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLAnchorElement>('a'),
    ).find((a) => a.textContent?.includes('/docs/storage'));
    expect(historyLink?.getAttribute('href')).toBe('/docs/storage?v=21');
  });

  it('applies a visible 2px focus-within outline on the search input container', () => {
    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();

    const inputContainer = fixture.nativeElement.querySelector(
      '.search-input-container',
    ) as HTMLElement;
    expect(inputContainer).toBeTruthy();
    expect(inputContainer.className).toContain('focus-within:outline-2');
    expect(inputContainer.className).toContain('focus-within:outline-offset-2');
    expect(inputContainer.className).toContain('focus-within:outline-primary');
  });

  it('bounds modal height to the viewport with pinned header/footer and flexible results container', () => {
    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const dialog = el.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.getAttribute('lang')).toBe('en');
    const modalCard = el.querySelector('[data-testid="search-modal-card"]') as HTMLElement;
    const header = el.querySelector('[data-testid="search-modal-header"]') as HTMLElement;
    const resultsContainer = el.querySelector(
      '[data-testid="search-results-container"]',
    ) as HTMLElement;
    const footer = el.querySelector('[data-testid="search-modal-footer"]') as HTMLElement;

    expect(dialog.className).toContain('overflow-y-auto');
    expect(dialog.className).toContain('py-4');
    expect(modalCard.className).toContain('search-modal-card');
    expect(modalCard.className).toContain('flex-col');
    expect(header.className).toContain('shrink-0');
    expect(footer.className).toContain('shrink-0');

    expect(resultsContainer.className).toContain('flex-1');
    expect(resultsContainer.className).toContain('min-h-0');
    expect(resultsContainer.className).toContain('overflow-y-auto');
    expect(resultsContainer.className).not.toContain('max-h-[430px]');
  });

  it('renders category and package filter chips in single-row horizontally scrollable strips', () => {
    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const categoryGroup = el.querySelector(
      '[data-testid="search-category-filters"]',
    ) as HTMLElement;
    const packageGroup = el.querySelector('[data-testid="search-package-filters"]') as HTMLElement;

    for (const group of [categoryGroup, packageGroup]) {
      expect(group).toBeTruthy();
      expect(group.className).toContain('flex-nowrap');
      expect(group.className).toContain('overflow-x-auto');
      expect(group.className).toContain('no-scrollbar');
      expect(group.className).not.toContain('flex-wrap');
    }

    const categoryButtons = Array.from(categoryGroup.querySelectorAll('button'));
    const packageButtons = Array.from(packageGroup.querySelectorAll('button'));
    expect(categoryButtons.length).toBe(6);
    expect(packageButtons.length).toBe(11);
    expect(categoryButtons.every((b) => b.className.includes('shrink-0'))).toBe(true);
    expect(packageButtons.every((b) => b.className.includes('shrink-0'))).toBe(true);
  });

  it('keeps footer links non-wrapping for narrow mobile viewports', () => {
    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const apiExplorerLink = el.querySelector(
      '[data-testid="search-modal-api-explorer-link"]',
    ) as HTMLElement;
    const fullDocsLink = el.querySelector(
      '[data-testid="search-modal-full-docs-link"]',
    ) as HTMLElement;

    expect(apiExplorerLink.className).toContain('whitespace-nowrap');
    expect(fullDocsLink.className).toContain('whitespace-nowrap');
    expect(fullDocsLink.textContent).toContain('Full Docs');
    expect(fullDocsLink.textContent).toContain('Full Documentation');
  });

  it('forwards demo queryParams and fragment identically for pointer clicks and keyboard selection', () => {
    results.set([
      {
        id: 'demo:browser-apis:clipboard',
        type: 'demo',
        kind: 'demo',
        category: 'demos',
        packageId: 'browser-web-apis',
        title: 'Clipboard Demo',
        subtitle: 'Interactive Playground · Storage',
        description: 'Interactive copy and paste playground',
        url: '/demo/browser-apis',
        queryParams: { tab: 'storage', service: 'clipboard' },
        fragment: 'clipboard',
        icon: '🌐',
      },
    ]);
    query.set('clipboard');
    settledQuery.set('clipboard');

    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();

    const link = fixture.nativeElement.querySelector('a[role="option"]') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe(
      '/demo/browser-apis?tab=storage&service=clipboard#clipboard',
    );

    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    fixture.componentInstance.selectActiveResult();
    expect(navigateSpy).toHaveBeenCalledWith(['/demo/browser-apis'], {
      queryParams: { tab: 'storage', service: 'clipboard' },
      fragment: 'clipboard',
    });
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('drops page-local params and v on demo/blog targets while keeping only v on /docs targets', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [SearchModalComponent],
      providers: [
        provideRouter([{ path: '**', component: SearchModalComponent }]),
        {
          provide: SearchService,
          useValue: {
            isOpen,
            query,
            searching,
            settledQuery,
            results,
            close: closeSpy,
          },
        },
        {
          provide: LiveAnnouncerService,
          useValue: {
            announce: announceSpy,
            clear: vi.fn(),
          },
        },
        {
          provide: DocsHistoryService,
          useValue: {
            historyItems: signal([{ label: 'Storage', route: '/docs/storage' }]),
            clearHistory: vi.fn(),
          },
        },
      ],
    });

    const router = TestBed.inject(Router);
    await router.navigateByUrl('/docs/api?q=signal&pkg=core&fn=true&v=21');

    results.set([
      {
        id: 'demo:browser-apis:geolocation',
        type: 'demo',
        kind: 'demo',
        category: 'demos',
        title: 'Geolocation Demo',
        description: 'Live coordinates demo',
        url: '/demo/browser-apis',
        queryParams: { tab: 'location', service: 'geolocation' },
        fragment: 'geolocation',
        icon: '🌐',
      },
      {
        id: 'blog:release',
        type: 'blog',
        kind: 'blog',
        category: 'guides',
        title: 'Release Notes',
        description: 'Release announcement',
        url: '/blog/release',
        icon: '📝',
      },
      {
        id: 'fn:browser-web-apis:battery',
        type: 'docs',
        kind: 'function',
        category: 'functions',
        title: 'injectBattery()',
        description: 'Battery signal',
        url: '/docs/browser-web-apis/battery',
        queryParams: { variant: 'fn' },
        icon: '🌐',
      },
    ]);
    query.set('geo');
    settledQuery.set('geo');

    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    const optionLinks = Array.from(el.querySelectorAll<HTMLAnchorElement>('a[role="option"]'));
    expect(optionLinks.map((a) => a.getAttribute('href'))).toEqual([
      '/demo/browser-apis?tab=location&service=geolocation#geolocation',
      '/blog/release',
      '/docs/browser-web-apis/battery?v=21&variant=fn',
    ]);

    // Footer docs links keep only v=21 and drop q, pkg, fn
    const footerApiLink = el.querySelector<HTMLAnchorElement>(
      '[data-testid="search-modal-api-explorer-link"]',
    );
    const footerDocsLink = el.querySelector<HTMLAnchorElement>(
      '[data-testid="search-modal-full-docs-link"]',
    );
    expect(footerApiLink?.getAttribute('href')).toBe('/docs/api?v=21');
    expect(footerDocsLink?.getAttribute('href')).toBe('/docs?v=21');

    // Keyboard selection produces identical clean destinations
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    fixture.componentInstance.selectActiveResult();
    expect(navigateSpy).toHaveBeenLastCalledWith(['/demo/browser-apis'], {
      queryParams: { tab: 'location', service: 'geolocation' },
      fragment: 'geolocation',
    });

    fixture.componentInstance.navigateResults(1);
    fixture.componentInstance.selectActiveResult();
    expect(navigateSpy).toHaveBeenLastCalledWith(['/blog/release'], {});

    fixture.componentInstance.navigateResults(1);
    fixture.componentInstance.selectActiveResult();
    expect(navigateSpy).toHaveBeenLastCalledWith(['/docs/browser-web-apis/battery'], {
      queryParams: { v: '21', variant: 'fn' },
    });

    // Empty query shows recent history preserving only v=21
    isOpen.set(true);
    query.set('');
    settledQuery.set('');
    results.set([]);
    fixture.detectChanges();
    const historyLink = Array.from(el.querySelectorAll<HTMLAnchorElement>('a')).find((a) =>
      a.textContent?.includes('/docs/storage'),
    );
    expect(historyLink?.getAttribute('href')).toBe('/docs/storage?v=21');

    // Zero-result query shows quick-jump package links preserving only v=21
    query.set('zzzz-no-match');
    settledQuery.set('zzzz-no-match');
    fixture.detectChanges();
    const quickJumpLinks = Array.from(
      el.querySelectorAll<HTMLAnchorElement>('a[href^="/docs/"]:not([href^="/docs/api"])'),
    );
    expect(quickJumpLinks.length).toBe(10);
    expect(quickJumpLinks.every((a) => a.getAttribute('href')?.endsWith('?v=21'))).toBe(true);
  });

  it('shows horizontal scroll buttons and conditional fades only on overflowing filter strips', async () => {
    const flushFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const categoryStrip = el.querySelector<HTMLElement>('[data-testid="search-category-filters"]')!;
    const packageStrip = el.querySelector<HTMLElement>('[data-testid="search-package-filters"]')!;

    // Neither strip overflows initially
    mockHorizontalScrollMetrics(categoryStrip, {
      clientWidth: 600,
      scrollWidth: 460,
      scrollLeft: 0,
    });
    mockHorizontalScrollMetrics(packageStrip, {
      clientWidth: 600,
      scrollWidth: 520,
      scrollLeft: 0,
    });
    categoryStrip.dispatchEvent(new Event('scroll'));
    packageStrip.dispatchEvent(new Event('scroll'));
    await flushFrame();
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="search-category-scroll-left"]')).toBeNull();
    expect(el.querySelector('[data-testid="search-category-scroll-right"]')).toBeNull();
    expect(el.querySelector('[data-testid="search-category-fade-left"]')).toBeNull();
    expect(el.querySelector('[data-testid="search-category-fade-right"]')).toBeNull();
    expect(el.querySelector('[data-testid="search-package-scroll-left"]')).toBeNull();
    expect(el.querySelector('[data-testid="search-package-scroll-right"]')).toBeNull();
    expect(el.querySelector('[data-testid="search-package-fade-left"]')).toBeNull();
    expect(el.querySelector('[data-testid="search-package-fade-right"]')).toBeNull();

    // Only package strip overflows (matching desktop layout)
    mockHorizontalScrollMetrics(packageStrip, {
      clientWidth: 560,
      scrollWidth: 1175,
      scrollLeft: 0,
    });
    packageStrip.dispatchEvent(new Event('scroll'));
    await flushFrame();
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="search-category-scroll-left"]')).toBeNull();
    expect(el.querySelector('[data-testid="search-category-scroll-right"]')).toBeNull();

    const pkgLeft = el.querySelector<HTMLButtonElement>(
      '[data-testid="search-package-scroll-left"]',
    )!;
    const pkgRight = el.querySelector<HTMLButtonElement>(
      '[data-testid="search-package-scroll-right"]',
    )!;
    expect(pkgLeft).toBeTruthy();
    expect(pkgRight).toBeTruthy();
    expect(pkgLeft.getAttribute('aria-label')).toBe('Scroll package filters left');
    expect(pkgRight.getAttribute('aria-label')).toBe('Scroll package filters right');
    expect(pkgLeft.className).toContain('focus-visible:outline-2');
    expect(pkgRight.className).toContain('focus-visible:outline-2');
    expect(packageStrip.contains(pkgLeft)).toBe(false);
    expect(packageStrip.contains(pkgRight)).toBe(false);

    // At start: left aria-disabled, right enabled, right fade only
    expect(pkgLeft.disabled).toBe(false);
    expect(pkgLeft.getAttribute('aria-disabled')).toBe('true');
    expect(pkgRight.disabled).toBe(false);
    expect(pkgRight.getAttribute('aria-disabled')).toBeNull();
    expect(el.querySelector('[data-testid="search-package-fade-left"]')).toBeNull();
    expect(el.querySelector('[data-testid="search-package-fade-right"]')).toBeTruthy();

    // Mid-scroll: both buttons enabled, both fades visible
    packageStrip.scrollLeft = 240;
    packageStrip.dispatchEvent(new Event('scroll'));
    await flushFrame();
    fixture.detectChanges();

    expect(pkgLeft.disabled).toBe(false);
    expect(pkgLeft.getAttribute('aria-disabled')).toBeNull();
    expect(pkgRight.disabled).toBe(false);
    expect(pkgRight.getAttribute('aria-disabled')).toBeNull();
    expect(el.querySelector('[data-testid="search-package-fade-left"]')).toBeTruthy();
    expect(el.querySelector('[data-testid="search-package-fade-right"]')).toBeTruthy();

    // At end boundary: left enabled, right aria-disabled, left fade only
    packageStrip.scrollLeft = 615;
    packageStrip.dispatchEvent(new Event('scroll'));
    await flushFrame();
    fixture.detectChanges();

    expect(pkgLeft.disabled).toBe(false);
    expect(pkgLeft.getAttribute('aria-disabled')).toBeNull();
    expect(pkgRight.disabled).toBe(false);
    expect(pkgRight.getAttribute('aria-disabled')).toBe('true');
    expect(el.querySelector('[data-testid="search-package-fade-left"]')).toBeTruthy();
    expect(el.querySelector('[data-testid="search-package-fade-right"]')).toBeNull();
  });

  it('scrolls overflowing filter strips with scrollBy and falls back to scrollLeft when unavailable', async () => {
    const flushFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const categoryStrip = el.querySelector<HTMLElement>('[data-testid="search-category-filters"]')!;
    const packageStrip = el.querySelector<HTMLElement>('[data-testid="search-package-filters"]')!;

    // Test scrollBy on package strip
    mockHorizontalScrollMetrics(packageStrip, {
      clientWidth: 300,
      scrollWidth: 900,
      scrollLeft: 0,
    });
    const scrollBySpy = vi.fn((options?: ScrollToOptions) => {
      const delta = options?.left ?? 0;
      const maxScrollLeft = packageStrip.scrollWidth - packageStrip.clientWidth;
      packageStrip.scrollLeft = Math.max(
        0,
        Math.min(maxScrollLeft, packageStrip.scrollLeft + delta),
      );
    });
    packageStrip.scrollBy = scrollBySpy as unknown as typeof packageStrip.scrollBy;
    packageStrip.dispatchEvent(new Event('scroll'));
    await flushFrame();
    fixture.detectChanges();

    const pkgLeft = el.querySelector<HTMLButtonElement>(
      '[data-testid="search-package-scroll-left"]',
    )!;
    const pkgRight = el.querySelector<HTMLButtonElement>(
      '[data-testid="search-package-scroll-right"]',
    )!;

    // step = max(120, round(300 * 0.7)) = 210
    pkgRight.click();
    fixture.detectChanges();

    expect(scrollBySpy).toHaveBeenCalledWith({ left: 210, behavior: 'smooth' });
    expect(packageStrip.scrollLeft).toBe(210);
    expect(pkgLeft.disabled).toBe(false);
    expect(pkgLeft.getAttribute('aria-disabled')).toBeNull();
    expect(fixture.componentInstance.selectedPackage()).toBe('all');

    pkgLeft.click();
    fixture.detectChanges();

    expect(scrollBySpy).toHaveBeenLastCalledWith({ left: -210, behavior: 'smooth' });
    expect(packageStrip.scrollLeft).toBe(0);
    expect(pkgLeft.disabled).toBe(false);
    expect(pkgLeft.getAttribute('aria-disabled')).toBe('true');

    // Test scrollLeft fallback on category strip when scrollBy is unavailable
    mockHorizontalScrollMetrics(categoryStrip, {
      clientWidth: 150,
      scrollWidth: 450,
      scrollLeft: 0,
    });
    Object.defineProperty(categoryStrip, 'scrollBy', { configurable: true, value: undefined });
    categoryStrip.dispatchEvent(new Event('scroll'));
    await flushFrame();
    fixture.detectChanges();

    const catRight = el.querySelector<HTMLButtonElement>(
      '[data-testid="search-category-scroll-right"]',
    )!;
    expect(catRight.getAttribute('aria-label')).toBe('Scroll category filters right');
    catRight.click();
    fixture.detectChanges();

    // step = max(120, round(150 * 0.7)) = 120
    expect(categoryStrip.scrollLeft).toBe(120);
    expect(fixture.componentInstance.selectedCategory()).toBe('all');
  });

  it('observes filter strips with ResizeObserver, reacts to version/query changes, and handles missing ResizeObserver', () => {
    const instances: Array<{
      callback: ResizeObserverCallback;
      observed: Element[];
      disconnect: ReturnType<typeof vi.fn>;
    }> = [];

    class MockResizeObserver {
      private readonly record: {
        callback: ResizeObserverCallback;
        observed: Element[];
        disconnect: ReturnType<typeof vi.fn>;
      };

      constructor(cb: ResizeObserverCallback) {
        this.record = { callback: cb, observed: [], disconnect: vi.fn() };
        instances.push(this.record);
      }

      observe(target: Element): void {
        this.record.observed.push(target);
      }

      unobserve(): void {
        // no-op
      }

      disconnect(): void {
        this.record.disconnect();
      }
    }

    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;

    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const categoryStrip = el.querySelector<HTMLElement>('[data-testid="search-category-filters"]')!;
    const packageStrip = el.querySelector<HTMLElement>('[data-testid="search-package-filters"]')!;
    const categoryObserver = instances.find((entry) => entry.observed.includes(categoryStrip));
    const packageObserver = instances.find((entry) => entry.observed.includes(packageStrip));
    expect(categoryObserver).toBeTruthy();
    expect(packageObserver).toBeTruthy();

    // ResizeObserver triggers overflow detection
    mockHorizontalScrollMetrics(packageStrip, {
      clientWidth: 320,
      scrollWidth: 960,
      scrollLeft: 0,
    });
    packageObserver!.callback([], {} as ResizeObserver);
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="search-package-scroll-right"]')).toBeTruthy();

    // Switching docs version recomputes overflow state
    const versionService = TestBed.inject(DocsVersionService);
    mockHorizontalScrollMetrics(packageStrip, {
      clientWidth: 600,
      scrollWidth: 500,
      scrollLeft: 0,
    });
    versionService.setVersion(AngularVersion.v21);
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="search-package-scroll-right"]')).toBeNull();

    // Clearing query disconnects active observers and hides filter strips; re-entering re-observes
    expect(categoryObserver!.disconnect).not.toHaveBeenCalled();
    expect(packageObserver!.disconnect).not.toHaveBeenCalled();
    query.set('');
    fixture.detectChanges();
    expect(categoryObserver!.disconnect).toHaveBeenCalledTimes(1);
    expect(packageObserver!.disconnect).toHaveBeenCalledTimes(1);
    expect(el.querySelector('[data-testid="search-package-filters"]')).toBeNull();

    const countBeforeReenter = instances.length;
    query.set('storage');
    fixture.detectChanges();
    expect(instances.length).toBeGreaterThan(countBeforeReenter);

    const activeObservers = instances.slice(countBeforeReenter);
    fixture.destroy();
    for (const observer of activeObservers) {
      expect(observer.disconnect).toHaveBeenCalledTimes(1);
    }

    // Safe when ResizeObserver is unavailable
    delete (globalThis as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
    const fallbackFixture = TestBed.createComponent(SearchModalComponent);
    expect(() => fallbackFixture.detectChanges()).not.toThrow();
    fallbackFixture.destroy();
  });

  it('scrolls filter chips into view when focused or selected', () => {
    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const categoryChip = Array.from(
      el.querySelectorAll<HTMLButtonElement>('[data-testid="search-category-filters"] button'),
    ).find((b) => b.textContent?.trim() === 'Demos')!;
    const packageChip = el.querySelector<HTMLButtonElement>('[data-testid="search-pkg-storage"]')!;

    const catScrollSpy = vi.fn();
    const pkgScrollSpy = vi.fn();
    categoryChip.scrollIntoView = catScrollSpy;
    packageChip.scrollIntoView = pkgScrollSpy;

    categoryChip.dispatchEvent(new FocusEvent('focus'));
    expect(catScrollSpy).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });

    packageChip.click();
    fixture.detectChanges();
    expect(pkgScrollSpy).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
    expect(fixture.componentInstance.selectedPackage()).toBe('storage');
  });

  it('retains focus on scroll buttons at boundaries, ignores disabled activation, and preserves Tab order', async () => {
    const flushFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const fixture = TestBed.createComponent(SearchModalComponent);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    try {
      fixture.detectChanges();

      const categoryStrip = el.querySelector<HTMLElement>(
        '[data-testid="search-category-filters"]',
      )!;
      const packageStrip = el.querySelector<HTMLElement>('[data-testid="search-package-filters"]')!;
      const searchInput = el.querySelector<HTMLInputElement>('input[role="combobox"]')!;

      mockHorizontalScrollMetrics(categoryStrip, {
        clientWidth: 200,
        scrollWidth: 320,
        scrollLeft: 0,
      });
      mockHorizontalScrollMetrics(packageStrip, {
        clientWidth: 300,
        scrollWidth: 500,
        scrollLeft: 0,
      });

      const makeScrollBySpy = (stripEl: HTMLElement) =>
        vi.fn((options?: ScrollToOptions) => {
          const delta = options?.left ?? 0;
          const maxScrollLeft = stripEl.scrollWidth - stripEl.clientWidth;
          stripEl.scrollLeft = Math.max(0, Math.min(maxScrollLeft, stripEl.scrollLeft + delta));
        });

      const catScrollBy = makeScrollBySpy(categoryStrip);
      const pkgScrollBy = makeScrollBySpy(packageStrip);
      categoryStrip.scrollBy = catScrollBy as unknown as typeof categoryStrip.scrollBy;
      packageStrip.scrollBy = pkgScrollBy as unknown as typeof packageStrip.scrollBy;

      categoryStrip.dispatchEvent(new Event('scroll'));
      packageStrip.dispatchEvent(new Event('scroll'));
      await flushFrame();
      fixture.detectChanges();

      const catLeft = el.querySelector<HTMLButtonElement>(
        '[data-testid="search-category-scroll-left"]',
      )!;
      const catRight = el.querySelector<HTMLButtonElement>(
        '[data-testid="search-category-scroll-right"]',
      )!;
      const pkgLeft = el.querySelector<HTMLButtonElement>(
        '[data-testid="search-package-scroll-left"]',
      )!;
      const pkgRight = el.querySelector<HTMLButtonElement>(
        '[data-testid="search-package-scroll-right"]',
      )!;

      // Initially at left boundary: clicking aria-disabled left buttons is a no-op
      expect(catLeft.getAttribute('aria-disabled')).toBe('true');
      expect(pkgLeft.getAttribute('aria-disabled')).toBe('true');
      catLeft.click();
      pkgLeft.click();
      expect(catScrollBy).not.toHaveBeenCalled();
      expect(pkgScrollBy).not.toHaveBeenCalled();
      expect(categoryStrip.scrollLeft).toBe(0);
      expect(packageStrip.scrollLeft).toBe(0);

      // Focus right button and scroll to the right boundary
      pkgRight.focus();
      expect(document.activeElement).toBe(pkgRight);

      pkgRight.click();
      fixture.detectChanges();

      // Reached end boundary: aria-disabled="true", native disabled stays false, focus remains on pkgRight
      expect(packageStrip.scrollLeft).toBe(200);
      expect(pkgRight.disabled).toBe(false);
      expect(pkgRight.getAttribute('aria-disabled')).toBe('true');
      expect(document.activeElement).toBe(pkgRight);

      // Synthetic keyboard activation (click dispatched after Enter/Space) while aria-disabled is a no-op
      pkgScrollBy.mockClear();
      pkgRight.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      fixture.detectChanges();
      expect(pkgScrollBy).not.toHaveBeenCalled();
      expect(packageStrip.scrollLeft).toBe(200);
      expect(document.activeElement).toBe(pkgRight);

      // Tab from the aria-disabled button is not hijacked back to the search input by DialogFocusTrapDirective
      const tabEvent = new KeyboardEvent('keydown', {
        key: 'Tab',
        bubbles: true,
        cancelable: true,
      });
      document.dispatchEvent(tabEvent);
      expect(tabEvent.defaultPrevented).toBe(false);
      expect(document.activeElement).toBe(pkgRight);
      expect(document.activeElement).not.toBe(searchInput);

      // Category right button behaves identically at its boundary
      catRight.focus();
      catRight.click();
      fixture.detectChanges();
      expect(categoryStrip.scrollLeft).toBe(120);
      expect(catRight.getAttribute('aria-disabled')).toBe('true');
      expect(document.activeElement).toBe(catRight);

      catScrollBy.mockClear();
      catRight.click();
      expect(catScrollBy).not.toHaveBeenCalled();
    } finally {
      fixture.destroy();
      el.remove();
    }
  });

  it('moves focus to the search input when resize removes overflow while a scroll button holds focus', async () => {
    const flushFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const fixture = TestBed.createComponent(SearchModalComponent);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    try {
      fixture.detectChanges();

      const packageStrip = el.querySelector<HTMLElement>('[data-testid="search-package-filters"]')!;
      const searchInput = el.querySelector<HTMLInputElement>('input[role="combobox"]')!;

      // Create overflow on package strip
      mockHorizontalScrollMetrics(packageStrip, {
        clientWidth: 300,
        scrollWidth: 600,
        scrollLeft: 0,
      });
      packageStrip.dispatchEvent(new Event('scroll'));
      await flushFrame();
      fixture.detectChanges();

      const pkgRight = el.querySelector<HTMLButtonElement>(
        '[data-testid="search-package-scroll-right"]',
      )!;
      pkgRight.focus();
      expect(document.activeElement).toBe(pkgRight);

      // Viewport resize removes overflow -> unmounts scroll buttons, recovers focus to search input
      mockHorizontalScrollMetrics(packageStrip, {
        clientWidth: 700,
        scrollWidth: 600,
        scrollLeft: 0,
      });
      packageStrip.dispatchEvent(new Event('scroll'));
      await flushFrame();
      fixture.detectChanges();

      expect(el.querySelector('[data-testid="search-package-scroll-right"]')).toBeNull();
      expect(document.activeElement).toBe(searchInput);

      // When overflow is removed while a different element holds focus, focus is not stolen
      mockHorizontalScrollMetrics(packageStrip, {
        clientWidth: 300,
        scrollWidth: 600,
        scrollLeft: 0,
      });
      packageStrip.dispatchEvent(new Event('scroll'));
      await flushFrame();
      fixture.detectChanges();

      const packageChip = el.querySelector<HTMLButtonElement>(
        '[data-testid="search-pkg-storage"]',
      )!;
      packageChip.focus();
      expect(document.activeElement).toBe(packageChip);

      mockHorizontalScrollMetrics(packageStrip, {
        clientWidth: 700,
        scrollWidth: 600,
        scrollLeft: 0,
      });
      packageStrip.dispatchEvent(new Event('scroll'));
      await flushFrame();
      fixture.detectChanges();

      expect(document.activeElement).toBe(packageChip);
    } finally {
      fixture.destroy();
      el.remove();
    }
  });

  it('keeps renderedResults view-model references stable and skips highlight scans during activeIndex navigation', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/?v=21');

    const demoParams = { tab: 'storage', service: 'clipboard' };
    results.set([
      {
        id: 'fn:storage:inject-storage',
        type: 'docs',
        kind: 'function',
        category: 'functions',
        packageId: 'storage',
        title: 'injectStorage()',
        description: 'Reactive storage helper',
        snippet: 'Reactive storage helper',
        url: '/docs/storage/inject-storage',
        queryParams: { variant: 'fn' },
        icon: '💾',
      },
      {
        id: 'svc:storage',
        type: 'docs',
        kind: 'service',
        category: 'services',
        packageId: 'storage',
        title: 'StorageService',
        description: 'Worker storage service',
        url: '/docs/storage',
        icon: '💾',
      },
      {
        id: 'demo:storage',
        type: 'demo',
        kind: 'demo',
        category: 'demos',
        packageId: 'storage',
        title: 'Storage Demo',
        description: 'Interactive storage demo',
        url: '/demo/storage',
        queryParams: demoParams,
        icon: '🧪',
      },
    ]);
    query.set('storage');
    settledQuery.set('storage');

    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();
    const comp = fixture.componentInstance;

    const initialRendered = comp.renderedResults();
    expect(initialRendered.length).toBe(3);

    // Fast-path reference stability: docs without extraParams reuses versionQueryParams;
    // non-docs with extraParams reuses extraParams directly.
    const versionService = TestBed.inject(DocsVersionService);
    expect(initialRendered[1].queryParams).toBe(versionService.versionQueryParams());
    expect(initialRendered[2].queryParams).toBe(demoParams);
    expect(initialRendered[0].queryParams).toEqual({ v: '21', variant: 'fn' });

    const highlightSpy = vi.spyOn(comp, 'getHighlightSegments');

    for (let step = 0; step < 6; step++) {
      comp.navigateResults(1);
      fixture.detectChanges();

      const currentRendered = comp.renderedResults();
      expect(currentRendered).toBe(initialRendered);
      for (let i = 0; i < initialRendered.length; i++) {
        expect(currentRendered[i]).toBe(initialRendered[i]);
        expect(currentRendered[i].titleSegments).toBe(initialRendered[i].titleSegments);
        expect(currentRendered[i].snippetSegments).toBe(initialRendered[i].snippetSegments);
        expect(currentRendered[i].queryParams).toBe(initialRendered[i].queryParams);
      }
    }

    expect(highlightSpy).not.toHaveBeenCalled();

    // selectActiveResult reuses precomputed queryParams
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    comp.selectActiveResult();
    expect(navigateSpy).toHaveBeenCalledWith(['/docs/storage/inject-storage'], {
      queryParams: initialRendered[0].queryParams,
    });
  });

  it('recomputes renderedResults on query, filter, and version changes while preserving queryParams precedence and docs gating', async () => {
    const versionService = TestBed.inject(DocsVersionService);
    const docsOverrideParams = { v: 'custom', variant: 'fn' };
    const demoParams = { tab: 'storage' };

    results.set([
      {
        id: 'fn:storage:inject-storage',
        type: 'docs',
        kind: 'function',
        category: 'functions',
        packageId: 'storage',
        title: 'injectStorage()',
        description: 'Reactive storage helper',
        url: '/docs/storage/inject-storage',
        queryParams: docsOverrideParams,
        icon: '💾',
      },
      {
        id: 'svc:storage',
        type: 'docs',
        kind: 'service',
        category: 'services',
        packageId: 'storage',
        title: 'StorageService',
        description: 'Worker storage service',
        url: '/docs/storage',
        queryParams: {},
        icon: '💾',
      },
      {
        id: 'blog:storage-release',
        type: 'blog',
        kind: 'blog',
        category: 'guides',
        title: 'Storage Release',
        description: 'Blog post about storage',
        url: '/blog/storage-release',
        icon: '📝',
      },
      {
        id: 'demo:storage',
        type: 'demo',
        kind: 'demo',
        category: 'demos',
        packageId: 'storage',
        title: 'Storage Demo',
        description: 'Interactive storage demo',
        url: '/demo/storage',
        queryParams: demoParams,
        icon: '🧪',
      },
    ]);
    query.set('storage');
    settledQuery.set('storage');

    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();
    const comp = fixture.componentInstance;

    // Without explicit version param: empty extraParams returns null, non-empty returns extraParams directly
    const beforeVersion = comp.renderedResults();
    expect(beforeVersion[0].queryParams).toBe(docsOverrideParams);
    expect(beforeVersion[1].queryParams).toBeNull();
    expect(beforeVersion[2].queryParams).toBeNull();
    expect(beforeVersion[3].queryParams).toBe(demoParams);
    expect(beforeVersion[0].titleSegments.some((s) => s.highlighted && s.text === 'Storage')).toBe(
      true,
    );

    // Changing versionQueryParams recomputes docs queryParams, keeps extraParams precedence, and never adds v to blog/demo
    versionService.setVersion(AngularVersion.v21);
    fixture.detectChanges();
    const afterVersion = comp.renderedResults();
    expect(afterVersion).not.toBe(beforeVersion);
    expect(afterVersion[0].queryParams).toEqual({ v: 'custom', variant: 'fn' });
    expect(afterVersion[1].queryParams).toBe(versionService.versionQueryParams());
    expect(afterVersion[2].queryParams).toBeNull();
    expect(afterVersion[3].queryParams).toBe(demoParams);

    // Changing query recomputes highlight segments
    query.set('worker');
    settledQuery.set('worker');
    fixture.detectChanges();
    const afterQuery = comp.renderedResults();
    expect(afterQuery).not.toBe(afterVersion);
    expect(afterQuery[1].snippetSegments.some((s) => s.highlighted && s.text === 'Worker')).toBe(
      true,
    );
    expect(afterQuery[1].titleSegments.some((s) => s.highlighted)).toBe(false);

    // Changing filter signals recomputes renderedResults
    comp.selectCategory('services');
    fixture.detectChanges();
    const afterFilter = comp.renderedResults();
    expect(afterFilter.length).toBe(1);
    expect(afterFilter[0].result.id).toBe('svc:storage');
    expect(afterFilter[0].kindLabel).toBe('SERVICE');
    expect(afterFilter[0].isCode).toBe(false);
  });

  it('shows 6 suggested searches and 10 vector-icon package cards immediately on open with empty history', () => {
    query.set('');
    settledQuery.set('');
    results.set([]);

    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    // Bare keyboard-emoji empty state and duplicate keycap hints are removed
    expect(el.textContent).not.toContain('⌨️');
    expect(el.textContent).not.toContain('Type to search functions');
    expect(el.textContent).not.toContain('ENTER');

    const suggestionChips = el.querySelectorAll('[data-testid="search-modal-suggestion-chip"]');
    expect(suggestionChips.length).toBe(6);
    expect(Array.from(suggestionChips).map((btn) => btn.textContent?.trim())).toEqual([
      'injectBattery',
      'injectClipboard',
      'injectWorkerPool',
      'injectStorageSignal',
      'WebCryptoService',
      'OlMapComponent',
    ]);

    const grid = el.querySelector('[data-testid="search-modal-packages-grid"]') as HTMLElement;
    expect(grid).toBeTruthy();
    expect(grid.className).toContain('sm:grid-cols-2');
    expect(grid.className).not.toContain('sm:grid-cols-3');

    const packageCards = Array.from(
      el.querySelectorAll<HTMLAnchorElement>('[data-testid="search-modal-package-card"]'),
    );
    expect(packageCards.length).toBe(10);
    for (const card of packageCards) {
      expect(card.querySelector('app-package-icon svg')).toBeTruthy();
      expect(card.querySelector('span[aria-hidden="true"]')).toBeNull();
    }
  });

  it('renders recent history above discovery shortcuts when history items exist', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [SearchModalComponent],
      providers: [
        provideRouter([]),
        {
          provide: SearchService,
          useValue: {
            isOpen: signal(true),
            query: signal(''),
            searching: signal(false),
            settledQuery: signal(''),
            results: signal([]),
            close: closeSpy,
          },
        },
        {
          provide: LiveAnnouncerService,
          useValue: {
            announce: announceSpy,
            clear: vi.fn(),
          },
        },
        {
          provide: DocsHistoryService,
          useValue: {
            historyItems: signal([{ label: 'Storage', route: '/docs/storage' }]),
            clearHistory: vi.fn(),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    const historyHeading = el.querySelector('#search-recent-history-heading') as HTMLElement;
    const discoveryBlock = el.querySelector(
      '[data-testid="search-modal-discovery"]',
    ) as HTMLElement;
    expect(historyHeading).toBeTruthy();
    expect(discoveryBlock).toBeTruthy();
    expect(
      historyHeading.compareDocumentPosition(discoveryBlock) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(el.querySelectorAll('[data-testid="search-modal-suggestion-chip"]').length).toBe(6);
    expect(el.querySelectorAll('[data-testid="search-modal-package-card"]').length).toBe(10);
  });

  it('localizes dialog lang, chrome, filters, discovery shortcuts, footer, and live announcements on /es', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [SearchModalComponent],
      providers: [
        provideRouter([{ path: '**', component: SearchModalComponent }]),
        {
          provide: SearchService,
          useValue: {
            isOpen,
            query,
            searching,
            settledQuery,
            results,
            close: closeSpy,
          },
        },
        {
          provide: LiveAnnouncerService,
          useValue: {
            announce: announceSpy,
            clear: vi.fn(),
          },
        },
        {
          provide: DocsHistoryService,
          useValue: {
            historyItems: signal([{ label: 'Storage', route: '/docs/storage' }]),
            clearHistory: vi.fn(),
          },
        },
      ],
    });

    const router = TestBed.inject(Router);
    await router.navigateByUrl('/es');

    query.set('');
    settledQuery.set('');
    results.set([]);

    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    const dialog = el.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.getAttribute('lang')).toBe('es');

    const input = el.querySelector('input[role="combobox"]') as HTMLInputElement;
    expect(input.getAttribute('placeholder')).toBe(
      'Buscar funciones, servicios, métodos, demos...',
    );
    expect(input.getAttribute('aria-label')).toBe('Buscar en documentación, blog y demos');

    expect(el.querySelector('#search-recent-history-heading')?.textContent).toContain(
      'Historial reciente',
    );
    expect(el.querySelector('#search-suggested-heading')?.textContent?.trim()).toBe(
      'Búsquedas sugeridas',
    );
    expect(el.querySelector('#search-packages-heading')?.textContent?.trim()).toBe(
      'Explorar paquetes',
    );

    const footer = el.querySelector('[data-testid="search-modal-footer"]') as HTMLElement;
    expect(footer.textContent).toContain('↑↓ Navegar · ↵ Abrir');
    expect(
      el.querySelector('[data-testid="search-modal-api-explorer-link"]')?.textContent?.trim(),
    ).toBe('Explorador de API');
    expect(el.querySelector('[data-testid="search-modal-full-docs-link"]')?.textContent).toContain(
      'Documentación completa',
    );

    // Search with results: Spanish filter chips, All Packages chip, and live announcement
    query.set('storage');
    settledQuery.set('storage');
    results.set([
      {
        type: 'docs',
        title: 'Storage',
        description: 'Worker storage package',
        url: '/docs/storage',
        icon: '💾',
      },
    ]);
    fixture.detectChanges();

    const categoryLabels = Array.from(
      el.querySelectorAll('[data-testid="search-category-filters"] button'),
    ).map((btn) => btn.textContent?.trim());
    expect(categoryLabels).toEqual([
      'Todo',
      'Funciones',
      'Servicios',
      'Métodos',
      'Guías y Blog',
      'Demos',
    ]);
    expect(el.querySelector('[data-testid="search-pkg-all"]')?.textContent?.trim()).toBe(
      'Todos los paquetes',
    );
    expect(announceSpy).toHaveBeenCalledWith('Se encontró 1 resultado para storage');

    // Localized Spanish kind badges and explicit lang attributes on English vs Spanish results
    results.set([
      {
        type: 'docs',
        kind: 'function',
        title: 'injectStorageSignal',
        subtitle: '@angular-helpers/storage — Signals',
        description: 'Reactive storage signal primitive',
        url: '/docs/storage',
        icon: '💾',
      },
      {
        type: 'docs',
        kind: 'service',
        title: 'StorageService',
        subtitle: '@angular-helpers/storage — Services',
        description: 'Tiered storage service',
        url: '/docs/storage/service',
        icon: '💾',
      },
      {
        type: 'docs',
        kind: 'method',
        title: 'getItem()',
        subtitle: 'StorageService',
        description: 'Read value from storage',
        url: '/docs/storage/method',
        icon: '💾',
      },
      {
        type: 'docs',
        kind: 'input',
        title: '[storageKey]',
        subtitle: 'StorageDirective',
        description: 'Key input binding',
        url: '/docs/storage/input',
        icon: '💾',
      },
      {
        type: 'docs',
        kind: 'output',
        title: '(storageChange)',
        subtitle: 'StorageDirective',
        description: 'Change output event',
        url: '/docs/storage/output',
        icon: '💾',
      },
      {
        type: 'demo',
        kind: 'demo',
        title: 'Storage Demo',
        subtitle: '@angular-helpers/storage',
        description: 'Interactive storage playground',
        url: '/demo/storage',
        icon: '🧪',
      },
      {
        type: 'docs',
        kind: 'guide',
        title: 'Storage Guide',
        subtitle: '@angular-helpers/storage — Guide',
        description: 'Getting started with storage',
        url: '/docs/storage/guide',
        icon: '📘',
      },
      {
        type: 'blog',
        kind: 'blog',
        lang: 'es',
        title: 'Almacenamiento reactivo L1/L2 con Signals',
        subtitle: 'Blog · 2026-12-30',
        description: 'Implementa almacenamiento reactivo L1/L2 en Angular',
        url: '/blog/storage-reactive-l1-l2-entity-store-and-worker-persistence-es',
        icon: '📄',
      },
      {
        type: 'docs',
        title: 'Storage',
        subtitle: 'Package overview',
        description: 'Worker storage package',
        url: '/docs/storage/overview',
        icon: '💾',
      },
    ]);
    fixture.detectChanges();

    const options = Array.from(el.querySelectorAll<HTMLElement>('[role="option"]'));
    expect(options.length).toBe(9);

    const badgeLabels = options.map((opt) =>
      opt.querySelector('span.uppercase')?.textContent?.trim(),
    );
    expect(badgeLabels).toEqual([
      'FUNCIÓN',
      'SERVICIO',
      'MÉTODO',
      'ENTRADA',
      'SALIDA',
      'DEMO',
      'GUÍA',
      'BLOG',
      'DOCS',
    ]);

    // Kind badges inherit dialog lang="es" without a lang override
    for (const opt of options) {
      const badge = opt.querySelector('span.uppercase') as HTMLElement;
      expect(badge.hasAttribute('lang')).toBe(false);
    }

    // English API result marks title, subtitle, and snippet with lang="en"
    const englishOption = options[0];
    const englishHeaderSpans = Array.from(
      englishOption.querySelectorAll<HTMLElement>(':scope > div > div > span'),
    );
    expect(englishHeaderSpans[0].getAttribute('lang')).toBe('en');
    expect(englishHeaderSpans[1].hasAttribute('lang')).toBe(false);
    expect(englishHeaderSpans[2].getAttribute('lang')).toBe('en');
    expect(englishOption.querySelector('p')?.getAttribute('lang')).toBe('en');

    // Spanish blog result marks title, subtitle, and snippet with lang="es"
    const spanishBlogOption = options[7];
    const spanishHeaderSpans = Array.from(
      spanishBlogOption.querySelectorAll<HTMLElement>(':scope > div > div > span'),
    );
    expect(spanishHeaderSpans[0].getAttribute('lang')).toBe('es');
    expect(spanishHeaderSpans[1].hasAttribute('lang')).toBe(false);
    expect(spanishHeaderSpans[2].getAttribute('lang')).toBe('es');
    expect(spanishBlogOption.querySelector('p')?.getAttribute('lang')).toBe('es');

    // Navigating back to English restores English kind badges while preserving Spanish blog lang="es"
    await router.navigateByUrl('/');
    fixture.detectChanges();

    expect(dialog.getAttribute('lang')).toBe('en');
    const enOptions = Array.from(el.querySelectorAll<HTMLElement>('[role="option"]'));
    const enBadgeLabels = enOptions.map((opt) =>
      opt.querySelector('span.uppercase')?.textContent?.trim(),
    );
    expect(enBadgeLabels).toEqual([
      'FUNCTION',
      'SERVICE',
      'METHOD',
      'INPUT',
      'OUTPUT',
      'DEMO',
      'GUIDE',
      'BLOG',
      'DOCS',
    ]);
    expect(enOptions[0].querySelector('p')?.getAttribute('lang')).toBe('en');
    expect(enOptions[7].querySelector('p')?.getAttribute('lang')).toBe('es');

    // Switch back to /es for zero-results state in Spanish with vector package cards
    await router.navigateByUrl('/es');
    announceSpy.mockClear();
    results.set([]);
    query.set('sin-coincidencias');
    settledQuery.set('sin-coincidencias');
    fixture.detectChanges();

    expect(el.textContent).toContain('Sin resultados para "sin-coincidencias"');
    expect(announceSpy).toHaveBeenCalledWith('Sin resultados para "sin-coincidencias"');
    expect(
      el.querySelectorAll('[data-testid="search-modal-package-card"] app-package-icon svg').length,
    ).toBe(10);
  });

  it('hands focus back to search input when Show all results or Clear history unmounts', () => {
    const historyService = TestBed.inject(DocsHistoryService) as unknown as {
      historyItems: ReturnType<typeof signal<{ route: string; label: string }[]>>;
      clearHistory: ReturnType<typeof vi.fn>;
    };
    historyService.historyItems.set([
      { route: '/docs/core/inject-platform', label: 'injectPlatform' },
    ]);
    historyService.clearHistory.mockImplementation(() => historyService.historyItems.set([]));

    const fixture = TestBed.createComponent(SearchModalComponent);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    try {
      // 1. Clear history button -> search input
      query.set('');
      settledQuery.set('');
      results.set([]);
      fixture.detectChanges();

      const searchInput = el.querySelector<HTMLInputElement>('input[role="combobox"]')!;
      const clearHistoryBtn = Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find(
        (b) => b.textContent?.trim() === 'Clear history',
      )!;
      expect(clearHistoryBtn).toBeTruthy();
      clearHistoryBtn.focus();
      expect(document.activeElement).toBe(clearHistoryBtn);

      clearHistoryBtn.click();
      fixture.detectChanges();

      expect(
        Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find(
          (b) => b.textContent?.trim() === 'Clear history',
        ),
      ).toBeUndefined();
      expect(document.activeElement).toBe(searchInput);

      // 2. Show all results button -> search input
      query.set('storage');
      settledQuery.set('storage');
      results.set([
        {
          type: 'docs',
          kind: 'service',
          category: 'services',
          packageId: 'storage',
          title: 'StorageService',
          description: 'Worker storage service',
          url: '/docs/storage/storage-service',
          icon: '💾',
        },
      ]);
      fixture.componentInstance.selectedCategory.set('functions');
      fixture.detectChanges();

      const showAllBtn = Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find(
        (b) => b.textContent?.trim() === 'Show all results',
      )!;
      expect(showAllBtn).toBeTruthy();
      showAllBtn.focus();
      expect(document.activeElement).toBe(showAllBtn);

      showAllBtn.click();
      fixture.detectChanges();

      expect(fixture.componentInstance.selectedCategory()).toBe('all');
      expect(document.activeElement).toBe(searchInput);
    } finally {
      fixture.destroy();
      el.remove();
    }
  });

  it('displays accurate otherFiltersHint from SearchService.unfilteredCount when filtered results are empty and resets filters cleanly', () => {
    const category = signal<'all' | 'functions' | 'services' | 'methods' | 'guides' | 'demos'>(
      'all',
    );
    const packageId = signal<string>('all');
    const unfilteredCount = signal<number>(37);
    const filteredMockResults = signal<SearchResult[]>([]);

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [SearchModalComponent],
      providers: [
        provideRouter([]),
        {
          provide: SearchService,
          useValue: {
            isOpen: signal(true),
            query: signal('signal'),
            category,
            packageId,
            searching: signal(false),
            settledQuery: signal('signal'),
            results: filteredMockResults,
            unfilteredCount,
            close: closeSpy,
          },
        },
        {
          provide: LiveAnnouncerService,
          useValue: {
            announce: announceSpy,
            clear: vi.fn(),
          },
        },
        {
          provide: DocsHistoryService,
          useValue: {
            historyItems: signal([]),
            clearHistory: vi.fn(),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();
    const comp = fixture.componentInstance;
    const el = fixture.nativeElement as HTMLElement;

    // Select a category + package combination that yields 0 matches in the worker
    comp.selectCategory('demos');
    comp.selectPackage('security');
    fixture.detectChanges();

    expect(category()).toBe('demos');
    expect(packageId()).toBe('security');
    expect(el.textContent).toContain('37 results exist with other filters.');

    const showAllBtn = Array.from(el.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Show all results',
    ) as HTMLButtonElement | undefined;
    expect(showAllBtn).toBeTruthy();

    showAllBtn?.click();
    fixture.detectChanges();

    expect(comp.selectedCategory()).toBe('all');
    expect(comp.selectedPackage()).toBe('all');
    expect(category()).toBe('all');
    expect(packageId()).toBe('all');
  });
});
