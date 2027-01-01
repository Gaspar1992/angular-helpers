import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { injectClipboard, LiveAnnouncerService } from '@angular-helpers/browser-web-apis';
import { HomeComponent } from './home.component';
import { HOME_CODE_TABS } from './config/home.config';
import { PACKAGES } from '../core/config/packages.data';
import { GENERATED_METADATA } from '../core/config/packages.generated';
import { PackageManagerService } from '../core/services/package-manager.service';

vi.mock('@angular-helpers/browser-web-apis', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@angular-helpers/browser-web-apis')>();
  return {
    ...actual,
    injectClipboard: vi.fn(),
  };
});

describe('HomeComponent', () => {
  let writeTextMock: ReturnType<typeof vi.fn>;
  let announceMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
    writeTextMock = vi.fn().mockResolvedValue(true);
    announceMock = vi.fn();
    vi.mocked(injectClipboard).mockReturnValue({
      writeText: writeTextMock,
    } as never);

    TestBed.configureTestingModule({
      imports: [HomeComponent],
      providers: [
        provideRouter([]),
        {
          provide: LiveAnnouncerService,
          useValue: { announce: announceMock, clear: vi.fn() },
        },
      ],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
    TestBed.resetTestingModule();
    window.localStorage.clear();
  });

  it('renders Angular 20-22 Ready badge, zero package pills in the hero header, and displays Get started and Explore Demos CTAs', () => {
    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges();

    const heroHeader = fixture.nativeElement.querySelector(
      '.hero-section > div > header',
    ) as HTMLElement;
    const links = Array.from(heroHeader.querySelectorAll('a')) as HTMLAnchorElement[];

    expect(heroHeader.textContent).toContain('Angular 20-22 Ready');
    expect(links).toHaveLength(2);
    expect(links[0].textContent?.trim()).toBe('Get started');
    expect(links[0].getAttribute('href')).toBe('/docs');
    expect(links[1].textContent?.trim()).toBe('Explore Demos');
    expect(links[1].getAttribute('href')).toBe('/demo');
    expect(heroHeader.querySelectorAll('app-package-icon')).toHaveLength(0);
  });

  it('has a 1-to-1 match between PACKAGES and HOME_CODE_TABS by npmPackage', () => {
    expect(HOME_CODE_TABS).toHaveLength(PACKAGES.length);

    const tabPackages = new Set(HOME_CODE_TABS.map((tab) => tab.npmPackage));
    expect(tabPackages.size).toBe(PACKAGES.length);

    for (const pkg of PACKAGES) {
      const tabIndex = HOME_CODE_TABS.findIndex((tab) => tab.npmPackage === pkg.npmPackage);
      expect(tabIndex, `Missing HOME_CODE_TABS entry for ${pkg.npmPackage}`).toBeGreaterThanOrEqual(
        0,
      );
    }
  });

  it('derives hero subheadline and packages heading counts from PACKAGES and mentions AI Utilities', async () => {
    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges();

    const deferBlocks = await fixture.getDeferBlocks();
    for (const block of deferBlocks) {
      await block.render(2);
    }
    fixture.detectChanges();

    const heroHeader = fixture.nativeElement.querySelector(
      '.hero-section > div > header',
    ) as HTMLElement;
    const heroText = heroHeader.textContent?.replace(/\s+/g, ' ') ?? '';
    expect(heroText).toContain(`${PACKAGES.length} focused, signal-first libraries`);
    expect(heroText).toContain('AI Utilities');

    const packagesTitle = fixture.nativeElement.querySelector('#packages-title') as HTMLElement;
    expect(packagesTitle.textContent?.replace(/\s+/g, ' ').trim()).toContain(
      `${PACKAGES.length} packages.`,
    );
  });

  it('synchronizes install command, View Docs link, and Try Live Demo link across all ten code tabs', () => {
    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges();

    const tabButtons = Array.from(
      fixture.nativeElement.querySelectorAll('app-code-window button[role="tab"]'),
    ) as HTMLButtonElement[];
    expect(tabButtons).toHaveLength(PACKAGES.length);

    const expected: Array<{
      title: string;
      cmd: string;
      docs: string;
      demo: string;
    }> = [
      {
        title: 'geolocation.ts',
        cmd: 'pnpm add @angular-helpers/browser-web-apis',
        docs: '/docs/browser-web-apis',
        demo: '/demo/browser-apis',
      },
      {
        title: 'security.ts',
        cmd: 'pnpm add @angular-helpers/security',
        docs: '/docs/security',
        demo: '/demo/security-signal-forms',
      },
      {
        title: 'storage.ts',
        cmd: 'pnpm add @angular-helpers/storage',
        docs: '/docs/storage',
        demo: '/demo/storage',
      },
      {
        title: 'openlayers.ts',
        cmd: 'pnpm add @angular-helpers/openlayers',
        docs: '/docs/openlayers',
        demo: '/demo/openlayers',
      },
      {
        title: 'yjs.ts',
        cmd: 'pnpm add @angular-helpers/yjs',
        docs: '/docs/yjs',
        demo: '/demo/yjs',
      },
      {
        title: 'worker-http.ts',
        cmd: 'pnpm add @angular-helpers/worker-http',
        docs: '/docs/worker-http',
        demo: '/demo/worker-http',
      },
      {
        title: 'ai.ts',
        cmd: 'pnpm add @angular-helpers/ai@next',
        docs: '/docs/ai',
        demo: '/demo/ai',
      },
      {
        title: 'core.ts',
        cmd: 'pnpm add @angular-helpers/core',
        docs: '/docs/core',
        demo: '/demo/core',
      },
      {
        title: 'testing.ts',
        cmd: 'pnpm add @angular-helpers/testing',
        docs: '/docs/testing',
        demo: '/demo/testing',
      },
      {
        title: 'schematics.ts',
        cmd: 'pnpm add @angular-helpers/schematics',
        docs: '/docs/schematics',
        demo: '/demo/schematics',
      },
    ];

    for (const [index, entry] of expected.entries()) {
      tabButtons[index].click();
      fixture.detectChanges();

      const installCode = fixture.nativeElement.querySelector(
        '[data-testid="hero-install-command"]',
      ) as HTMLElement;
      const footerLinks = Array.from(
        fixture.nativeElement.querySelectorAll('app-code-window footer a'),
      ) as HTMLAnchorElement[];
      const docsLink = footerLinks.find((a) => a.textContent?.includes('View Docs'));
      const demoLink = footerLinks.find((a) => a.textContent?.includes('Try Live Demo'));

      expect(tabButtons[index].textContent?.trim()).toBe(entry.title);
      expect(installCode.textContent?.trim()).toBe(entry.cmd);
      expect(docsLink?.getAttribute('href')).toBe(entry.docs);
      expect(demoLink?.getAttribute('href')).toBe(entry.demo);
    }
  });

  it('updates install command when switching package managers and persists via PackageManagerService', () => {
    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges();

    const pmService = TestBed.inject(PackageManagerService);
    const pmButtons = Array.from(
      fixture.nativeElement.querySelectorAll('[aria-label="Package manager"] button'),
    ) as HTMLButtonElement[];
    const tabButtons = Array.from(
      fixture.nativeElement.querySelectorAll('app-code-window button[role="tab"]'),
    ) as HTMLButtonElement[];

    // Switch to security.ts tab
    tabButtons[1].click();
    fixture.detectChanges();

    // Switch to ng add
    const ngAddBtn = pmButtons.find((b) => b.textContent?.trim() === 'ng add') as HTMLButtonElement;
    ngAddBtn.click();
    fixture.detectChanges();

    const installCode = fixture.nativeElement.querySelector(
      '[data-testid="hero-install-command"]',
    ) as HTMLElement;
    expect(installCode.textContent?.trim()).toBe('ng add @angular-helpers/security');
    expect(pmService.current()).toBe('ng add');
    expect(window.localStorage.getItem('ah-preferred-pm')).toBe('ng add');

    // Switch to npm
    const npmBtn = pmButtons.find((b) => b.textContent?.trim() === 'npm') as HTMLButtonElement;
    npmBtn.click();
    fixture.detectChanges();

    expect(installCode.textContent?.trim()).toBe('npm install @angular-helpers/security');
    expect(pmService.current()).toBe('npm');
    expect(window.localStorage.getItem('ah-preferred-pm')).toBe('npm');

    // Switch to bun
    const bunBtn = pmButtons.find((b) => b.textContent?.trim() === 'bun') as HTMLButtonElement;
    bunBtn.click();
    fixture.detectChanges();

    expect(installCode.textContent?.trim()).toBe('bun add @angular-helpers/security');
    expect(pmService.current()).toBe('bun');
    expect(window.localStorage.getItem('ah-preferred-pm')).toBe('bun');
  });

  it('delegates copyInstallCommand to injectClipboard(), awaits result, and announces success without browser clipboard globals', async () => {
    const originalClipboard = navigator.clipboard;
    Object.defineProperty(navigator, 'clipboard', {
      value: undefined,
      configurable: true,
    });

    try {
      const fixture = TestBed.createComponent(HomeComponent);
      fixture.detectChanges();

      const copyBtn = fixture.nativeElement.querySelector(
        'button[aria-label="Copy install command"]',
      ) as HTMLButtonElement;
      expect(copyBtn).toBeTruthy();

      await fixture.componentInstance.copyInstallCommand();
      fixture.detectChanges();

      expect(writeTextMock).toHaveBeenCalledWith('pnpm add @angular-helpers/browser-web-apis');
      expect(announceMock).toHaveBeenCalledWith('pnpm install command copied to clipboard');
      expect(copyBtn.getAttribute('aria-label')).toBe('Copied install command');

      vi.advanceTimersByTime(1800);
      fixture.detectChanges();
      expect(copyBtn.getAttribute('aria-label')).toBe('Copy install command');
    } finally {
      Object.defineProperty(navigator, 'clipboard', {
        value: originalClipboard,
        configurable: true,
      });
    }
  });

  it('shows failure state and announces failure when injectClipboard().writeText() fails', async () => {
    writeTextMock.mockResolvedValue(false);

    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges();

    const copyBtn = fixture.nativeElement.querySelector(
      'button[aria-label="Copy install command"]',
    ) as HTMLButtonElement;

    await fixture.componentInstance.copyInstallCommand();
    fixture.detectChanges();

    expect(writeTextMock).toHaveBeenCalledWith('pnpm add @angular-helpers/browser-web-apis');
    expect(announceMock).toHaveBeenCalledWith('Failed to copy pnpm install command to clipboard');
    expect(copyBtn.getAttribute('aria-label')).toBe('Copy failed for install command');
    expect(copyBtn.textContent?.trim()).toBe('Copy failed');
  });

  it('renders the UI Thread to Web Worker diagram only on the worker-http Bento card', async () => {
    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges();

    const deferBlocks = await fixture.getDeferBlocks();
    for (const block of deferBlocks) {
      await block.render(2);
    }
    fixture.detectChanges();

    const diagrams = fixture.nativeElement.querySelectorAll('[data-testid="worker-http-diagram"]');
    expect(diagrams).toHaveLength(1);

    const card = diagrams[0].closest('.demo-card') as HTMLElement;
    expect(card.textContent).toContain('worker-http');
    expect(card.textContent).not.toContain('browser-web-apis');
  });

  it('renders only one set of package Docs and Demo links in the hero showcase column and syncs all ten dropdown packages with code tabs', () => {
    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges();

    const showcaseColumn = fixture.nativeElement.querySelector(
      '.hero-section .max-width-container > div',
    ) as HTMLElement;
    const showcaseLinks = Array.from(showcaseColumn.querySelectorAll('a')) as HTMLAnchorElement[];
    expect(showcaseLinks.map((a) => a.textContent?.trim())).toEqual([
      'View Docs',
      'Try Live Demo→',
    ]);
    expect(showcaseLinks.filter((a) => a.textContent?.trim() === 'Read Docs')).toHaveLength(0);

    const select = fixture.nativeElement.querySelector(
      'app-package-manager-switcher select[aria-label="Select package"]',
    ) as HTMLSelectElement;
    expect(select).toBeTruthy();

    const packagesToCheck = [
      {
        npmPackage: '@angular-helpers/security',
        tabTitle: 'security.ts',
        docsHref: '/docs/security',
        demoHref: '/demo/security-signal-forms',
      },
      {
        npmPackage: '@angular-helpers/worker-http',
        tabTitle: 'worker-http.ts',
        docsHref: '/docs/worker-http',
        demoHref: '/demo/worker-http',
      },
      {
        npmPackage: '@angular-helpers/ai',
        tabTitle: 'ai.ts',
        docsHref: '/docs/ai',
        demoHref: '/demo/ai',
      },
      {
        npmPackage: '@angular-helpers/core',
        tabTitle: 'core.ts',
        docsHref: '/docs/core',
        demoHref: '/demo/core',
      },
      {
        npmPackage: '@angular-helpers/testing',
        tabTitle: 'testing.ts',
        docsHref: '/docs/testing',
        demoHref: '/demo/testing',
      },
      {
        npmPackage: '@angular-helpers/schematics',
        tabTitle: 'schematics.ts',
        docsHref: '/docs/schematics',
        demoHref: '/demo/schematics',
      },
    ];

    const installCode = fixture.nativeElement.querySelector(
      '[data-testid="hero-install-command"]',
    ) as HTMLElement;

    for (const pkg of packagesToCheck) {
      select.value = pkg.npmPackage;
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();

      const expectedInstall =
        pkg.npmPackage === '@angular-helpers/ai'
          ? `pnpm add ${pkg.npmPackage}@next`
          : `pnpm add ${pkg.npmPackage}`;
      expect(installCode.textContent?.trim()).toBe(expectedInstall);
      const activeTab = Array.from(
        fixture.nativeElement.querySelectorAll<HTMLButtonElement>(
          'app-code-window button[role="tab"]',
        ),
      ).find((b) => b.textContent?.trim() === pkg.tabTitle);
      expect(activeTab?.getAttribute('aria-selected')).toBe('true');

      const footerLinks = Array.from(
        fixture.nativeElement.querySelectorAll('app-code-window footer a'),
      ) as HTMLAnchorElement[];
      expect(
        footerLinks.find((a) => a.textContent?.includes('View Docs'))?.getAttribute('href'),
      ).toBe(pkg.docsHref);
      const demoLink = footerLinks.find((a) => a.textContent?.includes('Try Live Demo'));
      expect(demoLink?.getAttribute('href')).toBe(pkg.demoHref);
    }
  });

  it('renders verifiable package facts in the bottom CTA without unverified adoption claims', async () => {
    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges();

    const deferBlocks = await fixture.getDeferBlocks();
    for (const block of deferBlocks) {
      await block.render(2);
    }
    fixture.detectChanges();

    const ctaSection = fixture.nativeElement.querySelector(
      'section[aria-labelledby="cta-title"]',
    ) as HTMLElement;
    expect(ctaSection).toBeTruthy();

    const text = ctaSection.textContent?.replace(/\s+/g, ' ') ?? '';
    expect(text).toContain(`${PACKAGES.length} MIT-licensed libraries`);
    expect(text).toContain(
      `${GENERATED_METADATA.browserWebApis.serviceCount} Browser API services`,
    );
    expect(text).toContain(`${GENERATED_METADATA.browserWebApis.injectFnCount} signal primitives`);
    expect(text).toContain('Angular 20-22');
    expect(text).not.toContain('Join hundreds of developers');
  });

  it('renders single-line tag chips, semantic bulleted highlights, and featured 2-column highlights panel', async () => {
    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges();

    const deferBlocks = await fixture.getDeferBlocks();
    for (const block of deferBlocks) {
      await block.render(2);
    }
    fixture.detectChanges();

    const featuredCard = fixture.nativeElement.querySelector(
      '[data-testid="featured-package-card"]',
    ) as HTMLElement;
    expect(featuredCard).toBeTruthy();

    const featuredTags = Array.from(
      featuredCard.querySelectorAll('[data-testid="package-tag"]'),
    ).map((el) => el.textContent?.trim());
    expect(featuredTags).toContain('Signals');
    expect(featuredTags.length).toBe(2);

    const featuredPanel = featuredCard.querySelector(
      '[data-testid="featured-highlights-panel"]',
    ) as HTMLElement;
    expect(featuredPanel).toBeTruthy();
    expect(featuredPanel.querySelector('h4')?.textContent?.trim()).toBe('Included services');
    expect(featuredPanel.querySelectorAll('ul > li')).toHaveLength(5);
    expect(featuredCard.querySelector('[data-testid="highlights-toggle"]')).toBeNull();

    const npmBadges = fixture.nativeElement.querySelectorAll('[data-testid="package-npm-badge"]');
    expect(npmBadges).toHaveLength(PACKAGES.length);

    const highlightLists = fixture.nativeElement.querySelectorAll(
      'ul[data-testid="package-highlights"]',
    );
    expect(highlightLists).toHaveLength(PACKAGES.length);
  });

  it('shows 3 highlights by default on standard cards and expands/collapses via accessible toggle', async () => {
    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges();

    const deferBlocks = await fixture.getDeferBlocks();
    for (const block of deferBlocks) {
      await block.render(2);
    }
    fixture.detectChanges();

    const standardCards = Array.from(
      fixture.nativeElement.querySelectorAll('[data-testid="package-card"]'),
    ) as HTMLElement[];
    expect(standardCards).toHaveLength(PACKAGES.length - 1);

    // security card has 6 highlights -> shows 3 initially and a "+3 more highlights" toggle
    const securityCard = standardCards.find((card) =>
      card.querySelector('h3')?.textContent?.includes('security'),
    ) as HTMLElement;
    expect(securityCard).toBeTruthy();
    expect(securityCard.querySelectorAll('ul > li')).toHaveLength(3);

    const toggleBtn = securityCard.querySelector(
      '[data-testid="highlights-toggle"]',
    ) as HTMLButtonElement;
    expect(toggleBtn).toBeTruthy();
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
    expect(toggleBtn.getAttribute('aria-controls')).toBe('highlights-security');
    expect(toggleBtn.textContent?.trim()).toBe('+3 more highlights');

    toggleBtn.click();
    fixture.detectChanges();

    expect(securityCard.querySelectorAll('ul > li')).toHaveLength(6);
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');
    expect(toggleBtn.textContent?.trim()).toBe('Show fewer highlights');

    toggleBtn.click();
    fixture.detectChanges();

    expect(securityCard.querySelectorAll('ul > li')).toHaveLength(3);
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');

    // schematics card has exactly 3 highlights -> no toggle button rendered
    const schematicsCard = standardCards.find((card) =>
      card.querySelector('h3')?.textContent?.includes('schematics'),
    ) as HTMLElement;
    expect(schematicsCard).toBeTruthy();
    expect(schematicsCard.querySelectorAll('ul > li')).toHaveLength(3);
    expect(schematicsCard.querySelector('[data-testid="highlights-toggle"]')).toBeNull();
  });

  it('switches code snippet, footer links, and install command bar when selecting a hidden tab from the code window overflow menu', () => {
    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges();

    const tabsEl = fixture.nativeElement.querySelector('app-code-window .code-tabs') as HTMLElement;
    Object.defineProperty(tabsEl, 'scrollWidth', { value: 919, configurable: true });
    Object.defineProperty(tabsEl, 'clientWidth', { value: 521, configurable: true });
    Object.defineProperty(tabsEl, 'scrollLeft', { value: 0, configurable: true });
    tabsEl.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(16);
    fixture.detectChanges();

    const triggerBtn = fixture.nativeElement.querySelector(
      'app-code-window [data-testid="tabs-overflow-trigger"]',
    ) as HTMLButtonElement;
    expect(triggerBtn).toBeTruthy();
    expect(triggerBtn.textContent?.trim()).toBe('+4');
    expect(triggerBtn.getAttribute('aria-label')).toBe(
      `+4 more code tabs, show all ${PACKAGES.length}`,
    );

    triggerBtn.click();
    fixture.detectChanges();

    const menuItems = Array.from(
      fixture.nativeElement.querySelectorAll(
        'app-code-window [data-testid="tabs-overflow-menu"] button[role="menuitem"]',
      ),
    ) as HTMLButtonElement[];
    expect(menuItems).toHaveLength(PACKAGES.length);

    const schematicsItem = menuItems.find(
      (item) => item.textContent?.trim() === 'schematics.ts',
    ) as HTMLButtonElement;
    expect(schematicsItem).toBeTruthy();

    schematicsItem.click();
    fixture.detectChanges();

    const installCode = fixture.nativeElement.querySelector(
      '[data-testid="hero-install-command"]',
    ) as HTMLElement;
    expect(installCode.textContent?.trim()).toBe('pnpm add @angular-helpers/schematics');

    const activeTab = fixture.nativeElement.querySelector(
      'app-code-window button[role="tab"][aria-selected="true"]',
    ) as HTMLButtonElement;
    expect(activeTab.textContent?.trim()).toBe('schematics.ts');

    const footerLinks = Array.from(
      fixture.nativeElement.querySelectorAll('app-code-window footer a'),
    ) as HTMLAnchorElement[];
    expect(
      footerLinks.find((a) => a.textContent?.includes('View Docs'))?.getAttribute('href'),
    ).toBe('/docs/schematics');
    expect(
      footerLinks.find((a) => a.textContent?.includes('Try Live Demo'))?.getAttribute('href'),
    ).toBe('/demo/schematics');
  });

  it('renders a copy-install pill on all package cards synced with PackageManagerService and announces copy feedback', async () => {
    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges();

    const deferBlocks = await fixture.getDeferBlocks();
    for (const block of deferBlocks) {
      await block.render(2);
    }
    fixture.detectChanges();

    const copyPills = Array.from(
      fixture.nativeElement.querySelectorAll('[data-testid="package-copy-install"]'),
    ) as HTMLButtonElement[];
    expect(copyPills).toHaveLength(PACKAGES.length);

    const featuredCard = fixture.nativeElement.querySelector(
      '[data-testid="featured-package-card"]',
    ) as HTMLElement;
    expect(featuredCard.textContent).toContain('+31 more');
    expect(featuredCard.textContent).not.toContain('+28 more');

    const firstPill = copyPills[0];
    expect(firstPill.classList.contains('min-h-11')).toBe(true);
    expect(firstPill.textContent).toContain('pnpm add @angular-helpers/browser-web-apis');

    // Switch package manager and verify all card pills update
    const pmService = TestBed.inject(PackageManagerService);
    pmService.setPackageManager('npm');
    fixture.detectChanges();

    expect(firstPill.textContent).toContain('npm install @angular-helpers/browser-web-apis');

    firstPill.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(writeTextMock).toHaveBeenCalledWith('npm install @angular-helpers/browser-web-apis');
    expect(announceMock).toHaveBeenCalledWith(
      'Install command for Browser Web APIs copied to clipboard',
    );
    expect(firstPill.textContent).toContain('Copied!');

    vi.advanceTimersByTime(2000);
    fixture.detectChanges();
    expect(firstPill.textContent).not.toContain('Copied!');
  });

  it('renders and copies @next install command and shows a compact @next badge only on next-channel package cards', async () => {
    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges();

    const deferBlocks = await fixture.getDeferBlocks();
    for (const block of deferBlocks) {
      await block.render(2);
    }
    fixture.detectChanges();

    const channelBadges = fixture.nativeElement.querySelectorAll(
      '[data-testid="package-channel-badge"]',
    ) as NodeListOf<HTMLElement>;
    expect(channelBadges).toHaveLength(1);
    expect(channelBadges[0].textContent?.trim()).toBe('@next');

    const aiCard = Array.from(
      fixture.nativeElement.querySelectorAll('[data-testid="package-card"]'),
    ).find((card) =>
      (card as HTMLElement).querySelector('[data-testid="package-channel-badge"]'),
    ) as HTMLElement;
    expect(aiCard).toBeTruthy();

    const aiPill = aiCard.querySelector(
      '[data-testid="package-copy-install"]',
    ) as HTMLButtonElement;
    expect(aiPill.querySelector('[data-testid="package-npm-badge"]')?.textContent?.trim()).toBe(
      'pnpm add @angular-helpers/ai@next',
    );
    expect(aiPill.getAttribute('title')).toBe('pnpm add @angular-helpers/ai@next');

    aiPill.click();
    await Promise.resolve();
    fixture.detectChanges();
    expect(writeTextMock).toHaveBeenCalledWith('pnpm add @angular-helpers/ai@next');
  });

  it('renders monochrome inline SVG play icons on package card Live Demo links without raw play or stop glyphs', async () => {
    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges();

    const deferBlocks = await fixture.getDeferBlocks();
    for (const block of deferBlocks) {
      await block.render(2);
    }
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.textContent).not.toMatch(/[\u25b6\u23f9]/);

    const cardDemoLinks = Array.from(
      host.querySelectorAll<HTMLAnchorElement>(
        '[data-testid="featured-package-card"] a, [data-testid="package-card"] a',
      ),
    ).filter((link) => link.textContent?.trim() === 'Live Demo');

    const expectedDemoCount = PACKAGES.filter((pkg) => Boolean(pkg.demoLink)).length;
    expect(cardDemoLinks).toHaveLength(expectedDemoCount);

    for (const link of cardDemoLinks) {
      const icon = link.querySelector('svg[aria-hidden="true"]');
      expect(icon).toBeTruthy();
      expect(icon?.classList.contains('fill-current')).toBe(true);
      expect(icon?.classList.contains('shrink-0')).toBe(true);
      expect(link.textContent).not.toMatch(/[\u25b6\u23f9]/);
    }
  });

  it('spans browser-web-apis and schematics across both columns at @2xl and renders schematics as a two-column tooling banner', async () => {
    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges();

    const deferBlocks = await fixture.getDeferBlocks();
    for (const block of deferBlocks) {
      await block.render(2);
    }
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const featuredCard = host.querySelector<HTMLElement>('[data-testid="featured-package-card"]');
    expect(featuredCard).toBeTruthy();
    expect(featuredCard?.parentElement?.classList.contains('@2xl:col-span-2')).toBe(true);

    const standardCards = Array.from(
      host.querySelectorAll<HTMLElement>('[data-testid="package-card"]'),
    );
    const schematicsCard = standardCards.find((card) =>
      card.querySelector('h3')?.textContent?.includes('schematics'),
    );
    expect(schematicsCard).toBeTruthy();
    expect(schematicsCard?.parentElement?.classList.contains('@2xl:col-span-2')).toBe(true);

    const middleCards = standardCards.filter((card) => card !== schematicsCard);
    expect(middleCards).toHaveLength(PACKAGES.length - 2);
    for (const card of middleCards) {
      expect(card.parentElement?.classList.contains('@2xl:col-span-2')).toBe(false);
    }

    const schematicsInnerGrid = schematicsCard?.firstElementChild as HTMLElement | null;
    expect(schematicsInnerGrid?.classList.contains('grid-cols-1')).toBe(true);
    expect(schematicsInnerGrid?.classList.contains('@2xl:grid-cols-2')).toBe(true);

    const schematicsPanel = schematicsCard?.querySelector<HTMLElement>(
      '[data-testid="schematics-highlights-panel"]',
    );
    expect(schematicsPanel).toBeTruthy();
    expect(schematicsPanel?.querySelector('h4')?.textContent?.trim()).toBe('Included schematics');
    expect(schematicsPanel?.querySelectorAll('ul > li')).toHaveLength(3);

    const schematicsFooter = schematicsCard?.querySelector<HTMLElement>(
      '[data-testid="schematics-card-footer"]',
    );
    expect(schematicsFooter).toBeTruthy();
    expect(
      schematicsPanel!.compareDocumentPosition(schematicsFooter!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('places featured-package-card action links after featured-highlights-panel in DOM order', async () => {
    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges();

    const deferBlocks = await fixture.getDeferBlocks();
    for (const block of deferBlocks) {
      await block.render(2);
    }
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const featuredCard = host.querySelector<HTMLElement>('[data-testid="featured-package-card"]');
    const highlightsPanel = featuredCard?.querySelector<HTMLElement>(
      '[data-testid="featured-highlights-panel"]',
    );
    const footer = featuredCard?.querySelector<HTMLElement>('[data-testid="featured-card-footer"]');

    expect(highlightsPanel).toBeTruthy();
    expect(footer).toBeTruthy();
    expect(footer?.textContent).toContain('Explore documentation');
    expect(footer?.textContent).toContain('Live Demo');
    expect(
      highlightsPanel!.compareDocumentPosition(footer!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});
