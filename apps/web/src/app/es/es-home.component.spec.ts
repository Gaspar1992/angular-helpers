import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Meta } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { injectClipboard, LiveAnnouncerService } from '@angular-helpers/browser-web-apis';
import { EsHomeComponent } from './es-home.component';
import { ES_PACKAGES, README_ES_GITHUB_URL } from './es-packages.data';

vi.mock('@angular-helpers/browser-web-apis', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@angular-helpers/browser-web-apis')>();
  return {
    ...actual,
    injectClipboard: vi.fn(),
  };
});

describe('EsHomeComponent', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.mocked(injectClipboard).mockReturnValue({
      writeText: vi.fn().mockResolvedValue(true),
    } as never);

    TestBed.configureTestingModule({
      imports: [EsHomeComponent],
      providers: [
        provideRouter([]),
        {
          provide: LiveAnnouncerService,
          useValue: { announce: vi.fn(), clear: vi.fn() },
        },
      ],
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
    TestBed.resetTestingModule();
    window.localStorage.clear();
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

  it('renders all 9 packages with Spanish copy, @angular-helpers/core/forms, share actions, and /blog + rss.xml links', () => {
    const fixture = TestBed.createComponent(EsHomeComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const cards = Array.from(host.querySelectorAll<HTMLElement>('[data-testid="es-package-card"]'));
    expect(cards).toHaveLength(ES_PACKAGES.length);

    for (const pkg of ES_PACKAGES) {
      const card = cards.find((el) => el.textContent?.includes(pkg.npmPackage));
      expect(card, `Expected card for ${pkg.npmPackage}`).toBeTruthy();
      expect(card?.textContent).toContain(pkg.installCmd);
      expect(card?.querySelector(`a[href="${pkg.docsLink}"]`)).not.toBeNull();
      if (pkg.demoLink) {
        expect(card?.querySelector(`a[href="${pkg.demoLink}"]`)).not.toBeNull();
      }
    }

    const coreCard = cards.find((el) => el.textContent?.includes('@angular-helpers/core'));
    expect(coreCard?.textContent).toContain('@angular-helpers/core/forms');

    const readmeLinks = host.querySelectorAll<HTMLAnchorElement>(
      `a[href="${README_ES_GITHUB_URL}"]`,
    );
    expect(readmeLinks.length).toBeGreaterThanOrEqual(2);

    const englishSwitchLinks = Array.from(
      host.querySelectorAll<HTMLAnchorElement>('a[href="/"][hreflang="en"]'),
    );
    expect(englishSwitchLinks.length).toBeGreaterThanOrEqual(2);

    const spanishCopyEnglishLink = englishSwitchLinks.find((a) =>
      a.textContent?.includes('Ver versión en inglés'),
    );
    expect(spanishCopyEnglishLink).toBeTruthy();
    expect(spanishCopyEnglishLink?.getAttribute('lang')).toBeNull();

    const englishHomeLink = englishSwitchLinks.find(
      (a) => a.textContent?.trim() === 'English Home',
    );
    expect(englishHomeLink).toBeTruthy();
    expect(englishHomeLink?.getAttribute('lang')).toBe('en');

    const switcherRoot = host.querySelector<HTMLElement>('app-package-manager-switcher > div');
    expect(switcherRoot?.getAttribute('lang')).toBe('en');

    const footer = host.querySelector<HTMLElement>('app-site-footer footer');
    expect(footer?.getAttribute('lang')).toBe('en');
    const footerEsLink = footer?.querySelector<HTMLAnchorElement>('a[href="/es"]');
    expect(footerEsLink?.getAttribute('lang')).toBe('es');

    const mainEl = host.querySelector('main');
    const blogLinks = mainEl?.querySelectorAll<HTMLAnchorElement>('a[href="/blog"]');
    expect(blogLinks?.length ?? 0).toBeGreaterThanOrEqual(2);

    const rssLink = mainEl?.querySelector<HTMLAnchorElement>('a[href="rss.xml"]');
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
});
