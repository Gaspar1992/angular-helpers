import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { serviceDetailResolver } from './service-detail.resolver';
import { DocsVersionService } from './docs-version.service';
import { SeoService } from '../../core/services/seo.service';

describe('serviceDetailResolver', () => {
  let versionService: DocsVersionService;
  let routerSpy: any;
  let seoSpy: any;

  beforeEach(() => {
    routerSpy = {
      navigate: vi.fn().mockResolvedValue(true),
    };
    seoSpy = {
      updateMetadata: vi.fn(),
      setNotFound: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        DocsVersionService,
        { provide: Router, useValue: routerSpy },
        { provide: SeoService, useValue: seoSpy },
      ],
    });
    versionService = TestBed.inject(DocsVersionService);
  });

  it('should resolve v21 service detail when ?v=21 is present even if DocsVersionService is v22', async () => {
    (versionService as any).activeVersionSignal.set('v22');

    const route = {
      url: [{ path: 'core' } as any],
      paramMap: {
        get: vi.fn().mockReturnValue('inject-platform'),
        has: vi.fn(),
      },
      queryParamMap: {
        get: (k: string) => (k === 'v' ? '21' : null),
      },
    } as any;

    const state = {} as any;

    const result = (await TestBed.runInInjectionContext(() =>
      serviceDetailResolver(route, state),
    )) as any;
    expect(result.status).toBe('found');
    expect(result.config.service.description).toContain('[v21 Legacy]');
  });

  it('should resolve v22 service detail when ?v= is omitted even if DocsVersionService is v21', async () => {
    (versionService as any).activeVersionSignal.set('v21');

    const route = {
      url: [{ path: 'core' } as any],
      paramMap: {
        get: vi.fn().mockReturnValue('inject-platform'),
        has: vi.fn(),
      },
      queryParamMap: {
        get: () => null,
      },
    } as any;

    const state = {} as any;

    const result = (await TestBed.runInInjectionContext(() =>
      serviceDetailResolver(route, state),
    )) as any;
    expect(result.status).toBe('found');
    expect(result.config.service.description).not.toContain('[v21 Legacy]');
    expect(seoSpy.updateMetadata).toHaveBeenCalledWith(
      expect.objectContaining({
        url: '/docs/core/inject-platform',
        image: '/assets/social/spotlights/core.png',
        imageWidth: '2400',
        imageHeight: '1350',
      }),
    );
  });

  it('returns version-unavailable without redirecting when viewing a v22-only doc on v21', async () => {
    const { resolveServiceDetailData } = await import('./service-detail.resolver');

    const res = await resolveServiceDetailData(
      'core',
      'inject-error-boundary-reporter',
      'v21',
      seoSpy,
    );

    expect(res.status).toBe('version-unavailable');
    if (res.status === 'version-unavailable') {
      expect(res.itemName).toBe('injectErrorBoundaryReporter');
      expect(res.currentVersion).toBe('v21');
      expect(res.availableVersion).toBe('v22');
      expect(res.backRoute).toBe('/docs/core');
      expect(res.sectionLabel).toBe('Core');
    }
    expect(routerSpy.navigate).not.toHaveBeenCalled();
  });

  it('should resolve all sections and interfaces in both v21 and v22 and return not-found without redirecting', async () => {
    const { resolveServiceDetailData } = await import('./service-detail.resolver');
    const sections = [
      'core',
      'browser-web-apis',
      'security',
      'worker-http',
      'storage',
      'openlayers',
      'yjs',
      'ai',
      'testing',
      'schematics',
    ];

    for (const version of ['v21', 'v22'] as const) {
      for (const sec of sections) {
        const res = await resolveServiceDetailData(sec, 'non-existent-id', version, seoSpy);
        expect(res.status).toBe('not-found');
        if (res.status === 'not-found') {
          expect(res.backRoute).toBe(`/docs/${sec}`);
          expect(res.requestedPath).toBe(`/docs/${sec}/non-existent-id`);
        }
        expect(routerSpy.navigate).not.toHaveBeenCalled();
      }
    }

    // Invalid section returns not-found without calling router.navigate
    const invalidRes = await resolveServiceDetailData('invalid-section', 'any', 'v22', seoSpy);
    expect(invalidRes.status).toBe('not-found');
    if (invalidRes.status === 'not-found') {
      expect(invalidRes.backRoute).toBe('/docs');
      expect(invalidRes.requestedPath).toBe('/docs/invalid-section/any');
    }
    expect(seoSpy.setNotFound).toHaveBeenCalledWith('/docs/invalid-section/any');
    expect(routerSpy.navigate).not.toHaveBeenCalled();

    // Resolve valid items in security, worker-http, storage, openlayers to cover getInterfaces and paramName branches
    const { SECURITY_SERVICES } = await import('../data/v22/security.data');
    const { WORKER_HTTP_ENTRIES } = await import('../data/v22/worker-http.data');
    const { OPENLAYERS_SERVICES } = await import('../data/v22/openlayers.data');
    const { STORAGE_SERVICES } = await import('../data/v22/storage.data');

    for (const version of ['21', '22'] as const) {
      const queryParamMap = { get: (k: string) => (k === 'v' ? version : null) };

      const secRoute = {
        url: [{ path: 'security' }],
        paramMap: { get: (k: string) => (k === 'service' ? SECURITY_SERVICES[0].id : null) },
        queryParamMap,
      } as any;
      const secRes = (await TestBed.runInInjectionContext(() =>
        serviceDetailResolver(secRoute, {} as any),
      )) as any;
      expect(secRes.status).toBe('found');

      const whRoute = {
        url: [{ path: 'worker-http' }],
        paramMap: { get: (k: string) => (k === 'entry' ? WORKER_HTTP_ENTRIES[0].id : null) },
        queryParamMap,
      } as any;
      const whRes = (await TestBed.runInInjectionContext(() =>
        serviceDetailResolver(whRoute, {} as any),
      )) as any;
      expect(whRes.status).toBe('found');

      const olRoute = {
        url: [{ path: 'openlayers' }],
        paramMap: { get: (k: string) => (k === 'component' ? OPENLAYERS_SERVICES[0].id : null) },
        queryParamMap,
      } as any;
      const olRes = (await TestBed.runInInjectionContext(() =>
        serviceDetailResolver(olRoute, {} as any),
      )) as any;
      expect(olRes.status).toBe('found');

      const storageRoute = {
        url: [{ path: 'storage' }],
        paramMap: { get: (k: string) => (k === 'service' ? STORAGE_SERVICES[0].id : null) },
        queryParamMap,
      } as any;
      const stRes = (await TestBed.runInInjectionContext(() =>
        serviceDetailResolver(storageRoute, {} as any),
      )) as any;
      expect(stRes.status).toBe('found');
    }
  });

  it('honors ?v=21 and ?v=22 query params and handles empty section/itemId safely', async () => {
    const { resolveServiceDetailData } = await import('./service-detail.resolver');

    const emptyItemRes = await resolveServiceDetailData('invalid-section', '', 'v22', seoSpy);
    expect(emptyItemRes.status).toBe('not-found');
    if (emptyItemRes.status === 'not-found') {
      expect(emptyItemRes.requestedPath).toBe('/docs/invalid-section');
    }

    versionService.activeVersionSignal.set('v22');
    const v21QueryRoute = {
      url: [{ path: 'core' }],
      paramMap: { get: () => 'inject-platform' },
      queryParamMap: { get: (k: string) => (k === 'v' ? '21' : null) },
    } as any;
    const v21Res = (await TestBed.runInInjectionContext(() =>
      serviceDetailResolver(v21QueryRoute, {} as any),
    )) as any;
    expect(v21Res.status).toBe('found');
    expect(v21Res.config.service.description).toContain('[v21 Legacy]');

    versionService.activeVersionSignal.set('v21');
    const v22QueryRoute = {
      url: [{ path: 'core' }],
      paramMap: { get: () => 'inject-platform' },
      queryParamMap: { get: (k: string) => (k === 'v' ? '22' : null) },
    } as any;
    const v22Res = (await TestBed.runInInjectionContext(() =>
      serviceDetailResolver(v22QueryRoute, {} as any),
    )) as any;
    expect(v22Res.status).toBe('found');
    expect(v22Res.config.service.description).not.toContain('[v21 Legacy]');

    const emptyRoute = {
      url: [],
      paramMap: { get: () => null },
      queryParamMap: { get: () => null },
    } as any;
    const emptyRes = (await TestBed.runInInjectionContext(() =>
      serviceDetailResolver(emptyRoute, {} as any),
    )) as any;
    expect(emptyRes.status).toBe('not-found');
  });

  it('attaches nav metadata (since, experimental) and resolved relatedLinks on found resolutions', async () => {
    const { resolveServiceDetailData } = await import('./service-detail.resolver');

    // v22 core entry with since: v22 and related links
    const debouncedRes = await resolveServiceDetailData('core', 'debounced-signal', 'v22', seoSpy);
    expect(debouncedRes.status).toBe('found');
    if (debouncedRes.status === 'found') {
      expect(debouncedRes.config.since).toBe('v22');
      expect(debouncedRes.config.experimental).toBeUndefined();
      expect(debouncedRes.config.relatedLinks?.map((l) => l.route)).toEqual([
        '/docs/core/throttled-signal',
        '/docs/core/previous-signal',
        '/docs/core/derived-async',
      ]);
    }

    // Experimental browser-web-apis entry on v22
    const eyeDropperRes = await resolveServiceDetailData(
      'browser-web-apis',
      'eye-dropper',
      'v22',
      seoSpy,
    );
    expect(eyeDropperRes.status).toBe('found');
    if (eyeDropperRes.status === 'found') {
      expect(eyeDropperRes.config.experimental).toBe(true);
    }

    // Cross-package related links on worker-pool
    const workerPoolRes = await resolveServiceDetailData('core', 'worker-pool', 'v22', seoSpy);
    expect(workerPoolRes.status).toBe('found');
    if (workerPoolRes.status === 'found') {
      expect(workerPoolRes.config.relatedLinks).toEqual([
        { label: 'isTransferable', route: '/docs/core/is-transferable' },
        { label: 'injectPlatform', route: '/docs/core/inject-platform' },
        { label: 'Web Worker', route: '/docs/browser-web-apis/web-worker' },
        { label: 'RegexSecurityService', route: '/docs/security/regex-security' },
      ]);
    }
  });

  it('filters out v22-only related routes when resolving Angular v21 service details', async () => {
    const { resolveServiceDetailData } = await import('./service-detail.resolver');

    // v21 inject-platform lists assert-injector (v22-only), is-transferable, and worker-pool
    const v21Res = await resolveServiceDetailData('core', 'inject-platform', 'v21', seoSpy);
    expect(v21Res.status).toBe('found');
    if (v21Res.status === 'found') {
      const routes = v21Res.config.relatedLinks?.map((l) => l.route) ?? [];
      expect(routes).not.toContain('/docs/core/assert-injector');
      expect(routes).toContain('/docs/core/is-transferable');
      expect(routes).toContain('/docs/core/worker-pool');
    }
  });

  it('resolves @angular-helpers/ai Prompt API in v21/v22 and gates ./webmcp to v22 only', async () => {
    const { resolveServiceDetailData } = await import('./service-detail.resolver');

    const promptV22 = await resolveServiceDetailData('ai', 'inject-language-model', 'v22', seoSpy);
    expect(promptV22.status).toBe('found');
    if (promptV22.status === 'found') {
      expect(promptV22.config.service.name).toBe('injectLanguageModel');
      expect(promptV22.config.backRoute).toBe('/docs/ai');
    }

    const promptV21 = await resolveServiceDetailData('ai', 'inject-language-model', 'v21', seoSpy);
    expect(promptV21.status).toBe('found');

    const webMcpV22 = await resolveServiceDetailData('ai', 'expose-signal-as-tool', 'v22', seoSpy);
    expect(webMcpV22.status).toBe('found');
    if (webMcpV22.status === 'found') {
      expect(webMcpV22.config.service.name).toBe('exposeSignalAsTool');
      expect(webMcpV22.config.backRoute).toBe('/docs/ai');
    }

    const webMcpV21 = await resolveServiceDetailData('ai', 'expose-signal-as-tool', 'v21', seoSpy);
    expect(webMcpV21.status).toBe('version-unavailable');
    if (webMcpV21.status === 'version-unavailable') {
      expect(webMcpV21.itemName).toBe('exposeSignalAsTool');
      expect(webMcpV21.currentVersion).toBe('v21');
      expect(webMcpV21.availableVersion).toBe('v22');
      expect(webMcpV21.backRoute).toBe('/docs/ai');
    }
  });

  it('resolves @angular-helpers/testing and @angular-helpers/yjs service details in Angular v21', async () => {
    const { resolveServiceDetailData } = await import('./service-detail.resolver');

    const testingV21 = await resolveServiceDetailData('testing', 'render', 'v21', seoSpy);
    expect(testingV21.status).toBe('found');
    if (testingV21.status === 'found') {
      expect(testingV21.config.service.name).toBe('render');
      expect(testingV21.config.backRoute).toBe('/docs/testing');
    }

    const yjsV21 = await resolveServiceDetailData('yjs', 'yjs-signal', 'v21', seoSpy);
    expect(yjsV21.status).toBe('found');
    if (yjsV21.status === 'found') {
      expect(yjsV21.config.service.name).toBe('yjsSignal');
      expect(yjsV21.config.backRoute).toBe('/docs/yjs');
    }
  });

  it('returns version-unavailable for all 9 excluded v21 routes (8 experimental browser-web-apis + injectYjsBroadcastChannel)', async () => {
    const { resolveServiceDetailData } = await import('./service-detail.resolver');

    const excludedV21Routes: ReadonlyArray<{ section: string; itemId: string }> = [
      { section: 'browser-web-apis', itemId: 'idle-detector' },
      { section: 'browser-web-apis', itemId: 'eye-dropper' },
      { section: 'browser-web-apis', itemId: 'barcode-detector' },
      { section: 'browser-web-apis', itemId: 'web-bluetooth' },
      { section: 'browser-web-apis', itemId: 'web-usb' },
      { section: 'browser-web-apis', itemId: 'web-nfc' },
      { section: 'browser-web-apis', itemId: 'payment-request' },
      { section: 'browser-web-apis', itemId: 'credential-management' },
      { section: 'yjs', itemId: 'inject-yjs-broadcast-channel' },
    ];

    for (const { section, itemId } of excludedV21Routes) {
      const v21Res = await resolveServiceDetailData(section, itemId, 'v21', seoSpy);
      expect(v21Res.status, `Expected ${section}/${itemId} to be version-unavailable in v21`).toBe(
        'version-unavailable',
      );
      if (v21Res.status === 'version-unavailable') {
        expect(v21Res.currentVersion).toBe('v21');
        expect(v21Res.availableVersion).toBe('v22');
        expect(v21Res.backRoute).toBe(`/docs/${section}`);
      }

      const v22Res = await resolveServiceDetailData(section, itemId, 'v22', seoSpy);
      expect(v22Res.status, `Expected ${section}/${itemId} to remain found in v22`).toBe('found');
    }
  });
});
