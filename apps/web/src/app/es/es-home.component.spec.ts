import { Component, DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Meta } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { injectClipboard, LiveAnnouncerService } from '@angular-helpers/browser-web-apis';
import { LocaleService, SPANISH_ORIGIN_STORAGE_KEY } from '../core/services/locale.service';
import { EsHomeComponent } from './es-home.component';
import { ES_PACKAGES, README_ES_GITHUB_URL } from './es-packages.data';
import { formatPackageWithChannel, getPackageReleaseChannel } from '../core/config/release-channel';

vi.mock('@angular-helpers/browser-web-apis', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@angular-helpers/browser-web-apis')>();
  return {
    ...actual,
    injectClipboard: vi.fn(),
  };
});

@Component({ template: '' })
class DummyRouteComponent {}

describe('EsHomeComponent', () => {
  let writeTextMock: ReturnType<typeof vi.fn>;
  let announceMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    writeTextMock = vi.fn().mockResolvedValue(true);
    announceMock = vi.fn();
    vi.mocked(injectClipboard).mockReturnValue({
      writeText: writeTextMock,
    } as never);

    TestBed.configureTestingModule({
      imports: [EsHomeComponent],
      providers: [
        provideRouter([
          { path: '', component: DummyRouteComponent },
          { path: 'es', component: DummyRouteComponent },
        ]),
        {
          provide: LiveAnnouncerService,
          useValue: { announce: announceMock, clear: vi.fn() },
        },
      ],
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
    TestBed.resetTestingModule();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('sets Spanish SEO metadata including lang="es", og:locale="es_ES", canonical /es, and hreflang links', () => {
    const fixture = TestBed.createComponent(EsHomeComponent);
    fixture.detectChanges();

    const doc = TestBed.inject(DOCUMENT);
    const meta = TestBed.inject(Meta);

    expect(doc.documentElement.getAttribute('lang')).toBe('es');
    expect(meta.getTag('property="og:locale"')?.content).toBe('es_ES');
    expect(meta.getTag('property="og:url"')?.content).toBe(
      'https://gaspar1992.github.io/angular-helpers/es',
    );
    expect(meta.getTag('property="og:image"')?.content).toBe(
      'https://gaspar1992.github.io/angular-helpers/og-card-es.png',
    );
    expect(meta.getTag('name="twitter:image"')?.content).toBe(
      'https://gaspar1992.github.io/angular-helpers/og-card-es.png',
    );
    expect(meta.getTag('property="og:image:width"')?.content).toBe('1200');
    expect(meta.getTag('property="og:image:height"')?.content).toBe('627');
    expect(meta.getTag('property="og:image:alt"')?.content).toContain('Angular Helpers');
    expect(meta.getTag('property="og:image:alt"')?.content).toContain(
      `${ES_PACKAGES.length} librerías`,
    );
    const keywords = meta.getTag('name="keywords"')?.content ?? '';
    expect(keywords).toContain('IA');
    expect(keywords).toContain('Prompt API');
    expect(keywords).toContain('WebMCP');
    expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
      'https://gaspar1992.github.io/angular-helpers/es',
    );

    const alternates = Array.from(
      doc.head.querySelectorAll<HTMLLinkElement>('link[rel="alternate"][hreflang]'),
    ).map((el) => ({
      hreflang: el.getAttribute('hreflang'),
      href: el.getAttribute('href'),
    }));
    expect(alternates).toEqual([
      { hreflang: 'en', href: 'https://gaspar1992.github.io/angular-helpers' },
      { hreflang: 'es', href: 'https://gaspar1992.github.io/angular-helpers/es' },
      { hreflang: 'x-default', href: 'https://gaspar1992.github.io/angular-helpers' },
    ]);
  });

  it('renders all 10 packages with synced install commands, copy buttons, Spanish copy, @angular-helpers/core/forms, share actions, and /blog + rss-es.xml links', () => {
    const fixture = TestBed.createComponent(EsHomeComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const heroHeader = host.querySelector('header');
    expect(heroHeader?.textContent).toContain('Angular 20–22 · Zoneless');
    expect(heroHeader?.textContent).toContain('utilidades de IA');
    expect(heroHeader?.textContent).not.toContain('Ver versión en inglés (EN)');

    const heroLinks = Array.from(heroHeader?.querySelectorAll<HTMLAnchorElement>('a') ?? []).map(
      (link) => link.getAttribute('href'),
    );
    expect(heroLinks).toEqual(['/docs', '/demo']);
    expect(heroHeader?.querySelector('app-share-actions')).toBeNull();

    const cards = Array.from(host.querySelectorAll<HTMLElement>('[data-testid="es-package-card"]'));
    expect(cards).toHaveLength(ES_PACKAGES.length);

    for (const pkg of ES_PACKAGES) {
      const card = cards.find((el) => el.textContent?.includes(pkg.npmPackage));
      const expectedTarget = formatPackageWithChannel(
        pkg.npmPackage,
        getPackageReleaseChannel(pkg.npmPackage),
      );
      expect(card, `Expected card for ${pkg.npmPackage}`).toBeTruthy();
      expect(
        card?.querySelector('[data-testid="es-package-install-cmd"]')?.textContent?.trim(),
      ).toBe(`pnpm add ${expectedTarget}`);
      expect(card?.querySelector('[data-testid="es-package-copy-btn"]')?.textContent?.trim()).toBe(
        'Copiar',
      );
      expect(card?.querySelector(`a[href="${pkg.docsLink}"]`)).not.toBeNull();
      if (pkg.demoLink) {
        expect(card?.querySelector(`a[href="${pkg.demoLink}"]`)).not.toBeNull();
      }
    }

    const channelBadges = host.querySelectorAll<HTMLElement>(
      '[data-testid="es-package-channel-badge"]',
    );
    expect(channelBadges).toHaveLength(1);
    expect(channelBadges[0].textContent?.trim()).toContain('@next');

    const coreCard = cards.find((el) => el.textContent?.includes('@angular-helpers/core'));
    expect(coreCard?.textContent).toContain('@angular-helpers/core/forms');

    const readmeLinks = host.querySelectorAll<HTMLAnchorElement>(
      `a[href="${README_ES_GITHUB_URL}"]`,
    );
    expect(readmeLinks.length).toBeGreaterThanOrEqual(2);

    const englishSwitchLinks = Array.from(
      host.querySelectorAll<HTMLAnchorElement>('a[href="/"][hreflang="en"]'),
    );
    expect(englishSwitchLinks.length).toBeGreaterThanOrEqual(1);

    const switcherRoot = host.querySelector<HTMLElement>('app-package-manager-switcher > div');
    expect(switcherRoot?.getAttribute('lang')).toBe('en');

    const footer = host.querySelector<HTMLElement>('app-site-footer footer');
    expect(footer?.getAttribute('lang')).toBe('en');

    const mainEl = host.querySelector('main');
    const blogLinks = mainEl?.querySelectorAll<HTMLAnchorElement>('a[href="/blog?lang=es"]');
    expect(blogLinks?.length ?? 0).toBeGreaterThanOrEqual(2);

    const rssLink = mainEl?.querySelector<HTMLAnchorElement>('a[href="rss-es.xml"]');
    expect(rssLink).not.toBeNull();

    const shareLinkedIn = mainEl?.querySelector<HTMLAnchorElement>(
      '[data-testid="share-linkedin"]',
    );
    const shareCopy = mainEl?.querySelector<HTMLButtonElement>('[data-testid="share-copy-link"]');
    expect(shareLinkedIn?.textContent).toContain('Compartir en LinkedIn');
    expect(shareLinkedIn?.getAttribute('href')).toContain(
      encodeURIComponent('https://gaspar1992.github.io/angular-helpers/es'),
    );
    expect(shareCopy?.textContent?.trim()).toBe('Copiar enlace');
  });

  it('updates all 9 package cards live when switching package managers in the hero and copies the active command', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/es');

    const fixture = TestBed.createComponent(EsHomeComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const tabs = Array.from(
      host.querySelectorAll<HTMLButtonElement>('app-package-manager-switcher button[role="tab"]'),
    );
    const npmTab = tabs.find((tab) => tab.textContent?.trim() === 'npm');
    expect(npmTab).toBeTruthy();

    npmTab!.click();
    fixture.detectChanges();

    const cardCmds = Array.from(
      host.querySelectorAll<HTMLElement>('[data-testid="es-package-install-cmd"]'),
    );
    expect(cardCmds).toHaveLength(ES_PACKAGES.length);
    for (const [index, pkg] of ES_PACKAGES.entries()) {
      const expectedTarget = formatPackageWithChannel(
        pkg.npmPackage,
        getPackageReleaseChannel(pkg.npmPackage),
      );
      expect(cardCmds[index].textContent?.trim()).toBe(`npm install ${expectedTarget}`);
    }

    const firstCopyBtn = host.querySelector<HTMLButtonElement>(
      '[data-testid="es-package-copy-btn"]',
    );
    expect(firstCopyBtn).not.toBeNull();
    firstCopyBtn!.click();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    expect(writeTextMock).toHaveBeenCalledWith(`npm install ${ES_PACKAGES[0].npmPackage}`);
    expect(firstCopyBtn?.textContent?.trim()).toBe('Copiado');
    expect(announceMock).toHaveBeenCalledWith(
      'Comando de instalación de npm copiado al portapapeles',
    );
  });

  it('updates the interactive quick-start switcher when selecting another package', () => {
    const fixture = TestBed.createComponent(EsHomeComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const select = host.querySelector<HTMLSelectElement>(
      'app-package-manager-switcher select[aria-label="Select package"]',
    );
    const command = host.querySelector<HTMLElement>('[data-testid="es-install-command"]');

    expect(select).not.toBeNull();
    expect(command?.textContent?.trim()).toContain('@angular-helpers/browser-web-apis');

    select!.value = '@angular-helpers/security';
    select!.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(command?.textContent?.trim()).toContain('@angular-helpers/security');
  });

  it('clears Spanish origin in LocaleService and sessionStorage when clicking Inicio en inglés', async () => {
    const router = TestBed.inject(Router);
    const locale = TestBed.inject(LocaleService);
    await router.navigateByUrl('/es');

    expect(locale.hasSpanishOrigin()).toBe(true);
    expect(window.sessionStorage.getItem(SPANISH_ORIGIN_STORAGE_KEY)).toBe('1');

    const fixture = TestBed.createComponent(EsHomeComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const englishHomeLink = Array.from(
      host.querySelectorAll<HTMLAnchorElement>('main a[href="/"][hreflang="en"]'),
    ).find((el) => el.textContent?.includes('Inicio en inglés'));

    expect(englishHomeLink).toBeTruthy();
    expect(englishHomeLink?.getAttribute('hreflang')).toBe('en');
    expect(englishHomeLink?.getAttribute('lang')).toBeNull();
    englishHomeLink!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(locale.hasSpanishOrigin()).toBe(false);
    expect(window.sessionStorage.getItem(SPANISH_ORIGIN_STORAGE_KEY)).toBeNull();
  });

  it('renders localized Spanish prerelease badge inside lang="es" when selecting an @next package on /es', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/es');

    const fixture = TestBed.createComponent(EsHomeComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const switcherRoot = host.querySelector<HTMLElement>('app-package-manager-switcher > div');
    expect(switcherRoot?.getAttribute('lang')).toBe('es');

    const select = host.querySelector<HTMLSelectElement>(
      'app-package-manager-switcher select[aria-label="Seleccionar paquete"]',
    );
    expect(select).not.toBeNull();

    select!.value = '@angular-helpers/ai';
    select!.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    const badge = host.querySelector<HTMLElement>(
      'app-package-manager-switcher [data-testid="install-channel-badge"]',
    );
    expect(badge?.textContent?.trim()).toBe('Prelanzamiento (@next)');
  });

  it('renders monochrome inline SVG play icons on hero and package card demo links without raw play or stop glyphs', () => {
    const fixture = TestBed.createComponent(EsHomeComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.textContent).not.toMatch(/[\u25b6\u23f9]/);

    const heroDemoLink = host.querySelector<HTMLAnchorElement>('header a[href="/demo"]');
    expect(heroDemoLink).toBeTruthy();
    expect(heroDemoLink?.textContent?.trim()).toBe('Probar demos');
    const heroIcon = heroDemoLink?.querySelector('svg[aria-hidden="true"]');
    expect(heroIcon).toBeTruthy();
    expect(heroIcon?.classList.contains('fill-current')).toBe(true);
    expect(heroIcon?.classList.contains('shrink-0')).toBe(true);
    expect(heroIcon?.classList.contains('text-primary')).toBe(true);

    const cardDemoLinks = Array.from(
      host.querySelectorAll<HTMLAnchorElement>('[data-testid="es-package-card"] a'),
    ).filter((link) => link.textContent?.trim() === 'Demo');

    const expectedDemoCount = ES_PACKAGES.filter((pkg) => Boolean(pkg.demoLink)).length;
    expect(cardDemoLinks).toHaveLength(expectedDemoCount);

    for (const link of cardDemoLinks) {
      const icon = link.querySelector('svg[aria-hidden="true"]');
      expect(icon).toBeTruthy();
      expect(icon?.classList.contains('fill-current')).toBe(true);
      expect(icon?.classList.contains('shrink-0')).toBe(true);
      expect(link.textContent).not.toMatch(/[\u25b6\u23f9]/);
    }
  });

  it('spans Schematics Angular CLI across all three columns at xl only and renders a horizontal two-column banner with bottom links', () => {
    const fixture = TestBed.createComponent(EsHomeComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const cards = Array.from(host.querySelectorAll<HTMLElement>('[data-testid="es-package-card"]'));
    expect(cards).toHaveLength(ES_PACKAGES.length);

    const schematicsCard = cards.find((card) =>
      card.textContent?.includes('@angular-helpers/schematics'),
    );
    expect(schematicsCard).toBeTruthy();
    expect(schematicsCard?.classList.contains('xl:col-span-3')).toBe(true);
    expect(schematicsCard?.classList.contains('md:col-span-2')).toBe(false);

    const standardCards = cards.filter((card) => card !== schematicsCard);
    expect(standardCards).toHaveLength(ES_PACKAGES.length - 1);
    for (const card of standardCards) {
      expect(card.classList.contains('xl:col-span-3')).toBe(false);
    }

    const bannerGrid = schematicsCard?.querySelector<HTMLElement>(
      '[data-testid="es-schematics-banner-grid"]',
    );
    expect(bannerGrid).toBeTruthy();
    expect(bannerGrid?.classList.contains('grid-cols-1')).toBe(true);
    expect(bannerGrid?.classList.contains('xl:grid-cols-2')).toBe(true);

    const rightPanel = schematicsCard?.querySelector<HTMLElement>(
      '[data-testid="es-schematics-highlights-panel"]',
    );
    expect(rightPanel).toBeTruthy();
    expect(rightPanel?.querySelectorAll('ul > li')).toHaveLength(3);
    expect(rightPanel?.querySelector('[data-testid="es-package-install-cmd"]')).toBeTruthy();

    const footer = schematicsCard?.querySelector<HTMLElement>(
      '[data-testid="es-schematics-card-footer"]',
    );
    expect(footer).toBeTruthy();
    expect(footer?.querySelector('a[href="/docs/schematics"]')?.textContent).toContain(
      'Documentación',
    );
    expect(footer?.querySelector('a[href="/demo/schematics"]')?.textContent).toContain('Demo');
    expect(
      rightPanel!.compareDocumentPosition(footer!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});
