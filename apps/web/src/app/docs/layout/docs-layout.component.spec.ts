import { TestBed, ComponentFixture } from '@angular/core/testing';
import { Router, ActivatedRoute } from '@angular/router';
import { of, Subject } from 'rxjs';
import { signal } from '@angular/core';
import { DocsLayoutComponent } from './docs-layout.component';
import { DocsHistoryService } from '../services/docs-history.service';
import { DocsVersionService } from '../services/docs-version.service';
import { DocsMarkdownService } from '../services/docs-markdown.service';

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

  it('should not render app-vitals-panel on docs routes', () => {
    fixture.detectChanges();
    const vitalsPanel = fixture.nativeElement.querySelector('app-vitals-panel');
    expect(vitalsPanel).toBeNull();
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

  it('should update version when queryParams emit v=21 or v=22', () => {
    const queryParams$ = new Subject<Record<string, string>>();
    mockActivatedRoute.queryParams = queryParams$;

    const localFixture = TestBed.createComponent(DocsLayoutComponent);
    localFixture.detectChanges();

    queryParams$.next({ v: '21' });
    expect(mockVersionService.setVersion).toHaveBeenCalledWith('v21');

    queryParams$.next({ v: '22' });
    expect(mockVersionService.setVersion).toHaveBeenCalledWith('v22');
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

  it('should toggle and close sidebar, reload window, and return library icons', () => {
    const cmp = fixture.componentInstance as any;
    expect(cmp.sidebarOpen()).toBe(false);

    cmp.toggleSidebar();
    expect(cmp.sidebarOpen()).toBe(true);

    cmp.closeSidebar();
    expect(cmp.sidebarOpen()).toBe(false);

    expect(cmp.getLibraryIcon('core')).toBe('⚡');
    expect(cmp.getLibraryIcon('openlayers')).toBe('🗺️');
    expect(cmp.getLibraryIcon('unknown-lib')).toBe('📦');

    // Test reload when location is undefined vs defined
    cmp.reload();
    const reloadSpy = vi.fn();
    cmp.window.location = { reload: reloadSpy };
    cmp.reload();
    expect(reloadSpy).toHaveBeenCalledOnce();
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
    expect(asides.length).toBeGreaterThanOrEqual(2);
    expect(asides.every((el) => el.hasAttribute('inert'))).toBe(true);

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

  it('should expose uniquely labeled aside landmarks and no duplicate header landmark', () => {
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    const asides = Array.from(el.querySelectorAll('aside'));
    expect(asides.length).toBe(2);
    expect(asides[0].getAttribute('aria-label')).toBe('Libraries');
    expect(asides[1].getAttribute('aria-label')).toBe('Core sections');

    expect(el.querySelectorAll('header').length).toBe(0);
    expect(el.querySelector('nav[aria-label="Breadcrumb"]')).toBeTruthy();
  });
});
