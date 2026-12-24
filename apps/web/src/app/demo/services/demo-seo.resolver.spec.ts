import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Meta, Title } from '@angular/platform-browser';
import type { ActivatedRouteSnapshot, RouterStateSnapshot } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';
import { PUBLIC_DEMO_METADATA } from '../config/demo.config';
import { demoSeoResolver, resolveDemoPath } from './demo-seo.resolver';

const BASE_URL = 'https://gaspar1992.github.io/angular-helpers';

function createRouteSnapshot(segment: string): ActivatedRouteSnapshot {
  return {
    routeConfig: { path: segment },
  } as ActivatedRouteSnapshot;
}

describe('demoSeoResolver', () => {
  let title: Title;
  let meta: Meta;
  let doc: Document;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    title = TestBed.inject(Title);
    meta = TestBed.inject(Meta);
    doc = TestBed.inject(DOCUMENT);
  });

  it('resolves empty segment to /demo and child segments to /demo/<segment>', () => {
    expect(resolveDemoPath(createRouteSnapshot(''))).toBe('/demo');
    expect(resolveDemoPath(createRouteSnapshot('worker-http'))).toBe('/demo/worker-http');
    expect(resolveDemoPath({} as ActivatedRouteSnapshot)).toBe('/demo');
  });

  it('updates Title, Open Graph, Twitter, and canonical metadata for every public demo route', () => {
    for (const entry of PUBLIC_DEMO_METADATA) {
      const segment = entry.path === '/demo' ? '' : entry.path.replace(/^\/demo\//, '');
      const snapshot = createRouteSnapshot(segment);

      const resolved = TestBed.runInInjectionContext(() =>
        demoSeoResolver(snapshot, {} as RouterStateSnapshot),
      );

      const expectedTitle = `${entry.title} — Angular Helpers`;
      const expectedUrl = `${BASE_URL}${entry.path}`;
      const expectedImage = `${BASE_URL}${entry.image}`;

      expect(resolved).toEqual(entry);
      expect(title.getTitle()).toBe(expectedTitle);
      expect(meta.getTag('name="description"')?.content).toBe(entry.description);
      expect(meta.getTag('property="og:title"')?.content).toBe(expectedTitle);
      expect(meta.getTag('property="og:description"')?.content).toBe(entry.description);
      expect(meta.getTag('property="og:url"')?.content).toBe(expectedUrl);
      expect(meta.getTag('property="og:image"')?.content).toBe(expectedImage);
      expect(meta.getTag('property="og:image:width"')?.content).toBe(entry.imageWidth ?? '1200');
      expect(meta.getTag('property="og:image:height"')?.content).toBe(entry.imageHeight ?? '627');
      expect(meta.getTag('property="og:image:alt"')?.content).toBe(entry.imageAlt ?? expectedTitle);
      expect(meta.getTag('name="twitter:title"')?.content).toBe(expectedTitle);
      expect(meta.getTag('name="twitter:description"')?.content).toBe(entry.description);
      expect(meta.getTag('name="twitter:url"')?.content).toBe(expectedUrl);
      expect(meta.getTag('name="twitter:image"')?.content).toBe(expectedImage);
      expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(expectedUrl);
    }
  });

  it('returns null for uncatalogued routes without throwing', () => {
    const resolved = TestBed.runInInjectionContext(() =>
      demoSeoResolver(createRouteSnapshot('library-services'), {} as RouterStateSnapshot),
    );
    expect(resolved).toBeNull();
  });
});
