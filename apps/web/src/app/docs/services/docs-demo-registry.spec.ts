import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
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

const FULL_PAGE_DEMO_NAMES = new Set([
  'WorkerHttpDemoComponent',
  'SecurityDemoComponent',
  'SecurityUtilitiesDemoComponent',
  'SecuritySignalFormsDemoComponent',
  'StorageDemoComponent',
  'OpenLayersDemoComponent',
  'YjsDemoComponent',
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

  it('resolves focused widget demos for every slug in worker-http, security, storage, openlayers, and yjs', async () => {
    const sections: Array<{ section: DocsDemoSection; ids: readonly string[] }> = [
      { section: 'worker-http', ids: ALL_WORKER_HTTP_IDS },
      { section: 'security', ids: ALL_SECURITY_IDS },
      { section: 'storage', ids: ALL_STORAGE_IDS },
      { section: 'openlayers', ids: ALL_OPENLAYERS_IDS },
      { section: 'yjs', ids: ALL_YJS_IDS },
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

  it('returns null for unmapped services and sections without demos', () => {
    expect(resolveDocsDemo(undefined, 'clipboard')).toBeNull();
    expect(resolveDocsDemo('browser-web-apis', undefined)).toBeNull();
    expect(resolveDocsDemo('browser-web-apis', 'battery')).toBeNull();
    expect(resolveDocsDemo('security', 'unknown-security-service')).toBeNull();
    expect(resolveDocsDemo('worker-http', 'unknown-worker-http-service')).toBeNull();
    expect(resolveDocsDemo('storage', 'unknown-storage-service')).toBeNull();
    expect(resolveDocsDemo('openlayers', 'unknown-openlayers-service')).toBeNull();
    expect(resolveDocsDemo('yjs', 'unknown-yjs-service')).toBeNull();
  });

  it('lazily loads demo components for core, testing, and schematics sections', async () => {
    const coreEntry = resolveDocsDemo('core', 'worker-pool');
    expect(coreEntry).not.toBeNull();
    const coreLoaded = await coreEntry!.load();
    expect(coreLoaded.component.name).toBe('CoreDemoComponent');

    const testingEntry = resolveDocsDemo('testing', 'render');
    expect(testingEntry).not.toBeNull();
    const testingLoaded = await testingEntry!.load();
    expect(testingLoaded.component.name).toBe('TestingDemoComponent');

    const schematicsEntry = resolveDocsDemo('schematics', 'ng-add');
    expect(schematicsEntry).not.toBeNull();
    const schematicsLoaded = await schematicsEntry!.load();
    expect(schematicsLoaded.component.name).toBe('SchematicsDemoComponent');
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
