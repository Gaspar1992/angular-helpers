import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { DEMO_CARD_HIDE_DOCS_LINK } from '../../demo/shared/demo-card.component';
import { DEMO_ROUTES } from '../../demo/demo.routes';
import { DEMO_REGISTRY } from '../../demo/shared/demo-registry';
import {
  BROWSER_WEB_API_DEMO_COUNT,
  getRegisteredDocsDemoEntries,
  resolveDocsDemo,
  type DocsDemoSection,
} from './docs-demo-registry';
import { WorkerHttpDemoLogService } from '../../demo/worker-http/shared/log.service';

const ALL_21_BROWSER_API_DEMO_IDS = [
  'broadcast-channel',
  'camera',
  'clipboard',
  'eye-dropper',
  'file-system-access',
  'fullscreen',
  'geolocation',
  'idle-detector',
  'intersection-observer',
  'media-devices',
  'media-recorder',
  'network-information',
  'notification',
  'page-visibility',
  'resize-observer',
  'screen-orientation',
  'screen-wake-lock',
  'server-sent-events',
  'speech-synthesis',
  'vibration',
  'web-transport',
] as const;

const ALL_WORKER_HTTP_IDS = [
  'transport',
  'interceptors',
  'serializer',
  'backend',
  'crypto',
  'streams-polyfill',
  'esbuild-plugin',
  'realtime',
  'worker-http-resource',
] as const;

const ALL_SECURITY_IDS = [
  'regex-security',
  'regex-security-builder',
  'web-crypto',
  'secure-storage',
  'input-sanitizer',
  'password-strength',
  'rate-limiter',
  'jwt',
  'hibp',
  'csrf',
  'sensitive-clipboard',
  'security-validators',
  'signal-forms-validators',
] as const;

const ALL_STORAGE_IDS = [
  'inject-storage-signal',
  'inject-entity-store',
  'local-transport',
  'offline-sync',
  'worker-transport',
  'storage-transport',
  'storage-resource',
  'inject-storage-resource',
] as const;

const ALL_OPENLAYERS_IDS = [
  'map',
  'tile-layer',
  'vector-layer',
  'zoom-control',
  'attribution-control',
  'scale-line-control',
  'fullscreen-control',
  'heatmap-layer',
  'cluster',
  'layer-switcher',
  'basemap-switcher',
  'webgl-tile-layer',
  'webgl-vector-layer',
  'popup',
  'tooltip',
  'geometry',
  'time-service',
  'timeline-control',
  'select-interaction',
] as const;

const ALL_YJS_IDS = [
  'yjs-signal',
  'inject-yjs-undo-manager',
  'inject-yjs-awareness',
  'inject-yjs-websocket',
  'inject-yjs-indexeddb',
  'yjs-text-directive',
  'yjs-provider',
] as const;

const ALL_AI_IDS = [
  'inject-chat',
  'inject-structured-object',
  'inject-language-model',
  'provide-ai',
  'with-built-in-prompt',
  'with-fallback-provider',
  'create-built-in-prompt-provider',
  'normalize-ai-availability',
  'inject-web-mcp-support',
  'ai-forms',
] as const;

const ALL_CORE_DEMO_IDS = [
  'debounced-signal',
  'previous-signal',
  'inject-platform',
  'worker-pool',
  'component-resource',
] as const;

const ALL_TESTING_DEMO_IDS = ['environment-mocks', 'signal-testing'] as const;

const ALL_SCHEMATICS_DEMO_IDS = ['ng-add', 'api-service', 'signal-store'] as const;

const FULL_PAGE_DEMO_NAMES = new Set([
  'WorkerHttpDemoComponent',
  'SecurityDemoComponent',
  'SecurityUtilitiesDemoComponent',
  'SecuritySignalFormsDemoComponent',
  'StorageDemoComponent',
  'OpenLayersDemoComponent',
  'YjsDemoComponent',
  'AiDemoComponent',
  'CoreDemoComponent',
  'TestingDemoComponent',
  'SchematicsDemoComponent',
]);

describe('docs-demo-registry', () => {
  it('resolves all 21 browser-web-apis service demos', () => {
    expect(ALL_21_BROWSER_API_DEMO_IDS.length).toBe(21);
    for (const id of ALL_21_BROWSER_API_DEMO_IDS) {
      const entry = resolveDocsDemo('browser-web-apis', id);
      expect(entry, `Expected demo entry for browser-web-apis/${id}`).not.toBeNull();
      expect(entry?.section).toBe('browser-web-apis');
      expect(entry?.id).toBe(id);
      expect(typeof entry?.load).toBe('function');
    }
  });

  it('resolves focused widget demos for every mapped slug across all packages', async () => {
    const sections: Array<{ section: DocsDemoSection; ids: readonly string[] }> = [
      { section: 'worker-http', ids: ALL_WORKER_HTTP_IDS },
      { section: 'security', ids: ALL_SECURITY_IDS },
      { section: 'storage', ids: ALL_STORAGE_IDS },
      { section: 'openlayers', ids: ALL_OPENLAYERS_IDS },
      { section: 'yjs', ids: ALL_YJS_IDS },
      { section: 'ai', ids: ALL_AI_IDS },
      { section: 'core', ids: ALL_CORE_DEMO_IDS },
      { section: 'testing', ids: ALL_TESTING_DEMO_IDS },
      { section: 'schematics', ids: ALL_SCHEMATICS_DEMO_IDS },
    ];

    for (const { section, ids } of sections) {
      for (const id of ids) {
        const entry = resolveDocsDemo(section, id);
        expect(entry, `Expected demo entry for ${section}/${id}`).not.toBeNull();
        const loaded = await entry!.load();
        expect(
          FULL_PAGE_DEMO_NAMES.has(loaded.component.name),
          `Expected focused widget instead of full-page ${loaded.component.name} for ${section}/${id}`,
        ).toBe(false);
      }
    }
  });

  it('supplies WorkerHttpDemoLogService and mounts all 9 worker-http cards cleanly', async () => {
    for (const id of ALL_WORKER_HTTP_IDS) {
      const entry = resolveDocsDemo('worker-http', id);
      expect(entry).not.toBeNull();
      const loaded = await entry!.load();
      expect(loaded.providers).toContain(WorkerHttpDemoLogService);

      TestBed.resetTestingModule();
      await TestBed.configureTestingModule({
        providers: [provideRouter([]), ...(loaded.providers ?? [])],
      }).compileComponents();

      const fixture = TestBed.createComponent(loaded.component);
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('app-demo-card')).toBeTruthy();
      expect(el.querySelector('h1')).toBeNull();
      expect(el.querySelector('app-demo-hero')).toBeNull();
      fixture.destroy();
    }
  });

  it('mounts focused Core, Testing, and Schematics widgets without hero banners or unrelated cards', async () => {
    const cases: Array<{
      section: DocsDemoSection;
      id: string;
      expectedSelector: string;
      forbiddenSelectors: readonly string[];
    }> = [
      {
        section: 'core',
        id: 'debounced-signal',
        expectedSelector: '[data-testid="core-signals-card"]',
        forbiddenSelectors: [
          '[data-testid="core-platform-card"]',
          '[data-testid="core-worker-pool-card"]',
        ],
      },
      {
        section: 'core',
        id: 'previous-signal',
        expectedSelector: '[data-testid="core-signals-card"]',
        forbiddenSelectors: [
          '[data-testid="core-platform-card"]',
          '[data-testid="core-worker-pool-card"]',
        ],
      },
      {
        section: 'core',
        id: 'inject-platform',
        expectedSelector: '[data-testid="core-platform-card"]',
        forbiddenSelectors: [
          '[data-testid="core-signals-card"]',
          '[data-testid="core-worker-pool-card"]',
        ],
      },
      {
        section: 'core',
        id: 'worker-pool',
        expectedSelector: '[data-testid="core-worker-pool-card"]',
        forbiddenSelectors: [
          '[data-testid="core-signals-card"]',
          '[data-testid="core-platform-card"]',
          '[data-testid="core-component-resource-card"]',
        ],
      },
      {
        section: 'core',
        id: 'component-resource',
        expectedSelector: '[data-testid="core-component-resource-card"]',
        forbiddenSelectors: [
          '[data-testid="core-signals-card"]',
          '[data-testid="core-platform-card"]',
          '[data-testid="core-worker-pool-card"]',
        ],
      },
      {
        section: 'testing',
        id: 'environment-mocks',
        expectedSelector: '[data-testid="testing-mocks-snippet"]',
        forbiddenSelectors: [
          '[data-testid="testing-signals-card"]',
          '[data-testid="testing-snippet-card"]',
        ],
      },
      {
        section: 'testing',
        id: 'signal-testing',
        expectedSelector: '[data-testid="testing-signals-snippet"]',
        forbiddenSelectors: [
          '[data-testid="testing-mocks-card"]',
          '[data-testid="testing-snippet-card"]',
        ],
      },
      {
        section: 'schematics',
        id: 'ng-add',
        expectedSelector: '#ng-add-project',
        forbiddenSelectors: [
          '[data-testid="schematics-tab-ng-add"]',
          '[data-testid="schematics-tab-api-service"]',
          '[data-testid="schematics-tab-signal-store"]',
        ],
      },
      {
        section: 'schematics',
        id: 'api-service',
        expectedSelector: '#api-name',
        forbiddenSelectors: [
          '[data-testid="schematics-tab-ng-add"]',
          '[data-testid="schematics-tab-api-service"]',
          '[data-testid="schematics-tab-signal-store"]',
        ],
      },
      {
        section: 'schematics',
        id: 'signal-store',
        expectedSelector: '#store-name',
        forbiddenSelectors: [
          '[data-testid="schematics-tab-ng-add"]',
          '[data-testid="schematics-tab-api-service"]',
          '[data-testid="schematics-tab-signal-store"]',
        ],
      },
      {
        section: 'ai',
        id: 'inject-chat',
        expectedSelector: '[data-testid="ai-streaming-chat-widget"]',
        forbiddenSelectors: [
          '[data-testid="ai-structured-json-widget"]',
          '[data-testid="ai-diagnostics-widget"]',
        ],
      },
      {
        section: 'ai',
        id: 'inject-structured-object',
        expectedSelector: '[data-testid="ai-structured-json-widget"]',
        forbiddenSelectors: [
          '[data-testid="ai-streaming-chat-widget"]',
          '[data-testid="ai-diagnostics-widget"]',
        ],
      },
      {
        section: 'ai',
        id: 'inject-language-model',
        expectedSelector: '[data-testid="ai-diagnostics-widget"]',
        forbiddenSelectors: [
          '[data-testid="ai-streaming-chat-widget"]',
          '[data-testid="ai-structured-json-widget"]',
        ],
      },
      {
        section: 'ai',
        id: 'ai-forms',
        expectedSelector: '[data-testid="ai-forms-widget"]',
        forbiddenSelectors: [
          '[data-testid="ai-streaming-chat-widget"]',
          '[data-testid="ai-diagnostics-widget"]',
        ],
      },
    ];

    for (const testCase of cases) {
      const entry = resolveDocsDemo(testCase.section, testCase.id);
      expect(entry, `Expected demo entry for ${testCase.section}/${testCase.id}`).not.toBeNull();
      const loaded = await entry!.load();

      TestBed.resetTestingModule();
      await TestBed.configureTestingModule({
        providers: [
          provideRouter([]),
          { provide: DEMO_CARD_HIDE_DOCS_LINK, useValue: true },
          ...(loaded.providers ?? []),
        ],
      }).compileComponents();

      const fixture = TestBed.createComponent(loaded.component);
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;

      expect(el.querySelector('app-demo-card')).toBeTruthy();
      expect(el.querySelector('app-demo-hero')).toBeNull();
      expect(el.querySelector('h1')).toBeNull();
      expect(el.querySelector('a[aria-label^="Docs for"]')).toBeNull();
      expect(
        el.querySelector(testCase.expectedSelector),
        `Expected ${testCase.expectedSelector} for ${testCase.section}/${testCase.id}`,
      ).toBeTruthy();
      for (const forbidden of testCase.forbiddenSelectors) {
        expect(
          el.querySelector(forbidden),
          `Did not expect ${forbidden} for ${testCase.section}/${testCase.id}`,
        ).toBeNull();
      }
      fixture.destroy();
    }
  });

  it('returns null for unmapped services and sections without demos', () => {
    expect(resolveDocsDemo(undefined, 'clipboard')).toBeNull();
    expect(resolveDocsDemo('browser-web-apis', undefined)).toBeNull();
    expect(resolveDocsDemo('browser-web-apis', 'battery')).toBeNull();
    expect(resolveDocsDemo('security', 'unknown-security-service')).toBeNull();
    expect(resolveDocsDemo('worker-http', 'unknown-worker-http-service')).toBeNull();
    expect(resolveDocsDemo('storage', 'unknown-storage-service')).toBeNull();
    expect(resolveDocsDemo('openlayers', 'unknown-openlayers-service')).toBeNull();
    expect(resolveDocsDemo('yjs', 'unknown-yjs-service')).toBeNull();
    expect(resolveDocsDemo('core', 'assert-injector')).toBeNull();
    expect(resolveDocsDemo('core', 'unknown-core-service')).toBeNull();
    expect(resolveDocsDemo('testing', 'render')).toBeNull();
    expect(resolveDocsDemo('testing', 'mock-pipe')).toBeNull();
    expect(resolveDocsDemo('schematics', 'unknown-schematic')).toBeNull();
  });

  it('lazily loads demo component and providers for clipboard and geolocation', async () => {
    const clipboardEntry = resolveDocsDemo('browser-web-apis', 'clipboard');
    expect(clipboardEntry).not.toBeNull();
    const clipboardLoaded = await clipboardEntry!.load();
    expect(clipboardLoaded.component.name).toBe('ClipboardDemoComponent');
    expect(clipboardLoaded.providers?.length).toBeGreaterThan(0);

    const geoEntry = resolveDocsDemo('browser-web-apis', 'geolocation');
    expect(geoEntry).not.toBeNull();
    const geoLoaded = await geoEntry!.load();
    expect(geoLoaded.component.name).toBe('GeolocationDemoComponent');
    expect(geoLoaded.providers?.length).toBeGreaterThan(0);
  });

  it('maps every registered entry to a valid DEMO_ROUTES path and a matching DEMO_REGISTRY anchorId', () => {
    expect(BROWSER_WEB_API_DEMO_COUNT).toBe(21);

    const demoChildPaths = new Set(
      (DEMO_ROUTES[0]?.children ?? [])
        .map((route) => route.path)
        .filter((path): path is string => Boolean(path && path !== '**'))
        .map((path) => `/demo/${path}`),
    );
    const validCardIds = new Set(DEMO_REGISTRY.map((demo) => demo.id));

    const entries = getRegisteredDocsDemoEntries();
    expect(entries.length).toBeGreaterThanOrEqual(80);

    for (const entry of entries) {
      expect(
        demoChildPaths.has(entry.demoRoute),
        `Invalid demoRoute "${entry.demoRoute}" for ${entry.section}/${entry.id}`,
      ).toBe(true);
      expect(
        validCardIds.has(entry.anchorId),
        `Missing card anchorId "${entry.anchorId}" in DEMO_REGISTRY for ${entry.section}/${entry.id}`,
      ).toBe(true);
    }

    // Verify component-resource resolves to /demo/core#core-component-resource
    const componentResourceEntry = resolveDocsDemo('core', 'component-resource');
    expect(componentResourceEntry).not.toBeNull();
    expect(componentResourceEntry?.demoRoute).toBe('/demo/core');
    expect(componentResourceEntry?.anchorId).toBe('core-component-resource');

    // Reverse guard: every DEMO_REGISTRY snippet with a specific /docs/<section>/<serviceId>
    // docsRoute must have a matching docs-demo loader and resolve to its exact card id anchor.
    for (const demo of DEMO_REGISTRY) {
      if (!demo.docsRoute) {
        continue;
      }
      const match = /^\/docs\/([^/]+)\/([^/]+)$/.exec(demo.docsRoute);
      if (!match) {
        continue;
      }
      const [, section, serviceId] = match;
      const resolved = resolveDocsDemo(section as DocsDemoSection, serviceId);
      expect(
        resolved,
        `DEMO_REGISTRY snippet "${demo.id}" points to "${demo.docsRoute}" but has no docs-demo loader`,
      ).not.toBeNull();
      expect(
        resolved?.anchorId,
        `DEMO_REGISTRY snippet "${demo.id}" ("${demo.docsRoute}") resolved to anchorId "${resolved?.anchorId}" instead of "${demo.id}"`,
      ).toBe(demo.id);
    }

    // Verify all 6 split Security doc routes map to their exact standalone routes
    for (const id of ['jwt', 'hibp', 'csrf', 'sensitive-clipboard', 'security-validators']) {
      const entry = resolveDocsDemo('security', id);
      expect(entry?.demoRoute).toBe('/demo/security-utilities');
      expect(entry?.anchorId).toBe(id);
    }
    const signalFormsEntry = resolveDocsDemo('security', 'signal-forms-validators');
    expect(signalFormsEntry?.demoRoute).toBe('/demo/security-signal-forms');
    expect(signalFormsEntry?.anchorId).toBe('signal-forms-validators');
  });
});
