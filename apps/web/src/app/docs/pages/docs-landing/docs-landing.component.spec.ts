import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DocsLandingComponent } from './docs-landing.component';
import { DOCS_NAV_LIBRARIES } from '../../config/docs-nav.data';
import { DocsMarkdownService } from '../../services/docs-markdown.service';
import { AngularVersion, DocsVersionService } from '../../services/docs-version.service';
import { AnalyticsService } from '../../../core/services/analytics.service';
import { PACKAGES } from '../../../core/config/packages.data';

const DOCUMENTED_PACKAGES = PACKAGES.filter((pkg) =>
  DOCS_NAV_LIBRARIES.some((lib) => lib.id === pkg.name),
);

vi.mock('@angular-helpers/browser-web-apis', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@angular-helpers/browser-web-apis')>();
  return {
    ...actual,
    injectClipboard: vi.fn(),
  };
});

import { injectClipboard, LiveAnnouncerService } from '@angular-helpers/browser-web-apis';

describe('DocsLandingComponent', () => {
  let fixture: ComponentFixture<DocsLandingComponent>;
  let writeTextMock: ReturnType<typeof vi.fn>;
  let announceMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    window.localStorage.clear();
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

    await TestBed.configureTestingModule({
      imports: [DocsLandingComponent],
      providers: [
        provideRouter([]),
        {
          provide: LiveAnnouncerService,
          useValue: { announce: announceMock },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DocsLandingComponent);
    fixture.detectChanges();
  });

  it('renders app.config.ts using app-code-block with language badge and copy button', () => {
    const el = fixture.nativeElement as HTMLElement;
    const codeBlock = el.querySelector('app-code-block');
    expect(codeBlock).toBeTruthy();
    expect(codeBlock?.textContent).toContain('TypeScript');
    expect(codeBlock?.textContent).toContain('app.config.ts');
    expect(codeBlock?.textContent).toContain('provideBrowserWebApis()');
  });

  it('gives each package card a non-nested copy button backed by injectClipboard()', async () => {
    const el = fixture.nativeElement as HTMLElement;
    const cards = Array.from(el.querySelectorAll('article'));
    expect(cards.length).toBe(DOCUMENTED_PACKAGES.length);

    // Ensure no button is nested inside an anchor tag (WCAG / Axe compliance)
    const nestedButtons = el.querySelectorAll('a button');
    expect(nestedButtons.length).toBe(0);

    const firstCopyBtn = cards[0].querySelector(
      'button[type="button"]',
    ) as HTMLButtonElement | null;
    expect(firstCopyBtn).toBeTruthy();
    expect(firstCopyBtn?.textContent?.trim()).toBe('Copy');

    const analytics = TestBed.inject(AnalyticsService);
    const trackEventSpy = vi.spyOn(analytics, 'trackEvent');

    firstCopyBtn?.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(writeTextMock).toHaveBeenCalledWith('pnpm add @angular-helpers/core');
    expect(firstCopyBtn?.textContent?.trim()).toBe('Copied!');
    expect(announceMock).toHaveBeenCalledWith(expect.stringContaining('Core Foundation'));
    expect(trackEventSpy).toHaveBeenCalledWith('copy_install_command', {
      package: '@angular-helpers/core',
      package_manager: 'pnpm',
      source: 'docs-landing',
    });
  });

  it('updates package card commands when switching package manager to ng add', async () => {
    const el = fixture.nativeElement as HTMLElement;
    const ngAddTab = Array.from(
      el.querySelectorAll<HTMLButtonElement>('app-package-manager-switcher button[role="tab"]'),
    ).find((btn) => btn.textContent?.trim() === 'ng add');
    expect(ngAddTab).toBeTruthy();

    ngAddTab?.click();
    fixture.detectChanges();

    const firstCard = el.querySelector('article') as HTMLElement;
    expect(firstCard.querySelector('code')?.textContent?.trim()).toBe(
      'ng add @angular-helpers/core',
    );

    const firstCopyBtn = firstCard.querySelector('button[type="button"]') as HTMLButtonElement;
    firstCopyBtn.click();
    await Promise.resolve();
    expect(writeTextMock).toHaveBeenCalledWith('ng add @angular-helpers/core');

    // Repeated copy while timer is active clears previous timer, and destroy cleans up pending timer
    firstCopyBtn.click();
    await Promise.resolve();
    fixture.detectChanges();
    expect(firstCopyBtn.textContent?.trim()).toBe('Copied!');
    expect(() => fixture.destroy()).not.toThrow();
  });

  it('registers structured landing page Markdown with DocsMarkdownService and clears on destroy', () => {
    const markdownService = TestBed.inject(DocsMarkdownService);
    const md = markdownService.toMarkdown('https://example.com/docs');

    expect(md).toContain('# Documentation');
    expect(md).toContain('@angular-helpers/browser-web-apis');
    expect(md).toContain('app.config.ts');

    fixture.destroy();
    expect(markdownService.currentPage()).toBeNull();
  });

  it('uses a two-column desktop grid, wider switcher wrapper, and non-truncated scrollable card commands in catalog order', () => {
    const el = fixture.nativeElement as HTMLElement;

    const switcherWrapper = el.querySelector('app-package-manager-switcher')?.parentElement;
    expect(switcherWrapper?.classList.contains('max-w-4xl')).toBe(true);
    expect(switcherWrapper?.classList.contains('max-w-3xl')).toBe(false);

    const grid = el.querySelector('section[aria-labelledby="packages-title"]');
    expect(grid?.classList.contains('md:grid-cols-2')).toBe(true);
    expect(grid?.classList.contains('lg:grid-cols-3')).toBe(false);
    expect(grid?.classList.contains('gap-6')).toBe(true);

    const cards = Array.from(el.querySelectorAll('article'));
    expect(cards[0].querySelector('h3')?.textContent?.trim()).toBe('Core Foundation');
    expect(cards[1].querySelector('h3')?.textContent?.trim()).toBe('Browser Web APIs');

    for (const card of cards) {
      expect(card.classList.contains('p-5')).toBe(true);
      expect(card.classList.contains('sm:p-6')).toBe(true);
      expect(card.classList.contains('sm:p-10')).toBe(false);

      const code = card.querySelector('code');
      expect(code).toBeTruthy();
      expect(code?.classList.contains('truncate')).toBe(false);
      expect(code?.classList.contains('overflow-x-auto')).toBe(true);
      expect(code?.classList.contains('whitespace-nowrap')).toBe(true);
      expect(code?.classList.contains('flex-1')).toBe(true);
    }
  });

  it('renders a Getting Started callout banner above the package grid and npmjs.com links on every package card', () => {
    const el = fixture.nativeElement as HTMLElement;
    const banner = el.querySelector('[data-testid="getting-started-banner"]');
    expect(banner).toBeTruthy();
    const bannerLink = banner?.querySelector<HTMLAnchorElement>('a[href="/docs/getting-started"]');
    expect(bannerLink).toBeTruthy();

    const cards = Array.from(el.querySelectorAll('article'));
    expect(cards.length).toBe(DOCUMENTED_PACKAGES.length);
    for (const card of cards) {
      const npmLink = card.querySelector<HTMLAnchorElement>(
        'a[href^="https://www.npmjs.com/package/@angular-helpers/"]',
      );
      expect(npmLink).toBeTruthy();
      expect(npmLink?.getAttribute('target')).toBe('_blank');
      expect(npmLink?.getAttribute('rel')).toBe('noopener noreferrer');
    }

    // Ensure no anchor is nested inside another anchor (WCAG / Axe compliance)
    expect(el.querySelectorAll('a a').length).toBe(0);
  });

  it('renders a prominent link to /docs/api in the hero header', () => {
    const el = fixture.nativeElement as HTMLElement;
    const explorerLink = el.querySelector(
      '[data-testid="docs-landing-api-explorer-link"]',
    ) as HTMLAnchorElement | null;
    const expectedV22ApiCount = DOCS_NAV_LIBRARIES.flatMap((lib) =>
      lib.sections.flatMap((section) => section.items),
    ).length;
    expect(explorerLink).toBeTruthy();
    expect(explorerLink?.getAttribute('href')).toBe('/docs/api');
    expect(explorerLink?.textContent).toContain(
      `Explore API Catalog (${expectedV22ApiCount} APIs)`,
    );
  });

  it('reactively filters to 8 packages and 111 APIs without Yjs CRDT or Testing under Angular v21', () => {
    const versionService = TestBed.inject(DocsVersionService);
    versionService.setVersion(AngularVersion.v21);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const explorerLink = el.querySelector(
      '[data-testid="docs-landing-api-explorer-link"]',
    ) as HTMLAnchorElement | null;
    expect(explorerLink?.textContent).toContain('Explore API Catalog (111 APIs)');

    const cards = Array.from(el.querySelectorAll('article'));
    expect(cards.length).toBe(8);

    const titles = cards.map((card) => card.querySelector('h3')?.textContent?.trim());
    expect(titles).not.toContain('Yjs CRDT');
    expect(titles).not.toContain('Testing Utilities');

    const markdownService = TestBed.inject(DocsMarkdownService);
    const md = markdownService.toMarkdown('https://example.com/docs?v=21');
    expect(md).not.toContain('@angular-helpers/yjs');
    expect(md).not.toContain('@angular-helpers/testing');
  });

  it('scopes API Explorer CTA and package card links to ?v= only and strips route-local query params', async () => {
    const { Router } = await import('@angular/router');
    const router = TestBed.inject(Router);
    await router.navigateByUrl(
      '/?tab=example&variant=fn&q=http&pkg=core&fn=1&exp=1&sort=name&v=21',
    );
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const explorerLink = el.querySelector<HTMLAnchorElement>(
      '[data-testid="docs-landing-api-explorer-link"]',
    );
    const packageLinks = Array.from(el.querySelectorAll<HTMLAnchorElement>('article > a'));

    expect(explorerLink?.getAttribute('href')).toBe('/docs/api?v=21');
    expect(packageLinks.length).toBeGreaterThan(0);
    expect(packageLinks.length).toBeLessThanOrEqual(PACKAGES.length);
    for (const link of packageLinks) {
      expect(link.getAttribute('href')).toMatch(/^\/docs\/[^?]+\?v=21$/);
    }

    // Without ?v=, links omit query strings even when route-local params are present
    await router.navigateByUrl('/?tab=example&variant=fn&q=http');
    fixture.detectChanges();

    expect(explorerLink?.getAttribute('href')).toBe('/docs/api');
    for (const link of packageLinks) {
      expect(link.getAttribute('href')).not.toContain('?');
    }
  });

  it('renders Explore documentation and Live Demo links matching pkg.demoLink on all 9 package cards', () => {
    const el = fixture.nativeElement as HTMLElement;
    const cards = Array.from(el.querySelectorAll('article'));
    expect(cards).toHaveLength(DOCUMENTED_PACKAGES.length);

    const demoLinks = Array.from(
      el.querySelectorAll<HTMLAnchorElement>('[data-testid="docs-card-demo-link"]'),
    );
    const docsLinks = Array.from(
      el.querySelectorAll<HTMLAnchorElement>('[data-testid="docs-card-docs-link"]'),
    );

    expect(demoLinks).toHaveLength(DOCUMENTED_PACKAGES.length);
    expect(docsLinks).toHaveLength(DOCUMENTED_PACKAGES.length);

    const expectedByTitle = new Map(PACKAGES.map((pkg) => [pkg.title ?? pkg.name, pkg]));

    for (const card of cards) {
      const title = card.querySelector('h3')?.textContent?.trim() ?? '';
      const pkg = expectedByTitle.get(title);
      expect(pkg).toBeTruthy();

      const docsLink = card.querySelector<HTMLAnchorElement>('[data-testid="docs-card-docs-link"]');
      const demoLink = card.querySelector<HTMLAnchorElement>('[data-testid="docs-card-demo-link"]');

      expect(docsLink?.getAttribute('href')).toBe(pkg?.docsLink);
      expect(docsLink?.textContent).toContain('Explore documentation');
      expect(docsLink?.classList.contains('min-h-11')).toBe(true);

      expect(demoLink?.getAttribute('href')).toBe(pkg?.demoLink);
      expect(demoLink?.textContent).toContain('Live Demo');
      expect(demoLink?.classList.contains('min-h-11')).toBe(true);
    }
  });

  it('renders and copies @next install command and shows a compact @next badge only on next-channel package cards', async () => {
    const el = fixture.nativeElement as HTMLElement;
    const channelBadges = el.querySelectorAll<HTMLElement>(
      '[data-testid="docs-package-channel-badge"]',
    );
    expect(channelBadges).toHaveLength(1);
    expect(channelBadges[0].textContent?.trim()).toBe('@next');

    const aiCard = Array.from(el.querySelectorAll('article')).find((card) =>
      card.querySelector('[data-testid="docs-package-channel-badge"]'),
    ) as HTMLElement;
    expect(aiCard).toBeTruthy();
    expect(aiCard.querySelector('code')?.textContent?.trim()).toBe(
      'pnpm add @angular-helpers/ai@next',
    );

    const copyBtn = aiCard.querySelector('button[type="button"]') as HTMLButtonElement;
    copyBtn.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(writeTextMock).toHaveBeenCalledWith('pnpm add @angular-helpers/ai@next');
  });

  it('renders monochrome inline SVG play icons on package card Live Demo links without raw play or stop glyphs', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).not.toMatch(/[\u25b6\u23f9]/);

    const demoLinks = Array.from(
      el.querySelectorAll<HTMLAnchorElement>('[data-testid="docs-card-demo-link"]'),
    );
    expect(demoLinks).toHaveLength(DOCUMENTED_PACKAGES.length);

    for (const link of demoLinks) {
      const icon = link.querySelector('svg[aria-hidden="true"]');
      expect(icon).toBeTruthy();
      expect(icon?.classList.contains('fill-current')).toBe(true);
      expect(icon?.classList.contains('shrink-0')).toBe(true);
      expect(link.textContent?.trim()).toBe('Live Demo');
      expect(link.textContent).not.toMatch(/[\u25b6\u23f9]/);
    }
  });
});
