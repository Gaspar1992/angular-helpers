import { describe, expect, it } from 'vitest';
import { PACKAGES, SERVICE_COUNT } from '../../core/config/packages.data';
import {
  DEFAULT_DEMO_OG_IMAGE,
  DEMO_HOME_METADATA,
  DEMO_ROUTE_METADATA,
  PUBLIC_DEMO_METADATA,
  PUBLIC_DEMO_SECTIONS,
  formatDemoDocumentTitle,
  getDemoPackageContext,
  getDemoRouteMetadata,
} from './demo.config';

describe('demo.config metadata catalog', () => {
  it('covers /demo and all 9 PUBLIC_DEMO_SECTIONS with /og-card.png', () => {
    expect(DEFAULT_DEMO_OG_IMAGE).toBe('/og-card.png');
    expect(PUBLIC_DEMO_SECTIONS).toHaveLength(9);
    expect(PUBLIC_DEMO_METADATA).toHaveLength(10);
    expect(Object.keys(DEMO_ROUTE_METADATA)).toHaveLength(10);

    expect(getDemoRouteMetadata('/demo')).toEqual(DEMO_HOME_METADATA);
    expect(DEMO_HOME_METADATA.image).toBe('/og-card.png');
    for (const section of PUBLIC_DEMO_SECTIONS) {
      const meta = getDemoRouteMetadata(section.path);
      expect(meta).not.toBeNull();
      expect(meta?.path).toBe(section.path);
      expect(meta?.description).toBe(section.description);
      expect(meta?.image).toBe('/og-card.png');
    }
  });

  it('derives Browser Web APIs service count from generated SERVICE_COUNT', () => {
    const browserApis = PUBLIC_DEMO_SECTIONS.find((s) => s.path === '/demo/browser-apis');
    expect(browserApis).toBeDefined();
    expect(SERVICE_COUNT).toBe(47);
    expect(browserApis?.description).toBe(
      `Geolocation, Camera, WebSocket, Clipboard, and ${SERVICE_COUNT - 4} more typed Angular services.`,
    );
  });

  it('maps every demo section docsLink and npmPackage from PACKAGES', () => {
    const knownDocsLinks = new Set(PACKAGES.map((pkg) => pkg.docsLink));
    const knownNpmPackages = new Set(PACKAGES.map((pkg) => pkg.npmPackage));

    for (const section of PUBLIC_DEMO_SECTIONS) {
      expect(knownDocsLinks.has(section.docsLink)).toBe(true);
      expect(knownNpmPackages.has(section.npmPackage)).toBe(true);
    }
  });

  it('resolves contextual package docs and npm package for all demo routes', () => {
    expect(getDemoPackageContext('/demo')).toEqual({
      docsLink: '/docs',
      npmPackage: '@angular-helpers/browser-web-apis',
      packageTitle: 'Angular Helpers',
      isPackageDemo: false,
    });

    expect(getDemoPackageContext('/demo/browser-apis')).toEqual({
      docsLink: '/docs/browser-web-apis',
      npmPackage: '@angular-helpers/browser-web-apis',
      packageTitle: 'Browser Web APIs',
      isPackageDemo: true,
    });

    expect(getDemoPackageContext('/demo/security')).toMatchObject({
      docsLink: '/docs/security',
      npmPackage: '@angular-helpers/security',
      isPackageDemo: true,
    });

    expect(getDemoPackageContext('/demo/security-utilities?tab=jwt')).toMatchObject({
      docsLink: '/docs/security',
      npmPackage: '@angular-helpers/security',
      packageTitle: 'Security Utilities',
      isPackageDemo: true,
    });

    expect(getDemoPackageContext('/demo/security-signal-forms/')).toMatchObject({
      docsLink: '/docs/security',
      npmPackage: '@angular-helpers/security',
      isPackageDemo: true,
    });

    expect(getDemoPackageContext('/demo/worker-http')).toMatchObject({
      docsLink: '/docs/worker-http',
      npmPackage: '@angular-helpers/worker-http',
      isPackageDemo: true,
    });

    expect(getDemoPackageContext('/demo/openlayers')).toMatchObject({
      docsLink: '/docs/openlayers',
      npmPackage: '@angular-helpers/openlayers',
      isPackageDemo: true,
    });

    expect(getDemoPackageContext('/demo/storage')).toMatchObject({
      docsLink: '/docs/storage',
      npmPackage: '@angular-helpers/storage',
      isPackageDemo: true,
    });

    expect(getDemoPackageContext('/demo/yjs')).toMatchObject({
      docsLink: '/docs/yjs',
      npmPackage: '@angular-helpers/yjs',
      isPackageDemo: true,
    });
  });

  it('provides unique titles, descriptions, and paths across all public demo routes', () => {
    const paths = new Set(PUBLIC_DEMO_METADATA.map((entry) => entry.path));
    const titles = new Set(PUBLIC_DEMO_METADATA.map((entry) => entry.title));
    const descriptions = new Set(PUBLIC_DEMO_METADATA.map((entry) => entry.description));

    expect(paths.size).toBe(PUBLIC_DEMO_METADATA.length);
    expect(titles.size).toBe(PUBLIC_DEMO_METADATA.length);
    expect(descriptions.size).toBe(PUBLIC_DEMO_METADATA.length);
  });

  it('formats document titles consistently with SeoService and handles unknown paths', () => {
    expect(formatDemoDocumentTitle('/demo')).toBe('Interactive Demos — Angular Helpers');
    expect(formatDemoDocumentTitle('/demo/worker-http')).toBe(
      'Worker HTTP — Demo — Angular Helpers',
    );
    expect(getDemoRouteMetadata('/demo/library-services')).toBeNull();
    expect(formatDemoDocumentTitle('/demo/library-services')).toBe('Angular Helpers');
  });
});
