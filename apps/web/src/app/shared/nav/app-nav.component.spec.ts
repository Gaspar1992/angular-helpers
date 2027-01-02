import { Component, PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AppNavComponent } from './app-nav.component';
import { LocaleService, SPANISH_ORIGIN_STORAGE_KEY } from '../../core/services/locale.service';
import { SearchService } from '../../core/services/search.service';

describe('AppNavComponent', () => {
  const isOpen = signal(false);
  let openSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    isOpen.set(false);
    openSpy = vi.fn(() => isOpen.set(true));

    TestBed.configureTestingModule({
      imports: [AppNavComponent],
      providers: [
        provideRouter([
          { path: '', component: AppNavComponent },
          { path: 'es', component: AppNavComponent },
          { path: 'es/blog', component: AppNavComponent },
          { path: 'docs', component: AppNavComponent },
          { path: 'demo', component: AppNavComponent },
          { path: 'blog', component: AppNavComponent },
          { path: 'blog/:slug', component: AppNavComponent },
        ]),
        {
          provide: SearchService,
          useValue: {
            isOpen,
            open: openSpy,
          },
        },
      ],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.sessionStorage.clear();
  });

  it('mounts OfflineBadgeComponent and its persistent status live region immediately', () => {
    const fixture = TestBed.createComponent(AppNavComponent);
    fixture.detectChanges();

    const offlineBadge = fixture.nativeElement.querySelector('app-offline-badge');
    const statusRegion = offlineBadge?.querySelector('[role="status"]');

    expect(offlineBadge).not.toBeNull();
    expect(statusRegion).not.toBeNull();
    expect(statusRegion?.getAttribute('aria-live')).toBe('polite');
    expect(statusRegion?.getAttribute('aria-atomic')).toBe('true');
  });

  it('renders BrandLinkComponent with Angular Helpers home accessible name, desktop version link, nav links, and GitHub icon button', () => {
    const fixture = TestBed.createComponent(AppNavComponent);
    fixture.detectChanges();

    const header = fixture.nativeElement.querySelector('header[role="banner"]') as HTMLElement;
    expect(header).toBeTruthy();
    expect(header.getAttribute('lang')).toBe('en');

    const brandLink = fixture.nativeElement.querySelector('app-brand-link a') as HTMLAnchorElement;
    expect(brandLink).toBeTruthy();
    expect(brandLink.getAttribute('aria-label')).toBe('Angular Helpers home');

    const versionLink = fixture.nativeElement.querySelector(
      'header a[href="https://github.com/Gaspar1992/angular-helpers/releases"]',
    ) as HTMLAnchorElement;
    expect(versionLink).toBeTruthy();
    expect(versionLink.textContent?.trim()).toMatch(/^v\d+\.\d+/);
    expect(versionLink.getAttribute('target')).toBe('_blank');
    expect(versionLink.getAttribute('rel')).toBe('noopener noreferrer');
    expect(versionLink.classList.contains('hidden')).toBe(true);
    expect(versionLink.classList.contains('lg:inline-flex')).toBe(true);
    expect(versionLink.classList.contains('sm:inline-flex')).toBe(false);

    const desktopLinks = Array.from(
      fixture.nativeElement.querySelectorAll('nav[aria-label="Main navigation"] a'),
    ) as HTMLAnchorElement[];
    expect(desktopLinks.map((a) => a.textContent?.trim())).toEqual(['Docs', 'Demo', 'Blog']);

    const desktopThemeTrigger = fixture.nativeElement.querySelector(
      'header app-theme-switcher button[aria-haspopup="menu"]',
    ) as HTMLButtonElement;
    expect(desktopThemeTrigger).toBeTruthy();

    const githubBtn = fixture.nativeElement.querySelector(
      'header a[aria-label="GitHub repository"]',
    ) as HTMLAnchorElement;
    expect(githubBtn).toBeTruthy();
    expect(githubBtn.getAttribute('href')).toBe('https://github.com/Gaspar1992/angular-helpers');
    expect(githubBtn.getAttribute('target')).toBe('_blank');
    expect(githubBtn.getAttribute('rel')).toBe('noopener noreferrer');
    expect(githubBtn.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');

    const searchBtn = fixture.nativeElement.querySelector(
      'button[aria-keyshortcuts="Control+K"]',
    ) as HTMLButtonElement;
    expect(searchBtn.className).toContain('min-h-11');
    expect(searchBtn.className).toContain('min-w-11');
    const searchLabel = searchBtn.querySelector('span') as HTMLSpanElement;
    expect(searchLabel.classList.contains('sr-only')).toBe(true);
    expect(searchLabel.classList.contains('lg:not-sr-only')).toBe(true);
    const searchKbd = searchBtn.querySelector('kbd') as HTMLElement;
    expect(searchKbd.classList.contains('hidden')).toBe(true);
    expect(searchKbd.classList.contains('lg:inline-flex')).toBe(true);

    const menuBtn = fixture.nativeElement.querySelector(
      'button[aria-label$="navigation menu"]',
    ) as HTMLButtonElement;
    expect(menuBtn.className).toContain('min-h-11');
    expect(menuBtn.className).toContain('min-w-11');
  });

  it('toggles mobile navigation drawer with proper ARIA attributes and restores focus on Escape', () => {
    const fixture = TestBed.createComponent(AppNavComponent);
    fixture.detectChanges();

    const menuBtn = fixture.nativeElement.querySelector(
      'button[aria-label$="navigation menu"]',
    ) as HTMLButtonElement;
    expect(menuBtn).toBeTruthy();
    expect(menuBtn.getAttribute('type')).toBe('button');
    expect(menuBtn.getAttribute('aria-expanded')).toBe('false');
    expect(menuBtn.getAttribute('aria-controls')).toBeNull();
    expect(menuBtn.getAttribute('aria-label')).toBe('Open navigation menu');
    expect(fixture.nativeElement.querySelector('#mobile-nav-panel')).toBeNull();

    // Pressing Escape when already closed is a no-op
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(menuBtn.getAttribute('aria-expanded')).toBe('false');

    // Open mobile drawer
    menuBtn.click();
    fixture.detectChanges();

    expect(menuBtn.getAttribute('aria-expanded')).toBe('true');
    expect(menuBtn.getAttribute('aria-controls')).toBe('mobile-nav-panel');
    expect(menuBtn.getAttribute('aria-label')).toBe('Close navigation menu');
    expect(menuBtn.querySelector('svg path')?.getAttribute('d')).toBe('M4 7h16M4 12h16M4 17h16');

    const backdrop = fixture.nativeElement.querySelector('[data-dialog-backdrop]') as HTMLElement;
    expect(backdrop).toBeTruthy();
    expect(backdrop.classList.contains('inset-0')).toBe(true);
    expect(backdrop.classList.contains('top-[56px]')).toBe(false);

    const panel = fixture.nativeElement.querySelector('#mobile-nav-panel') as HTMLElement;
    expect(panel).toBeTruthy();
    expect(panel.getAttribute('lang')).toBe('en');
    expect(panel.getAttribute('aria-label')).toBe('Mobile navigation');
    expect(panel.classList.contains('top-0')).toBe(true);
    expect(panel.classList.contains('top-[56px]')).toBe(false);
    expect(panel.classList.contains('max-h-dvh')).toBe(true);
    expect(panel.classList.contains('overflow-y-auto')).toBe(true);

    const drawerHeader = panel.firstElementChild as HTMLElement;
    expect(drawerHeader.classList.contains('h-[56px]')).toBe(true);
    expect(drawerHeader.classList.contains('px-4')).toBe(true);

    const drawerCloseBtn = panel.querySelector(
      'button[aria-label="Close mobile navigation"]',
    ) as HTMLButtonElement;
    expect(drawerCloseBtn).toBeTruthy();
    expect(drawerCloseBtn.classList.contains('w-11')).toBe(true);
    expect(drawerCloseBtn.classList.contains('h-11')).toBe(true);
    expect(drawerCloseBtn.classList.contains('border')).toBe(true);
    expect(drawerCloseBtn.classList.contains('border-border-control')).toBe(true);

    const mobileLinks = Array.from(panel.querySelectorAll('a')) as HTMLAnchorElement[];
    expect(mobileLinks.map((a) => a.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'Docs',
      'Demo',
      'Blog',
      'GitHub',
      expect.stringMatching(/^Releases v\d+\.\d+/),
    ]);

    const mobileGithubLink = mobileLinks[3];
    expect(mobileGithubLink.getAttribute('href')).toBe(
      'https://github.com/Gaspar1992/angular-helpers',
    );
    expect(mobileGithubLink.getAttribute('target')).toBe('_blank');
    expect(mobileGithubLink.getAttribute('rel')).toBe('noopener noreferrer');

    const mobileReleasesLink = mobileLinks[4];
    expect(mobileReleasesLink.getAttribute('href')).toBe(
      'https://github.com/Gaspar1992/angular-helpers/releases',
    );
    expect(mobileReleasesLink.getAttribute('target')).toBe('_blank');
    expect(mobileReleasesLink.getAttribute('rel')).toBe('noopener noreferrer');

    const mobileThemeRadios = Array.from(
      panel.querySelectorAll('[role="radiogroup"] [role="radio"]'),
    ) as HTMLButtonElement[];
    expect(mobileThemeRadios.map((radio) => radio.textContent?.trim())).toEqual([
      'System',
      'Light',
      'Dark',
    ]);

    // Focus a link inside drawer and press Escape -> closes and restores focus to menu button
    mobileLinks[0].focus();
    expect(document.activeElement).toBe(mobileLinks[0]);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();

    expect(menuBtn.getAttribute('aria-expanded')).toBe('false');
    expect(fixture.nativeElement.querySelector('#mobile-nav-panel')).toBeNull();
    expect(document.activeElement).toBe(menuBtn);

    // Toggle open then click Menu button again to close
    menuBtn.click();
    fixture.detectChanges();
    expect(menuBtn.getAttribute('aria-expanded')).toBe('true');

    menuBtn.click();
    fixture.detectChanges();
    expect(menuBtn.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(menuBtn);
  });

  it('closes mobile drawer on backdrop click, search open, route navigation, and viewport resize >= 640px', async () => {
    let mediaChangeListener: ((e: MediaQueryListEvent) => void) | null = null;
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: (query: string) =>
        ({
          matches: false,
          media: query,
          onchange: null,
          addEventListener: (_type: string, cb: EventListenerOrEventListenerObject) => {
            if (query.includes('min-width')) {
              mediaChangeListener = cb as (e: MediaQueryListEvent) => void;
            }
          },
          removeEventListener: vi.fn(),
          addListener: vi.fn(),
          removeListener: vi.fn(),
          dispatchEvent: vi.fn(),
        }) as unknown as MediaQueryList,
    });

    try {
      const fixture = TestBed.createComponent(AppNavComponent);
      fixture.detectChanges();

      const menuBtn = fixture.nativeElement.querySelector(
        'button[aria-label$="navigation menu"]',
      ) as HTMLButtonElement;

      // 1. Backdrop click closes drawer
      menuBtn.click();
      fixture.detectChanges();
      const backdrop = fixture.nativeElement.querySelector(
        'div[aria-hidden="true"]',
      ) as HTMLDivElement;
      expect(backdrop).toBeTruthy();
      backdrop.click();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('#mobile-nav-panel')).toBeNull();

      // 2. Clicking Search closes drawer and opens search
      menuBtn.click();
      fixture.detectChanges();
      const searchBtn = fixture.nativeElement.querySelector(
        'button[aria-keyshortcuts="Control+K"]',
      ) as HTMLButtonElement;
      searchBtn.click();
      fixture.detectChanges();
      expect(openSpy).toHaveBeenCalledTimes(1);
      expect(fixture.nativeElement.querySelector('#mobile-nav-panel')).toBeNull();

      // 3. Route navigation closes drawer
      isOpen.set(false);
      fixture.detectChanges();
      menuBtn.click();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('#mobile-nav-panel')).toBeTruthy();

      const router = TestBed.inject(Router);
      await router.navigateByUrl('/docs');
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('#mobile-nav-panel')).toBeNull();

      // 4. matchMedia change to >= 640px closes drawer
      menuBtn.click();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('#mobile-nav-panel')).toBeTruthy();

      mediaChangeListener?.({ matches: true } as MediaQueryListEvent);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('#mobile-nav-panel')).toBeNull();

      // 5. When matchMedia is supported, raw window resize events do not trigger a host listener
      menuBtn.click();
      fixture.detectChanges();
      Object.defineProperty(window, 'innerWidth', { value: 768, configurable: true });
      window.dispatchEvent(new Event('resize'));
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('#mobile-nav-panel')).toBeTruthy();

      mediaChangeListener?.({ matches: true } as MediaQueryListEvent);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('#mobile-nav-panel')).toBeNull();

      fixture.destroy();
    } finally {
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        writable: true,
        value: originalMatchMedia,
      });
    }
  });

  it('uses a passive window resize fallback when matchMedia is unavailable and cleans it up on destroy', () => {
    const originalMatchMedia = window.matchMedia;
    const addListenerSpy = vi.spyOn(window, 'addEventListener');
    const removeListenerSpy = vi.spyOn(window, 'removeEventListener');

    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: undefined,
    });

    try {
      const fixture = TestBed.createComponent(AppNavComponent);
      fixture.detectChanges();

      const resizeRegistration = addListenerSpy.mock.calls.find(([event]) => event === 'resize');
      expect(resizeRegistration).toBeTruthy();
      expect(resizeRegistration?.[2]).toEqual({ passive: true });

      const menuBtn = fixture.nativeElement.querySelector(
        'header button[aria-label$="navigation menu"]',
      ) as HTMLButtonElement;
      menuBtn.click();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('#mobile-nav-panel')).toBeTruthy();

      Object.defineProperty(window, 'innerWidth', { value: 768, configurable: true });
      window.dispatchEvent(new Event('resize'));
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('#mobile-nav-panel')).toBeNull();

      fixture.destroy();
      const resizeRemoval = removeListenerSpy.mock.calls.find(([event]) => event === 'resize');
      expect(resizeRemoval).toBeTruthy();
    } finally {
      addListenerSpy.mockRestore();
      removeListenerSpy.mockRestore();
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        writable: true,
        value: originalMatchMedia,
      });
    }
  });

  it('traps focus in mobile dialog, marks [data-app-shell] siblings inert, and restores focus on close button', async () => {
    @Component({
      imports: [AppNavComponent],
      template: `
        <div data-app-shell>
          <app-nav />
          <main id="main-content"><button type="button">Main action</button></main>
        </div>
      `,
    })
    class ShellHostComponent {}

    const fixture = TestBed.createComponent(ShellHostComponent);
    fixture.detectChanges();

    const header = fixture.nativeElement.querySelector('header') as HTMLElement;
    const main = fixture.nativeElement.querySelector('main') as HTMLElement;
    const menuBtn = fixture.nativeElement.querySelector(
      'header button[aria-label$="navigation menu"]',
    ) as HTMLButtonElement;

    menuBtn.focus();
    menuBtn.click();
    fixture.detectChanges();
    await Promise.resolve();

    const backdrop = fixture.nativeElement.querySelector('[data-dialog-backdrop]') as HTMLElement;
    const dialog = fixture.nativeElement.querySelector('#mobile-nav-panel') as HTMLElement;
    const closeBtn = dialog.querySelector(
      'button[aria-label="Close mobile navigation"]',
    ) as HTMLButtonElement;

    expect(backdrop).toBeTruthy();
    expect(backdrop.hasAttribute('inert')).toBe(false);
    expect(backdrop.classList.contains('inset-0')).toBe(true);
    expect(backdrop.classList.contains('top-[56px]')).toBe(false);
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.classList.contains('top-0')).toBe(true);
    expect(dialog.classList.contains('top-[56px]')).toBe(false);
    expect(dialog.classList.contains('max-h-dvh')).toBe(true);
    expect(dialog.classList.contains('overflow-y-auto')).toBe(true);
    expect(header.hasAttribute('inert')).toBe(true);
    expect(main.hasAttribute('inert')).toBe(true);
    expect(closeBtn).toBeTruthy();
    const activeCloseButtons = Array.from(
      fixture.nativeElement.querySelectorAll('button[aria-label^="Close"]'),
    ).filter((btn) => !(btn as HTMLElement).closest('[inert]'));
    expect(activeCloseButtons).toEqual([closeBtn]);
    expect(document.activeElement).toBe(closeBtn);

    // Shift+Tab from first focusable wraps to the last focusable inside the dialog
    const shiftTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(shiftTab);
    expect(shiftTab.defaultPrevented).toBe(true);
    expect(dialog.contains(document.activeElement)).toBe(true);

    // Close via dedicated close button inside dialog -> removes inert and restores focus to trigger
    closeBtn.click();
    fixture.detectChanges();
    await Promise.resolve();

    expect(fixture.nativeElement.querySelector('#mobile-nav-panel')).toBeNull();
    expect(header.hasAttribute('inert')).toBe(false);
    expect(main.hasAttribute('inert')).toBe(false);
    expect(document.activeElement).toBe(menuBtn);
  });

  it('sets aria-current="page" on active desktop and mobile navigation links', async () => {
    const fixture = TestBed.createComponent(AppNavComponent);
    fixture.detectChanges();
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/docs');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const desktopDocsLink = fixture.nativeElement.querySelector(
      'nav[aria-label="Main navigation"] a[href="/docs"]',
    ) as HTMLAnchorElement;
    const desktopDemoLink = fixture.nativeElement.querySelector(
      'nav[aria-label="Main navigation"] a[href="/demo"]',
    ) as HTMLAnchorElement;
    expect(desktopDocsLink.getAttribute('aria-current')).toBe('page');
    expect(desktopDemoLink.getAttribute('aria-current')).toBeNull();

    const menuBtn = fixture.nativeElement.querySelector(
      'header button[aria-label$="navigation menu"]',
    ) as HTMLButtonElement;
    menuBtn.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const mobileDocsLink = fixture.nativeElement.querySelector(
      '#mobile-nav-panel nav a[href="/docs"]',
    ) as HTMLAnchorElement;
    const mobileBlogLink = fixture.nativeElement.querySelector(
      '#mobile-nav-panel nav a[href="/blog"]',
    ) as HTMLAnchorElement;
    expect(mobileDocsLink.getAttribute('aria-current')).toBe('page');
    expect(mobileBlogLink.getAttribute('aria-current')).toBeNull();
  });

  it('renders an accessible ES language link on English routes and switches to EN on /es', async () => {
    const fixture = TestBed.createComponent(AppNavComponent);
    fixture.detectChanges();

    const langLink = fixture.nativeElement.querySelector(
      '[data-testid="nav-language-link"]',
    ) as HTMLAnchorElement;
    expect(langLink).toBeTruthy();
    expect(langLink.textContent?.trim()).toBe('ES');
    expect(langLink.getAttribute('href')).toBe('/es');
    expect(langLink.getAttribute('hreflang')).toBe('es');
    expect(langLink.getAttribute('lang')).toBe('es');
    expect(langLink.getAttribute('aria-label')).toBe('ES — Ver resumen en español');
    expect(langLink.className).toContain('focus-visible:outline-primary');

    const router = TestBed.inject(Router);
    await router.navigateByUrl('/es');
    fixture.detectChanges();

    expect(langLink.textContent?.trim()).toBe('EN');
    expect(langLink.getAttribute('href')).toBe('/');
    expect(langLink.getAttribute('hreflang')).toBe('en');
    expect(langLink.getAttribute('lang')).toBe('en');
    expect(langLink.getAttribute('aria-label')).toBe('EN — Switch to English home');

    await router.navigateByUrl('/');
    fixture.detectChanges();

    expect(langLink.textContent?.trim()).toBe('ES');
    expect(langLink.getAttribute('lang')).toBe('es');
  });

  it('renders Spanish navigation labels and ARIA attributes when on /es', async () => {
    const fixture = TestBed.createComponent(AppNavComponent);
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/es');
    fixture.detectChanges();

    const header = fixture.nativeElement.querySelector('header[role="banner"]') as HTMLElement;
    expect(header.getAttribute('lang')).toBe('es');

    const desktopNav = fixture.nativeElement.querySelector(
      'nav[aria-label="Navegación principal"]',
    ) as HTMLElement | null;
    expect(desktopNav).not.toBeNull();

    const desktopLinks = Array.from(desktopNav!.querySelectorAll('a')) as HTMLAnchorElement[];
    expect(desktopLinks.map((a) => a.textContent?.trim())).toEqual([
      'Documentación',
      'Demos',
      'Blog',
    ]);
    expect(desktopLinks[2].getAttribute('href')).toBe('/es/blog');

    const searchBtn = fixture.nativeElement.querySelector(
      'button[aria-keyshortcuts="Control+K"]',
    ) as HTMLButtonElement;
    expect(searchBtn.querySelector('span')?.textContent?.trim()).toBe('Buscar...');

    const githubBtn = fixture.nativeElement.querySelector(
      'header a[aria-label="Repositorio de GitHub"]',
    ) as HTMLAnchorElement | null;
    expect(githubBtn).not.toBeNull();

    const menuBtn = fixture.nativeElement.querySelector(
      'header button[aria-label="Abrir menú de navegación"]',
    ) as HTMLButtonElement | null;
    expect(menuBtn).not.toBeNull();

    menuBtn!.click();
    fixture.detectChanges();
    expect(menuBtn!.getAttribute('aria-label')).toBe('Cerrar menú de navegación');

    const mobileDialog = fixture.nativeElement.querySelector(
      '#mobile-nav-panel[aria-label="Navegación móvil"]',
    ) as HTMLElement | null;
    expect(mobileDialog).not.toBeNull();
    expect(mobileDialog?.getAttribute('lang')).toBe('es');
    expect(mobileDialog!.textContent).toContain('Lanzamientos');
  });

  it('clears Spanish origin when clicking the header EN language switcher on /es', async () => {
    const fixture = TestBed.createComponent(AppNavComponent);
    const router = TestBed.inject(Router);
    const locale = TestBed.inject(LocaleService);

    await router.navigateByUrl('/es');
    fixture.detectChanges();

    expect(locale.hasSpanishOrigin()).toBe(true);
    expect(window.sessionStorage.getItem(SPANISH_ORIGIN_STORAGE_KEY)).toBe('1');

    const langLink = fixture.nativeElement.querySelector(
      '[data-testid="nav-language-link"]',
    ) as HTMLAnchorElement;
    expect(langLink.textContent?.trim()).toBe('EN');

    langLink.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(locale.hasSpanishOrigin()).toBe(false);
    expect(window.sessionStorage.getItem(SPANISH_ORIGIN_STORAGE_KEY)).toBeNull();
  });

  it('routes desktop and mobile Blog links to /es/blog in Spanish and routes the language switcher contextually on blog routes', async () => {
    const fixture = TestBed.createComponent(AppNavComponent);
    const router = TestBed.inject(Router);
    const locale = TestBed.inject(LocaleService);

    const getDesktopBlogLink = () =>
      Array.from(
        fixture.nativeElement.querySelectorAll('header nav a') as NodeListOf<HTMLAnchorElement>,
      ).find((a) => a.textContent?.trim() === 'Blog');

    const getLangLink = () =>
      fixture.nativeElement.querySelector('[data-testid="nav-language-link"]') as HTMLAnchorElement;

    // On /blog (English) -> Blog is /blog, language switcher points to /es/blog
    await router.navigateByUrl('/blog');
    fixture.detectChanges();
    expect(getDesktopBlogLink()?.getAttribute('href')).toBe('/blog');
    expect(getLangLink().getAttribute('href')).toBe('/es/blog');
    expect(getLangLink().getAttribute('hreflang')).toBe('es');
    expect(getLangLink().getAttribute('lang')).toBe('es');
    expect(getLangLink().getAttribute('aria-label')).toBe('ES — Ver blog en español');

    // On /es/blog -> Blog is /es/blog and active, language switcher points to /blog
    await router.navigateByUrl('/es/blog');
    fixture.detectChanges();
    expect(getDesktopBlogLink()?.getAttribute('href')).toBe('/es/blog');
    expect(getDesktopBlogLink()?.getAttribute('aria-current')).toBe('page');
    expect(getLangLink().getAttribute('href')).toBe('/blog');
    expect(getLangLink().getAttribute('hreflang')).toBe('en');
    expect(getLangLink().getAttribute('lang')).toBe('en');
    expect(getLangLink().getAttribute('aria-label')).toBe('EN — Switch to English blog');

    // On legacy /blog?lang=es -> Blog points to /es/blog, language switcher points to /blog
    await router.navigateByUrl('/blog?lang=es');
    fixture.detectChanges();
    expect(getDesktopBlogLink()?.getAttribute('href')).toBe('/es/blog');
    expect(getLangLink().getAttribute('href')).toBe('/blog');
    expect(getLangLink().getAttribute('hreflang')).toBe('en');
    expect(getLangLink().getAttribute('lang')).toBe('en');

    // Open mobile drawer on /blog?lang=es -> mobile Blog link also points to /es/blog
    const menuBtn = fixture.nativeElement.querySelector(
      'header button[aria-label="Abrir menú de navegación"]',
    ) as HTMLButtonElement;
    menuBtn.click();
    fixture.detectChanges();
    const mobileBlogLink = Array.from(
      fixture.nativeElement.querySelectorAll(
        '#mobile-nav-panel nav a',
      ) as NodeListOf<HTMLAnchorElement>,
    ).find((a) => a.textContent?.trim() === 'Blog');
    expect(mobileBlogLink?.getAttribute('href')).toBe('/es/blog');

    // On a bilingual Spanish post -> Blog points to /es/blog and remains active, switcher targets English alternateSlug
    locale.registerBlogLocaleMetadata([
      {
        slug: 'core-forms-reactive-signal-bridges-es',
        lang: 'es',
        alternateSlug: 'core-forms-reactive-signal-bridges',
      },
      {
        slug: 'core-forms-reactive-signal-bridges',
        lang: 'en',
        alternateSlug: 'core-forms-reactive-signal-bridges-es',
      },
    ]);
    await router.navigateByUrl('/blog/core-forms-reactive-signal-bridges-es');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(getDesktopBlogLink()?.getAttribute('href')).toBe('/es/blog');
    expect(getDesktopBlogLink()?.getAttribute('aria-current')).toBe('page');
    expect(getLangLink().getAttribute('href')).toBe('/blog/core-forms-reactive-signal-bridges');
    expect(getLangLink().getAttribute('hreflang')).toBe('en');
    expect(getLangLink().getAttribute('lang')).toBe('en');
    expect(locale.hasSpanishOrigin()).toBe(true);

    // Clicking EN clears Spanish origin and navigates to the English post
    getLangLink().click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(locale.hasSpanishOrigin()).toBe(false);
    expect(router.url).toBe('/blog/core-forms-reactive-signal-bridges');

    // On the bilingual English post -> Blog is /blog, switcher targets Spanish alternateSlug
    expect(getDesktopBlogLink()?.getAttribute('href')).toBe('/blog');
    expect(getLangLink().getAttribute('href')).toBe('/blog/core-forms-reactive-signal-bridges-es');
    expect(getLangLink().getAttribute('hreflang')).toBe('es');
    expect(getLangLink().getAttribute('lang')).toBe('es');
  });

  describe('search shortcut platform detection', () => {
    function withNavigatorOverrides(
      overrides: { userAgentData?: { platform?: string } | undefined; userAgent?: string },
      run: () => void,
    ): void {
      const originalUserAgentData = Object.getOwnPropertyDescriptor(navigator, 'userAgentData');
      const originalUserAgent = Object.getOwnPropertyDescriptor(navigator, 'userAgent');

      if ('userAgentData' in overrides) {
        Object.defineProperty(navigator, 'userAgentData', {
          configurable: true,
          value: overrides.userAgentData,
        });
      }
      if ('userAgent' in overrides) {
        Object.defineProperty(navigator, 'userAgent', {
          configurable: true,
          value: overrides.userAgent,
        });
      }

      try {
        run();
      } finally {
        if ('userAgentData' in overrides) {
          if (originalUserAgentData) {
            Object.defineProperty(navigator, 'userAgentData', originalUserAgentData);
          } else {
            delete (navigator as Navigator & { userAgentData?: unknown }).userAgentData;
          }
        }
        if ('userAgent' in overrides) {
          if (originalUserAgent) {
            Object.defineProperty(navigator, 'userAgent', originalUserAgent);
          } else {
            delete (navigator as Navigator & { userAgent?: unknown }).userAgent;
          }
        }
      }
    }

    function getShortcutText(): string {
      const fixture = TestBed.createComponent(AppNavComponent);
      fixture.detectChanges();
      const searchKbd = fixture.nativeElement.querySelector(
        'button[aria-keyshortcuts="Control+K"] kbd',
      ) as HTMLElement;
      return searchKbd.textContent?.replace(/\s+/g, '') ?? '';
    }

    it('initializes isMac to false before afterNextRender and updates to ⌘K on macOS', () => {
      withNavigatorOverrides(
        {
          userAgentData: { platform: 'macOS' },
          userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
        },
        () => {
          const fixture = TestBed.createComponent(AppNavComponent);
          const component = fixture.componentInstance as unknown as { isMac: () => boolean };
          expect(component.isMac()).toBe(false);

          fixture.detectChanges();
          expect(component.isMac()).toBe(true);
          const searchKbd = fixture.nativeElement.querySelector(
            'button[aria-keyshortcuts="Control+K"] kbd',
          ) as HTMLElement;
          expect(searchKbd.textContent?.replace(/\s+/g, '')).toBe('⌘K');
        },
      );
    });

    it('renders ⌘K when navigator.userAgentData.platform reports macOS', () => {
      withNavigatorOverrides(
        {
          userAgentData: { platform: 'macOS' },
          userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        },
        () => {
          expect(getShortcutText()).toBe('⌘K');
        },
      );
    });

    it('renders CtrlK when navigator.userAgentData.platform reports Windows', () => {
      withNavigatorOverrides(
        {
          userAgentData: { platform: 'Windows' },
          userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
        },
        () => {
          expect(getShortcutText()).toBe('CtrlK');
        },
      );
    });

    it('falls back to navigator.userAgent for macOS when userAgentData is absent', () => {
      withNavigatorOverrides(
        {
          userAgentData: undefined,
          userAgent:
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
        },
        () => {
          expect(getShortcutText()).toBe('⌘K');
        },
      );
    });

    it('falls back to navigator.userAgent for non-macOS when userAgentData is absent', () => {
      withNavigatorOverrides(
        {
          userAgentData: undefined,
          userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0',
        },
        () => {
          expect(getShortcutText()).toBe('CtrlK');
        },
      );
    });

    it('defaults to CtrlK on the server regardless of navigator platform', () => {
      TestBed.overrideProvider(PLATFORM_ID, { useValue: 'server' });
      withNavigatorOverrides(
        {
          userAgentData: { platform: 'macOS' },
          userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
        },
        () => {
          expect(getShortcutText()).toBe('CtrlK');
        },
      );
    });
  });
});
