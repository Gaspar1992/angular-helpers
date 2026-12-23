import { TestBed } from '@angular/core/testing';
import { DOCUMENT } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { describe, it, expect, beforeEach } from 'vitest';
import { SeoService } from './seo.service';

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
});
