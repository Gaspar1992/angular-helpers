import { TestBed } from '@angular/core/testing';
import {
  convertToParamMap,
  type ActivatedRouteSnapshot,
  type RouterStateSnapshot,
  type UrlSegment,
} from '@angular/router';
import { DOCS_NAV_LIBRARIES } from '../config/docs-nav.data';
import { overviewResolver } from './overview.resolver';
import { AngularVersion, DocsVersionService } from './docs-version.service';

function makeOverviewRoute(
  section: string,
  queryParams: Record<string, string> = {},
): ActivatedRouteSnapshot {
  return {
    url: [{ path: section }] as UrlSegment[],
    queryParamMap: convertToParamMap(queryParams),
  } as ActivatedRouteSnapshot;
}

describe('overviewResolver', () => {
  let versionService: DocsVersionService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [DocsVersionService],
    });
    versionService = TestBed.inject(DocsVersionService);
  });

  it('should resolve v21 data when ?v=21 is present even if DocsVersionService is v22', async () => {
    (versionService as any).activeVersionSignal.set(AngularVersion.v22);

    const route = makeOverviewRoute('core', { v: '21' });
    const state = {} as RouterStateSnapshot;

    const result = (await TestBed.runInInjectionContext(() =>
      overviewResolver(route, state),
    )) as any;

    // The inject-platform service should have [v21 Legacy] in its description
    const platformService = result.serviceGroups[0].items[0];
    expect(platformService.description).toContain('[v21 Legacy]');
  });

  it('should resolve v22 data when ?v=22 is present or omitted even if DocsVersionService is v21', async () => {
    (versionService as any).activeVersionSignal.set(AngularVersion.v21);

    const state = {} as RouterStateSnapshot;

    for (const queryParams of [{ v: '22' }, {}, { v: 'unknown' }]) {
      const route = makeOverviewRoute('core', queryParams);
      const result = (await TestBed.runInInjectionContext(() =>
        overviewResolver(route, state),
      )) as any;

      // The inject-platform service should NOT have [v21 Legacy] in its description
      const platformService = result.serviceGroups[0].items[0];
      expect(platformService.description).not.toContain('[v21 Legacy]');
    }
  });

  it('should resolve all sections in v21 and v22 via getOverviewConfig', async () => {
    const { getOverviewConfig } = await import('./overview.resolver');
    const sections = [
      'core',
      'browser-web-apis',
      'security',
      'worker-http',
      'storage',
      'openlayers',
      'yjs',
      'testing',
      'schematics',
      'unknown-pkg',
    ];
    for (const version of ['v21', 'v22'] as const) {
      for (const sec of sections) {
        const cfg = await getOverviewConfig(sec, version);
        expect(cfg.packageName).toBe(sec);
      }
    }
  });

  it('should configure browser-web-apis overview with variadic with*() feature example', async () => {
    const { getOverviewConfig } = await import('./overview.resolver');
    const cfg = await getOverviewConfig('browser-web-apis', 'v22');
    expect(cfg.providerExample).toContain(
      "import { provideBrowserWebApis, withCamera, withGeolocation } from '@angular-helpers/browser-web-apis';",
    );
    expect(cfg.providerExample).toContain('provideBrowserWebApis(withCamera(), withGeolocation())');
    expect(cfg.providerExample).not.toContain('provideBrowserWebApis({');
  });

  it('should configure schematics overview with bash language and terminal filename', async () => {
    const { getOverviewConfig } = await import('./overview.resolver');
    const cfg = await getOverviewConfig('schematics', 'v22');
    expect(cfg.providerExample).toBe('ng add @angular-helpers/schematics');
    expect(cfg.providerLanguage).toBe('bash');
    expect(cfg.providerFilename).toBe('terminal');
  });

  it('should resolve ai overview with 8 entry points on v22 and 7 entry points on v21', async () => {
    const { getOverviewConfig } = await import('./overview.resolver');

    const v22 = await getOverviewConfig('ai', 'v22');
    expect(v22.compatibilityChips).toContain('8 Entry Points');
    expect(v22.serviceGroups.map((g) => g.filterId)).toEqual([
      'prompt-api',
      'ai-providers',
      'ai-tasks',
      'ai-testing',
      'webmcp',
    ]);
    expect(v22.entryPointFilters?.map((f) => f.id)).toEqual([
      'all',
      'prompt-api',
      'ai-providers',
      'ai-tasks',
      'ai-testing',
      'webmcp',
    ]);

    const v21 = await getOverviewConfig('ai', 'v21');
    expect(v21.compatibilityChips).toContain('7 Entry Points (v21)');
    expect(v21.serviceGroups.map((g) => g.filterId)).toEqual([
      'prompt-api',
      'ai-providers',
      'ai-tasks',
      'ai-testing',
    ]);
    expect(v21.entryPointFilters?.map((f) => f.id)).toEqual([
      'all',
      'prompt-api',
      'ai-providers',
      'ai-tasks',
      'ai-testing',
    ]);
  });

  describe('overview.utils', () => {
    it('generateServiceGroups groups services, separates experimental items, and defaults missing category', async () => {
      const { generateServiceGroups } = await import('./overview.utils');
      const sampleServices: any[] = [
        {
          id: 'svc-1',
          name: 'NormalService',
          category: 'network',
          description: 'Network helper',
          methods: [],
        },
        {
          id: 'svc-exp-fn',
          name: 'ExpFnService',
          category: 'network',
          description: 'Has experimental fn',
          methods: [],
          fnVersion: { name: 'injectExperimentalFeature', importPath: 'pkg', fields: [] },
        },
        {
          id: 'svc-exp-note',
          name: 'ExpNoteService',
          category: undefined,
          description: 'Missing category with experimental note',
          methods: [],
          notes: ['This is an Experimental API'],
        },
      ];

      const groupsSeparated = generateServiceGroups(sampleServices);
      expect(groupsSeparated.map((g) => g.label)).toEqual([
        'System APIs',
        'Network APIs',
        'Experimental APIs',
      ]);

      const groupsInline = generateServiceGroups(sampleServices, { separateExperimental: false });
      expect(groupsInline.map((g) => g.label)).toEqual(['System APIs', 'Network APIs']);
    });
  });

  it('marks /docs/ai overview as next release channel with Prerelease (@next) chip', async () => {
    const { getOverviewConfig } = await import('./overview.resolver');
    const cfg = await getOverviewConfig('ai', 'v22');
    expect(cfg.releaseChannel).toBe('next');
    expect(cfg.compatibilityChips).toContain('Prerelease (@next)');
  });

  it('should resolve core overview with seven sidebar-aligned groups and entryPointFilters on v22, and filter empty groups on v21', async () => {
    const { getOverviewConfig } = await import('./overview.resolver');
    const coreNav = DOCS_NAV_LIBRARIES.find((lib) => lib.id === 'core');
    expect(coreNav).toBeDefined();

    const v22 = await getOverviewConfig('core', 'v22');
    expect(v22.serviceGroups).toHaveLength(7);
    expect(v22.serviceGroups.length).toBe(coreNav!.sections.length);
    expect(v22.serviceGroups.map((g) => g.filterId)).toEqual([
      'platform',
      'signals',
      'state',
      'forms',
      'router',
      'rxjs-interop',
      'workers',
    ]);
    expect(v22.serviceGroups.map((g) => g.items.length)).toEqual(
      coreNav!.sections.map((section) => section.items.length),
    );
    expect(v22.entryPointFilters?.map((f) => f.id)).toEqual([
      'all',
      'platform',
      'signals',
      'state',
      'forms',
      'router',
      'rxjs-interop',
      'workers',
    ]);
    const totalCoreItems = coreNav!.sections.reduce(
      (sum, section) => sum + section.items.length,
      0,
    );
    expect(v22.entryPointFilters?.[0]?.count).toBe(totalCoreItems);
    expect(v22.entryPointFilters?.slice(1).map((f) => f.count)).toEqual(
      v22.serviceGroups.map((g) => g.items.length),
    );

    const v21 = await getOverviewConfig('core', 'v21');
    expect(v21.serviceGroups.every((g) => g.items.length > 0)).toBe(true);
    expect(v21.serviceGroups.map((g) => g.filterId)).toEqual(['platform', 'workers']);
    expect(v21.entryPointFilters?.map((f) => f.id)).toEqual(['all', 'platform', 'workers']);
  });

  it('resolves non-empty service groups for testing and yjs overviews in Angular v21', async () => {
    const { getOverviewConfig } = await import('./overview.resolver');

    const testingV21 = await getOverviewConfig('testing', 'v21');
    expect(testingV21.serviceGroups.flatMap((g) => g.items).length).toBeGreaterThan(0);

    const yjsV21 = await getOverviewConfig('yjs', 'v21');
    expect(yjsV21.serviceGroups.flatMap((g) => g.items).length).toBeGreaterThan(0);
  });
});
