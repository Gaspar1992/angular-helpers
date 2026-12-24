import { describe, expect, it } from 'vitest';
import { resolveDocsDemo } from './docs-demo-registry';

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

  it('resolves section demos for core, security, worker-http, openlayers, storage, yjs, testing, and schematics', () => {
    expect(resolveDocsDemo('core', 'worker-pool')).not.toBeNull();
    expect(resolveDocsDemo('core', 'inject-platform')).not.toBeNull();
    expect(resolveDocsDemo('security', 'web-crypto')).not.toBeNull();
    expect(resolveDocsDemo('security', 'jwt')).not.toBeNull();
    expect(resolveDocsDemo('security', 'signal-forms-validators')).not.toBeNull();
    expect(resolveDocsDemo('worker-http', 'transport')).not.toBeNull();
    expect(resolveDocsDemo('openlayers', 'map')).not.toBeNull();
    expect(resolveDocsDemo('storage', 'inject-storage-signal')).not.toBeNull();
    expect(resolveDocsDemo('yjs', 'yjs-signal')).not.toBeNull();
    expect(resolveDocsDemo('testing', 'render')).not.toBeNull();
    expect(resolveDocsDemo('schematics', 'ng-add')).not.toBeNull();
  });

  it('returns null for unmapped services and sections without demos', () => {
    expect(resolveDocsDemo(undefined, 'clipboard')).toBeNull();
    expect(resolveDocsDemo('browser-web-apis', undefined)).toBeNull();
    expect(resolveDocsDemo('browser-web-apis', 'battery')).toBeNull();
    expect(resolveDocsDemo('security', 'unknown-security-service')).toBeNull();
  });

  it('lazily loads demo components for core, testing, and schematics sections', async () => {
    const coreEntry = resolveDocsDemo('core', 'inject-platform');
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
});
