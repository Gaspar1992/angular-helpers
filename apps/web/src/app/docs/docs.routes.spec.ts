import { TestBed } from '@angular/core/testing';
import {
  convertToParamMap,
  type ActivatedRouteSnapshot,
  type RouterStateSnapshot,
  type UrlSegment,
} from '@angular/router';
import { describe, it, expect, beforeEach } from 'vitest';
import { DOCS_ROUTES } from './docs.routes';
import { docsDetailTitleResolver } from './services/service-detail.resolver';
import { DocsVersionService } from './services/docs-version.service';

function makeDetailRoute(
  section: string,
  paramName: string,
  slug?: string,
  queryParams: Record<string, string> = {},
): ActivatedRouteSnapshot {
  return {
    url: section ? ([{ path: section }] as UrlSegment[]) : [],
    paramMap: convertToParamMap(slug ? { [paramName]: slug } : {}),
    queryParamMap: convertToParamMap(queryParams),
  } as ActivatedRouteSnapshot;
}

describe('DOCS_ROUTES and docsDetailTitleResolver', () => {
  const state = {} as RouterStateSnapshot;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [DocsVersionService],
    });
  });

  it('wires docsDetailTitleResolver on all 10 parameterized detail routes while keeping overview titles static', () => {
    const children = DOCS_ROUTES[0]?.children ?? [];
    const detailRoutes = children.filter((route) => route.path?.includes('/:'));
    const overviewRoutes = children.filter(
      (route) => route.path !== undefined && route.path !== '**' && !route.path.includes('/:'),
    );

    expect(detailRoutes).toHaveLength(10);
    for (const route of detailRoutes) {
      expect(route.title).toBe(docsDetailTitleResolver);
    }

    expect(overviewRoutes.length).toBe(13);
    expect(overviewRoutes.some((route) => route.path === 'getting-started')).toBe(true);
    expect(overviewRoutes.some((route) => route.path === 'api')).toBe(true);
    for (const route of overviewRoutes) {
      expect(typeof route.title).toBe('string');
    }
  });

  it('resolves API-specific titles across parameterized docs sections', async () => {
    const coreTitle = await TestBed.runInInjectionContext(() =>
      docsDetailTitleResolver(makeDetailRoute('core', 'entry', 'worker-pool'), state),
    );
    expect(coreTitle).toBe('WorkerPool / injectWorkerPool — Angular Helpers');

    const batteryTitle = await TestBed.runInInjectionContext(() =>
      docsDetailTitleResolver(makeDetailRoute('browser-web-apis', 'service', 'battery'), state),
    );
    expect(batteryTitle).toBe('BatteryService — Angular Helpers');

    const schematicsTitle = await TestBed.runInInjectionContext(() =>
      docsDetailTitleResolver(makeDetailRoute('schematics', 'entry', 'ng-add'), state),
    );
    expect(schematicsTitle).toBe('ng-add — Angular Helpers');
  });

  it('falls back to the section title when a docs slug is unknown and to Documentation for unknown sections', async () => {
    const unknownSlugTitle = await TestBed.runInInjectionContext(() =>
      docsDetailTitleResolver(
        makeDetailRoute('browser-web-apis', 'service', 'does-not-exist'),
        state,
      ),
    );
    expect(unknownSlugTitle).toBe('browser-web-apis — Angular Helpers');

    const unknownSectionTitle = await TestBed.runInInjectionContext(() =>
      docsDetailTitleResolver(makeDetailRoute('unknown-section', 'service', 'foo'), state),
    );
    expect(unknownSectionTitle).toBe('Documentation — Angular Helpers');
  });

  it('derives detail titles from ?v= query parameter independent of DocsVersionService state', async () => {
    const versionService = TestBed.inject(DocsVersionService);
    // Even if DocsVersionService is stuck on v22, ?v=21 resolves against the v21 dataset
    (versionService as any).activeVersionSignal.set('v22');
    const v21OnlyMissingTitle = await TestBed.runInInjectionContext(() =>
      docsDetailTitleResolver(
        makeDetailRoute('core', 'entry', 'inject-error-boundary-reporter', { v: '21' }),
        state,
      ),
    );
    expect(v21OnlyMissingTitle).toBe('core — Angular Helpers');

    // Even if DocsVersionService is stuck on v21, omitted ?v= resolves against the v22 dataset
    (versionService as any).activeVersionSignal.set('v21');
    const v22DefaultTitle = await TestBed.runInInjectionContext(() =>
      docsDetailTitleResolver(
        makeDetailRoute('core', 'entry', 'inject-error-boundary-reporter'),
        state,
      ),
    );
    expect(v22DefaultTitle).toBe('injectErrorBoundaryReporter — Angular Helpers');
  });
});
