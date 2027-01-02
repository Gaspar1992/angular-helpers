import {
  DOCS_NAV_LIBRARIES,
  getExcludedFnRoutesForVersion,
  getExcludedNavRoutesForVersion,
  getNavLibrariesForVersion,
} from './docs-nav.data';
import { AngularVersion } from '../models/angular-version.model';

describe('docs-nav.data versioning', () => {
  it('should return all libraries for v22', () => {
    const libraries = getNavLibrariesForVersion('v22');
    expect(libraries.map((lib) => lib.id)).toContain('openlayers');
  });

  it('should include openlayers library for v21', () => {
    const libraries = getNavLibrariesForVersion('v21');
    expect(libraries.map((lib) => lib.id)).toContain('openlayers');
  });

  it('should filter out experimental features for v21', () => {
    const libraries = getNavLibrariesForVersion('v21');
    const browserWebApis = libraries.find((lib) => lib.id === 'browser-web-apis');
    expect(browserWebApis).toBeDefined();

    const hasExperimental = browserWebApis!.sections.some((section) =>
      section.items.some((item) => (item as any).experimental),
    );
    expect(hasExperimental).toBe(false);
  });

  it('should filter out items with since: v22 for v21', () => {
    const libraries = getNavLibrariesForVersion('v21');
    const allItems = libraries.flatMap((lib) => lib.sections.flatMap((section) => section.items));

    const hasSinceV22 = allItems.some((item) => (item as any).since === AngularVersion.v22);
    expect(hasSinceV22).toBe(false);
  });

  it('should keep items with since: v22 for v22', () => {
    const libraries = getNavLibrariesForVersion('v22');
    const allItems = libraries.flatMap((lib) => lib.sections.flatMap((section) => section.items));

    const sinceV22Items = allItems.filter((item) => (item as any).since === AngularVersion.v22);
    expect(sinceV22Items.length).toBeGreaterThan(0);
  });

  it('should hide realtime from worker-http for v21', () => {
    const libraries = getNavLibrariesForVersion('v21');
    const workerHttp = libraries.find((lib) => lib.id === 'worker-http');
    expect(workerHttp).toBeDefined();

    const allLabels = workerHttp!.sections.flatMap((s) => s.items.map((i) => i.label));
    expect(allLabels).not.toContain('Realtime Clients');
  });

  it('should show realtime in worker-http for v22', () => {
    const libraries = getNavLibrariesForVersion('v22');
    const workerHttp = libraries.find((lib) => lib.id === 'worker-http');
    expect(workerHttp).toBeDefined();

    const allLabels = workerHttp!.sections.flatMap((s) => s.items.map((i) => i.label));
    expect(allLabels).toContain('Realtime Clients');
  });

  it('should return all 10 libraries and 131 total items including yjs and testing while excluding webmcp routes for v21', () => {
    const libraries = getNavLibrariesForVersion(AngularVersion.v21);
    const ids = libraries.map((lib) => lib.id);
    const allItems = libraries.flatMap((lib) => lib.sections.flatMap((section) => section.items));

    expect(libraries.length).toBe(10);
    expect(ids).toContain('ai');
    expect(ids).toContain('yjs');
    expect(ids).toContain('testing');
    expect(allItems.length).toBe(131);
    expect(allItems.some((item) => item.route === '/docs/ai/expose-signal-as-tool')).toBe(false);
  });

  it('should preserve all 10 libraries and all nav items for v22', () => {
    const libraries = getNavLibrariesForVersion(AngularVersion.v22);
    const ids = libraries.map((lib) => lib.id);
    const allItems = libraries.flatMap((lib) => lib.sections.flatMap((section) => section.items));
    const expectedTotalItems = DOCS_NAV_LIBRARIES.flatMap((lib) =>
      lib.sections.flatMap((section) => section.items),
    ).length;

    expect(libraries.length).toBe(10);
    expect(ids).toContain('ai');
    expect(ids).toContain('yjs');
    expect(ids).toContain('testing');
    expect(allItems.length).toBe(expectedTotalItems);
  });

  it('should return an empty excluded route set for v22', () => {
    expect(getExcludedNavRoutesForVersion(AngularVersion.v22).size).toBe(0);
  });

  it('should exclude v22-only item routes for v21 while keeping all 10 v21-compatible overview routes', () => {
    const excluded = getExcludedNavRoutesForVersion(AngularVersion.v21);
    const v21Libraries = getNavLibrariesForVersion(AngularVersion.v21);
    const v21OverviewRoutes = [
      '/docs/core',
      '/docs/browser-web-apis',
      '/docs/security',
      '/docs/worker-http',
      '/docs/storage',
      '/docs/openlayers',
      '/docs/yjs',
      '/docs/ai',
      '/docs/testing',
      '/docs/schematics',
    ];

    expect(excluded.has('/docs/yjs')).toBe(false);
    expect(excluded.has('/docs/testing')).toBe(false);
    expect(excluded.has('/docs/core/debounced-signal')).toBe(true);
    expect(excluded.has('/docs/browser-web-apis/web-bluetooth')).toBe(true);
    expect(excluded.has('/docs/ai/expose-signal-as-tool')).toBe(true);

    for (const route of v21OverviewRoutes) {
      expect(excluded.has(route)).toBe(false);
    }

    for (const lib of v21Libraries) {
      expect(excluded.has(lib.overviewRoute)).toBe(false);
      for (const section of lib.sections) {
        for (const item of section.items) {
          expect(excluded.has(item.route)).toBe(false);
        }
      }
    }
  });

  it('should version-gate hasFn to false for v22-only composables in v21 and expose them via getExcludedFnRoutesForVersion', () => {
    const v22OnlyFnRoutes = [
      '/docs/browser-web-apis/vibration',
      '/docs/browser-web-apis/file-system-access',
      '/docs/browser-web-apis/web-storage',
      '/docs/browser-web-apis/storage-manager',
      '/docs/browser-web-apis/compression',
      '/docs/browser-web-apis/web-locks',
    ];

    const v21Items = getNavLibrariesForVersion(AngularVersion.v21).flatMap((lib) =>
      lib.sections.flatMap((section) => section.items),
    );
    const v22Items = getNavLibrariesForVersion(AngularVersion.v22).flatMap((lib) =>
      lib.sections.flatMap((section) => section.items),
    );

    for (const route of v22OnlyFnRoutes) {
      const v21Item = v21Items.find((item) => item.route === route);
      const v22Item = v22Items.find((item) => item.route === route);
      expect(v21Item, `Expected ${route} to remain present in v21 nav`).toBeDefined();
      expect(v21Item?.hasFn, `Expected ${route} to have hasFn: false in v21`).toBe(false);
      expect(v22Item?.hasFn, `Expected ${route} to keep hasFn: true in v22`).toBe(true);
    }

    const excludedFnV21 = getExcludedFnRoutesForVersion(AngularVersion.v21);
    expect([...excludedFnV21].sort()).toEqual([...v22OnlyFnRoutes].sort());
    expect(getExcludedFnRoutesForVersion(AngularVersion.v22).size).toBe(0);
  });
});
