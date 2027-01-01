import { TestBed } from '@angular/core/testing';
import { DOCUMENT } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { describe, it, expect, beforeEach } from 'vitest';
import { SeoService, getPackageSpotlightImage, getSpotlightImageBySlug } from './seo.service';

describe('SeoService', () => {
  let service: SeoService;
  let title: Title;
  let meta: Meta;
  let doc: Document;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(SeoService);
    title = TestBed.inject(Title);
    meta = TestBed.inject(Meta);
    doc = TestBed.inject(DOCUMENT);
  });

  it('updates canonical URL, OpenGraph, and Twitter image using the canonical domain', () => {
    service.updateMetadata({
      title: 'Schematics',
      description: 'Workspace generators',
      url: '/docs/schematics',
      image: '/og-schematics.png',
    });

    expect(title.getTitle()).toBe('Schematics — Angular Helpers');
    expect(meta.getTag('property="og:url"')?.content).toBe(
      'https://gaspar1992.github.io/angular-helpers/docs/schematics',
    );
    expect(meta.getTag('name="twitter:image"')?.content).toBe(
      'https://gaspar1992.github.io/angular-helpers/og-schematics.png',
    );
    const canonical = doc.querySelector('link[rel="canonical"]');
    expect(canonical?.getAttribute('href')).toBe(
      'https://gaspar1992.github.io/angular-helpers/docs/schematics',
    );
  });

  it('writes default 1200x627 OG card and Twitter image tags when config.image is omitted', () => {
    service.updateMetadata({
      title: 'Security',
      description: 'Security utilities',
      url: '/docs/security',
      keywords: 'angular, security',
    });

    expect(meta.getTag('property="og:image"')?.content).toBe(
      'https://gaspar1992.github.io/angular-helpers/og-card.png',
    );
    expect(meta.getTag('property="og:image:width"')?.content).toBe('1200');
    expect(meta.getTag('property="og:image:height"')?.content).toBe('627');
    expect(meta.getTag('name="twitter:image"')?.content).toBe(
      'https://gaspar1992.github.io/angular-helpers/og-card.png',
    );
    expect(meta.getTag('name="keywords"')?.content).toBe('angular, security');
  });

  it('writes default 1200x627 dimensions when config.image explicitly resolves to /og-card.png', () => {
    service.updateMetadata({
      title: 'Interactive Demos',
      url: '/demo',
      image: '/og-card.png',
    });

    expect(meta.getTag('property="og:image"')?.content).toBe(
      'https://gaspar1992.github.io/angular-helpers/og-card.png',
    );
    expect(meta.getTag('property="og:image:width"')?.content).toBe('1200');
    expect(meta.getTag('property="og:image:height"')?.content).toBe('627');
  });

  it('removes stale og:image dimensions for custom images without explicit dimensions and restores defaults on return', () => {
    service.updateMetadata({
      title: 'Home',
      url: '/',
    });
    expect(meta.getTag('property="og:image:width"')?.content).toBe('1200');
    expect(meta.getTag('property="og:image:height"')?.content).toBe('627');

    service.updateMetadata({
      title: 'Custom',
      url: '/custom',
      image: '/icon.png',
    });
    expect(meta.getTag('property="og:image"')?.content).toBe(
      'https://gaspar1992.github.io/angular-helpers/icon.png',
    );
    expect(meta.getTag('property="og:image:width"')).toBeNull();
    expect(meta.getTag('property="og:image:height"')).toBeNull();

    service.updateMetadata({
      title: 'Back to Default',
      url: '/docs',
    });
    expect(meta.getTag('property="og:image"')?.content).toBe(
      'https://gaspar1992.github.io/angular-helpers/og-card.png',
    );
    expect(meta.getTag('property="og:image:width"')?.content).toBe('1200');
    expect(meta.getTag('property="og:image:height"')?.content).toBe('627');
  });

  it('writes explicit og:image dimensions when provided for a custom image', () => {
    service.updateMetadata({
      title: 'Icon Preview',
      url: '/icon-preview',
      image: '/icon.png',
      imageWidth: '512',
      imageHeight: '512',
    });

    expect(meta.getTag('property="og:image"')?.content).toBe(
      'https://gaspar1992.github.io/angular-helpers/icon.png',
    );
    expect(meta.getTag('property="og:image:width"')?.content).toBe('512');
    expect(meta.getTag('property="og:image:height"')?.content).toBe('512');
  });

  it('strips query parameters, hash fragments, and trailing slashes from explicit URLs', () => {
    service.updateMetadata({
      url: '/docs/worker-http/?v=22#entry-points',
      image: 'custom-card.png',
    });

    expect(title.getTitle()).toBe('Angular Helpers');
    expect(meta.getTag('property="og:url"')?.content).toBe(
      'https://gaspar1992.github.io/angular-helpers/docs/worker-http',
    );
    expect(meta.getTag('name="twitter:url"')?.content).toBe(
      'https://gaspar1992.github.io/angular-helpers/docs/worker-http',
    );
    expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
      'https://gaspar1992.github.io/angular-helpers/docs/worker-http',
    );
    expect(meta.getTag('property="og:image"')?.content).toBe(
      'https://gaspar1992.github.io/angular-helpers/custom-card.png',
    );
  });

  it('normalizes root and relative paths without a leading slash', () => {
    service.updateMetadata({ url: '/' });
    expect(meta.getTag('property="og:url"')?.content).toBe(
      'https://gaspar1992.github.io/angular-helpers',
    );

    service.updateMetadata({ url: 'docs/core/' });
    expect(meta.getTag('property="og:url"')?.content).toBe(
      'https://gaspar1992.github.io/angular-helpers/docs/core',
    );
  });

  it('derives canonical URL from the active Angular Router path when config.url is omitted', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: Router,
          useValue: { url: '/docs/storage?v=22#transports' },
        },
      ],
    });

    const routerSeo = TestBed.inject(SeoService);
    const routerMeta = TestBed.inject(Meta);
    const routerDoc = TestBed.inject(DOCUMENT);

    routerSeo.updateMetadata({
      title: 'storage',
      description: 'Reactive storage',
    });

    expect(routerMeta.getTag('property="og:url"')?.content).toBe(
      'https://gaspar1992.github.io/angular-helpers/docs/storage',
    );
    expect(routerMeta.getTag('name="twitter:url"')?.content).toBe(
      'https://gaspar1992.github.io/angular-helpers/docs/storage',
    );
    expect(routerDoc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
      'https://gaspar1992.github.io/angular-helpers/docs/storage',
    );
  });

  it('sets Not Found title and noindex robots tag via setNotFound and clears robots on subsequent valid pages', () => {
    service.setNotFound('/nonexistent-route-test');

    expect(title.getTitle()).toBe('Not Found — Angular Helpers');
    expect(meta.getTag('name="robots"')?.content).toBe('noindex, nofollow');
    expect(meta.getTag('property="og:url"')?.content).toBe(
      'https://gaspar1992.github.io/angular-helpers/nonexistent-route-test',
    );

    service.updateMetadata({
      title: 'Core',
      description: 'Core utilities',
      url: '/docs/core',
    });

    expect(title.getTitle()).toBe('Core — Angular Helpers');
    expect(meta.getTag('name="robots"')).toBeNull();
  });

  it('sets Spanish Not Found metadata and html lang="es" when locale is es', () => {
    service.setNotFound('/es/ruta-inexistente', 'es');

    expect(title.getTitle()).toBe('Página no encontrada — Angular Helpers');
    expect(meta.getTag('name="robots"')?.content).toBe('noindex, nofollow');
    expect(meta.getTag('property="og:locale"')?.content).toBe('es_ES');
    expect(meta.getTag('property="og:url"')?.content).toBe(
      'https://gaspar1992.github.io/angular-helpers/es/ruta-inexistente',
    );
    expect(doc.documentElement.getAttribute('lang')).toBe('es');
  });

  it('emits og:locale and og:image:alt on all routes with defaults and custom overrides', () => {
    service.updateMetadata({
      title: 'Core',
      description: 'Core utilities',
      url: '/docs/core',
    });

    expect(meta.getTag('property="og:locale"')?.content).toBe('en_US');
    expect(meta.getTag('property="og:image:alt"')?.content).toBe('Core — Angular Helpers');

    service.updateMetadata({
      title: 'Core',
      url: '/docs/core',
      locale: 'es_ES',
      imageAlt: 'Custom Core OG image alt',
    });

    expect(meta.getTag('property="og:locale"')?.content).toBe('es_ES');
    expect(meta.getTag('property="og:image:alt"')?.content).toBe('Custom Core OG image alt');
    expect(doc.documentElement.getAttribute('lang')).toBe('es');
  });

  it('syncs documentElement lang and manages hreflang alternate links without disturbing RSS alternates', () => {
    const rssLink = doc.createElement('link');
    rssLink.setAttribute('rel', 'alternate');
    rssLink.setAttribute('type', 'application/rss+xml');
    rssLink.setAttribute('href', 'rss.xml');
    doc.head.appendChild(rssLink);

    service.updateMetadata({
      title: 'Suite modular',
      url: '/es',
      locale: 'es_ES',
      alternates: [
        { hreflang: 'en', url: '/' },
        { hreflang: 'es', url: '/es' },
        { hreflang: 'x-default', url: '/' },
        { hreflang: 'ES', url: '/es' },
      ],
    });

    expect(doc.documentElement.getAttribute('lang')).toBe('es');
    const esAlternates = Array.from(
      doc.head.querySelectorAll<HTMLLinkElement>('link[rel="alternate"][hreflang]'),
    ).map((el) => ({
      hreflang: el.getAttribute('hreflang'),
      href: el.getAttribute('href'),
    }));
    expect(esAlternates).toEqual([
      { hreflang: 'en', href: 'https://gaspar1992.github.io/angular-helpers' },
      { hreflang: 'es', href: 'https://gaspar1992.github.io/angular-helpers/es' },
      { hreflang: 'x-default', href: 'https://gaspar1992.github.io/angular-helpers' },
    ]);
    expect(doc.head.contains(rssLink)).toBe(true);

    // Navigating to a route without alternates removes stale hreflang tags and restores lang="en"
    service.updateMetadata({
      title: 'Documentation',
      url: '/docs',
    });

    expect(doc.documentElement.getAttribute('lang')).toBe('en');
    expect(doc.head.querySelectorAll('link[rel="alternate"][hreflang]')).toHaveLength(0);
    expect(doc.head.contains(rssLink)).toBe(true);
    rssLink.remove();
  });

  it('emits article:* tags and route-scoped JSON-LD on article routes and cleans them up on non-article routes', () => {
    const staticScript = doc.createElement('script');
    staticScript.setAttribute('type', 'application/ld+json');
    staticScript.textContent = JSON.stringify({ '@type': 'SoftwareApplication' });
    doc.head.appendChild(staticScript);

    service.updateMetadata({
      title: 'Worker Pool Deep Dive',
      description: 'Off-main-thread work in Angular.',
      url: '/blog/worker-pool',
      type: 'article',
      publishedTime: '2026-12-21',
      author: 'Gaspar Rodriguez',
      tags: ['angular', 'web-workers', 'angular', ' '],
      imageAlt: 'Worker Pool Deep Dive — Angular Helpers',
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        headline: 'Worker Pool Deep Dive',
      },
    });

    expect(meta.getTag('property="og:type"')?.content).toBe('article');
    expect(meta.getTag('property="article:published_time"')?.content).toBe('2026-12-21');
    expect(meta.getTag('property="article:author"')?.content).toBe('Gaspar Rodriguez');

    const articleTags = Array.from(doc.head.querySelectorAll('meta[property="article:tag"]')).map(
      (el) => el.getAttribute('content'),
    );
    expect(articleTags).toEqual(['angular', 'web-workers']);

    const routeJsonLd = doc.head.querySelector(
      'script[type="application/ld+json"][data-seo-jsonld="route"]',
    );
    expect(routeJsonLd).not.toBeNull();
    expect(JSON.parse(routeJsonLd?.textContent ?? '{}')).toEqual({
      '@context': 'https://schema.org',
      '@type': 'BlogPosting',
      headline: 'Worker Pool Deep Dive',
    });

    // Navigate to a non-article route: article:* tags and route JSON-LD must be removed
    service.updateMetadata({
      title: 'Documentation',
      description: 'Docs overview',
      url: '/docs',
      type: 'website',
    });

    expect(meta.getTag('property="article:published_time"')).toBeNull();
    expect(meta.getTag('property="article:author"')).toBeNull();
    expect(doc.head.querySelectorAll('meta[property="article:tag"]')).toHaveLength(0);
    expect(
      doc.head.querySelector('script[type="application/ld+json"][data-seo-jsonld="route"]'),
    ).toBeNull();

    // Static SoftwareApplication JSON-LD script must remain intact
    expect(doc.head.contains(staticScript)).toBe(true);
    staticScript.remove();
  });
});

describe('getPackageSpotlightImage', () => {
  it('maps all ten package slugs and scoped npm names to 2400x1350 spotlight PNGs', () => {
    const packages = [
      'core',
      'browser-web-apis',
      'security',
      'worker-http',
      'storage',
      'openlayers',
      'yjs',
      'testing',
      'schematics',
      'ai',
    ];

    for (const pkg of packages) {
      expect(getPackageSpotlightImage(pkg)).toEqual({
        image: `/assets/social/spotlights/${pkg}.png`,
        imageWidth: '2400',
        imageHeight: '1350',
        imageAlt: `@angular-helpers/${pkg} — Angular Helpers`,
      });

      expect(getPackageSpotlightImage(`@angular-helpers/${pkg}`, `Custom ${pkg} alt`)).toEqual({
        image: `/assets/social/spotlights/${pkg}.png`,
        imageWidth: '2400',
        imageHeight: '1350',
        imageAlt: `Custom ${pkg} alt`,
      });
    }

    expect(getPackageSpotlightImage('@angular-helpers/security/signal-forms')?.image).toBe(
      '/assets/social/spotlights/security.png',
    );
  });

  it('returns null for unknown, empty, or opt-out package identifiers', () => {
    expect(getPackageSpotlightImage(null)).toBeNull();
    expect(getPackageSpotlightImage(undefined)).toBeNull();
    expect(getPackageSpotlightImage('')).toBeNull();
    expect(getPackageSpotlightImage('none')).toBeNull();
    expect(getPackageSpotlightImage('unknown-pkg')).toBeNull();
  });
});

describe('getSpotlightImageBySlug', () => {
  it('resolves feature spotlight slugs without stripping explicit feature identifiers', () => {
    const featureSlugs = [
      'core-forms',
      'core-router',
      'core-rxjs-interop',
      'core-state',
      'openlayers-webgl',
      'schematics-lts-migrations',
    ];

    for (const slug of featureSlugs) {
      expect(getSpotlightImageBySlug(slug)).toEqual({
        image: `/assets/social/spotlights/${slug}.png`,
        imageWidth: '2400',
        imageHeight: '1350',
        imageAlt: `${slug} — Angular Helpers`,
      });

      expect(getSpotlightImageBySlug(slug, `Custom ${slug} alt`)).toEqual({
        image: `/assets/social/spotlights/${slug}.png`,
        imageWidth: '2400',
        imageHeight: '1350',
        imageAlt: `Custom ${slug} alt`,
      });
    }

    expect(getSpotlightImageBySlug('/assets/social/spotlights/core-router.png')?.image).toBe(
      '/assets/social/spotlights/core-router.png',
    );
  });

  it('also resolves package slugs and returns null for unknown or empty slugs', () => {
    expect(getSpotlightImageBySlug('core')).toEqual({
      image: '/assets/social/spotlights/core.png',
      imageWidth: '2400',
      imageHeight: '1350',
      imageAlt: '@angular-helpers/core — Angular Helpers',
    });

    expect(getSpotlightImageBySlug(null)).toBeNull();
    expect(getSpotlightImageBySlug(undefined)).toBeNull();
    expect(getSpotlightImageBySlug('')).toBeNull();
    expect(getSpotlightImageBySlug('none')).toBeNull();
    expect(getSpotlightImageBySlug('unknown-feature')).toBeNull();
  });
});
