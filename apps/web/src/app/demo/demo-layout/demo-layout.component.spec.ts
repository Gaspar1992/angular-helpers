import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DemoLayoutComponent } from './demo-layout.component';

@Component({ selector: 'app-dummy-demo', template: '' })
class DummyDemoComponent {}

const TEST_ROUTES = [
  {
    path: 'demo',
    component: DemoLayoutComponent,
    children: [
      { path: '', component: DummyDemoComponent },
      { path: 'browser-apis', component: DummyDemoComponent },
      { path: 'security', component: DummyDemoComponent },
      { path: 'security-utilities', component: DummyDemoComponent },
      { path: 'security-signal-forms', component: DummyDemoComponent },
      { path: 'worker-http', component: DummyDemoComponent },
      { path: 'worker-http-benchmark', component: DummyDemoComponent },
      { path: 'openlayers', component: DummyDemoComponent },
      { path: 'storage', component: DummyDemoComponent },
      { path: 'yjs', component: DummyDemoComponent },
      { path: 'ai', component: DummyDemoComponent },
      { path: 'core', component: DummyDemoComponent },
      { path: 'testing', component: DummyDemoComponent },
      { path: 'schematics', component: DummyDemoComponent },
      { path: 'custom-child', component: DummyDemoComponent },
    ],
  },
  { path: 'docs/:pkg', component: DummyDemoComponent },
];

describe('DemoLayoutComponent menu keyboard navigation', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [DemoLayoutComponent],
      providers: [provideRouter(TEST_ROUTES)],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens menu on ArrowDown, navigates items with ArrowDown/ArrowUp/Home/End, and restores focus on Escape', () => {
    const fixture = TestBed.createComponent(DemoLayoutComponent);
    fixture.detectChanges();

    const trigger = fixture.nativeElement.querySelector(
      'button[aria-haspopup="menu"]',
    ) as HTMLButtonElement;
    expect(trigger).toBeTruthy();

    // Pressing Escape while closed is a no-op
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    trigger.focus();
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    fixture.detectChanges();

    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    const menuItems = Array.from(
      fixture.nativeElement.querySelectorAll('[role="menu"] [role="menuitem"]'),
    ) as HTMLAnchorElement[];
    expect(menuItems.length).toBeGreaterThan(1);
    expect(document.activeElement).toBe(menuItems[0]);

    menuItems[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(menuItems[1]);

    menuItems[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(document.activeElement).toBe(menuItems[menuItems.length - 1]);

    menuItems[menuItems.length - 1].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Home', bubbles: true }),
    );
    expect(document.activeElement).toBe(menuItems[0]);

    menuItems[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();

    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger);
  });

  it('handles click toggle, mouseenter/mouseleave scheduled close, and cancelClose', () => {
    vi.useFakeTimers();
    const fixture = TestBed.createComponent(DemoLayoutComponent);
    fixture.detectChanges();

    const trigger = fixture.nativeElement.querySelector(
      'button[aria-haspopup="menu"]',
    ) as HTMLButtonElement;
    const wrapper = trigger.parentElement as HTMLElement;

    // Click toggles open then closed
    trigger.click();
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    trigger.click();
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    // Mouseenter opens, mouseleave schedules close, re-enter cancels close
    wrapper.dispatchEvent(new MouseEvent('mouseenter'));
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    wrapper.dispatchEvent(new MouseEvent('mouseleave'));
    wrapper.dispatchEvent(new MouseEvent('mouseenter'));
    vi.advanceTimersByTime(200);
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    // Mouseleave without re-enter closes after timeout
    wrapper.dispatchEvent(new MouseEvent('mouseleave'));
    vi.advanceTimersByTime(200);
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('closes desktop dropdown on outside click and document Escape while preserving inside clicks and local Escape focus restoration', () => {
    vi.useFakeTimers();
    const fixture = TestBed.createComponent(DemoLayoutComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const trigger = host.querySelector('button[aria-haspopup="menu"]') as HTMLButtonElement;
    const wrapper = trigger.closest('[data-demo-dropdown-root]') as HTMLElement;
    expect(wrapper).toBeTruthy();

    // Open dropdown via click; clicking inside keeps it open
    trigger.click();
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    const dropdownLabel = host.querySelector('.demo-dropdown__label') as HTMLElement;
    expect(dropdownLabel).toBeTruthy();
    dropdownLabel.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    // Outside click closes dropdown and cancels any pending hover-close timeout
    wrapper.dispatchEvent(new MouseEvent('mouseleave'));
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    // Reopen immediately and confirm the canceled timeout does not close the reopened menu
    trigger.click();
    fixture.detectChanges();
    vi.advanceTimersByTime(200);
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    // Document Escape while focus is outside closes dropdown without stealing focus
    const outsideButton = document.createElement('button');
    document.body.appendChild(outsideButton);
    try {
      outsideButton.focus();
      expect(document.activeElement).toBe(outsideButton);

      wrapper.dispatchEvent(new MouseEvent('mouseleave'));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fixture.detectChanges();
      expect(trigger.getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(outsideButton);

      // Reopen immediately and confirm the canceled timeout does not close the reopened menu
      trigger.click();
      fixture.detectChanges();
      vi.advanceTimersByTime(200);
      fixture.detectChanges();
      expect(trigger.getAttribute('aria-expanded')).toBe('true');

      // Local Escape inside the dropdown closes it and restores focus to the trigger
      const menuItem = host.querySelector('[role="menu"] [role="menuitem"]') as HTMLAnchorElement;
      menuItem.focus();
      menuItem.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fixture.detectChanges();
      expect(trigger.getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(trigger);
    } finally {
      outsideButton.remove();
    }
  });

  it('renders slim desktop subnav without duplicate logo, keeps Docs visible, and omits Install on non-package routes', () => {
    const fixture = TestBed.createComponent(DemoLayoutComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const demoHeader = host.querySelector('.demo-header') as HTMLElement;
    expect(demoHeader).toBeTruthy();
    expect(demoHeader.classList.contains('hidden')).toBe(true);
    expect(demoHeader.classList.contains('lg:block')).toBe(true);
    expect(demoHeader.classList.contains('h-[44px]')).toBe(true);

    expect(demoHeader.querySelector('.demo-logo-link')).toBeNull();
    expect(demoHeader.textContent).not.toContain('Angular Helpers');
    expect(demoHeader.textContent).not.toContain('⚡');

    const desktopItems = demoHeader.querySelectorAll(
      'nav[aria-label="Demo sections"] .demo-nav-item',
    );
    expect(desktopItems.length).toBe(9);

    const docsLink = demoHeader.querySelector(
      '[data-testid="demo-contextual-docs"]',
    ) as HTMLAnchorElement;
    expect(docsLink).toBeTruthy();
    expect(docsLink.getAttribute('href')).toBe('/docs');

    expect(demoHeader.querySelector('[data-testid="demo-contextual-install"]')).toBeNull();
    expect(demoHeader.querySelector('[data-testid="demo-install-popover"]')).toBeNull();
  });

  it('updates contextual Docs link and Install popover package across all package demo routes and handles dismissal', async () => {
    const router = TestBed.inject(Router);
    const fixture = TestBed.createComponent(DemoLayoutComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    // On /demo home, mobile contextual bar and desktop Install action are omitted
    await router.navigateByUrl('/demo');
    fixture.detectChanges();
    expect(host.querySelector('[data-testid="mobile-contextual-bar"]')).toBeNull();
    expect(host.querySelector('[data-testid="demo-contextual-install"]')).toBeNull();
    expect(host.querySelector('[data-testid="demo-install-popover"]')).toBeNull();

    // Guard prevents opening install popover on non-package routes
    (
      fixture.componentInstance as unknown as {
        toggleInstallPopover: (source: 'desktop' | 'mobile') => void;
      }
    ).toggleInstallPopover('desktop');
    fixture.detectChanges();
    expect(host.querySelector('[data-testid="demo-install-popover"]')).toBeNull();

    const routeExpectations = [
      {
        route: '/demo/browser-apis',
        docsHref: '/docs/browser-web-apis',
        pkg: '@angular-helpers/browser-web-apis',
      },
      {
        route: '/demo/security',
        docsHref: '/docs/security',
        pkg: '@angular-helpers/security',
      },
      {
        route: '/demo/worker-http',
        docsHref: '/docs/worker-http',
        pkg: '@angular-helpers/worker-http',
      },
      {
        route: '/demo/openlayers',
        docsHref: '/docs/openlayers',
        pkg: '@angular-helpers/openlayers',
      },
      {
        route: '/demo/storage',
        docsHref: '/docs/storage',
        pkg: '@angular-helpers/storage',
      },
      {
        route: '/demo/yjs',
        docsHref: '/docs/yjs',
        pkg: '@angular-helpers/yjs',
      },
      {
        route: '/demo/ai',
        docsHref: '/docs/ai',
        pkg: '@angular-helpers/ai',
      },
      {
        route: '/demo/core',
        docsHref: '/docs/core',
        pkg: '@angular-helpers/core',
      },
      {
        route: '/demo/testing',
        docsHref: '/docs/testing',
        pkg: '@angular-helpers/testing',
      },
      {
        route: '/demo/schematics',
        docsHref: '/docs/schematics',
        pkg: '@angular-helpers/schematics',
      },
    ];

    const desktopDocs = host.querySelector(
      '[data-testid="demo-contextual-docs"]',
    ) as HTMLAnchorElement;

    for (const item of routeExpectations) {
      await router.navigateByUrl(item.route);
      fixture.detectChanges();

      expect(desktopDocs.getAttribute('href')).toBe(item.docsHref);

      const desktopInstall = host.querySelector(
        '[data-testid="demo-contextual-install"]',
      ) as HTMLButtonElement;
      expect(desktopInstall).toBeTruthy();
      expect(desktopInstall.getAttribute('aria-expanded')).toBe('false');
      expect(desktopInstall.getAttribute('aria-controls')).toBeNull();

      const mobileBar = host.querySelector('[data-testid="mobile-contextual-bar"]') as HTMLElement;
      expect(mobileBar).toBeTruthy();
      expect(mobileBar.querySelector('[data-testid="mobile-contextual-docs"]')).toBeNull();

      const mobileOverflowTrigger = mobileBar.querySelector<HTMLButtonElement>(
        '[data-testid="mobile-overflow-trigger"]',
      );
      mobileOverflowTrigger?.click();
      fixture.detectChanges();
      expect(
        mobileBar
          .querySelector(
            '[data-testid="mobile-overflow-menu"] [data-testid="mobile-contextual-docs"]',
          )
          ?.getAttribute('href'),
      ).toBe(item.docsHref);
      mobileOverflowTrigger?.click();
      fixture.detectChanges();

      // Open desktop install popover and verify PackageManagerSwitcherComponent command
      desktopInstall.click();
      fixture.detectChanges();
      const popover = host.querySelector('[data-testid="demo-install-popover"]') as HTMLElement;
      expect(popover).toBeTruthy();
      expect(popover.textContent).toContain(item.pkg);
      expect(desktopInstall.getAttribute('aria-expanded')).toBe('true');
      expect(desktopInstall.getAttribute('aria-controls')).toBe('demo-install-popover');
      expect(document.activeElement).toBe(
        popover.querySelector('button[aria-label="Close install popover"]'),
      );

      // Escape closes popover and restores focus to desktop trigger
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fixture.detectChanges();
      expect(host.querySelector('[data-testid="demo-install-popover"]')).toBeNull();
      expect(desktopInstall.getAttribute('aria-controls')).toBeNull();
      expect(document.activeElement).toBe(desktopInstall);
    }

    const desktopInstall = host.querySelector(
      '[data-testid="demo-contextual-install"]',
    ) as HTMLButtonElement;

    // Outside click closes popover; inside click keeps it open
    desktopInstall.click();
    fixture.detectChanges();
    const popover = host.querySelector('[data-testid="demo-install-popover"]') as HTMLElement;
    popover.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    fixture.detectChanges();
    expect(host.querySelector('[data-testid="demo-install-popover"]')).toBeTruthy();

    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    fixture.detectChanges();
    expect(host.querySelector('[data-testid="demo-install-popover"]')).toBeNull();

    // Mobile install popover opens and restores focus on Escape
    const mobileInstall = host.querySelector(
      '[data-testid="mobile-contextual-install"]',
    ) as HTMLButtonElement;
    expect(mobileInstall.getAttribute('aria-controls')).toBeNull();
    mobileInstall.click();
    fixture.detectChanges();
    const mobilePopover = host.querySelector(
      '[data-testid="mobile-install-popover"]',
    ) as HTMLElement;
    expect(mobilePopover).toBeTruthy();
    expect(mobileInstall.getAttribute('aria-controls')).toBe('mobile-install-popover');
    expect(mobilePopover.querySelector('code')?.textContent?.trim()).toBe(
      '@angular-helpers/schematics',
    );
    expect(document.activeElement).toBe(
      mobilePopover.querySelector('button[aria-label="Close install popover"]'),
    );

    mobilePopover.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(host.querySelector('[data-testid="mobile-install-popover"]')).toBeNull();
    expect(mobileInstall.getAttribute('aria-controls')).toBeNull();
    expect(document.activeElement).toBe(mobileInstall);

    // Navigating to /demo while desktop popover is open closes cleanly and unmounts desktop Install
    desktopInstall.click();
    fixture.detectChanges();
    expect(host.querySelector('[data-testid="demo-install-popover"]')).toBeTruthy();
    await router.navigateByUrl('/demo');
    fixture.detectChanges();
    expect(host.querySelector('[data-testid="demo-install-popover"]')).toBeNull();
    expect(host.querySelector('[data-testid="demo-contextual-install"]')).toBeNull();
    expect(desktopDocs.getAttribute('href')).toBe('/docs');
  });

  it('opens mobile All Demos sheet with all 10 routes and closes via Close, backdrop, Escape, and navigation', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/demo/browser-apis');

    const fixture = TestBed.createComponent(DemoLayoutComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const main = host.querySelector('main#main-content') as HTMLElement;
    const mobileNav = main.querySelector('nav[aria-label="Mobile demo navigation"]') as HTMLElement;
    expect(mobileNav).toBeTruthy();
    expect(mobileNav.classList.contains('fixed')).toBe(false);
    expect(mobileNav.classList.contains('bottom-0')).toBe(false);
    expect(mobileNav.querySelector('[data-testid="mobile-active-demo"]')?.textContent).toContain(
      'Browser APIs',
    );

    const trigger = mobileNav.querySelector('button[aria-haspopup="dialog"]') as HTMLButtonElement;
    expect(trigger).toBeTruthy();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.getAttribute('aria-controls')).toBeNull();
    expect(host.querySelector('#mobile-demos-sheet')).toBeNull();

    // Open sheet
    trigger.click();
    fixture.detectChanges();

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(trigger.getAttribute('aria-controls')).toBe('mobile-demos-sheet');
    const sheet = host.querySelector('#mobile-demos-sheet') as HTMLElement;
    expect(sheet).toBeTruthy();
    expect(sheet.getAttribute('role')).toBe('dialog');
    expect(sheet.getAttribute('aria-modal')).toBe('true');

    const closeBtn = sheet.querySelector(
      'button[aria-label="Close all demos"]',
    ) as HTMLButtonElement;
    expect(document.activeElement).toBe(closeBtn);

    const sheetLinks = Array.from(sheet.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    expect(sheetLinks).toEqual([
      '/demo',
      '/demo/browser-apis',
      '/demo/security',
      '/demo/security-utilities',
      '/demo/security-signal-forms',
      '/demo/worker-http',
      '/demo/worker-http-benchmark',
      '/demo/openlayers',
      '/demo/storage',
      '/demo/yjs',
      '/demo/ai',
      '/demo/core',
      '/demo/testing',
      '/demo/schematics',
    ]);

    // Close via Close button restores focus
    closeBtn.click();
    fixture.detectChanges();
    expect(host.querySelector('#mobile-demos-sheet')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    // Re-open and close via backdrop click
    trigger.click();
    fixture.detectChanges();
    const backdrop = host.querySelector('[data-testid="mobile-sheet-backdrop"]') as HTMLElement;
    backdrop.click();
    fixture.detectChanges();
    expect(host.querySelector('#mobile-demos-sheet')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    // Re-open and close via Escape key
    trigger.click();
    fixture.detectChanges();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(host.querySelector('#mobile-demos-sheet')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    // Re-open and close via route navigation to nested sub-route
    trigger.click();
    fixture.detectChanges();
    await router.navigateByUrl('/demo/security-signal-forms');
    fixture.detectChanges();
    expect(host.querySelector('#mobile-demos-sheet')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(mobileNav.querySelector('[data-testid="mobile-active-demo"]')?.textContent).toContain(
      'Signal Forms',
    );

    // Security desktop dropdown trigger should be active for nested route
    const securityTrigger = Array.from(
      host.querySelectorAll('.demo-header button[aria-haspopup="menu"]'),
    ).find((el) => el.textContent?.includes('Security'));
    expect(securityTrigger?.classList.contains('demo-nav-item--active')).toBe(true);

    // Tooling desktop dropdown trigger should be active for Core, Testing, and Schematics routes
    await router.navigateByUrl('/demo/core');
    fixture.detectChanges();
    const toolingTrigger = Array.from(
      host.querySelectorAll('.demo-header button[aria-haspopup="menu"]'),
    ).find((el) => el.textContent?.includes('Tooling'));
    expect(toolingTrigger?.classList.contains('demo-nav-item--active')).toBe(true);
    expect(mobileNav.querySelector('[data-testid="mobile-active-demo"]')?.textContent).toContain(
      'Core',
    );

    // Navigating to /demo while the sheet is open closes cleanly when #mobileSheetTrigger unmounts
    trigger.click();
    fixture.detectChanges();
    expect(host.querySelector('#mobile-demos-sheet')).toBeTruthy();
    await router.navigateByUrl('/demo');
    fixture.detectChanges();
    expect(host.querySelector('#mobile-demos-sheet')).toBeNull();
    expect(host.querySelector('nav[aria-label="Mobile demo navigation"]')).toBeNull();
  });

  it('omits package install bar on /demo home and displays the matching package on package demo routes', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/demo');

    const fixture = TestBed.createComponent(DemoLayoutComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('app-package-manager-switcher')).toBeNull();

    await router.navigateByUrl('/demo/worker-http-benchmark');
    fixture.detectChanges();
    const installTrigger = host.querySelector<HTMLButtonElement>(
      '[data-testid="mobile-contextual-install"]',
    );
    expect(installTrigger).not.toBeNull();
    installTrigger?.click();
    fixture.detectChanges();
    expect(
      host
        .querySelector('[data-testid="mobile-install-popover"] [data-testid="install-command"]')
        ?.textContent?.trim(),
    ).toBe('pnpm add @angular-helpers/worker-http');
  });

  it('omits mobile demo navigation on /demo and renders it inline on child demo routes', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/demo');

    const fixture = TestBed.createComponent(DemoLayoutComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    // On /demo, mobile demo navigation is omitted completely
    expect(host.querySelector('nav[aria-label="Mobile demo navigation"]')).toBeNull();

    // On a child demo route, the switcher renders inline inside <main> without fixed positioning
    await router.navigateByUrl('/demo/browser-apis');
    fixture.detectChanges();
    const main = host.querySelector('main#main-content') as HTMLElement;
    const mobileNav = main.querySelector('nav[aria-label="Mobile demo navigation"]') as HTMLElement;
    expect(mobileNav).toBeTruthy();
    expect(mobileNav.classList.contains('fixed')).toBe(false);
    expect(mobileNav.classList.contains('bottom-0')).toBe(false);

    const activeDemo = mobileNav.querySelector(
      '[data-testid="mobile-active-demo"]',
    ) as HTMLButtonElement;
    expect(activeDemo).toBeTruthy();
    expect(activeDemo.textContent).toContain('Browser APIs');
    expect(activeDemo.getAttribute('aria-haspopup')).toBe('dialog');
    expect(mobileNav.querySelector('[data-testid="mobile-contextual-docs"]')).toBeNull();
    expect(mobileNav.querySelector('[data-testid="mobile-contextual-install"]')).toBeTruthy();
    expect(mobileNav.querySelector('[data-testid="mobile-overflow-trigger"]')).toBeTruthy();

    // Non-package child route renders only the left switcher pill and hides desktop Install
    await router.navigateByUrl('/demo/custom-child');
    fixture.detectChanges();
    const nonPackageNav = main.querySelector(
      'nav[aria-label="Mobile demo navigation"]',
    ) as HTMLElement;
    expect(nonPackageNav).toBeTruthy();
    expect(nonPackageNav.getAttribute('data-testid')).toBeNull();
    expect(nonPackageNav.querySelector('[data-testid="mobile-active-demo"]')).toBeTruthy();
    expect(nonPackageNav.querySelector('[data-testid="mobile-contextual-docs"]')).toBeNull();
    expect(nonPackageNav.querySelector('[data-testid="mobile-contextual-install"]')).toBeNull();
    expect(nonPackageNav.querySelector('[data-testid="mobile-overflow-trigger"]')).toBeNull();
    expect(host.querySelector('[data-testid="demo-contextual-install"]')).toBeNull();
    expect(host.querySelector('[data-testid="demo-contextual-docs"]')?.getAttribute('href')).toBe(
      '/docs',
    );

    // Navigating back to /demo with a query string omits mobile demo navigation and desktop Install again
    await router.navigateByUrl('/demo?from=test');
    fixture.detectChanges();
    expect(host.querySelector('nav[aria-label="Mobile demo navigation"]')).toBeNull();
    expect(host.querySelector('[data-testid="demo-contextual-install"]')).toBeNull();
    expect(host.querySelector('[data-testid="demo-contextual-docs"]')?.getAttribute('href')).toBe(
      '/docs',
    );
  });

  it('tags desktop and mobile overflow LinkedIn share links with utm_campaign=demo-share and handles overflow menu interactions', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/demo/browser-apis');

    const fixture = TestBed.createComponent(DemoLayoutComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const desktopLink = host.querySelector<HTMLAnchorElement>(
      '.demo-header [data-testid="share-linkedin"]',
    );
    expect(desktopLink).not.toBeNull();

    const overflowTrigger = host.querySelector<HTMLButtonElement>(
      '[data-testid="mobile-overflow-trigger"]',
    );
    const mobileInstall = host.querySelector<HTMLButtonElement>(
      '[data-testid="mobile-contextual-install"]',
    );
    expect(overflowTrigger).not.toBeNull();
    expect(mobileInstall).not.toBeNull();
    expect(overflowTrigger?.getAttribute('aria-label')).toBe(
      'More actions: Docs, Share, and Copy link',
    );
    expect(overflowTrigger?.getAttribute('aria-expanded')).toBe('false');
    expect(overflowTrigger?.getAttribute('aria-controls')).toBeNull();
    expect(host.querySelector('[data-testid="mobile-overflow-menu"]')).toBeNull();

    // Opening overflow menu reveals Docs, Share, and Copy link and focuses Docs first
    overflowTrigger?.click();
    fixture.detectChanges();

    expect(overflowTrigger?.getAttribute('aria-expanded')).toBe('true');
    expect(overflowTrigger?.getAttribute('aria-controls')).toBe('mobile-overflow-menu');
    const overflowMenu = host.querySelector<HTMLElement>('[data-testid="mobile-overflow-menu"]');
    expect(overflowMenu).not.toBeNull();

    const mobileDocsLink = overflowMenu?.querySelector<HTMLAnchorElement>(
      '[data-testid="mobile-contextual-docs"]',
    );
    const mobileLink = overflowMenu?.querySelector<HTMLAnchorElement>(
      '[data-testid="share-linkedin"]',
    );
    const mobileCopyBtn = overflowMenu?.querySelector<HTMLButtonElement>(
      '[data-testid="share-copy-link"]',
    );
    expect(mobileDocsLink).not.toBeNull();
    expect(mobileDocsLink?.getAttribute('href')).toBe('/docs/browser-web-apis');
    expect(mobileLink).not.toBeNull();
    expect(mobileCopyBtn).not.toBeNull();
    expect(document.activeElement).toBe(mobileDocsLink);

    for (const link of [desktopLink, mobileLink]) {
      const href = link?.getAttribute('href') ?? '';
      const sharedTarget = new URL(decodeURIComponent(new URL(href).searchParams.get('url') ?? ''));
      expect(sharedTarget.pathname).toBe('/angular-helpers/demo/browser-apis');
      expect(sharedTarget.searchParams.get('utm_source')).toBe('linkedin');
      expect(sharedTarget.searchParams.get('utm_medium')).toBe('social');
      expect(sharedTarget.searchParams.get('utm_campaign')).toBe('demo-share');
    }

    // ArrowDown moves focus from Docs to Share to Copy link inside the overflow menu
    mobileDocsLink?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
    );
    expect(document.activeElement).toBe(mobileLink);
    mobileLink?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(mobileCopyBtn);

    // Escape closes overflow menu and restores focus to overflow trigger
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(host.querySelector('[data-testid="mobile-overflow-menu"]')).toBeNull();
    expect(overflowTrigger?.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(overflowTrigger);

    // Mutual exclusivity: opening Install closes overflow menu, and opening overflow closes Install
    overflowTrigger?.click();
    fixture.detectChanges();
    expect(host.querySelector('[data-testid="mobile-overflow-menu"]')).not.toBeNull();

    mobileInstall?.click();
    fixture.detectChanges();
    expect(host.querySelector('[data-testid="mobile-overflow-menu"]')).toBeNull();
    expect(host.querySelector('[data-testid="mobile-install-popover"]')).not.toBeNull();

    overflowTrigger?.click();
    fixture.detectChanges();
    expect(host.querySelector('[data-testid="mobile-install-popover"]')).toBeNull();
    expect(host.querySelector('[data-testid="mobile-overflow-menu"]')).not.toBeNull();

    // Outside click closes overflow menu
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    fixture.detectChanges();
    expect(host.querySelector('[data-testid="mobile-overflow-menu"]')).toBeNull();

    // ArrowDown on trigger opens overflow menu and focuses Docs first; clicking Docs closes it
    overflowTrigger?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
    );
    fixture.detectChanges();
    const keyboardDocsLink = host.querySelector<HTMLAnchorElement>(
      '[data-testid="mobile-overflow-menu"] [data-testid="mobile-contextual-docs"]',
    );
    expect(keyboardDocsLink).not.toBeNull();
    expect(document.activeElement).toBe(keyboardDocsLink);
    keyboardDocsLink?.click();
    fixture.detectChanges();
    expect(host.querySelector('[data-testid="mobile-overflow-menu"]')).toBeNull();
    expect(overflowTrigger?.getAttribute('aria-expanded')).toBe('false');
    await fixture.whenStable();
    expect(router.url).toBe('/docs/browser-web-apis');
  });

  it('closes mobile overflow menu and restores focus on share actions, but keeps it open when copy fails', async () => {
    const originalClipboard = navigator.clipboard;
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    try {
      const router = TestBed.inject(Router);
      await router.navigateByUrl('/demo/browser-apis');

      const fixture = TestBed.createComponent(DemoLayoutComponent);
      fixture.detectChanges();
      const host = fixture.nativeElement as HTMLElement;

      const overflowTrigger = host.querySelector<HTMLButtonElement>(
        '[data-testid="mobile-overflow-trigger"]',
      );
      expect(overflowTrigger).not.toBeNull();

      // Clicking Share on LinkedIn closes overflow menu and restores focus to trigger
      overflowTrigger?.click();
      fixture.detectChanges();
      const linkedInLink = host.querySelector<HTMLAnchorElement>(
        '[data-testid="mobile-overflow-menu"] [data-testid="share-linkedin"]',
      );
      expect(linkedInLink).not.toBeNull();
      linkedInLink?.addEventListener('click', (e) => e.preventDefault());
      linkedInLink?.click();
      fixture.detectChanges();

      expect(host.querySelector('[data-testid="mobile-overflow-menu"]')).toBeNull();
      expect(overflowTrigger?.getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(overflowTrigger);

      // Clicking Copy link closes overflow menu after clipboard success and restores focus to trigger
      overflowTrigger?.click();
      fixture.detectChanges();
      const copyBtn = host.querySelector<HTMLButtonElement>(
        '[data-testid="mobile-overflow-menu"] [data-testid="share-copy-link"]',
      );
      expect(copyBtn).not.toBeNull();
      copyBtn?.click();
      await Promise.resolve();
      await Promise.resolve();
      fixture.detectChanges();

      expect(writeTextMock).toHaveBeenCalledTimes(1);
      expect(host.querySelector('[data-testid="mobile-overflow-menu"]')).toBeNull();
      expect(overflowTrigger?.getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(overflowTrigger);

      // Clipboard failure keeps overflow menu open so the inline Copy failed state remains visible
      writeTextMock.mockRejectedValueOnce(new Error('Clipboard denied'));
      overflowTrigger?.click();
      fixture.detectChanges();
      const failingCopyBtn = host.querySelector<HTMLButtonElement>(
        '[data-testid="mobile-overflow-menu"] [data-testid="share-copy-link"]',
      );
      failingCopyBtn?.click();
      await Promise.resolve();
      await Promise.resolve();
      fixture.detectChanges();

      expect(host.querySelector('[data-testid="mobile-overflow-menu"]')).not.toBeNull();
      expect(overflowTrigger?.getAttribute('aria-expanded')).toBe('true');
      expect(failingCopyBtn?.textContent?.trim()).toBe('Copy failed');
    } finally {
      Object.defineProperty(navigator, 'clipboard', {
        value: originalClipboard,
        configurable: true,
      });
    }
  });

  it('renders compact app-site-footer with all global navigation links on /demo and child demo routes', async () => {
    const router = TestBed.inject(Router);
    const fixture = TestBed.createComponent(DemoLayoutComponent);
    const host = fixture.nativeElement as HTMLElement;

    for (const route of ['/demo', '/demo/browser-apis']) {
      await router.navigateByUrl(route);
      fixture.detectChanges();

      const compactFooter = host.querySelector('app-site-footer footer[data-variant="compact"]');
      expect(compactFooter).toBeTruthy();
      const links = compactFooter?.querySelectorAll('nav[aria-label="Footer navigation"] a');
      expect(links?.length).toBe(9);
      expect(compactFooter?.textContent).toContain('GitHub');
      expect(compactFooter?.textContent).toContain('Report Issue');
      expect(compactFooter?.textContent).toContain('Blog');
    }
  });

  it('makes desktop subnav horizontally scrollable with compact icon-only share actions and labeled Docs/Install', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/demo/ai');

    const fixture = TestBed.createComponent(DemoLayoutComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const demoHeader = host.querySelector('.demo-header') as HTMLElement;
    const nav = demoHeader.querySelector('nav[aria-label="Demo sections"]') as HTMLElement;
    expect(nav).toBeTruthy();
    expect(nav.classList.contains('flex-1')).toBe(true);
    expect(nav.classList.contains('min-w-0')).toBe(true);
    expect(nav.classList.contains('overflow-x-auto')).toBe(true);
    expect(nav.classList.contains('no-scrollbar')).toBe(true);

    const shareLink = demoHeader.querySelector<HTMLAnchorElement>('[data-testid="share-linkedin"]');
    const copyBtn = demoHeader.querySelector<HTMLButtonElement>('[data-testid="share-copy-link"]');
    const docsLink = demoHeader.querySelector<HTMLAnchorElement>(
      '[data-testid="demo-contextual-docs"]',
    );
    const installBtn = demoHeader.querySelector<HTMLButtonElement>(
      '[data-testid="demo-contextual-install"]',
    );

    expect(shareLink?.textContent?.trim()).toBe('');
    expect(shareLink?.getAttribute('aria-label')).toContain('Share on LinkedIn:');
    expect(shareLink?.getAttribute('title')).toBe('Share');

    expect(copyBtn?.textContent?.trim()).toBe('');
    expect(copyBtn?.getAttribute('aria-label')).toBe('Copy link to this demo');
    expect(copyBtn?.getAttribute('title')).toBe('Copy link');

    expect(docsLink?.textContent?.trim()).toBe('Docs');
    expect(installBtn?.textContent?.trim()).toBe('Install');
  });

  it('renders desktop dropdown menus outside the scrolling nav, closes on nav scroll, and shows right-edge fade when overflowing', () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi
      .spyOn(globalThis, 'requestAnimationFrame')
      .mockImplementation((cb: FrameRequestCallback) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      });
    const flushRaf = (): void => {
      while (rafCallbacks.length > 0) {
        const cb = rafCallbacks.shift();
        cb?.(0);
      }
    };
    try {
      const fixture = TestBed.createComponent(DemoLayoutComponent);
      fixture.detectChanges();
      flushRaf();
      const host = fixture.nativeElement as HTMLElement;

      const demoHeader = host.querySelector('.demo-header') as HTMLElement;
      const nav = demoHeader.querySelector('nav[aria-label="Demo sections"]') as HTMLElement;
      const trigger = nav.querySelector('button[aria-haspopup="menu"]') as HTMLButtonElement;

      // Simulate horizontal overflow on desktop nav to verify right-edge fade cue
      Object.defineProperty(nav, 'scrollWidth', { value: 920, configurable: true });
      Object.defineProperty(nav, 'clientWidth', { value: 720, configurable: true });
      Object.defineProperty(nav, 'scrollLeft', { value: 0, writable: true, configurable: true });
      nav.dispatchEvent(new Event('scroll'));
      flushRaf();
      fixture.detectChanges();
      expect(nav.classList.contains('demo-nav-scroll--fade-right')).toBe(true);

      // Also verify focusin scrolls focused nav item into view
      const scrollIntoViewSpy = vi.fn();
      trigger.scrollIntoView = scrollIntoViewSpy;
      trigger.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      flushRaf();
      expect(scrollIntoViewSpy).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });

      // Open dropdown and confirm panel is rendered outside the scrolling <nav> clip context
      trigger.click();
      fixture.detectChanges();

      const menu = demoHeader.querySelector('[role="menu"]') as HTMLElement;
      expect(menu).toBeTruthy();
      expect(nav.contains(menu)).toBe(false);
      expect(trigger.getAttribute('aria-expanded')).toBe('true');

      // Escape inside detached dropdown closes it and restores focus to trigger
      const firstMenuItem = menu.querySelector('[role="menuitem"]') as HTMLAnchorElement;
      firstMenuItem.focus();
      firstMenuItem.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fixture.detectChanges();
      expect(demoHeader.querySelector('[role="menu"]')).toBeNull();
      expect(trigger.getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(trigger);

      // Reopen dropdown, then scroll <nav> -> dropdown closes and fade updates
      trigger.click();
      fixture.detectChanges();
      expect(demoHeader.querySelector('[role="menu"]')).toBeTruthy();

      nav.scrollLeft = 40;
      nav.dispatchEvent(new Event('scroll'));
      flushRaf();
      fixture.detectChanges();
      expect(demoHeader.querySelector('[role="menu"]')).toBeNull();
      expect(trigger.getAttribute('aria-expanded')).toBe('false');
      expect(nav.classList.contains('demo-nav-scroll--fade-both')).toBe(true);
    } finally {
      rafSpy.mockRestore();
    }
  });

  it('focuses the first menuitem on click/Enter/Space toggle, binds aria-controls, and handles Tab/Shift+Tab focus order', () => {
    const fixture = TestBed.createComponent(DemoLayoutComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const demoHeader = host.querySelector('.demo-header') as HTMLElement;
    const triggers = Array.from(
      demoHeader.querySelectorAll<HTMLButtonElement>(
        'nav[aria-label="Demo sections"] button[aria-haspopup="menu"]',
      ),
    );
    expect(triggers.length).toBe(3);
    const [securityTrigger, workerHttpTrigger, toolingTrigger] = triggers;

    // Closed trigger has no aria-controls
    expect(securityTrigger.getAttribute('aria-controls')).toBeNull();

    // Click (and native button Enter/Space activation) opens the menu, binds aria-controls, and focuses first menuitem
    for (const activation of ['click', 'Enter', ' '] as const) {
      securityTrigger.focus();
      if (activation === 'click') {
        securityTrigger.click();
      } else {
        const keyEvent = new KeyboardEvent('keydown', {
          key: activation,
          bubbles: true,
          cancelable: true,
        });
        securityTrigger.dispatchEvent(keyEvent);
        if (!keyEvent.defaultPrevented) {
          securityTrigger.click();
        }
      }
      fixture.detectChanges();

      const menu = demoHeader.querySelector<HTMLElement>('#desktop-dropdown-menu');
      expect(menu).not.toBeNull();
      expect(menu?.getAttribute('role')).toBe('menu');
      expect(securityTrigger.getAttribute('aria-expanded')).toBe('true');
      expect(securityTrigger.getAttribute('aria-controls')).toBe('desktop-dropdown-menu');
      expect(workerHttpTrigger.getAttribute('aria-controls')).toBeNull();

      const firstItem = menu?.querySelector<HTMLAnchorElement>('[role="menuitem"]');
      expect(firstItem).not.toBeNull();
      expect(document.activeElement).toBe(firstItem);

      // Shift+Tab inside menu closes it, prevents default, and restores focus to trigger
      const shiftTabEvent = new KeyboardEvent('keydown', {
        key: 'Tab',
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      });
      firstItem?.dispatchEvent(shiftTabEvent);
      fixture.detectChanges();

      expect(shiftTabEvent.defaultPrevented).toBe(true);
      expect(demoHeader.querySelector('#desktop-dropdown-menu')).toBeNull();
      expect(securityTrigger.getAttribute('aria-expanded')).toBe('false');
      expect(securityTrigger.getAttribute('aria-controls')).toBeNull();
      expect(document.activeElement).toBe(securityTrigger);
    }

    // Forward Tab inside Security menu closes it and moves focus to the next subheader control (Worker HTTP)
    securityTrigger.click();
    fixture.detectChanges();
    const securityFirstItem = demoHeader.querySelector<HTMLAnchorElement>(
      '#desktop-dropdown-menu [role="menuitem"]',
    );
    expect(document.activeElement).toBe(securityFirstItem);

    const forwardTabEvent = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    securityFirstItem?.dispatchEvent(forwardTabEvent);
    fixture.detectChanges();

    expect(forwardTabEvent.defaultPrevented).toBe(true);
    expect(demoHeader.querySelector('#desktop-dropdown-menu')).toBeNull();
    expect(document.activeElement).toBe(workerHttpTrigger);

    // Forward Tab inside the last nav dropdown (Tooling) moves focus to the first action after <nav> (Share LinkedIn)
    toolingTrigger.click();
    fixture.detectChanges();
    const toolingFirstItem = demoHeader.querySelector<HTMLAnchorElement>(
      '#desktop-dropdown-menu [role="menuitem"]',
    );
    expect(document.activeElement).toBe(toolingFirstItem);

    const toolingTabEvent = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    toolingFirstItem?.dispatchEvent(toolingTabEvent);
    fixture.detectChanges();

    const shareLinkedIn = demoHeader.querySelector<HTMLAnchorElement>(
      '[data-testid="share-linkedin"]',
    );
    expect(toolingTabEvent.defaultPrevented).toBe(true);
    expect(demoHeader.querySelector('#desktop-dropdown-menu')).toBeNull();
    expect(document.activeElement).toBe(shareLinkedIn);
  });

  it('does not steal focus on hover open, enters hover-opened menu on forward Tab, and handles last-item/disconnected trigger edge cases', () => {
    const fixture = TestBed.createComponent(DemoLayoutComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const demoHeader = host.querySelector('.demo-header') as HTMLElement;
    const triggers = Array.from(
      demoHeader.querySelectorAll<HTMLButtonElement>(
        'nav[aria-label="Demo sections"] button[aria-haspopup="menu"]',
      ),
    );
    const [securityTrigger, workerHttpTrigger, toolingTrigger] = triggers;
    const securityWrapper = securityTrigger.closest('[data-demo-dropdown-root]') as HTMLElement;

    // Hover opening Security must not steal focus from another focused control
    workerHttpTrigger.focus();
    expect(document.activeElement).toBe(workerHttpTrigger);
    securityWrapper.dispatchEvent(new MouseEvent('mouseenter'));
    fixture.detectChanges();

    expect(securityTrigger.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(workerHttpTrigger);

    // Forward Tab on a different trigger does not hijack focus into Security's menu
    const unrelatedTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    workerHttpTrigger.dispatchEvent(unrelatedTab);
    expect(unrelatedTab.defaultPrevented).toBe(false);

    // Shift+Tab on the hover-opened trigger does not enter the menu
    securityTrigger.focus();
    const triggerShiftTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    securityTrigger.dispatchEvent(triggerShiftTab);
    expect(triggerShiftTab.defaultPrevented).toBe(false);

    // Forward Tab on the hover-opened trigger moves focus to the first menuitem
    const triggerTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    securityTrigger.dispatchEvent(triggerTab);
    fixture.detectChanges();

    const firstItem = demoHeader.querySelector<HTMLAnchorElement>(
      '#desktop-dropdown-menu [role="menuitem"]',
    );
    expect(triggerTab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(firstItem);

    // Edge case: trigger is the last focusable control in #desktopHeader -> forward Tab falls back to trigger
    const actionsContainer = demoHeader.querySelector<HTMLElement>('[data-install-popover-root]');
    actionsContainer?.setAttribute('hidden', '');

    toolingTrigger.click();
    fixture.detectChanges();
    const toolingMenuItem = demoHeader.querySelector<HTMLAnchorElement>(
      '#desktop-dropdown-menu [role="menuitem"]',
    );
    expect(document.activeElement).toBe(toolingMenuItem);

    const fallbackTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    toolingMenuItem?.dispatchEvent(fallbackTab);
    fixture.detectChanges();

    expect(fallbackTab.defaultPrevented).toBe(true);
    expect(demoHeader.querySelector('#desktop-dropdown-menu')).toBeNull();
    expect(document.activeElement).toBe(toolingTrigger);

    // Edge case: disconnected trigger -> forward Tab closes menu safely without throwing
    toolingTrigger.click();
    fixture.detectChanges();
    const disconnectedMenuItem = demoHeader.querySelector<HTMLAnchorElement>(
      '#desktop-dropdown-menu [role="menuitem"]',
    );
    toolingTrigger.remove();

    const disconnectedTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    expect(() => disconnectedMenuItem?.dispatchEvent(disconnectedTab)).not.toThrow();
    fixture.detectChanges();
    expect(demoHeader.querySelector('#desktop-dropdown-menu')).toBeNull();
  });

  it('formats the install popover header with @next for next-channel packages and bare name for latest-channel packages', async () => {
    const router = TestBed.inject(Router);
    const fixture = TestBed.createComponent(DemoLayoutComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const cases = [
      { route: '/demo/ai', expectedHeader: '@angular-helpers/ai@next' },
      { route: '/demo/browser-apis', expectedHeader: '@angular-helpers/browser-web-apis' },
    ];

    for (const { route, expectedHeader } of cases) {
      await router.navigateByUrl(route);
      fixture.detectChanges();

      const desktopInstall = host.querySelector<HTMLButtonElement>(
        '[data-testid="demo-contextual-install"]',
      );
      expect(desktopInstall).not.toBeNull();
      desktopInstall?.click();
      fixture.detectChanges();

      const desktopPopover = host.querySelector<HTMLElement>(
        '[data-testid="demo-install-popover"]',
      );
      expect(desktopPopover?.querySelector('code')?.textContent?.trim()).toBe(expectedHeader);
      expect(desktopPopover?.getAttribute('aria-label')).toBe(`Install ${expectedHeader}`);

      const mobileInstall = host.querySelector<HTMLButtonElement>(
        '[data-testid="mobile-contextual-install"]',
      );
      expect(mobileInstall).not.toBeNull();
      mobileInstall?.click();
      fixture.detectChanges();

      const mobilePopover = host.querySelector<HTMLElement>(
        '[data-testid="mobile-install-popover"]',
      );
      expect(mobilePopover?.querySelector('code')?.textContent?.trim()).toBe(expectedHeader);
      expect(mobilePopover?.getAttribute('aria-label')).toBe(`Install ${expectedHeader}`);
    }
  });

  it('shows flanking desktop subnav scroll buttons only when overflowing, steps smoothly, and preserves focus at aria-disabled boundaries', async () => {
    const flushFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const fixture = TestBed.createComponent(DemoLayoutComponent);
    const host = fixture.nativeElement as HTMLElement;
    document.body.appendChild(host);
    try {
      fixture.detectChanges();
      await flushFrame();
      fixture.detectChanges();

      const demoHeader = host.querySelector('.demo-header') as HTMLElement;
      const nav = demoHeader.querySelector<HTMLElement>('nav[aria-label="Demo sections"]')!;

      // No overflow: scroll buttons remain hidden
      Object.defineProperty(nav, 'clientWidth', { value: 960, configurable: true });
      Object.defineProperty(nav, 'scrollWidth', { value: 880, configurable: true });
      Object.defineProperty(nav, 'scrollLeft', { value: 0, writable: true, configurable: true });
      nav.dispatchEvent(new Event('scroll'));
      await flushFrame();
      fixture.detectChanges();

      expect(demoHeader.querySelector('[data-testid="demo-nav-scroll-left"]')).toBeNull();
      expect(demoHeader.querySelector('[data-testid="demo-nav-scroll-right"]')).toBeNull();

      // Overflow at 1024x800 dimensions (clientWidth 727 vs scrollWidth 880): buttons appear flanking <nav>
      Object.defineProperty(nav, 'clientWidth', { value: 727, configurable: true });
      Object.defineProperty(nav, 'scrollWidth', { value: 880, configurable: true });
      nav.scrollLeft = 0;

      const scrollBySpy = vi.fn((options?: ScrollToOptions) => {
        const delta = options?.left ?? 0;
        const maxScrollLeft = nav.scrollWidth - nav.clientWidth;
        nav.scrollLeft = Math.max(0, Math.min(maxScrollLeft, nav.scrollLeft + delta));
      });
      nav.scrollBy = scrollBySpy as unknown as typeof nav.scrollBy;

      nav.dispatchEvent(new Event('scroll'));
      await flushFrame();
      fixture.detectChanges();

      const leftBtn = demoHeader.querySelector<HTMLButtonElement>(
        '[data-testid="demo-nav-scroll-left"]',
      )!;
      const rightBtn = demoHeader.querySelector<HTMLButtonElement>(
        '[data-testid="demo-nav-scroll-right"]',
      )!;
      expect(leftBtn).toBeTruthy();
      expect(rightBtn).toBeTruthy();
      expect(nav.contains(leftBtn)).toBe(false);
      expect(nav.contains(rightBtn)).toBe(false);
      expect(leftBtn.getAttribute('aria-label')).toBe('Scroll demo sections left');
      expect(rightBtn.getAttribute('aria-label')).toBe('Scroll demo sections right');

      // Start boundary: left is aria-disabled (not native disabled) and preserves focus on click
      expect(leftBtn.hasAttribute('disabled')).toBe(false);
      expect(leftBtn.getAttribute('aria-disabled')).toBe('true');
      expect(rightBtn.getAttribute('aria-disabled')).toBeNull();

      leftBtn.focus();
      expect(document.activeElement).toBe(leftBtn);
      const disabledLeftClick = new MouseEvent('click', { bubbles: true, cancelable: true });
      leftBtn.dispatchEvent(disabledLeftClick);
      fixture.detectChanges();
      expect(disabledLeftClick.defaultPrevented).toBe(true);
      expect(scrollBySpy).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(leftBtn);

      // Clicking right steps smoothly to the end boundary, keeps focus on rightBtn, and flips aria-disabled
      rightBtn.focus();
      expect(document.activeElement).toBe(rightBtn);
      rightBtn.click();
      fixture.detectChanges();

      // step = max(120, round(727 * 0.7)) = 509, clamped to 880 - 727 = 153
      expect(scrollBySpy).toHaveBeenCalledWith({ left: 509, behavior: 'smooth' });
      expect(nav.scrollLeft).toBe(153);
      expect(leftBtn.getAttribute('aria-disabled')).toBeNull();
      expect(rightBtn.hasAttribute('disabled')).toBe(false);
      expect(rightBtn.getAttribute('aria-disabled')).toBe('true');
      expect(document.activeElement).toBe(rightBtn);

      // Clicking aria-disabled right button is a no-op and preserves focus
      scrollBySpy.mockClear();
      const disabledRightClick = new MouseEvent('click', { bubbles: true, cancelable: true });
      rightBtn.dispatchEvent(disabledRightClick);
      fixture.detectChanges();
      expect(disabledRightClick.defaultPrevented).toBe(true);
      expect(scrollBySpy).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(rightBtn);

      // Clicking left returns to start boundary
      leftBtn.click();
      fixture.detectChanges();
      expect(scrollBySpy).toHaveBeenCalledWith({ left: -509, behavior: 'smooth' });
      expect(nav.scrollLeft).toBe(0);
      expect(leftBtn.getAttribute('aria-disabled')).toBe('true');
      expect(rightBtn.getAttribute('aria-disabled')).toBeNull();
    } finally {
      fixture.destroy();
      host.remove();
    }
  });

  it('auto-scrolls the active desktop subnav link or group trigger into view on initial render and navigation', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/demo/ai');

    const scrollIntoViewSpy = vi.fn();
    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scrollIntoViewSpy;

    try {
      const fixture = TestBed.createComponent(DemoLayoutComponent);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      const host = fixture.nativeElement as HTMLElement;
      const nav = host.querySelector<HTMLElement>('.demo-header nav[aria-label="Demo sections"]')!;
      const aiLink = nav.querySelector<HTMLAnchorElement>('a[href="/demo/ai"]')!;
      expect(aiLink.classList.contains('demo-nav-item--active')).toBe(true);
      expect(scrollIntoViewSpy).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
      expect(scrollIntoViewSpy.mock.instances).toContain(aiLink);

      // Open a dropdown, then navigate to a nested Tooling route (/demo/core) -> dropdown closes and Tooling trigger scrolls into view
      const securityTrigger = Array.from(
        nav.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="menu"]'),
      ).find((el) => el.textContent?.includes('Security'))!;
      const toolingTrigger = Array.from(
        nav.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="menu"]'),
      ).find((el) => el.textContent?.includes('Tooling'))!;

      securityTrigger.click();
      fixture.detectChanges();
      expect(host.querySelector('#desktop-dropdown-menu')).toBeTruthy();

      scrollIntoViewSpy.mockClear();
      await router.navigateByUrl('/demo/core');
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(host.querySelector('#desktop-dropdown-menu')).toBeNull();
      expect(toolingTrigger.classList.contains('demo-nav-item--active')).toBe(true);
      expect(scrollIntoViewSpy).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
      expect(scrollIntoViewSpy.mock.instances).toContain(toolingTrigger);

      // Navigate back to /demo/ai -> AI link scrolls into view again
      scrollIntoViewSpy.mockClear();
      await router.navigateByUrl('/demo/ai');
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(aiLink.classList.contains('demo-nav-item--active')).toBe(true);
      expect(scrollIntoViewSpy).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
      expect(scrollIntoViewSpy.mock.instances).toContain(aiLink);

      // Navigate to an unmatched route (/demo/custom-child) -> does not call scrollIntoView and safely refreshes strip
      scrollIntoViewSpy.mockClear();
      Object.defineProperty(nav, 'clientWidth', { value: 727, configurable: true });
      Object.defineProperty(nav, 'scrollWidth', { value: 880, configurable: true });
      Object.defineProperty(nav, 'scrollLeft', { value: 0, writable: true, configurable: true });
      await router.navigateByUrl('/demo/custom-child');
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(nav.querySelector('.demo-nav-item--active')).toBeNull();
      expect(scrollIntoViewSpy).not.toHaveBeenCalled();
      expect(host.querySelector('[data-testid="demo-nav-scroll-right"]')).toBeTruthy();
    } finally {
      HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
    }
  });
});
