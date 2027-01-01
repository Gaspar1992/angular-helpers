import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, describe, expect, it } from 'vitest';
import { LocaleService, SPANISH_ORIGIN_STORAGE_KEY } from '../../../core/services/locale.service';
import { SiteFooterComponent } from './site-footer.component';

@Component({ template: '' })
class DummyRouteComponent {}

describe('SiteFooterComponent', () => {
  afterEach(() => {
    window.sessionStorage.clear();
    TestBed.resetTestingModule();
  });

  it('renders Docs, Demo, Blog, GitHub, LinkedIn, and RSS navigation links', () => {
    TestBed.configureTestingModule({
      imports: [SiteFooterComponent],
      providers: [provideRouter([])],
    });

    const fixture = TestBed.createComponent(SiteFooterComponent);
    fixture.detectChanges();

    const footer = (fixture.nativeElement as HTMLElement).querySelector('footer');
    expect(footer).not.toBeNull();
    expect(footer?.getAttribute('lang')).toBe('en');

    const nav = (fixture.nativeElement as HTMLElement).querySelector(
      'nav[aria-label="Footer navigation"]',
    );
    expect(nav).not.toBeNull();

    const links = Array.from(nav!.querySelectorAll<HTMLAnchorElement>('a'));
    const labels = links.map((a) => a.textContent?.replace(/\s+/g, ' ').trim());

    expect(labels).toEqual([
      'Docs',
      'Demo',
      'Blog',
      'Español',
      'README.es.md',
      'GitHub',
      'LinkedIn',
      'RSS',
      'Report Issue',
    ]);

    const externalLinks = links.filter((a) => a.getAttribute('target') === '_blank');
    expect(externalLinks).toHaveLength(5);
    for (const link of externalLinks) {
      const icon = link.querySelector('app-external-link-icon svg[aria-hidden="true"]');
      expect(icon).not.toBeNull();
      expect(icon?.getAttribute('stroke')).toBe('currentColor');
    }

    const esLink = links.find((a) => a.textContent?.trim() === 'Español');
    expect(esLink?.getAttribute('href')).toBe('/es');
    expect(esLink?.getAttribute('hreflang')).toBe('es');
    expect(esLink?.getAttribute('lang')).toBe('es');

    const readmeEsLink = links.find((a) => a.textContent?.includes('README.es.md'));
    expect(readmeEsLink?.getAttribute('href')).toBe(
      'https://github.com/Gaspar1992/angular-helpers/blob/main/README.es.md',
    );
    expect(readmeEsLink?.getAttribute('target')).toBe('_blank');
    expect(readmeEsLink?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(readmeEsLink?.getAttribute('hreflang')).toBe('es');

    const githubLink = links.find((a) => a.textContent?.includes('GitHub'));
    expect(githubLink?.getAttribute('href')).toBe('https://github.com/Gaspar1992/angular-helpers');
    expect(githubLink?.getAttribute('rel')).toBe('noopener noreferrer');

    const linkedInLink = links.find((a) => a.textContent?.includes('LinkedIn'));
    expect(linkedInLink?.getAttribute('href')).toBe('https://www.linkedin.com/in/grodriguez1992');
    expect(linkedInLink?.getAttribute('target')).toBe('_blank');
    expect(linkedInLink?.getAttribute('rel')).toBe('noopener noreferrer');

    const rssLink = links.find((a) => a.textContent?.includes('RSS'));
    expect(rssLink?.getAttribute('href')).toBe('rss.xml');
    expect(rssLink?.getAttribute('aria-label')).toBe('RSS feed');
    expect(rssLink?.getAttribute('rel')).toBe('noopener noreferrer');

    for (const link of links) {
      expect(link.className).toContain('min-h-11');
      expect(link.className).toContain('min-w-11');
      expect(link.className).toContain('px-2');
      expect(link.className).toContain('whitespace-nowrap');
      expect(link.className).toContain('focus-visible:outline-primary');
    }
  });

  it('guards brand, license, and navigation layout against desktop wrapping', () => {
    TestBed.configureTestingModule({
      imports: [SiteFooterComponent],
      providers: [provideRouter([])],
    });

    const fixture = TestBed.createComponent(SiteFooterComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const footer = host.querySelector('footer');
    expect(footer).not.toBeNull();
    expect(footer!.classList.contains('px-6')).toBe(false);

    const container = footer!.querySelector<HTMLDivElement>('.max-width-container');
    expect(container).not.toBeNull();
    expect(container!.classList.contains('xl:flex-row')).toBe(true);
    expect(container!.classList.contains('xl:justify-between')).toBe(true);
    expect(container!.classList.contains('xl:text-left')).toBe(true);
    expect(container!.classList.contains('sm:flex-row')).toBe(false);

    const brandWrapper = container!.firstElementChild as HTMLElement | null;
    expect(brandWrapper).not.toBeNull();
    expect(brandWrapper!.classList.contains('shrink-0')).toBe(true);
    expect(brandWrapper!.classList.contains('whitespace-nowrap')).toBe(true);

    const brandIcon = brandWrapper!.querySelector('img');
    expect(brandIcon).not.toBeNull();
    expect(brandIcon!.classList.contains('shrink-0')).toBe(true);

    const nav = container!.querySelector('nav[aria-label="Footer navigation"]');
    expect(nav).not.toBeNull();
    expect(nav!.classList.contains('xl:gap-x-4')).toBe(true);
    expect(nav!.classList.contains('sm:gap-x-6')).toBe(false);

    const license = container!.querySelector('p');
    expect(license).not.toBeNull();
    expect(license!.textContent?.trim()).toBe('MIT License');
    expect(license!.classList.contains('shrink-0')).toBe(true);
    expect(license!.classList.contains('whitespace-nowrap')).toBe(true);
  });

  it('renders Spanish labels, English link pointing to /, and Licencia MIT on /es', async () => {
    TestBed.configureTestingModule({
      imports: [SiteFooterComponent],
      providers: [
        provideRouter([
          { path: '', component: DummyRouteComponent },
          { path: 'es', component: DummyRouteComponent },
        ]),
      ],
    });

    const router = TestBed.inject(Router);
    await router.navigateByUrl('/es');

    const fixture = TestBed.createComponent(SiteFooterComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const footer = host.querySelector('footer');
    expect(footer).not.toBeNull();
    expect(footer?.getAttribute('lang')).toBe('es');

    const nav = host.querySelector('nav[aria-label="Navegación del pie de página"]');
    expect(nav).not.toBeNull();

    const links = Array.from(nav!.querySelectorAll<HTMLAnchorElement>('a'));
    const labels = links.map((a) => a.textContent?.replace(/\s+/g, ' ').trim());

    expect(labels).toEqual([
      'Documentación',
      'Demos',
      'Blog',
      'English',
      'README.es.md',
      'GitHub',
      'LinkedIn',
      'RSS',
      'Reportar problema',
    ]);

    const blogLink = links.find((a) => a.textContent?.trim() === 'Blog');
    expect(blogLink?.getAttribute('href')).toBe('/es/blog');

    const enLink = links.find((a) => a.textContent?.trim() === 'English');
    expect(enLink?.getAttribute('href')).toBe('/');
    expect(enLink?.getAttribute('hreflang')).toBe('en');
    expect(enLink?.getAttribute('lang')).toBe('en');

    const rssLink = links.find((a) => a.textContent?.includes('RSS'));
    expect(rssLink?.getAttribute('href')).toBe('rss-es.xml');
    expect(rssLink?.getAttribute('aria-label')).toBe('Feed RSS');

    expect(host.textContent).toContain('Licencia MIT');
  });

  it('clears Spanish origin when clicking the footer English link on /es', async () => {
    TestBed.configureTestingModule({
      imports: [SiteFooterComponent],
      providers: [
        provideRouter([
          { path: '', component: DummyRouteComponent },
          { path: 'es', component: DummyRouteComponent },
        ]),
      ],
    });

    const router = TestBed.inject(Router);
    const locale = TestBed.inject(LocaleService);
    await router.navigateByUrl('/es');

    expect(locale.hasSpanishOrigin()).toBe(true);
    expect(window.sessionStorage.getItem(SPANISH_ORIGIN_STORAGE_KEY)).toBe('1');

    const fixture = TestBed.createComponent(SiteFooterComponent);
    fixture.detectChanges();

    const enLink = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLAnchorElement>('a'),
    ).find((a) => a.textContent?.trim() === 'English');
    expect(enLink).toBeTruthy();

    enLink!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(locale.hasSpanishOrigin()).toBe(false);
    expect(window.sessionStorage.getItem(SPANISH_ORIGIN_STORAGE_KEY)).toBeNull();
  });

  it('routes footer Blog and language links contextually across /blog and bilingual blog posts', async () => {
    TestBed.configureTestingModule({
      imports: [SiteFooterComponent],
      providers: [
        provideRouter([
          { path: '', component: DummyRouteComponent },
          { path: 'es', component: DummyRouteComponent },
          { path: 'es/blog', component: DummyRouteComponent },
          { path: 'blog', component: DummyRouteComponent },
          { path: 'blog/:slug', component: DummyRouteComponent },
        ]),
      ],
    });

    const router = TestBed.inject(Router);
    const locale = TestBed.inject(LocaleService);
    const fixture = TestBed.createComponent(SiteFooterComponent);

    const getNavLink = (label: string) =>
      Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLAnchorElement>('nav a'),
      ).find((a) => a.textContent?.trim() === label);

    // English blog index -> Blog stays /blog, language switcher targets /es/blog
    await router.navigateByUrl('/blog');
    fixture.detectChanges();
    expect(getNavLink('Blog')?.getAttribute('href')).toBe('/blog');
    expect(getNavLink('Español')?.getAttribute('href')).toBe('/es/blog');
    expect(getNavLink('Español')?.getAttribute('hreflang')).toBe('es');

    // Spanish blog index -> Blog stays /es/blog, language switcher targets /blog
    await router.navigateByUrl('/es/blog');
    fixture.detectChanges();
    expect(getNavLink('Blog')?.getAttribute('href')).toBe('/es/blog');
    expect(getNavLink('English')?.getAttribute('href')).toBe('/blog');
    expect(getNavLink('English')?.getAttribute('hreflang')).toBe('en');
    expect(getNavLink('English')?.getAttribute('lang')).toBe('en');

    // Legacy Spanish blog query route -> Blog points to /es/blog, language switcher targets /blog
    await router.navigateByUrl('/blog?lang=es');
    fixture.detectChanges();
    expect(getNavLink('Blog')?.getAttribute('href')).toBe('/es/blog');
    expect(getNavLink('English')?.getAttribute('href')).toBe('/blog');
    expect(getNavLink('English')?.getAttribute('hreflang')).toBe('en');
    expect(getNavLink('English')?.getAttribute('lang')).toBe('en');

    // Bilingual Spanish post -> Blog points to /es/blog, language switcher targets English alternateSlug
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
    expect(getNavLink('Blog')?.getAttribute('href')).toBe('/es/blog');
    const enPostLink = getNavLink('English');
    expect(enPostLink?.getAttribute('href')).toBe('/blog/core-forms-reactive-signal-bridges');
    expect(enPostLink?.getAttribute('hreflang')).toBe('en');
    expect(enPostLink?.getAttribute('lang')).toBe('en');
    expect(locale.hasSpanishOrigin()).toBe(true);

    // Clicking the English link clears Spanish origin and navigates to the English post
    enPostLink!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(locale.hasSpanishOrigin()).toBe(false);
    expect(router.url).toBe('/blog/core-forms-reactive-signal-bridges');

    // On the bilingual English post -> Blog is /blog, language switcher targets Spanish alternateSlug
    expect(getNavLink('Blog')?.getAttribute('href')).toBe('/blog');
    expect(getNavLink('Español')?.getAttribute('href')).toBe(
      '/blog/core-forms-reactive-signal-bridges-es',
    );
    expect(getNavLink('Español')?.getAttribute('hreflang')).toBe('es');
  });
});
