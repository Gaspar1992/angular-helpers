import { TestBed, ComponentFixture } from '@angular/core/testing';
import { Router, ActivatedRoute } from '@angular/router';
import { of, Subject } from 'rxjs';
import { PLATFORM_ID, signal } from '@angular/core';
import { DocsLayoutComponent } from './docs-layout.component';
import { DocsHistoryService } from '../services/docs-history.service';
import { DocsVersionService } from '../services/docs-version.service';
import { DocsMarkdownService } from '../services/docs-markdown.service';
import { resolveDocsSourceUrl } from '../data/docs-source-map.generated';

vi.mock('@angular-helpers/browser-web-apis', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@angular-helpers/browser-web-apis')>();
  return {
    ...actual,
    injectClipboard: vi.fn(),
  };
});

import { injectClipboard, LiveAnnouncerService, WINDOW } from '@angular-helpers/browser-web-apis';

describe('DocsLayoutComponent', () => {
  let fixture: ComponentFixture<DocsLayoutComponent>;
  let mockHistoryService: any;
  let mockVersionService: any;
  let mockRouter: any;
  let mockActivatedRoute: any;
  let routerEvents$: Subject<any>;
  let writeTextMock: ReturnType<typeof vi.fn>;
  let announceMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    routerEvents$ = new Subject<any>();
    writeTextMock = vi.fn().mockResolvedValue(true);
    announceMock = vi.fn();

    vi.mocked(injectClipboard).mockReturnValue({
      text: signal<string | null>(null).asReadonly(),
      error: signal<string | null>(null).asReadonly(),
      busy: signal(false).asReadonly(),
      isSupported: signal(true).asReadonly(),
      writeText: writeTextMock,
      readText: vi.fn().mockResolvedValue(null),
    });

    mockRouter = {
      events: routerEvents$,
      url: '/docs/core',
      navigate: vi.fn(),
    };

    mockActivatedRoute = {
      queryParams: of({}),
    };

    mockHistoryService = {
      bookmarkedItems: signal([]),
      historyItems: signal([]),
    };

    mockVersionService = {
      version: signal('v22'),
      versionQueryParams: signal<Record<string, string> | null>(null),
      setVersion: vi.fn(),
    };

    const mockWindow = {
      document: {
        querySelectorAll: vi.fn().mockReturnValue([]),
      },
    };

    TestBed.configureTestingModule({
      imports: [DocsLayoutComponent],
      providers: [
        { provide: Router, useValue: mockRouter },
        { provide: ActivatedRoute, useValue: mockActivatedRoute },
        { provide: DocsHistoryService, useValue: mockHistoryService },
        { provide: DocsVersionService, useValue: mockVersionService },
        { provide: LiveAnnouncerService, useValue: { announce: announceMock } },
        { provide: WINDOW, useValue: mockWindow },
      ],
    });

    fixture = TestBed.createComponent(DocsLayoutComponent);
  });

  it('should not show bookmarks section when empty', () => {
    fixture.detectChanges();
    const bookmarksSec = fixture.nativeElement.querySelector('#sidebar-bookmarks');
    const historySec = fixture.nativeElement.querySelector('#sidebar-history');

    expect(bookmarksSec).toBeFalsy();
    expect(historySec).toBeFalsy();
  });

  it('should show bookmarks section when it contains items', () => {
    mockHistoryService.bookmarkedItems.set([
      { route: '/docs/core/worker-pool', label: 'WorkerPool' },
    ]);

    fixture.detectChanges();

    const bookmarksSec = fixture.nativeElement.querySelector('#sidebar-bookmarks');
    const historySec = fixture.nativeElement.querySelector('#sidebar-history');

    expect(bookmarksSec).toBeTruthy();
    expect(historySec).toBeFalsy();

    expect(bookmarksSec.textContent).toContain('WorkerPool');
  });

  it('should render docked app-vitals-panel in the topbar on desktop', () => {
    fixture.detectChanges();
    const topbar = fixture.nativeElement.querySelector('[aria-label="Documentation controls"]');
    const vitalsPanel = topbar?.querySelector('app-vitals-panel');
    expect(vitalsPanel).toBeTruthy();
    expect(fixture.nativeElement.querySelectorAll('app-vitals-panel').length).toBe(1);
  });

  it('should list all ten packages directly in the sidebar on /docs when activeLibrary is null', async () => {
    const { NavigationEnd } = await import('@angular/router');
    fixture.detectChanges();

    routerEvents$.next(new NavigationEnd(1, '/docs', '/docs'));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const packagesNav = el.querySelector('aside nav[aria-label="Packages"]');
    expect(packagesNav).toBeTruthy();
    const packageLinks = packagesNav!.querySelectorAll('a');
    expect(packageLinks.length).toBe(10);
    expect(el.querySelector('aside')?.getAttribute('aria-label')).toBe('Documentation navigation');
  });

  it('should render the Guide section above Packages and highlight active guide links with breadcrumb on /docs/getting-started', async () => {
    const { NavigationEnd } = await import('@angular/router');
    fixture.detectChanges();

    routerEvents$.next(new NavigationEnd(1, '/docs/getting-started', '/docs/getting-started'));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const asideNavs = Array.from(el.querySelectorAll('aside nav'));
    expect(asideNavs.map((n) => n.getAttribute('aria-label'))).toEqual(['Guide', 'Packages']);

    const guideLinks = Array.from(asideNavs[0].querySelectorAll('a'));
    expect(guideLinks.length).toBe(4);
    expect(guideLinks[0].textContent?.trim()).toBe('Installation');
    expect(guideLinks[0].getAttribute('aria-current')).toBe('page');
    expect(guideLinks[1].getAttribute('aria-current')).toBeNull();
    expect(el.querySelector('[data-testid="sidebar-getting-started-link"]')).toBeNull();
    expect(el.querySelectorAll('aside a[aria-current="page"]').length).toBe(1);

    const breadcrumb = el.querySelector('nav[aria-label="Breadcrumb"]');
    expect(breadcrumb?.textContent).toContain('Getting Started');
    expect(breadcrumb?.querySelector('[aria-current="page"]')?.textContent?.trim()).toBe(
      'Getting Started',
    );

    routerEvents$.next(
      new NavigationEnd(
        2,
        '/docs/getting-started#compatibility',
        '/docs/getting-started#compatibility',
      ),
    );
    fixture.detectChanges();

    const updatedGuideLinks = Array.from(el.querySelectorAll('aside nav[aria-label="Guide"] a'));
    expect(updatedGuideLinks[0].getAttribute('aria-current')).toBeNull();
    expect(updatedGuideLinks[1].getAttribute('aria-current')).toBe('page');

    // Package switcher displays Getting Started on /docs/getting-started
    const switcherTrigger = el.querySelector('#package-switcher-trigger') as HTMLButtonElement;
    expect(switcherTrigger.textContent).toContain('Getting Started');

    // Syncs sidebar Guide dot when GettingStartedSectionService updates on scroll
    const { GettingStartedSectionService } =
      await import('../services/getting-started-section.service');
    const sectionService = TestBed.inject(GettingStartedSectionService);
    sectionService.setActiveSection('ssr-zoneless');
    fixture.detectChanges();

    const scrollSyncedLinks = Array.from(el.querySelectorAll('aside nav[aria-label="Guide"] a'));
    expect(scrollSyncedLinks[1].getAttribute('aria-current')).toBeNull();
    expect(scrollSyncedLinks[2].getAttribute('aria-current')).toBe('page');
    sectionService.clear();
  });

  it('should render Copy MD button without responsive hiding and copy registered structured Markdown', async () => {
    const markdownService = TestBed.inject(DocsMarkdownService);
    markdownService.register({
      kind: 'overview',
      config: {
        packageName: 'browser-web-apis',
        npmPackage: '@angular-helpers/browser-web-apis',
        lead: 'Browser Web APIs lead.',
        providerExample: 'provideBrowserWebApis();',
        serviceGroups: [],
      },
    });

    fixture.detectChanges();

    const copyBtn = fixture.nativeElement.querySelector(
      'button[title="Copy page as Markdown"]',
    ) as HTMLButtonElement | null;
    expect(copyBtn).toBeTruthy();
    expect(copyBtn?.className).not.toContain('hidden');
    expect(copyBtn?.className).toContain('inline-flex');

    copyBtn?.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(writeTextMock).toHaveBeenCalledOnce();
    const written = writeTextMock.mock.calls[0][0] as string;
    expect(written).toContain('# browser-web-apis');
    expect(written).toContain('Browser Web APIs lead.');
    expect(written).toContain('provideBrowserWebApis();');
    expect(announceMock).toHaveBeenCalledWith('Page documentation copied as Markdown');
  });

  it('should show Copy failed state and announce failure when Copy MD writeText fails', async () => {
    vi.useFakeTimers();
    try {
      writeTextMock.mockResolvedValueOnce(false);
      fixture.detectChanges();

      const copyBtn = fixture.nativeElement.querySelector(
        'button[title="Copy page as Markdown"]',
      ) as HTMLButtonElement | null;
      expect(copyBtn).toBeTruthy();

      copyBtn?.click();
      await Promise.resolve();
      fixture.detectChanges();

      expect(copyBtn?.textContent?.trim()).toBe('Copy failed');
      expect(copyBtn?.classList.contains('text-error')).toBe(true);
      expect(announceMock).toHaveBeenCalledWith('Failed to copy page documentation as Markdown');

      vi.advanceTimersByTime(1800);
      fixture.detectChanges();

      expect(copyBtn?.textContent?.trim()).toBe('Copy MD');
      expect(copyBtn?.classList.contains('text-error')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('should not call setVersion from route.queryParams changes (DocsVersionService owns URL sync)', () => {
    const queryParams$ = new Subject<Record<string, string>>();
    mockActivatedRoute.queryParams = queryParams$;

    const localFixture = TestBed.createComponent(DocsLayoutComponent);
    localFixture.detectChanges();

    queryParams$.next({ v: '21' });
    queryParams$.next({ v: '22' });
    expect(mockVersionService.setVersion).not.toHaveBeenCalled();
  });

  it('should point editOnGithubUrl to v21 data path on v21 and canonical data path on v22', () => {
    fixture.detectChanges();
    const cmp = fixture.componentInstance;

    mockVersionService.version.set('v22');
    expect(cmp.editOnGithubUrl()).toBe(
      'https://github.com/Gaspar1992/angular-helpers/edit/main/apps/web/src/app/docs/data/core.data.ts',
    );

    mockVersionService.version.set('v21');
    expect(cmp.editOnGithubUrl()).toBe(
      'https://github.com/Gaspar1992/angular-helpers/edit/main/apps/web/src/app/docs/data/v21/core.data.ts',
    );
  });

  it('should hide Live Demo, Copy MD, and Edit on GitHub on not-found and version-unavailable child states while keeping recovery controls', async () => {
    const { NavigationEnd } = await import('@angular/router');
    mockRouter.url = '/docs/browser-web-apis/does-not-exist';
    mockActivatedRoute.firstChild = {
      snapshot: {
        data: {
          config: {
            status: 'not-found',
            section: 'browser-web-apis',
            itemId: 'does-not-exist',
            backRoute: '/docs/browser-web-apis',
            backLabel: 'browser-web-apis',
            requestedPath: '/docs/browser-web-apis/does-not-exist',
          },
        },
      },
    };

    const localFixture = TestBed.createComponent(DocsLayoutComponent);
    localFixture.detectChanges();
    const el = localFixture.nativeElement as HTMLElement;

    expect(localFixture.componentInstance.hasValidDocResolution()).toBe(false);
    expect(el.querySelector('[data-testid="topbar-live-demo-link"]')).toBeNull();
    expect(el.querySelector('button[title="Copy page as Markdown"]')).toBeNull();
    expect(
      Array.from(el.querySelectorAll('footer a')).find((a) =>
        a.textContent?.includes('Edit this page on GitHub'),
      ),
    ).toBeUndefined();
    // Recovery controls remain visible
    expect(el.querySelector('aside')).toBeTruthy();
    expect(el.querySelector('nav[aria-label="Breadcrumb"]')).toBeTruthy();
    expect(el.querySelector('app-version-dropdown')).toBeTruthy();
    expect(
      Array.from(el.querySelectorAll('footer a')).find((a) =>
        a.textContent?.includes('Report Issue'),
      ),
    ).toBeTruthy();

    // Transition to version-unavailable
    mockActivatedRoute.firstChild = {
      snapshot: {
        data: {
          config: {
            status: 'version-unavailable',
            section: 'browser-web-apis',
            itemId: 'new-api',
            itemName: 'NewApi',
            currentVersion: 'v21',
            availableVersion: 'v22',
            backRoute: '/docs/browser-web-apis',
            backLabel: 'browser-web-apis',
            sectionLabel: 'Browser Web APIs',
          },
        },
      },
    };
    routerEvents$.next(
      new NavigationEnd(
        1,
        '/docs/browser-web-apis/new-api?v=21',
        '/docs/browser-web-apis/new-api?v=21',
      ),
    );
    localFixture.detectChanges();

    expect(localFixture.componentInstance.hasValidDocResolution()).toBe(false);
    expect(el.querySelector('[data-testid="topbar-live-demo-link"]')).toBeNull();
    expect(el.querySelector('button[title="Copy page as Markdown"]')).toBeNull();
    expect(
      Array.from(el.querySelectorAll('footer a')).find((a) =>
        a.textContent?.includes('Edit this page on GitHub'),
      ),
    ).toBeUndefined();

    // Transition to valid found resolution restores actions
    mockActivatedRoute.firstChild = {
      snapshot: {
        data: {
          config: {
            status: 'found',
            config: {},
          },
        },
      },
    };
    routerEvents$.next(
      new NavigationEnd(
        2,
        '/docs/browser-web-apis/geolocation',
        '/docs/browser-web-apis/geolocation',
      ),
    );
    localFixture.detectChanges();

    expect(localFixture.componentInstance.hasValidDocResolution()).toBe(true);
    expect(el.querySelector('[data-testid="topbar-live-demo-link"]')).toBeTruthy();
    expect(el.querySelector('button[title="Copy page as Markdown"]')).toBeTruthy();
    expect(
      Array.from(el.querySelectorAll('footer a')).find((a) =>
        a.textContent?.includes('Edit this page on GitHub'),
      ),
    ).toBeTruthy();

    localFixture.destroy();
  });

  it('should compute activeLibrary and activeItem on NavigationEnd events', async () => {
    const { NavigationEnd } = await import('@angular/router');
    fixture.detectChanges();

    const cmp = fixture.componentInstance;
    expect(cmp.activeLibrary()?.id).toBe('core');
    expect(cmp.activeItem()).toBeNull();

    // Navigate to a specific item inside core
    const firstItemRoute = cmp.activeLibrary()!.sections[0].items[0].route;
    routerEvents$.next(new NavigationEnd(1, firstItemRoute, firstItemRoute));
    fixture.detectChanges();

    expect(cmp.activeItem()?.route).toBe(firstItemRoute);

    // Navigate to non-matching route
    routerEvents$.next(new NavigationEnd(2, '/other', '/other'));
    fixture.detectChanges();

    expect(cmp.activeLibrary()).toBeNull();
    expect(cmp.activeItem()).toBeNull();
  });

  it('should toggle and close sidebar', () => {
    const cmp = fixture.componentInstance as any;
    expect(cmp.sidebarOpen()).toBe(false);

    cmp.toggleSidebar();
    expect(cmp.sidebarOpen()).toBe(true);

    cmp.closeSidebar();
    expect(cmp.sidebarOpen()).toBe(false);
  });

  it('should scroll sidebar when active item is outside sidebar viewport', () => {
    const cmp = fixture.componentInstance as any;
    const scrollBySpy = vi.fn();

    const mockActiveItemOut = {
      getBoundingClientRect: () => ({ top: 500, bottom: 540, height: 40 }),
    };
    const mockSidebar = {
      querySelector: vi.fn().mockReturnValue(mockActiveItemOut),
      getBoundingClientRect: () => ({ top: 0, bottom: 300, height: 300 }),
      scrollBy: scrollBySpy,
    };

    cmp.window.document.querySelectorAll = vi.fn().mockReturnValue([mockSidebar]);
    cmp.scrollToActiveItem();
    expect(scrollBySpy).toHaveBeenCalledWith({
      top: 370,
      behavior: 'smooth',
    });

    // When document is missing, should return early without throwing
    cmp.window.document = undefined;
    expect(() => cmp.scrollToActiveItem()).not.toThrow();
  });

  it('should track mobile viewport via matchMedia, mark closed drawers inert, and close drawer on desktop resize', () => {
    let mediaChangeListener: ((event: MediaQueryListEvent) => void) | undefined;
    const removeEventListenerSpy = vi.fn();
    const mockMql = {
      matches: false,
      addEventListener: vi.fn((_event: string, listener: (e: MediaQueryListEvent) => void) => {
        mediaChangeListener = listener;
      }),
      removeEventListener: removeEventListenerSpy,
    };

    const mobileWindow = {
      document: {
        querySelectorAll: vi.fn().mockReturnValue([]),
      },
      matchMedia: vi.fn().mockReturnValue(mockMql),
      getComputedStyle: vi.fn().mockReturnValue({ display: 'block', visibility: 'visible' }),
    };

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [DocsLayoutComponent],
      providers: [
        { provide: Router, useValue: mockRouter },
        { provide: ActivatedRoute, useValue: mockActivatedRoute },
        { provide: DocsHistoryService, useValue: mockHistoryService },
        { provide: DocsVersionService, useValue: mockVersionService },
        { provide: LiveAnnouncerService, useValue: { announce: announceMock } },
        { provide: WINDOW, useValue: mobileWindow },
      ],
    });

    const mobileFixture = TestBed.createComponent(DocsLayoutComponent);
    mobileFixture.detectChanges();

    const cmp = mobileFixture.componentInstance as any;
    expect(cmp.isMobileViewport()).toBe(true);
    expect(cmp.isDrawerInert()).toBe(true);

    const asides = Array.from<HTMLElement>(mobileFixture.nativeElement.querySelectorAll('aside'));
    expect(asides.length).toBe(1);
    expect(asides.every((el) => el.hasAttribute('inert'))).toBe(true);

    // On mobile, Vitals panel mounts in footer (not topbar)
    const topbar = mobileFixture.nativeElement.querySelector(
      '[aria-label="Documentation controls"]',
    );
    const footer = mobileFixture.nativeElement.querySelector('footer');
    expect(topbar?.querySelector('app-vitals-panel')).toBeNull();
    expect(footer?.querySelector('app-vitals-panel')).toBeTruthy();

    // Open mobile drawer: inert attribute should be removed
    cmp.toggleSidebar();
    mobileFixture.detectChanges();
    expect(cmp.sidebarOpen()).toBe(true);
    expect(cmp.isDrawerInert()).toBe(false);
    expect(asides.every((el) => !el.hasAttribute('inert'))).toBe(true);

    // Transition to desktop viewport while drawer is open: should close drawer and clear mobile flag
    mediaChangeListener?.({ matches: true } as MediaQueryListEvent);
    mobileFixture.detectChanges();
    expect(cmp.isMobileViewport()).toBe(false);
    expect(cmp.sidebarOpen()).toBe(false);
    expect(cmp.isDrawerInert()).toBe(false);

    // Transition back to mobile viewport while drawer is closed
    mediaChangeListener?.({ matches: false } as MediaQueryListEvent);
    mobileFixture.detectChanges();
    expect(cmp.isMobileViewport()).toBe(true);
    expect(cmp.isDrawerInert()).toBe(true);

    mobileFixture.destroy();
    expect(removeEventListenerSpy).toHaveBeenCalledWith('change', expect.any(Function));
  });

  it('should move focus into mobile drawer on open and restore focus on toggle close and Escape', () => {
    const mockMql = {
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };

    const mobileWindow = {
      document: {
        querySelectorAll: vi.fn().mockReturnValue([]),
      },
      matchMedia: vi.fn().mockReturnValue(mockMql),
      getComputedStyle: vi.fn((el: HTMLElement) => ({
        display: el.hasAttribute('data-hidden') ? 'none' : 'block',
        visibility: 'visible',
      })),
    };

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [DocsLayoutComponent],
      providers: [
        { provide: Router, useValue: mockRouter },
        { provide: ActivatedRoute, useValue: mockActivatedRoute },
        { provide: DocsHistoryService, useValue: mockHistoryService },
        { provide: DocsVersionService, useValue: mockVersionService },
        { provide: LiveAnnouncerService, useValue: { announce: announceMock } },
        { provide: WINDOW, useValue: mobileWindow },
      ],
    });

    const mobileFixture = TestBed.createComponent(DocsLayoutComponent);
    mobileFixture.detectChanges();

    const cmp = mobileFixture.componentInstance as any;
    const toggleBtn: HTMLButtonElement = cmp.sidebarToggleBtn().nativeElement;
    const toggleFocusSpy = vi.spyOn(toggleBtn, 'focus');

    const firstSidebar: HTMLElement = cmp.firstSidebar().nativeElement;
    const firstFocusable = firstSidebar.querySelector<HTMLElement>(
      'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    expect(firstFocusable).toBeTruthy();
    const firstFocusableSpy = vi.spyOn(firstFocusable!, 'focus');

    // Escape when closed should be a no-op
    const closedEscape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    cmp.onEscapeKey(closedEscape);
    expect(closedEscape.defaultPrevented).toBe(false);

    // Open drawer -> focuses first visible focusable element after next render
    cmp.toggleSidebar();
    mobileFixture.detectChanges();
    expect(firstFocusableSpy).toHaveBeenCalledOnce();

    // Press Escape while open -> prevents default, closes drawer, restores focus to toggle button
    const openEscape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    cmp.onEscapeKey(openEscape);
    mobileFixture.detectChanges();
    expect(openEscape.defaultPrevented).toBe(true);
    expect(cmp.sidebarOpen()).toBe(false);
    expect(toggleFocusSpy).toHaveBeenCalledTimes(1);

    // Re-open and close via toggleSidebar() -> also restores focus to toggle button
    cmp.toggleSidebar();
    mobileFixture.detectChanges();
    cmp.toggleSidebar();
    mobileFixture.detectChanges();
    expect(cmp.sidebarOpen()).toBe(false);
    expect(toggleFocusSpy).toHaveBeenCalledTimes(2);
  });

  it('should expose a single labeled aside landmark with package switcher and no duplicate header landmark', () => {
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    const asides = Array.from(el.querySelectorAll('aside'));
    expect(asides.length).toBe(1);
    expect(asides[0].getAttribute('aria-label')).toBe('Core documentation');
    expect(asides[0].querySelector('app-package-switcher')).toBeTruthy();

    expect(el.querySelectorAll('header').length).toBe(0);
    expect(el.querySelector('nav[aria-label="Breadcrumb"]')).toBeTruthy();
    // On desktop, aside remains a persistent landmark (no dialog role / aria-modal)
    expect(asides[0].getAttribute('role')).toBeNull();
    expect(asides[0].getAttribute('aria-modal')).toBeNull();
  });

  it('should set role="dialog" and aria-modal="true" on mobile aside only when open and expose aria-current="page" on terminal breadcrumb', async () => {
    const { NavigationEnd } = await import('@angular/router');
    const mockMql = {
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    const mobileWindow = {
      document: {
        querySelectorAll: vi.fn().mockReturnValue([]),
      },
      matchMedia: vi.fn().mockReturnValue(mockMql),
      getComputedStyle: vi.fn().mockReturnValue({ display: 'block', visibility: 'visible' }),
    };

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [DocsLayoutComponent],
      providers: [
        { provide: Router, useValue: mockRouter },
        { provide: ActivatedRoute, useValue: mockActivatedRoute },
        { provide: DocsHistoryService, useValue: mockHistoryService },
        { provide: DocsVersionService, useValue: mockVersionService },
        { provide: LiveAnnouncerService, useValue: { announce: announceMock } },
        { provide: WINDOW, useValue: mobileWindow },
      ],
    });

    const mobileFixture = TestBed.createComponent(DocsLayoutComponent);
    mobileFixture.detectChanges();

    const el = mobileFixture.nativeElement as HTMLElement;
    const aside = el.querySelector('aside') as HTMLElement;
    const cmp = mobileFixture.componentInstance as any;

    // Closed mobile drawer has no dialog role
    expect(aside.getAttribute('role')).toBeNull();
    expect(aside.getAttribute('aria-modal')).toBeNull();

    // Opening mobile drawer applies modal dialog semantics
    cmp.toggleSidebar();
    mobileFixture.detectChanges();
    expect(aside.getAttribute('role')).toBe('dialog');
    expect(aside.getAttribute('aria-modal')).toBe('true');

    // Closing removes modal dialog semantics
    cmp.closeSidebar(true);
    mobileFixture.detectChanges();
    expect(aside.getAttribute('role')).toBeNull();
    expect(aside.getAttribute('aria-modal')).toBeNull();

    // Terminal breadcrumb has aria-current="page" for library overview (/docs/core)
    const breadcrumb = el.querySelector('nav[aria-label="Breadcrumb"]') as HTMLElement;
    expect(breadcrumb.querySelector('[aria-current="page"]')?.textContent?.trim()).toBe('Core');

    // Navigating to a specific item moves aria-current="page" to the item span
    const firstItem = cmp.activeLibrary()!.sections[0].items[0];
    routerEvents$.next(new NavigationEnd(1, firstItem.route, firstItem.route));
    mobileFixture.detectChanges();
    expect(breadcrumb.querySelector('[aria-current="page"]')?.textContent?.trim()).toBe(
      firstItem.label,
    );

    // Navigating to /docs moves aria-current="page" to the docs link
    routerEvents$.next(new NavigationEnd(2, '/docs', '/docs'));
    mobileFixture.detectChanges();
    expect(breadcrumb.querySelector('[aria-current="page"]')?.textContent?.trim()).toBe('docs');
  });

  it('keeps topbar Live Demo link visible on mobile and forwards queryParams and service fragment', async () => {
    const { provideRouter } = await import('@angular/router');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [DocsLayoutComponent],
      providers: [
        provideRouter([{ path: '**', component: DocsLayoutComponent }]),
        { provide: DocsHistoryService, useValue: mockHistoryService },
        { provide: DocsVersionService, useValue: mockVersionService },
        { provide: LiveAnnouncerService, useValue: { announce: announceMock } },
        {
          provide: WINDOW,
          useValue: {
            document: { querySelectorAll: vi.fn().mockReturnValue([]) },
            matchMedia: vi.fn().mockReturnValue({
              matches: false,
              addEventListener: vi.fn(),
              removeEventListener: vi.fn(),
            }),
          },
        },
      ],
    });

    const routedRouter = TestBed.inject(Router);
    await routedRouter.navigateByUrl('/docs/browser-web-apis/geolocation');
    const routedFixture = TestBed.createComponent(DocsLayoutComponent);
    routedFixture.detectChanges();

    const routedCmp = routedFixture.componentInstance;
    expect(routedCmp.activeDemoQueryParams()).toEqual({
      tab: 'location',
      service: 'geolocation',
    });
    expect(routedCmp.activeDemoFragment()).toBe('geolocation');

    const topbarLink = routedFixture.nativeElement.querySelector(
      '[data-testid="topbar-live-demo-link"]',
    ) as HTMLAnchorElement | null;
    expect(topbarLink).toBeTruthy();
    expect(topbarLink?.className).toContain('inline-flex');
    expect(topbarLink?.className).not.toContain('hidden');
    expect(topbarLink?.getAttribute('href')).toBe(
      '/demo/browser-apis?tab=location&service=geolocation#geolocation',
    );
    routedFixture.destroy();
  });

  it('should reset docs scroll container scrollTop to 0 on route path change without fragment, and preserve scroll on query-only change', async () => {
    const { NavigationEnd } = await import('@angular/router');
    fixture.detectChanges();
    await Promise.resolve();

    const scrollEl = fixture.nativeElement.querySelector(
      '[data-testid="docs-scroll-container"]',
    ) as HTMLElement;
    expect(scrollEl).toBeTruthy();
    scrollEl.scrollTop = 420;

    // Query-only change on the same path should not reset scrollTop
    routerEvents$.next(new NavigationEnd(1, '/docs/core?v=21', '/docs/core?v=21'));
    fixture.detectChanges();
    await Promise.resolve();
    expect(scrollEl.scrollTop).toBe(420);

    // Navigating to a different docs path without a fragment resets scrollTop to 0
    routerEvents$.next(
      new NavigationEnd(2, '/docs/core/worker-pool?v=21', '/docs/core/worker-pool?v=21'),
    );
    fixture.detectChanges();
    await Promise.resolve();
    expect(scrollEl.scrollTop).toBe(0);
  });

  it('should scroll matching fragment target inside #main-content into view respecting prefers-reduced-motion', async () => {
    const { NavigationEnd } = await import('@angular/router');
    fixture.detectChanges();
    await Promise.resolve();

    const mainEl = fixture.nativeElement.querySelector('#main-content') as HTMLElement;
    const section = document.createElement('section');
    section.id = 'group-observers';
    const scrollIntoViewSpy = vi.fn();
    section.scrollIntoView = scrollIntoViewSpy;
    mainEl.appendChild(section);

    // Default motion -> smooth
    routerEvents$.next(
      new NavigationEnd(1, '/docs/core#group-observers', '/docs/core#group-observers'),
    );
    fixture.detectChanges();
    await Promise.resolve();

    expect(scrollIntoViewSpy).toHaveBeenCalledWith({
      behavior: 'smooth',
      block: 'start',
    });

    // Reduced motion -> auto
    const cmp = fixture.componentInstance as any;
    cmp.window.matchMedia = vi.fn().mockReturnValue({ matches: true });
    scrollIntoViewSpy.mockClear();

    routerEvents$.next(
      new NavigationEnd(2, '/docs/core?v=22#group-observers', '/docs/core?v=22#group-observers'),
    );
    fixture.detectChanges();
    await Promise.resolve();

    expect(scrollIntoViewSpy).toHaveBeenCalledWith({
      behavior: 'auto',
      block: 'start',
    });
  });

  it('should retry fragment scroll via requestAnimationFrame when target mounts asynchronously and handle document.getElementById', async () => {
    const { NavigationEnd } = await import('@angular/router');
    fixture.detectChanges();
    await Promise.resolve();

    const cmp = fixture.componentInstance as any;
    const mainEl = fixture.nativeElement.querySelector('#main-content') as HTMLElement;
    const rafCallbacks: FrameRequestCallback[] = [];
    cmp.window.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      rafCallbacks.push(cb);
      return 1;
    });

    // Missing fragment triggers rAF retry; malformed URI falls back safely
    routerEvents$.next(new NavigationEnd(1, '/docs/core#%E0%A4%A', '/docs/core#%E0%A4%A'));
    fixture.detectChanges();
    await Promise.resolve();
    expect(rafCallbacks.length).toBeGreaterThan(0);

    // Mount target before flushing rAF and resolve via document.getElementById
    const target = document.createElement('div');
    target.id = '%E0%A4%A';
    const scrollIntoViewSpy = vi.fn();
    target.scrollIntoView = scrollIntoViewSpy;
    mainEl.appendChild(target);
    cmp.window.document.getElementById = vi.fn((id: string) => (id === target.id ? target : null));

    rafCallbacks.forEach((cb) => cb(0));
    expect(scrollIntoViewSpy).toHaveBeenCalledWith({
      behavior: 'smooth',
      block: 'start',
    });
  });

  it('should render labeled Pages toggle button, unpinned mobile toolbar, natural mobile flow, and visible Live Demo on demo-backed routes', async () => {
    const { NavigationEnd } = await import('@angular/router');
    fixture.detectChanges();

    routerEvents$.next(
      new NavigationEnd(
        1,
        '/docs/browser-web-apis/network-information',
        '/docs/browser-web-apis/network-information',
      ),
    );
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;

    // Outer wrapper uses natural document flow below lg and dynamic header-offset height on lg+
    const outerWrapper = el.firstElementChild as HTMLElement;
    expect(outerWrapper.className).toContain('relative');
    expect(outerWrapper.className).toContain(
      'min-h-[calc(100dvh-var(--app-header-offset,var(--ah-nav-height,56px)))]',
    );
    expect(outerWrapper.className).toContain(
      'lg:h-[calc(100dvh-var(--app-header-offset,var(--ah-nav-height,56px)))]',
    );
    expect(outerWrapper.className).toContain('lg:overflow-hidden');
    expect(outerWrapper.className).not.toMatch(/(^|\s)overflow-hidden(\s|$)/);

    // Documentation controls bar is single-row from md, unpinned below lg, and sticky on lg+
    const topbar = el.querySelector('[aria-label="Documentation controls"]') as HTMLElement;
    expect(topbar).toBeTruthy();
    expect(topbar.className).toContain('md:flex-row');
    expect(topbar.className).toContain('lg:sticky');
    expect(topbar.className).toContain('lg:h-[57px]');
    expect(topbar.className).not.toMatch(/(^|\s)sticky(\s|$)/);

    const copyMdLabel = topbar.querySelector('button[title="Copy page as Markdown"] span');
    expect(copyMdLabel?.classList.contains('md:sr-only')).toBe(true);
    expect(copyMdLabel?.classList.contains('xl:not-sr-only')).toBe(true);

    // Sidebar toggle uses distinct labeled Pages button with sidebar-panel icon
    const pagesBtn = Array.from(topbar.querySelectorAll('button')).find(
      (btn) => btn.textContent?.trim() === 'Pages',
    );
    expect(pagesBtn).toBeTruthy();
    expect(pagesBtn?.querySelector('svg rect')).toBeTruthy();
    expect(pagesBtn?.getAttribute('aria-expanded')).toBe('false');

    // Live Demo link is rendered inline without hidden sm:inline-flex
    const liveDemoLink = Array.from(topbar.querySelectorAll('a')).find((a) =>
      a.textContent?.includes('Live Demo'),
    );
    expect(liveDemoLink).toBeTruthy();
    expect(liveDemoLink?.className).toContain('inline-flex');
    expect(liveDemoLink?.className).not.toContain('hidden');

    // Sidebar contains scroll chaining on lg+
    const aside = el.querySelector('aside') as HTMLElement;
    expect(aside).toBeTruthy();
    expect(aside.className).toContain('lg:overscroll-contain');

    // Docs scroll container scrolls on document below lg and internally on lg+ while containing absolute descendants
    const scrollContainer = el.querySelector(
      '[data-testid="docs-scroll-container"]',
    ) as HTMLElement;
    expect(scrollContainer).toBeTruthy();
    expect(scrollContainer.className).toContain('relative');
    expect(scrollContainer.className).toContain('lg:overflow-y-auto');
    expect(scrollContainer.className).toContain('lg:overscroll-contain');
    expect(scrollContainer.className).not.toMatch(/(^|\s)overflow-y-auto(\s|$)/);

    const main = el.querySelector('main#main-content') as HTMLElement;
    expect(main).toBeTruthy();
    expect(main.parentElement).toBe(scrollContainer);
    expect(main.getAttribute('tabindex')).toBe('-1');
  });

  it('renders app-site-footer outside main while keeping docs-utility-footer inside main', () => {
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const scrollContainer = el.querySelector(
      '[data-testid="docs-scroll-container"]',
    ) as HTMLElement;
    const main = el.querySelector('main#main-content') as HTMLElement;
    const siteFooter = el.querySelector('app-site-footer') as HTMLElement;
    const utilityFooter = el.querySelector(
      'footer[data-testid="docs-utility-footer"]',
    ) as HTMLElement;

    expect(scrollContainer).toBeTruthy();
    expect(main).toBeTruthy();
    expect(siteFooter).toBeTruthy();
    expect(utilityFooter).toBeTruthy();

    expect(main.contains(siteFooter)).toBe(false);
    expect(siteFooter.parentElement).toBe(scrollContainer);
    expect(main.nextElementSibling).toBe(siteFooter);
    expect(main.contains(utilityFooter)).toBe(true);
  });

  it('renders API Explorer link persistently across package and root routes, stacks cleanly above quick-filter, and syncs package switcher on /docs/api', async () => {
    const { NavigationEnd } = await import('@angular/router');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;

    // On /docs/core (package route), Getting Started and API Explorer links are visible directly below switcher header
    const gsLinks = el.querySelectorAll('[data-testid="sidebar-getting-started-link"]');
    expect(gsLinks.length).toBe(1);
    const gsLink = gsLinks[0] as HTMLAnchorElement;
    expect(gsLink.textContent).toContain('Getting Started');

    const coreLinks = el.querySelectorAll('[data-testid="sidebar-api-explorer-link"]');
    expect(coreLinks.length).toBe(1);
    const explorerLink = coreLinks[0] as HTMLAnchorElement;
    expect(explorerLink.textContent).toContain('API Explorer');

    const explorerWrapper = explorerLink.parentElement as HTMLElement;
    expect(explorerWrapper).toBe(gsLink.parentElement);
    expect(explorerWrapper.className).toContain('sticky');
    expect(explorerWrapper.className).toContain('top-[57px]');
    expect(explorerWrapper.className).toContain('h-[84px]');

    // Package quick-filter container is offset below switcher header (57px) + persistent links (84px) = 141px
    const quickFilterInput = el.querySelector(
      '[data-testid="sidebar-quick-filter"]',
    ) as HTMLInputElement;
    const quickFilterStickyContainer = quickFilterInput.closest('.sticky') as HTMLElement;
    expect(quickFilterStickyContainer).toBeTruthy();
    expect(quickFilterStickyContainer.className).toContain('top-[141px]');

    // Clicking the persistent link closes the mobile sidebar drawer
    fixture.componentInstance.toggleSidebar();
    fixture.detectChanges();
    expect(fixture.componentInstance.sidebarOpen()).toBe(true);
    explorerLink.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.sidebarOpen()).toBe(false);

    // On /docs (root catalog), sticky Getting Started link is hidden and API Explorer sits in compact 52px header
    routerEvents$.next(new NavigationEnd(1, '/docs', '/docs'));
    fixture.detectChanges();
    expect(el.querySelectorAll('[data-testid="sidebar-getting-started-link"]').length).toBe(0);
    expect(el.querySelectorAll('[data-testid="sidebar-api-explorer-link"]').length).toBe(1);
    expect(explorerWrapper.className).toContain('h-[52px]');
    expect(explorerWrapper.className).not.toContain('h-[84px]');
    expect(el.querySelectorAll('aside a[aria-current="page"]').length).toBeLessThanOrEqual(1);

    // On /docs/api, sticky Getting Started link remains hidden and breadcrumb + package switcher reflect API Explorer
    routerEvents$.next(new NavigationEnd(2, '/docs/api', '/docs/api'));
    fixture.detectChanges();
    expect(el.querySelectorAll('[data-testid="sidebar-getting-started-link"]').length).toBe(0);
    expect(el.querySelectorAll('[data-testid="sidebar-api-explorer-link"]').length).toBe(1);
    expect(explorerWrapper.className).toContain('h-[52px]');
    expect(el.querySelectorAll('aside a[aria-current="page"]').length).toBeLessThanOrEqual(1);

    const switcherTrigger = el.querySelector('#package-switcher-trigger') as HTMLButtonElement;
    expect(switcherTrigger.textContent).toContain('API Explorer');

    const breadcrumb = el.querySelector('nav[aria-label="Breadcrumb"]');
    expect(breadcrumb?.textContent).toContain('API Explorer');
    expect(breadcrumb?.querySelector('[aria-current="page"]')?.textContent?.trim()).toBe(
      'API Explorer',
    );
  });

  it('preserves active version query param and sets aria-current="page" when navigating to /docs/api via sidebar link', async () => {
    const { Component } = await import('@angular/core');
    const { provideLocationMocks } = await import('@angular/common/testing');
    const { provideRouter, RouterOutlet, withComponentInputBinding } =
      await import('@angular/router');
    const { DOCS_ROUTES } = await import('../docs.routes');

    @Component({
      imports: [RouterOutlet],
      template: '<router-outlet />',
    })
    class TestHostComponent {}

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [TestHostComponent],
      providers: [
        provideRouter([{ path: 'docs', children: DOCS_ROUTES }], withComponentInputBinding()),
        provideLocationMocks(),
        {
          provide: DocsHistoryService,
          useValue: {
            bookmarkedItems: signal([]),
            historyItems: signal([]),
            isBookmarked: vi.fn().mockReturnValue(false),
            toggleBookmark: vi.fn(),
            recordVisit: vi.fn(),
          },
        },
        { provide: LiveAnnouncerService, useValue: { announce: announceMock } },
        {
          provide: WINDOW,
          useValue: {
            document: { querySelectorAll: vi.fn().mockReturnValue([]) },
            location: { href: 'http://localhost/docs/core?v=21' },
          },
        },
      ],
    });

    const router = TestBed.inject(Router);
    const hostFixture = TestBed.createComponent(TestHostComponent);
    router.initialNavigation();

    await router.navigateByUrl('/docs/core?v=21');
    hostFixture.detectChanges();

    const gsLink = hostFixture.nativeElement.querySelector(
      '[data-testid="sidebar-getting-started-link"]',
    ) as HTMLAnchorElement;
    expect(gsLink).toBeTruthy();
    expect(gsLink.getAttribute('href')).toBe('/docs/getting-started?v=21');
    expect(gsLink.getAttribute('aria-current')).toBeNull();

    const explorerLink = hostFixture.nativeElement.querySelector(
      '[data-testid="sidebar-api-explorer-link"]',
    ) as HTMLAnchorElement;
    expect(explorerLink).toBeTruthy();
    expect(explorerLink.getAttribute('href')).toBe('/docs/api?v=21');
    expect(explorerLink.getAttribute('aria-current')).toBeNull();

    await router.navigateByUrl('/docs/getting-started?v=21');
    hostFixture.detectChanges();
    expect(
      hostFixture.nativeElement.querySelector('[data-testid="sidebar-getting-started-link"]'),
    ).toBeNull();
    const gsActiveLinks = Array.from(
      hostFixture.nativeElement.querySelectorAll('aside a[aria-current="page"]'),
    ) as HTMLAnchorElement[];
    expect(gsActiveLinks.length).toBe(1);
    expect(gsActiveLinks[0].textContent?.trim()).toBe('Installation');
    expect(gsActiveLinks[0].getAttribute('href')).toBe('/docs/getting-started?v=21');

    await router.navigateByUrl('/docs/getting-started?v=21#compatibility');
    hostFixture.detectChanges();
    expect(
      hostFixture.nativeElement.querySelector('[data-testid="sidebar-getting-started-link"]'),
    ).toBeNull();
    const compatActiveLinks = Array.from(
      hostFixture.nativeElement.querySelectorAll('aside a[aria-current="page"]'),
    ) as HTMLAnchorElement[];
    expect(compatActiveLinks.length).toBe(1);
    expect(compatActiveLinks[0].textContent?.trim()).toBe('Compatibility & Peers');
    expect(compatActiveLinks[0].getAttribute('href')).toBe(
      '/docs/getting-started?v=21#compatibility',
    );
    const gsSwitcherTrigger = hostFixture.nativeElement.querySelector(
      '#package-switcher-trigger',
    ) as HTMLButtonElement;
    expect(gsSwitcherTrigger.textContent).toContain('Getting Started');

    await router.navigateByUrl('/docs?v=21');
    hostFixture.detectChanges();
    expect(
      hostFixture.nativeElement.querySelector('[data-testid="sidebar-getting-started-link"]'),
    ).toBeNull();
    expect(hostFixture.nativeElement.querySelectorAll('aside a[aria-current="page"]').length).toBe(
      0,
    );

    await router.navigateByUrl('/docs/api?v=21');
    hostFixture.detectChanges();

    expect(
      hostFixture.nativeElement.querySelector('[data-testid="sidebar-getting-started-link"]'),
    ).toBeNull();
    expect(explorerLink.getAttribute('aria-current')).toBe('page');
    expect(hostFixture.nativeElement.querySelectorAll('aside a[aria-current="page"]').length).toBe(
      1,
    );
    const switcherTrigger = hostFixture.nativeElement.querySelector(
      '#package-switcher-trigger',
    ) as HTMLButtonElement;
    expect(switcherTrigger.textContent).toContain('API Explorer');

    hostFixture.destroy();
  });

  it('filters package sidebar by query, FN, and EXP toggles, hides empty sections, and resets on clear or package switch', async () => {
    const { NavigationEnd } = await import('@angular/router');
    fixture.detectChanges();

    routerEvents$.next(new NavigationEnd(1, '/docs/browser-web-apis', '/docs/browser-web-apis'));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const filterInput = el.querySelector(
      '[data-testid="sidebar-quick-filter"]',
    ) as HTMLInputElement;
    const fnToggle = el.querySelector('[data-testid="sidebar-toggle-fn"]') as HTMLButtonElement;
    const expToggle = el.querySelector('[data-testid="sidebar-toggle-exp"]') as HTMLButtonElement;
    expect(filterInput).toBeTruthy();
    expect(fnToggle.getAttribute('aria-pressed')).toBe('false');
    expect(expToggle.getAttribute('aria-pressed')).toBe('false');

    const initialSectionCount = fixture.componentInstance.filteredSidebarSections().length;

    // Type partial query "resize"
    filterInput.value = 'resize';
    filterInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(fixture.componentInstance.filteredSidebarSections().length).toBeLessThan(
      initialSectionCount,
    );
    expect(fixture.componentInstance.filteredSidebarItemCount()).toBe(1);
    expect(el.querySelector('[data-testid="sidebar-filter-count"]')?.textContent?.trim()).toBe(
      `1/${fixture.componentInstance.totalSidebarItemCount()}`,
    );

    // Unmatched query shows empty state with Clear filters button
    filterInput.value = 'zzzz-nonexistent-api';
    filterInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="sidebar-empty-state"]')).toBeTruthy();
    const clearBtn = el.querySelector('[data-testid="sidebar-clear-filters"]') as HTMLButtonElement;
    clearBtn.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.sidebarQuery()).toBe('');

    // Toggle FN and EXP
    fnToggle.click();
    fixture.detectChanges();
    expect(fnToggle.getAttribute('aria-pressed')).toBe('true');
    expect(
      fixture.componentInstance
        .filteredSidebarSections()
        .every((sec) => sec.items.every((item) => Boolean(item.hasFn))),
    ).toBe(true);

    expToggle.click();
    fixture.detectChanges();
    expect(expToggle.getAttribute('aria-pressed')).toBe('true');
    expect(
      fixture.componentInstance
        .filteredSidebarSections()
        .every((sec) => sec.items.every((item) => Boolean(item.hasFn && item.experimental))),
    ).toBe(true);

    // Switching to another package resets sidebar filters automatically
    routerEvents$.next(new NavigationEnd(2, '/docs/core', '/docs/core'));
    fixture.detectChanges();
    expect(fixture.componentInstance.sidebarQuery()).toBe('');
    expect(fixture.componentInstance.sidebarFnOnly()).toBe(false);
    expect(fixture.componentInstance.sidebarExpOnly()).toBe(false);
  });

  it('hides sidebar EXP toggle when active library has zero experimental items and resets sidebarExpOnly when switching to v21', async () => {
    const { NavigationEnd } = await import('@angular/router');
    fixture.detectChanges();

    // /docs/ai in v22 has zero experimental items -> EXP toggle is hidden
    routerEvents$.next(new NavigationEnd(1, '/docs/ai', '/docs/ai'));
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(fixture.componentInstance.activeLibraryHasExperimental()).toBe(false);
    expect(el.querySelector('[data-testid="sidebar-toggle-exp"]')).toBeNull();
    expect(el.querySelector('[data-testid="sidebar-toggle-fn"]')).toBeTruthy();

    // /docs/browser-web-apis in v22 has 13 experimental items -> EXP toggle renders and filters to 13
    routerEvents$.next(new NavigationEnd(2, '/docs/browser-web-apis', '/docs/browser-web-apis'));
    fixture.detectChanges();
    expect(fixture.componentInstance.activeLibraryHasExperimental()).toBe(true);
    const expToggle = el.querySelector('[data-testid="sidebar-toggle-exp"]') as HTMLButtonElement;
    expect(expToggle).toBeTruthy();

    expToggle.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.sidebarExpOnly()).toBe(true);
    expect(fixture.componentInstance.filteredSidebarItemCount()).toBe(13);

    // Switching version to v21 on /docs/browser-web-apis drops experimental items to 0 -> resets sidebarExpOnly and hides toggle
    mockVersionService.version.set('v21');
    fixture.detectChanges();
    expect(fixture.componentInstance.activeLibraryHasExperimental()).toBe(false);
    expect(fixture.componentInstance.sidebarExpOnly()).toBe(false);
    expect(el.querySelector('[data-testid="sidebar-toggle-exp"]')).toBeNull();
    expect(el.querySelector('[data-testid="sidebar-empty-state"]')).toBeNull();
  });

  it('should align mobile sidebar drawer with --ah-nav-height across sub-640px, banner-visible, and banner-dismissed states', () => {
    const mockMql = {
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    const mobileWindow = {
      document: {
        querySelectorAll: vi.fn().mockReturnValue([]),
      },
      matchMedia: vi.fn().mockReturnValue(mockMql),
      getComputedStyle: vi.fn().mockReturnValue({ display: 'block', visibility: 'visible' }),
    };

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [DocsLayoutComponent],
      providers: [
        { provide: Router, useValue: mockRouter },
        { provide: ActivatedRoute, useValue: mockActivatedRoute },
        { provide: DocsHistoryService, useValue: mockHistoryService },
        { provide: DocsVersionService, useValue: mockVersionService },
        { provide: LiveAnnouncerService, useValue: { announce: announceMock } },
        { provide: WINDOW, useValue: mobileWindow },
      ],
    });

    const mobileFixture = TestBed.createComponent(DocsLayoutComponent);
    mobileFixture.detectChanges();

    const el = mobileFixture.nativeElement as HTMLElement;
    const aside = el.querySelector('aside') as HTMLElement;
    expect(aside).toBeTruthy();

    // Uses --ah-nav-height with 56px fallback so the drawer stays flush under the sticky navbar
    expect(aside.className).toContain('fixed');
    expect(aside.className).toContain('top-[var(--ah-nav-height,56px)]');
    expect(aside.className).not.toContain('top-[var(--app-header-offset,56px)]');
    expect(aside.className).not.toContain('top-[52px]');
    expect(aside.className).toContain('lg:sticky');
    expect(aside.className).toContain('lg:top-0');

    // Banner visible -> --app-header-offset increases for shell height while drawer stays anchored to --ah-nav-height
    document.documentElement.style.setProperty('--app-header-offset', '171px');
    mobileFixture.componentInstance.toggleSidebar();
    mobileFixture.detectChanges();
    expect(aside.getAttribute('role')).toBe('dialog');
    expect(aside.className).toContain('left-0');
    expect(aside.className).toContain('top-[var(--ah-nav-height,56px)]');

    // Banner dismissed -> --app-header-offset shrinks to 56px navbar height and drawer remains anchored to --ah-nav-height
    document.documentElement.style.setProperty('--app-header-offset', '56px');
    mobileFixture.detectChanges();
    expect(aside.className).toContain('top-[var(--ah-nav-height,56px)]');

    document.documentElement.style.removeProperty('--app-header-offset');
  });

  it('keeps version dropdown, resolvers, titles, edit links, and action visibility in sync across deep links and Back/Forward navigation', async () => {
    const { Component } = await import('@angular/core');
    const { Location } = await import('@angular/common');
    const { provideLocationMocks } = await import('@angular/common/testing');
    const { NavigationEnd, provideRouter, RouterOutlet, withComponentInputBinding } =
      await import('@angular/router');
    const { Title } = await import('@angular/platform-browser');
    const { filter, firstValueFrom } = await import('rxjs');
    const { DOCS_ROUTES } = await import('../docs.routes');

    @Component({
      imports: [RouterOutlet],
      template: '<router-outlet />',
    })
    class TestHostComponent {}

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [TestHostComponent],
      providers: [
        provideRouter([{ path: 'docs', children: DOCS_ROUTES }], withComponentInputBinding()),
        provideLocationMocks(),
        {
          provide: DocsHistoryService,
          useValue: {
            bookmarkedItems: signal([]),
            historyItems: signal([]),
            isBookmarked: vi.fn().mockReturnValue(false),
            toggleBookmark: vi.fn(),
            recordVisit: vi.fn(),
          },
        },
        { provide: LiveAnnouncerService, useValue: { announce: announceMock } },
        {
          provide: WINDOW,
          useValue: {
            document: { querySelectorAll: vi.fn().mockReturnValue([]) },
            location: { href: 'http://localhost/docs/browser-web-apis?v=21' },
          },
        },
      ],
    });

    const router = TestBed.inject(Router);
    const location = TestBed.inject(Location);
    const title = TestBed.inject(Title);
    const versionService = TestBed.inject(DocsVersionService);
    const hostFixture = TestBed.createComponent(TestHostComponent);
    router.initialNavigation();

    // 1. Direct deep link to v21 overview
    await router.navigateByUrl('/docs/browser-web-apis?v=21');
    hostFixture.detectChanges();
    expect(versionService.version()).toBe('v21');
    const editLinkV21 = Array.from<HTMLAnchorElement>(
      hostFixture.nativeElement.querySelectorAll('footer a'),
    ).find((a) => a.textContent?.includes('Edit this page on GitHub'));
    expect(editLinkV21?.getAttribute('href')).toContain(
      'apps/web/src/app/docs/data/v21/browser-web-apis.data.ts',
    );

    // 2. Navigate to v21 detail route -> v21 title on first render
    await router.navigateByUrl('/docs/core/inject-platform?v=21');
    hostFixture.detectChanges();
    expect(versionService.version()).toBe('v21');
    expect(title.getTitle()).toBe('injectPlatform — Angular Helpers');

    // 3. Navigate from v21 to unversioned canonical v22 route -> resets to v22 without unavailable banner
    await router.navigateByUrl('/docs/core/signal-state');
    hostFixture.detectChanges();
    expect(versionService.version()).toBe('v22');
    expect(title.getTitle()).toBe('signalState — Angular Helpers');
    expect(hostFixture.nativeElement.textContent).not.toContain('Available in Angular v22');
    const editLinkV22 = Array.from<HTMLAnchorElement>(
      hostFixture.nativeElement.querySelectorAll('footer a'),
    ).find((a) => a.textContent?.includes('Edit this page on GitHub'));
    expect(editLinkV22?.getAttribute('href')).toContain('apps/web/src/app/docs/data/core.data.ts');

    // 4. Browser Back returns to v21 detail route with v21 version state
    const backNavDone = firstValueFrom(
      router.events.pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd)),
    );
    location.back();
    await backNavDone;
    hostFixture.detectChanges();
    expect(versionService.version()).toBe('v21');
    expect(title.getTitle()).toBe('injectPlatform — Angular Helpers');

    // 5. Browser Forward returns to unversioned v22 detail route with v22 version state
    const forwardNavDone = firstValueFrom(
      router.events.pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd)),
    );
    location.forward();
    await forwardNavDone;
    hostFixture.detectChanges();
    expect(versionService.version()).toBe('v22');
    expect(title.getTitle()).toBe('signalState — Angular Helpers');

    // 6. Version-unavailable page hides Live Demo, Copy MD, and Edit on GitHub
    await router.navigateByUrl('/docs/core/inject-error-boundary-reporter?v=21');
    hostFixture.detectChanges();
    expect(versionService.version()).toBe('v21');
    expect(
      hostFixture.nativeElement.querySelector('[data-testid="topbar-live-demo-link"]'),
    ).toBeNull();
    expect(
      hostFixture.nativeElement.querySelector('button[title="Copy page as Markdown"]'),
    ).toBeNull();
    expect(
      Array.from<HTMLAnchorElement>(hostFixture.nativeElement.querySelectorAll('footer a')).find(
        (a) => a.textContent?.includes('Edit this page on GitHub'),
      ),
    ).toBeUndefined();

    // 7. Unmapped Browser Web APIs doc routes hide topbar and footer Live Demo links
    for (const unmapped of ['/docs/browser-web-apis/web-audio', '/docs/browser-web-apis/gamepad']) {
      await router.navigateByUrl(unmapped);
      hostFixture.detectChanges();
      expect(
        hostFixture.nativeElement.querySelector('[data-testid="topbar-live-demo-link"]'),
        `Expected topbar Live Demo link hidden on ${unmapped}`,
      ).toBeNull();
      expect(
        Array.from<HTMLAnchorElement>(hostFixture.nativeElement.querySelectorAll('footer a')).find(
          (a) => a.textContent?.includes('Try Live Demo'),
        ),
        `Expected footer Try Live Demo link hidden on ${unmapped}`,
      ).toBeUndefined();
    }

    // 8. Package overview routes retain package-level Live Demo links
    await router.navigateByUrl('/docs/browser-web-apis');
    hostFixture.detectChanges();
    const overviewDemoLink = hostFixture.nativeElement.querySelector(
      '[data-testid="topbar-live-demo-link"]',
    ) as HTMLAnchorElement | null;
    expect(overviewDemoLink?.getAttribute('href')).toBe('/demo/browser-apis');

    // 9. Split Security doc routes point to /demo/security-utilities and /demo/security-signal-forms with matching anchors
    for (const slug of ['jwt', 'hibp', 'csrf', 'sensitive-clipboard', 'security-validators']) {
      await router.navigateByUrl(`/docs/security/${slug}`);
      hostFixture.detectChanges();
      const link = hostFixture.nativeElement.querySelector(
        '[data-testid="topbar-live-demo-link"]',
      ) as HTMLAnchorElement | null;
      expect(link?.getAttribute('href')).toBe(`/demo/security-utilities?service=${slug}#${slug}`);
    }

    await router.navigateByUrl('/docs/security/signal-forms-validators');
    hostFixture.detectChanges();
    const sfLink = hostFixture.nativeElement.querySelector(
      '[data-testid="topbar-live-demo-link"]',
    ) as HTMLAnchorElement | null;
    expect(sfLink?.getAttribute('href')).toBe(
      '/demo/security-signal-forms?service=signal-forms-validators#signal-forms-validators',
    );

    hostFixture.destroy();
  }, 15_000);

  it('scopes all cross-route navigation links to ?v= only and strips route-local query params', async () => {
    const { Component } = await import('@angular/core');
    const { provideLocationMocks } = await import('@angular/common/testing');
    const { provideRouter, RouterOutlet, withComponentInputBinding } =
      await import('@angular/router');
    const { DOCS_ROUTES } = await import('../docs.routes');

    @Component({
      imports: [RouterOutlet],
      template: '<router-outlet />',
    })
    class TestHostComponent {}

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [TestHostComponent],
      providers: [
        provideRouter([{ path: 'docs', children: DOCS_ROUTES }], withComponentInputBinding()),
        provideLocationMocks(),
        {
          provide: DocsHistoryService,
          useValue: {
            bookmarkedItems: signal([
              { route: '/docs/core/inject-platform', label: 'injectPlatform' },
            ]),
            historyItems: signal([]),
            isBookmarked: vi.fn().mockReturnValue(false),
            toggleBookmark: vi.fn(),
            recordVisit: vi.fn(),
          },
        },
        { provide: LiveAnnouncerService, useValue: { announce: announceMock } },
        {
          provide: WINDOW,
          useValue: {
            document: { querySelectorAll: vi.fn().mockReturnValue([]) },
            location: { href: 'http://localhost/docs/core/inject-platform' },
          },
        },
      ],
    });

    const router = TestBed.inject(Router);
    const hostFixture = TestBed.createComponent(TestHostComponent);
    router.initialNavigation();

    // 1. Service detail route with route-local params + explicit ?v=21
    await router.navigateByUrl(
      '/docs/core/inject-platform?tab=example&variant=fn&q=http&pkg=core&fn=1&exp=1&sort=name&v=21',
    );
    hostFixture.detectChanges();

    const el = hostFixture.nativeElement as HTMLElement;
    const overviewLink = el.querySelector<HTMLAnchorElement>(
      'aside nav[aria-label="Documentation sections"] > a',
    );
    const sidebarItemLink = el.querySelector<HTMLAnchorElement>(
      'aside nav[aria-label="Documentation sections"] ul a',
    );
    const bookmarkLink = el.querySelector<HTMLAnchorElement>('#sidebar-bookmarks a');
    const breadcrumbLinks = Array.from(
      el.querySelectorAll<HTMLAnchorElement>('nav[aria-label="Breadcrumb"] a'),
    );
    const prevNextLinks = Array.from(el.querySelectorAll<HTMLAnchorElement>('footer .grid a'));

    expect(overviewLink?.getAttribute('href')).toBe('/docs/core?v=21');
    expect(sidebarItemLink?.getAttribute('href')).toMatch(/^\/docs\/core\/[^?]+\?v=21$/);
    expect(bookmarkLink?.getAttribute('href')).toBe('/docs/core/inject-platform?v=21');
    expect(breadcrumbLinks.map((a) => a.getAttribute('href'))).toEqual([
      '/docs?v=21',
      '/docs/core?v=21',
    ]);
    expect(prevNextLinks.length).toBeGreaterThan(0);
    for (const link of prevNextLinks) {
      expect(link.getAttribute('href')).toMatch(/\?v=21$/);
      expect(link.getAttribute('href')).not.toContain('tab=');
      expect(link.getAttribute('href')).not.toContain('variant=');
      expect(link.getAttribute('href')).not.toContain('q=');
    }

    // 2. Root catalog / API Explorer route with filter params + explicit ?v=21
    await router.navigateByUrl('/docs/api?q=signal&pkg=core&fn=1&exp=1&sort=name&v=21');
    hostFixture.detectChanges();

    const apiExplorerSidebarLink = el.querySelector<HTMLAnchorElement>(
      '[data-testid="sidebar-api-explorer-link"]',
    );
    const rootPkgLinks = Array.from(
      el.querySelectorAll<HTMLAnchorElement>('aside nav[aria-label="Packages"] > a'),
    );
    const rootBookmarkLink = el.querySelector<HTMLAnchorElement>('#sidebar-bookmarks a');

    expect(apiExplorerSidebarLink?.getAttribute('href')).toBe('/docs/api?v=21');
    expect(rootPkgLinks.length).toBeGreaterThan(0);
    for (const link of rootPkgLinks) {
      expect(link.getAttribute('href')).toMatch(/^\/docs\/[^?]+\?v=21$/);
    }
    expect(rootBookmarkLink?.getAttribute('href')).toBe('/docs/core/inject-platform?v=21');

    // 3. Same routes without ?v= produce clean URLs with no query string
    await router.navigateByUrl(
      '/docs/core/signal-state?tab=example&variant=fn&q=http&pkg=core&fn=1&exp=1&sort=name',
    );
    hostFixture.detectChanges();

    const cleanOverview = el.querySelector<HTMLAnchorElement>(
      'aside nav[aria-label="Documentation sections"] > a',
    );
    const cleanBreadcrumbs = Array.from(
      el.querySelectorAll<HTMLAnchorElement>('nav[aria-label="Breadcrumb"] a'),
    );
    const cleanPrevNext = Array.from(el.querySelectorAll<HTMLAnchorElement>('footer .grid a'));

    expect(cleanOverview?.getAttribute('href')).toBe('/docs/core');
    expect(cleanBreadcrumbs.map((a) => a.getAttribute('href'))).toEqual(['/docs', '/docs/core']);
    for (const link of cleanPrevNext) {
      expect(link.getAttribute('href')).not.toContain('?');
    }

    hostFixture.destroy();
  });

  it('skips sidebar DOM scans, getBoundingClientRect reads, and DocsHistoryService updates on query-only NavigationEnd updates for bookmarked /docs/api', async () => {
    const { NavigationEnd } = await import('@angular/router');
    const { effect } = await import('@angular/core');
    localStorage.clear();

    const querySelectorAllSpy = vi.fn().mockReturnValue([]);
    const getBoundingClientRectSpy = vi.fn(() => ({ top: 0, bottom: 300, height: 300 }));
    const mockWindow = {
      document: {
        querySelectorAll: querySelectorAllSpy,
      },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      localStorage: window.localStorage,
    };

    mockRouter.url = '/docs/api';

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [DocsLayoutComponent],
      providers: [
        { provide: Router, useValue: mockRouter },
        { provide: ActivatedRoute, useValue: mockActivatedRoute },
        DocsHistoryService,
        { provide: DocsVersionService, useValue: mockVersionService },
        { provide: LiveAnnouncerService, useValue: { announce: announceMock } },
        { provide: WINDOW, useValue: mockWindow },
      ],
    });

    const historyService = TestBed.inject(DocsHistoryService);
    historyService.toggleBookmark('/docs/api');
    historyService.addToHistory('/docs/api');

    let historyUpdates = 0;
    const historyEffectRef = TestBed.runInInjectionContext(() =>
      effect(() => {
        historyService.history();
        historyUpdates++;
      }),
    );

    const apiFixture = TestBed.createComponent(DocsLayoutComponent);
    apiFixture.detectChanges();
    await Promise.resolve();

    const sidebarEl = apiFixture.nativeElement.querySelector('aside') as HTMLElement;
    expect(sidebarEl).toBeTruthy();
    const bookmarkedLink = sidebarEl.querySelector('#sidebar-bookmarks a') as HTMLElement;
    expect(bookmarkedLink).toBeTruthy();
    bookmarkedLink.classList.add('active');
    sidebarEl.getBoundingClientRect =
      getBoundingClientRectSpy as unknown as typeof sidebarEl.getBoundingClientRect;
    bookmarkedLink.getBoundingClientRect =
      getBoundingClientRectSpy as unknown as typeof bookmarkedLink.getBoundingClientRect;
    querySelectorAllSpy.mockReturnValue([sidebarEl]);

    // Reset counters after initial load settles
    querySelectorAllSpy.mockClear();
    getBoundingClientRectSpy.mockClear();
    const historyUpdatesAfterInit = historyUpdates;

    // Emit query-only NavigationEnd updates on /docs/api
    for (const q of ['v', 'vi', 'vis', 'visibility']) {
      routerEvents$.next(new NavigationEnd(1, `/docs/api?q=${q}`, `/docs/api?q=${q}`));
      apiFixture.detectChanges();
      await Promise.resolve();
    }

    expect(querySelectorAllSpy).not.toHaveBeenCalled();
    expect(getBoundingClientRectSpy).not.toHaveBeenCalled();
    expect(historyUpdates).toBe(historyUpdatesAfterInit);

    // Navigating to a different docs path still triggers sidebar scan and history update
    routerEvents$.next(new NavigationEnd(2, '/docs/core', '/docs/core'));
    apiFixture.detectChanges();
    const activeLinkAfterNav = apiFixture.nativeElement.querySelector(
      'aside #sidebar-bookmarks a',
    ) as HTMLElement;
    activeLinkAfterNav.classList.add('active');
    activeLinkAfterNav.getBoundingClientRect =
      getBoundingClientRectSpy as unknown as typeof activeLinkAfterNav.getBoundingClientRect;
    await Promise.resolve();

    expect(querySelectorAllSpy).toHaveBeenCalledWith('aside');
    expect(getBoundingClientRectSpy).toHaveBeenCalled();
    expect(historyUpdates).toBe(historyUpdatesAfterInit + 1);
    expect(historyService.history()[0]).toBe('/docs/core');

    historyEffectRef.destroy();
    apiFixture.destroy();
  });

  it('binds --ah-docs-sidebar-sticky-height with fallback values and scroll-padding classes on aside', async () => {
    const { NavigationEnd } = await import('@angular/router');
    fixture.detectChanges();

    const aside = fixture.nativeElement.querySelector('aside') as HTMLElement;
    expect(aside).toBeTruthy();
    expect(aside.className).toContain(
      'scroll-pt-[calc(var(--ah-docs-sidebar-sticky-height,109px)+0.75rem)]',
    );
    expect(aside.className).toContain('scroll-pb-4');
    expect(fixture.componentInstance.sidebarStickyHeight()).toBe(195);
    expect(aside.style.getPropertyValue('--ah-docs-sidebar-sticky-height')).toBe('195px');

    routerEvents$.next(new NavigationEnd(1, '/docs', '/docs'));
    fixture.detectChanges();

    expect(fixture.componentInstance.sidebarStickyHeight()).toBe(109);
    expect(aside.style.getPropertyValue('--ah-docs-sidebar-sticky-height')).toBe('109px');
  });

  it('measures stacked sticky headers with ResizeObserver, reacts to resize and route changes, and disconnects on destroy', async () => {
    const { NavigationEnd } = await import('@angular/router');
    interface MockObserverRecord {
      callback: ResizeObserverCallback;
      observed: Element[];
      disconnect: ReturnType<typeof vi.fn>;
    }
    const observers: MockObserverRecord[] = [];

    class MockResizeObserver {
      private readonly record: MockObserverRecord;
      constructor(cb: ResizeObserverCallback) {
        this.record = { callback: cb, observed: [], disconnect: vi.fn() };
        observers.push(this.record);
      }
      observe = (el: Element) => {
        this.record.observed.push(el);
      };
      unobserve = vi.fn();
      disconnect = () => {
        this.record.disconnect();
      };
    }

    vi.stubGlobal('ResizeObserver', MockResizeObserver);
    try {
      const localFixture = TestBed.createComponent(DocsLayoutComponent);
      localFixture.detectChanges();

      const aside = localFixture.nativeElement.querySelector('aside') as HTMLElement;
      const stickyHeaders = Array.from(aside.children).filter(
        (el): el is HTMLElement => el.tagName === 'DIV' && el.className.includes('sticky'),
      );
      expect(stickyHeaders.length).toBe(3);

      const initialObserver = observers
        .filter((obs) => obs.observed.includes(stickyHeaders[0]))
        .at(-1);
      expect(initialObserver).toBeTruthy();
      expect(initialObserver!.disconnect).not.toHaveBeenCalled();
      expect(initialObserver!.observed).toEqual(stickyHeaders);

      let filterHeight = 86.4;
      vi.spyOn(stickyHeaders[0], 'getBoundingClientRect').mockImplementation(
        () => ({ height: 57 }) as DOMRect,
      );
      vi.spyOn(stickyHeaders[1], 'getBoundingClientRect').mockImplementation(
        () => ({ height: 52 }) as DOMRect,
      );
      vi.spyOn(stickyHeaders[2], 'getBoundingClientRect').mockImplementation(
        () => ({ height: filterHeight }) as DOMRect,
      );

      initialObserver!.callback([], {} as ResizeObserver);
      localFixture.detectChanges();

      // Math.ceil(57 + 52 + 86.4) = 196
      expect(localFixture.componentInstance.sidebarStickyHeight()).toBe(196);
      expect(aside.style.getPropertyValue('--ah-docs-sidebar-sticky-height')).toBe('196px');

      // Simulate text zoom increasing the quick-filter bar height
      filterHeight = 114;
      initialObserver!.callback([], {} as ResizeObserver);
      localFixture.detectChanges();

      expect(localFixture.componentInstance.sidebarStickyHeight()).toBe(223);
      expect(aside.style.getPropertyValue('--ah-docs-sidebar-sticky-height')).toBe('223px');

      // Navigating to /docs unmounts the quick-filter header and re-observes only the 2 remaining headers
      routerEvents$.next(new NavigationEnd(1, '/docs', '/docs'));
      localFixture.detectChanges();

      expect(initialObserver!.disconnect).toHaveBeenCalledTimes(1);
      const updatedObserver = observers
        .filter((obs) => obs !== initialObserver)
        .find((obs) => obs.observed.includes(stickyHeaders[0]));
      expect(updatedObserver).toBeTruthy();
      expect(updatedObserver!.observed).toEqual(stickyHeaders.slice(0, 2));
      expect(localFixture.componentInstance.sidebarStickyHeight()).toBe(109);
      expect(aside.style.getPropertyValue('--ah-docs-sidebar-sticky-height')).toBe('109px');

      localFixture.destroy();
      expect(updatedObserver!.disconnect).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('skips ResizeObserver setup on server platforms and uses fallback sticky height', () => {
    const observerCtor = vi.fn();
    vi.stubGlobal('ResizeObserver', observerCtor);
    try {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [DocsLayoutComponent],
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          { provide: Router, useValue: mockRouter },
          { provide: ActivatedRoute, useValue: mockActivatedRoute },
          { provide: DocsHistoryService, useValue: mockHistoryService },
          { provide: DocsVersionService, useValue: mockVersionService },
          { provide: LiveAnnouncerService, useValue: { announce: announceMock } },
          {
            provide: WINDOW,
            useValue: { document: { querySelectorAll: vi.fn().mockReturnValue([]) } },
          },
        ],
      });

      const serverFixture = TestBed.createComponent(DocsLayoutComponent);
      serverFixture.detectChanges();

      expect(observerCtor).not.toHaveBeenCalled();
      expect(serverFixture.componentInstance.sidebarStickyHeight()).toBe(195);
      serverFixture.destroy();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('scrolls sidebar when active item is clipped behind sticky headers', () => {
    fixture.detectChanges();
    const cmp = fixture.componentInstance as any;
    const scrollBySpy = vi.fn();

    // Item top (120) is below sidebarRect.top (0) but behind the 195px sticky headers
    const mockActiveItemBehindSticky = {
      getBoundingClientRect: () => ({ top: 120, bottom: 156, height: 36 }),
    };
    const mockSidebar = {
      querySelector: vi.fn().mockReturnValue(mockActiveItemBehindSticky),
      getBoundingClientRect: () => ({ top: 0, bottom: 600, height: 600 }),
      scrollBy: scrollBySpy,
    };

    cmp.window.document.querySelectorAll = vi.fn().mockReturnValue([mockSidebar]);
    cmp.scrollToActiveItem();

    expect(scrollBySpy).toHaveBeenCalledWith({
      top: -162,
      behavior: 'smooth',
    });
  });

  it('resolves librarySourceUrl to exact blob/main file and line range on API pages and package folder on overview/unmapped routes', async () => {
    const { NavigationEnd } = await import('@angular/router');
    fixture.detectChanges();
    const cmp = fixture.componentInstance;

    // Overview route (/docs/core) falls back to package folder
    expect(cmp.librarySourceUrl()).toBe(
      'https://github.com/Gaspar1992/angular-helpers/tree/main/libs/core',
    );

    // Mapped API detail route resolves to exact blob/main file + line range
    const apiRoute = '/docs/browser-web-apis/battery';
    routerEvents$.next(new NavigationEnd(1, apiRoute, apiRoute));
    fixture.detectChanges();

    const expectedApiUrl = resolveDocsSourceUrl(apiRoute);
    expect(expectedApiUrl).toMatch(
      /^https:\/\/github\.com\/Gaspar1992\/angular-helpers\/blob\/main\/libs\/.+\.ts#L\d+-L\d+$/,
    );
    expect(cmp.librarySourceUrl()).toBe(expectedApiUrl);

    const footerSourceLink = Array.from(
      fixture.nativeElement.querySelectorAll('footer a') as NodeListOf<HTMLAnchorElement>,
    ).find((a) => a.textContent?.includes('Library Source'));
    expect(footerSourceLink?.getAttribute('href')).toBe(expectedApiUrl);

    // Unmapped route under a package falls back to package folder
    routerEvents$.next(
      new NavigationEnd(
        2,
        '/docs/browser-web-apis/unknown-v21-only',
        '/docs/browser-web-apis/unknown-v21-only',
      ),
    );
    fixture.detectChanges();
    expect(cmp.librarySourceUrl()).toBe(
      'https://github.com/Gaspar1992/angular-helpers/tree/main/libs/browser-web-apis',
    );
  });

  it('keeps full library sidebar, breadcrumb without v22 badge, and Previous/Next footer on yjs, testing, and ai routes in v21', async () => {
    const { NavigationEnd } = await import('@angular/router');
    mockVersionService.version.set('v21');
    mockVersionService.versionQueryParams.set({ v: '21' });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const cmp = fixture.componentInstance;

    for (const { route, id, label } of [
      { route: '/docs/yjs?v=21', id: 'yjs', label: 'Yjs CRDT' },
      { route: '/docs/testing?v=21', id: 'testing', label: 'Testing' },
      { route: '/docs/ai?v=21', id: 'ai', label: 'AI' },
    ]) {
      routerEvents$.next(new NavigationEnd(1, route, route));
      fixture.detectChanges();

      expect(cmp.routeLibrary()?.id).toBe(id);
      expect(cmp.activeLibrary()?.id).toBe(id);
      expect(cmp.isRouteLibraryUnavailableInVersion()).toBe(false);

      const breadcrumb = el.querySelector('nav[aria-label="Breadcrumb"]') as HTMLElement;
      expect(breadcrumb.textContent).toContain('docs');
      expect(breadcrumb.textContent).toContain(label);
      expect(el.querySelector('[data-testid="breadcrumb-version-badge"]')).toBeNull();
      expect(el.querySelector('[data-testid="package-switcher-version-badge"]')).toBeNull();
      expect(el.querySelector('aside nav[aria-label="Documentation sections"]')).toBeTruthy();
      expect(el.querySelector('[data-testid="docs-utility-footer"] .grid')).toBeTruthy();
    }
  });

  it('renders shared docs utility footer on non-library routes and styles topbar llms.txt with border and surface tokens', async () => {
    const { NavigationEnd } = await import('@angular/router');
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    // Topbar llms.txt control has matching border and surface styling
    const topbarLlms = el.querySelector('[data-testid="topbar-llms-link"]') as HTMLAnchorElement;
    expect(topbarLlms).toBeTruthy();
    expect(topbarLlms.className).toContain('border');
    expect(topbarLlms.className).toContain('border-border-subtle');
    expect(topbarLlms.className).toContain('bg-base-200/70');

    for (const route of ['/docs/getting-started', '/docs/api']) {
      routerEvents$.next(new NavigationEnd(1, route, route));
      fixture.detectChanges();

      const footer = el.querySelector('[data-testid="docs-utility-footer"]') as HTMLElement;
      expect(footer).toBeTruthy();
      expect(footer.querySelector('.grid')).toBeNull();

      const footerLinks = Array.from(footer.querySelectorAll('a'));
      expect(footerLinks.find((a) => a.textContent?.includes('Report Issue'))).toBeTruthy();
      expect(footer.querySelector('[data-testid="footer-llms-link"]')).toBeTruthy();
      expect(footerLinks.find((a) => a.textContent?.includes('Library Source'))).toBeUndefined();
      expect(
        footerLinks.find((a) => a.textContent?.includes('Edit this page on GitHub')),
      ).toBeUndefined();
    }
  });

  it('hands focus back to sidebar quick filter input when sidebar clear buttons unmount', () => {
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    try {
      fixture.detectChanges();

      const filterInput = el.querySelector<HTMLInputElement>(
        '[data-testid="sidebar-quick-filter"]',
      )!;
      expect(filterInput).toBeTruthy();

      // 1. Clear sidebar filter button -> sidebar quick filter input
      filterInput.value = 'signal';
      filterInput.dispatchEvent(new Event('input'));
      fixture.detectChanges();

      const clearQueryBtn = el.querySelector<HTMLButtonElement>(
        'button[aria-label="Clear sidebar filter"]',
      )!;
      expect(clearQueryBtn).toBeTruthy();
      clearQueryBtn.focus();
      expect(document.activeElement).toBe(clearQueryBtn);

      clearQueryBtn.click();
      fixture.detectChanges();

      expect(el.querySelector('button[aria-label="Clear sidebar filter"]')).toBeNull();
      expect(document.activeElement).toBe(filterInput);

      // 2. Empty-state Clear filters button -> sidebar quick filter input
      filterInput.value = 'zzz-no-sidebar-match';
      filterInput.dispatchEvent(new Event('input'));
      fixture.detectChanges();

      const clearFiltersBtn = el.querySelector<HTMLButtonElement>(
        '[data-testid="sidebar-clear-filters"]',
      )!;
      expect(clearFiltersBtn).toBeTruthy();
      clearFiltersBtn.focus();
      expect(document.activeElement).toBe(clearFiltersBtn);

      clearFiltersBtn.click();
      fixture.detectChanges();

      expect(el.querySelector('[data-testid="sidebar-clear-filters"]')).toBeNull();
      expect(document.activeElement).toBe(filterInput);
    } finally {
      el.remove();
    }
  });

  it('uses fluid breadcrumbs with tooltips and compact below-xl labels for Copy MD and Vitals in the topbar', async () => {
    const { NavigationEnd } = await import('@angular/router');
    fixture.detectChanges();

    routerEvents$.next(
      new NavigationEnd(
        1,
        '/docs/browser-web-apis/geolocation',
        '/docs/browser-web-apis/geolocation',
      ),
    );
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const breadcrumb = el.querySelector('nav[aria-label="Breadcrumb"]') as HTMLElement;
    expect(breadcrumb).toBeTruthy();

    const packageCrumb = breadcrumb.querySelectorAll('a')[1] as HTMLAnchorElement;
    expect(packageCrumb).toBeTruthy();
    expect(packageCrumb.textContent?.trim()).toBe('Browser Web APIs');
    expect(packageCrumb.getAttribute('title')).toBe('Browser Web APIs');
    expect(packageCrumb.classList.contains('min-w-0')).toBe(true);
    expect(packageCrumb.classList.contains('shrink')).toBe(true);
    expect(packageCrumb.classList.contains('shrink-0')).toBe(false);

    const currentCrumb = breadcrumb.querySelector('[aria-current="page"]') as HTMLSpanElement;
    expect(currentCrumb).toBeTruthy();
    expect(currentCrumb.textContent?.trim()).toBe('Geolocation');
    expect(currentCrumb.getAttribute('title')).toBe('Geolocation');
    expect(currentCrumb.classList.contains('min-w-0')).toBe(true);
    expect(currentCrumb.classList.contains('flex-1')).toBe(true);
    expect(currentCrumb.className).not.toContain('min-w-[60px]');
    expect(currentCrumb.className).not.toContain('lg:max-w-[160px]');

    const topbar = el.querySelector('[aria-label="Documentation controls"]') as HTMLElement;
    const copyMdBtn = topbar.querySelector(
      'button[title="Copy page as Markdown"]',
    ) as HTMLButtonElement;
    expect(copyMdBtn).toBeTruthy();
    expect(copyMdBtn.classList.contains('md:px-2.5')).toBe(true);
    expect(copyMdBtn.classList.contains('xl:px-3.5')).toBe(true);
    expect(copyMdBtn.classList.contains('lg:px-3.5')).toBe(false);

    const copyMdLabel = copyMdBtn.querySelector('span') as HTMLSpanElement;
    expect(copyMdLabel.classList.contains('md:sr-only')).toBe(true);
    expect(copyMdLabel.classList.contains('xl:not-sr-only')).toBe(true);
    expect(copyMdLabel.classList.contains('lg:not-sr-only')).toBe(false);

    const vitalsToggle = topbar.querySelector(
      'app-vitals-panel button.vitals-toggle',
    ) as HTMLButtonElement;
    expect(vitalsToggle).toBeTruthy();
    expect(vitalsToggle.getAttribute('title')).toBe('Core Web Vitals');
    const vitalsLabel = vitalsToggle.querySelector('.vitals-toggle-label') as HTMLSpanElement;
    expect(vitalsLabel.classList.contains('vitals-toggle-label-xl')).toBe(true);
    expect(vitalsLabel.textContent?.trim()).toBe('Vitals');
  });
});
