import { describe, it, expect } from 'vitest';
import { buildSearchIndex, DEFAULT_SEARCH_LIMIT, searchIndexWithMeta } from './search-index';
import { splitHighlightSegments, SUGGESTED_SEARCH_QUERIES } from './search-utils';
import { AngularVersion } from '../../docs/models/angular-version.model';
import { getExcludedNavRoutesForVersion } from '../../docs/config/docs-nav.data';

describe('search-index', () => {
  const index = buildSearchIndex();

  it('builds a comprehensive index across all 9 packages, blog posts, and demos without code examples', () => {
    expect(index.length).toBeGreaterThan(250);

    const urls = new Set(index.map((e) => e.result.url));
    const expectedPackages = [
      '/docs/core',
      '/docs/browser-web-apis',
      '/docs/security',
      '/docs/worker-http',
      '/docs/storage',
      '/docs/openlayers',
      '/docs/yjs',
      '/docs/testing',
      '/docs/schematics',
    ];
    for (const pkgUrl of expectedPackages) {
      expect(urls.has(pkgUrl)).toBe(true);
    }

    // Individual Browser Web API demos are indexed
    expect(
      index.some(
        (e) =>
          e.result.kind === 'demo' &&
          e.result.url === '/demo/browser-apis' &&
          e.result.title === 'Battery Status Demo',
      ),
    ).toBe(true);

    // Code examples should be stripped from descriptions
    expect(index.every((e) => !e.result.description.includes('@Component({'))).toBe(true);
    expect(SUGGESTED_SEARCH_QUERIES.length).toBeGreaterThanOrEqual(4);
  });

  it('returns the owning doc page at rank 1 for inject* function names', () => {
    const workerPoolResults = searchIndexWithMeta(index, 'injectWorkerPool').results;
    expect(workerPoolResults.length).toBeGreaterThan(0);
    expect(workerPoolResults[0].url).toBe('/docs/core/worker-pool');
    expect(workerPoolResults[0].kind).toBe('function');

    const batteryResults = searchIndexWithMeta(index, 'injectBattery').results;
    expect(batteryResults.length).toBeGreaterThan(0);
    expect(batteryResults[0].url).toBe('/docs/browser-web-apis/battery');
    expect(batteryResults[0].kind).toBe('function');
    expect(batteryResults[0].queryParams).toEqual({ variant: 'fn' });

    const clipboardResults = searchIndexWithMeta(index, 'injectClipboard').results;
    expect(clipboardResults.length).toBeGreaterThan(0);
    expect(clipboardResults[0].url).toBe('/docs/browser-web-apis/clipboard');
    expect(clipboardResults[0].kind).toBe('function');
    expect(clipboardResults[0].queryParams).toEqual({ variant: 'fn' });

    // Trailing parentheses should also match at rank 1
    const withParens = searchIndexWithMeta(index, 'injectBattery()').results;
    expect(withParens[0].url).toBe('/docs/browser-web-apis/battery');
    expect(withParens[0].queryParams).toEqual({ variant: 'fn' });
  });

  it('returns the owning doc page with a snippet for service methods, component inputs, and outputs', () => {
    const methodResults = searchIndexWithMeta(index, 'watchBatteryInfo').results;
    expect(methodResults.length).toBeGreaterThan(0);
    expect(methodResults[0].url).toBe('/docs/browser-web-apis/battery');
    expect(methodResults[0].kind).toBe('method');
    expect(methodResults[0].snippet).toContain('BatteryInfo');

    const inputResults = searchIndexWithMeta(index, 'center').results;
    const mapInput = inputResults.find(
      (r) => r.url === '/docs/openlayers/map' && r.kind === 'input',
    );
    expect(mapInput).toBeDefined();
    expect(mapInput?.title).toBe('[center]');
    expect(mapInput?.snippet).toBeTruthy();

    const outputResults = searchIndexWithMeta(index, 'mapClick').results;
    expect(outputResults.length).toBeGreaterThan(0);
    expect(outputResults[0].url).toBe('/docs/openlayers/map');
    expect(outputResults[0].kind).toBe('output');
    expect(outputResults[0].title).toBe('(mapClick)');
  });

  it('ranks exact symbol matches above prefix, substring, and description matches', () => {
    const batteryResults = searchIndexWithMeta(index, 'battery').results;
    expect(batteryResults.length).toBeGreaterThan(3);

    // Top results should include BatteryService and injectBattery() ahead of description-only matches
    const topUrls = batteryResults.slice(0, 3).map((r) => r.url);
    expect(topUrls).toContain('/docs/browser-web-apis/battery');

    // Exact match for a method ranks above description-only mentions
    const exactResults = searchIndexWithMeta(index, 'injectClipboard').results;
    expect(exactResults[0].symbolName).toBe('injectClipboard');
    expect(exactResults[0].url).toBe('/docs/browser-web-apis/clipboard');
  });

  it('supports typo-tolerant fuzzy matching for minor symbol misspellings', () => {
    const typoClipboard = searchIndexWithMeta(index, 'injectClipbord').results;
    expect(typoClipboard.length).toBeGreaterThan(0);
    expect(typoClipboard[0].url).toBe('/docs/browser-web-apis/clipboard');
    expect(typoClipboard[0].symbolName).toBe('injectClipboard');

    const typoBattery = searchIndexWithMeta(index, 'injectBatery').results;
    expect(typoBattery.length).toBeGreaterThan(0);
    expect(typoBattery.some((r) => r.symbolName === 'injectBattery')).toBe(true);
  });

  it('raises the default result cap to 20 and supports category filtering', () => {
    expect(DEFAULT_SEARCH_LIMIT).toBe(20);

    const broadResults = searchIndexWithMeta(index, 'storage').results;
    expect(broadResults.length).toBeGreaterThan(8);
    expect(broadResults.length).toBeLessThanOrEqual(20);

    const fnOnly = searchIndexWithMeta(index, 'battery', { category: 'functions' }).results;
    expect(fnOnly.length).toBeGreaterThan(0);
    expect(fnOnly.every((r) => r.category === 'functions')).toBe(true);

    const methodsOnly = searchIndexWithMeta(index, 'battery', { category: 'methods' }).results;
    expect(methodsOnly.length).toBeGreaterThan(0);
    expect(methodsOnly.every((r) => r.category === 'methods')).toBe(true);

    const demosOnly = searchIndexWithMeta(index, 'battery', { category: 'demos' }).results;
    expect(demosOnly.length).toBeGreaterThan(0);
    expect(demosOnly.every((r) => r.category === 'demos')).toBe(true);
  });

  it('handles empty queries, multi-token queries, notes matches, and stays under 50ms', () => {
    expect(searchIndexWithMeta(index, '').results).toEqual([]);
    expect(searchIndexWithMeta(index, '   ').results).toEqual([]);
    expect(searchIndexWithMeta(index, '()').results).toEqual([]);

    const multiToken = searchIndexWithMeta(index, 'battery level').results;
    expect(multiToken.length).toBeGreaterThan(0);
    expect(multiToken.some((r) => r.url === '/docs/browser-web-apis/battery')).toBe(true);

    // Matches notes field (Battery API is not available in Safari)
    const noteMatch = searchIndexWithMeta(index, 'Safari').results;
    expect(noteMatch.length).toBeGreaterThan(0);

    // Performance budget: < 50 ms per keystroke
    const start = performance.now();
    searchIndexWithMeta(index, 'battery');
    searchIndexWithMeta(index, 'injectClipbord');
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(50);
  });

  it('splits plain text into safe highlight segments without HTML injection', () => {
    expect(splitHighlightSegments('', 'battery')).toEqual([]);
    expect(splitHighlightSegments('Battery level', '')).toEqual([
      { text: 'Battery level', highlighted: false },
    ]);
    expect(splitHighlightSegments('Battery level', 'a')).toEqual([
      { text: 'Battery level', highlighted: false },
    ]);

    const segments = splitHighlightSegments(
      'Monitor device battery level and BatteryInfo',
      'battery',
    );
    expect(segments).toEqual([
      { text: 'Monitor device ', highlighted: false },
      { text: 'battery', highlighted: true },
      { text: ' level and ', highlighted: false },
      { text: 'Battery', highlighted: true },
      { text: 'Info', highlighted: false },
    ]);

    // Multi-token highlighting merges adjacent/overlapping matches safely
    const multiSegs = splitHighlightSegments('<script>battery level</script>', 'battery level');
    expect(multiSegs.filter((s) => s.highlighted).map((s) => s.text)).toEqual(['battery', 'level']);
    expect(multiSegs.map((s) => s.text).join('')).toBe('<script>battery level</script>');
  });

  it('indexes all v22 Core, Core/State, Worker HTTP, and Storage APIs including transferState', () => {
    const expectedApis: Array<{ query: string; expectedUrl: string }> = [
      { query: 'assertInjector', expectedUrl: '/docs/core/assert-injector' },
      { query: 'createInjectionToken', expectedUrl: '/docs/core/create-injection-token' },
      { query: 'debouncedSignal', expectedUrl: '/docs/core/debounced-signal' },
      { query: 'throttledSignal', expectedUrl: '/docs/core/throttled-signal' },
      { query: 'timerSignal', expectedUrl: '/docs/core/timer-signal' },
      { query: 'previousSignal', expectedUrl: '/docs/core/previous-signal' },
      { query: 'signalMethod', expectedUrl: '/docs/core/signal-method' },
      { query: 'mutationSignal', expectedUrl: '/docs/core/mutation-signal' },
      { query: 'historySignal', expectedUrl: '/docs/core/history-signal' },
      { query: 'selectSignal', expectedUrl: '/docs/core/select-signal' },
      { query: 'signalState', expectedUrl: '/docs/core/signal-state' },
      { query: 'patchState', expectedUrl: '/docs/core/patch-state' },
      { query: 'withStorageSync', expectedUrl: '/docs/core/with-storage-sync' },
      { query: 'workerHttpResource', expectedUrl: '/docs/worker-http/worker-http-resource' },
      { query: 'storageResource', expectedUrl: '/docs/storage/storage-resource' },
    ];

    for (const { query, expectedUrl } of expectedApis) {
      const results = searchIndexWithMeta(index, query).results;
      expect(results.length, `Expected search results for ${query}`).toBeGreaterThan(0);
      expect(results[0].url, `Expected rank-1 URL for ${query}`).toBe(expectedUrl);
      expect(results[0].kind, `Expected function kind for ${query}`).toBe('function');
    }

    const transferStateResults = searchIndexWithMeta(index, 'transferState').results;
    expect(
      transferStateResults.some((r) => r.url === '/docs/storage/storage-resource'),
      'Expected transferState query to match storageResource docs',
    ).toBe(true);
  });

  it('emits canonical tab, service queryParams and anchor fragment for Browser API demos with cards', () => {
    const browserApiDemoEntries = index.filter((e) =>
      e.result.id?.startsWith('demo:browser-apis:'),
    );
    expect(browserApiDemoEntries.length).toBe(22);

    const byId = new Map(
      browserApiDemoEntries.map((e) => [e.result.id!.replace('demo:browser-apis:', ''), e.result]),
    );

    const clipboard = byId.get('clipboard');
    expect(clipboard).toBeDefined();
    expect(clipboard?.url).toBe('/demo/browser-apis');
    expect(clipboard?.queryParams).toEqual({ tab: 'storage', service: 'clipboard' });
    expect(clipboard?.fragment).toBe('clipboard');

    const geolocation = byId.get('geolocation');
    expect(geolocation).toBeDefined();
    expect(geolocation?.url).toBe('/demo/browser-apis');
    expect(geolocation?.queryParams).toEqual({ tab: 'location', service: 'geolocation' });
    expect(geolocation?.fragment).toBe('geolocation');

    const camera = byId.get('camera');
    expect(camera?.queryParams).toEqual({ tab: 'media', service: 'camera' });
    expect(camera?.fragment).toBe('camera');

    // Entries with a card on /demo/browser-apis (21 demos) all have tab, service, and fragment
    const deepLinkedEntries = browserApiDemoEntries.filter(
      (e) => e.result.id !== 'demo:browser-apis:battery',
    );
    expect(deepLinkedEntries.length).toBe(21);
    for (const entry of deepLinkedEntries) {
      const demoId = entry.result.id!.replace('demo:browser-apis:', '');
      expect(entry.result.url).toBe('/demo/browser-apis');
      expect(entry.result.queryParams?.['tab']).toBeTruthy();
      expect(entry.result.queryParams?.['service']).toBe(demoId);
      expect(entry.result.fragment).toBe(demoId);
    }

    // Battery does not have a card on /demo/browser-apis, so it omits queryParams and fragment
    const battery = byId.get('battery');
    expect(battery).toBeDefined();
    expect(battery?.url).toBe('/demo/browser-apis');
    expect(battery?.queryParams).toBeUndefined();
    expect(battery?.fragment).toBeUndefined();
  });

  it('indexes /docs/getting-started, its four guide anchors, and /docs/api under guides', () => {
    const gettingStarted = searchIndexWithMeta(index, 'getting started', {
      category: 'guides',
    }).results;
    expect(gettingStarted.length).toBeGreaterThan(0);
    expect(gettingStarted[0].url).toBe('/docs/getting-started');
    expect(gettingStarted[0].category).toBe('guides');

    const peerDeps = searchIndexWithMeta(index, 'peer dependencies', {
      category: 'guides',
    }).results;
    expect(
      peerDeps.some((r) => r.url === '/docs/getting-started' && r.fragment === 'compatibility'),
    ).toBe(true);

    const zoneless = searchIndexWithMeta(index, 'zoneless', { category: 'guides' }).results;
    expect(
      zoneless.some((r) => r.url === '/docs/getting-started' && r.fragment === 'ssr-zoneless'),
    ).toBe(true);

    const migration = searchIndexWithMeta(index, 'migration', { category: 'guides' }).results;
    expect(
      migration.some((r) => r.url === '/docs/getting-started' && r.fragment === 'migration'),
    ).toBe(true);

    const install = searchIndexWithMeta(index, 'installation', { category: 'guides' }).results;
    expect(
      install.some((r) => r.url === '/docs/getting-started' && r.fragment === 'installation'),
    ).toBe(true);

    const apiExplorer = searchIndexWithMeta(index, 'api explorer', { category: 'guides' }).results;
    expect(apiExplorer.length).toBeGreaterThan(0);
    expect(apiExplorer[0].url).toBe('/docs/api');
    expect(apiExplorer[0].category).toBe('guides');
  });

  it('classifies all 12 standalone camelCase functions in core and ai as functions without duplicate method entries', () => {
    const standaloneFunctions: Array<{ name: string; expectedUrl: string }> = [
      { name: 'aiResource', expectedUrl: '/docs/ai/ai-resource' },
      { name: 'defineAiTool', expectedUrl: '/docs/ai/define-ai-tool' },
      { name: 'normalizeAiAvailability', expectedUrl: '/docs/ai/normalize-ai-availability' },
      { name: 'registerAiTool', expectedUrl: '/docs/ai/register-ai-tool' },
      { name: 'exposeSignalAsTool', expectedUrl: '/docs/ai/expose-signal-as-tool' },
      { name: 'controlValueSignal', expectedUrl: '/docs/core/control-value-signal' },
      { name: 'controlStatusSignal', expectedUrl: '/docs/core/control-status-signal' },
      { name: 'controlStateSignal', expectedUrl: '/docs/core/control-state-signal' },
      { name: 'controlEventsSignal', expectedUrl: '/docs/core/control-events-signal' },
      { name: 'linkedQueryParam', expectedUrl: '/docs/core/linked-query-param' },
      { name: 'derivedAsync', expectedUrl: '/docs/core/derived-async' },
      { name: 'componentResource', expectedUrl: '/docs/core/component-resource' },
    ];

    for (const { name, expectedUrl } of standaloneFunctions) {
      const results = searchIndexWithMeta(index, name).results;
      expect(results.length, `Expected results for ${name}`).toBeGreaterThan(0);
      expect(results[0].url, `Expected rank-1 URL for ${name}`).toBe(expectedUrl);
      expect(results[0].kind, `Expected function kind for ${name}`).toBe('function');
      expect(results[0].category, `Expected functions category for ${name}`).toBe('functions');
      expect(results[0].title, `Expected function title for ${name}`).toBe(`${name}()`);

      const fnFiltered = searchIndexWithMeta(index, name, { category: 'functions' }).results;
      expect(
        fnFiltered.some((r) => r.url === expectedUrl && r.kind === 'function'),
        `Expected ${name} to appear under functions filter`,
      ).toBe(true);

      const duplicateMethod = index.find(
        (e) =>
          e.result.url === expectedUrl &&
          e.result.kind === 'method' &&
          e.primarySymbolLower === name.toLowerCase(),
      );
      expect(duplicateMethod, `Expected no duplicate method entry for ${name}`).toBeUndefined();
    }
  });

  it('excludes CLI schematics such as signal-store from function classification', () => {
    const results = searchIndexWithMeta(index, 'signal-store').results;
    expect(results.length).toBeGreaterThan(0);

    const schematicEntry = results.find((r) => r.url === '/docs/schematics/signal-store');
    expect(schematicEntry).toBeDefined();
    expect(schematicEntry?.kind).not.toBe('function');
    expect(schematicEntry?.category).not.toBe('functions');
    expect(schematicEntry?.title).toBe('signal-store');
    expect(schematicEntry?.title).not.toBe('signal-store()');

    const fnFiltered = searchIndexWithMeta(index, 'signal-store', {
      category: 'functions',
    }).results;
    expect(fnFiltered.some((r) => r.url === '/docs/schematics/signal-store')).toBe(false);
  });

  it('deduplicates createPausable on Pausable & createPausable while preserving signature discoverability and real methods', () => {
    const createPausableResults = searchIndexWithMeta(index, 'createPausable').results;
    expect(createPausableResults.length).toBeGreaterThan(0);
    expect(createPausableResults[0].url).toBe('/docs/core/pausable');
    expect(createPausableResults[0].kind).toBe('function');
    expect(createPausableResults[0].category).toBe('functions');
    expect(createPausableResults[0].title).toBe('createPausable()');

    const pausableEntries = index.filter((e) => e.result.url === '/docs/core/pausable');
    expect(
      pausableEntries.filter(
        (e) => e.result.kind === 'function' && e.primarySymbolLower === 'createpausable',
      ).length,
    ).toBe(1);
    expect(
      pausableEntries.some(
        (e) => e.result.kind === 'method' && e.primarySymbolLower === 'createpausable',
      ),
    ).toBe(false);

    // Skipped self-referential method signature is preserved in secondarySymbolsLower
    const fnEntry = pausableEntries.find(
      (e) => e.result.kind === 'function' && e.primarySymbolLower === 'createpausable',
    );
    expect(fnEntry?.secondarySymbolsLower.some((s) => s.includes('pausablecontrollerconfig'))).toBe(
      true,
    );

    // Genuine lifecycle methods on Pausable remain indexed under methods
    for (const methodName of ['pause', 'resume', 'stop']) {
      expect(
        pausableEntries.some(
          (e) =>
            e.result.kind === 'method' &&
            e.result.category === 'methods' &&
            e.primarySymbolLower === methodName,
        ),
        `Expected genuine method ${methodName} on /docs/core/pausable`,
      ).toBe(true);
    }
  });

  it('never emits a method entry that duplicates a function entry on the same URL', () => {
    const functionKeys = new Set<string>();
    for (const entry of index) {
      if (entry.result.kind === 'function') {
        const normalized = (entry.result.symbolName ?? entry.primarySymbol)
          .replace(/\(\)$/, '')
          .trim()
          .toLowerCase();
        functionKeys.add(`${entry.result.url}::${normalized}`);
      }
    }

    const duplicateMethods = index.filter((entry) => {
      if (entry.result.kind !== 'method') {
        return false;
      }
      const normalized = (entry.result.symbolName ?? entry.primarySymbol)
        .replace(/\(\)$/, '')
        .trim()
        .toLowerCase();
      return functionKeys.has(`${entry.result.url}::${normalized}`);
    });

    expect(duplicateMethods).toEqual([]);
  });

  it('propagates lang metadata from Spanish blog posts while omitting it for default English posts', () => {
    const spanishPost = index.find(
      (e) =>
        e.result.kind === 'blog' &&
        e.result.url === '/blog/storage-reactive-l1-l2-entity-store-and-worker-persistence-es',
    );
    const englishPost = index.find(
      (e) =>
        e.result.kind === 'blog' &&
        e.result.url === '/blog/storage-reactive-l1-l2-entity-store-and-worker-persistence',
    );

    expect(spanishPost?.result.lang).toBe('es');
    expect(englishPost?.result.lang).toBeUndefined();
  });

  it('filters by category and package before slicing for broad queries (signal, inject, ai, map)', () => {
    const signalDemos = searchIndexWithMeta(index, 'signal', { category: 'demos' }).results;
    expect(signalDemos.length).toBeGreaterThan(0);
    expect(signalDemos.length).toBeLessThanOrEqual(DEFAULT_SEARCH_LIMIT);
    expect(signalDemos.every((r) => r.category === 'demos')).toBe(true);

    const signalGuides = searchIndexWithMeta(index, 'signal', { category: 'guides' }).results;
    expect(signalGuides.length).toBeGreaterThan(0);
    expect(signalGuides.length).toBeLessThanOrEqual(DEFAULT_SEARCH_LIMIT);
    expect(signalGuides.every((r) => r.category === 'guides')).toBe(true);

    const injectGuides = searchIndexWithMeta(index, 'inject', { category: 'guides' }).results;
    expect(injectGuides.length).toBeGreaterThan(0);
    expect(injectGuides.every((r) => r.category === 'guides')).toBe(true);

    const aiDemos = searchIndexWithMeta(index, 'ai', { category: 'demos' }).results;
    expect(aiDemos.length).toBeGreaterThan(0);
    expect(aiDemos.every((r) => r.category === 'demos')).toBe(true);

    const mapOpenlayers = searchIndexWithMeta(index, 'map', { packageId: 'openlayers' }).results;
    expect(mapOpenlayers.length).toBeGreaterThan(0);
    expect(mapOpenlayers.length).toBeLessThanOrEqual(DEFAULT_SEARCH_LIMIT);
    expect(
      mapOpenlayers.every(
        (r) =>
          r.packageId === 'openlayers' ||
          r.url.startsWith('/docs/openlayers') ||
          r.url.startsWith('/demo/openlayers'),
      ),
    ).toBe(true);

    // Package filtering resolves /demo/browser-apis to browser-web-apis
    const browserApiDemos = searchIndexWithMeta(index, 'battery', {
      category: 'demos',
      packageId: 'browser-web-apis',
    }).results;
    expect(browserApiDemos.length).toBeGreaterThan(0);
    expect(browserApiDemos.some((r) => r.url === '/demo/browser-apis')).toBe(true);
  });

  it('applies Angular v21 exclusion before slicing to modal limit (20) and suggestion limit (4)', () => {
    const excludedV21 = getExcludedNavRoutesForVersion(AngularVersion.v21);

    const v21SignalModal = searchIndexWithMeta(index, 'signal', {
      version: AngularVersion.v21,
    }).results;
    expect(v21SignalModal.length).toBe(DEFAULT_SEARCH_LIMIT);
    expect(v21SignalModal.every((r) => !excludedV21.has(r.url))).toBe(true);

    const v21SignalSuggestions = searchIndexWithMeta(index, 'signal', {
      version: AngularVersion.v21,
      limit: 4,
    }).results;
    expect(v21SignalSuggestions.length).toBe(4);
    expect(v21SignalSuggestions.every((r) => !excludedV21.has(r.url))).toBe(true);
  });

  it('returns accurate version-filtered unfilteredCount even when active category and package filters yield zero matches', () => {
    const allV22 = searchIndexWithMeta(index, 'signal', { version: AngularVersion.v22 });
    const allV21 = searchIndexWithMeta(index, 'signal', { version: AngularVersion.v21 });
    expect(allV22.unfilteredCount).toBeGreaterThan(DEFAULT_SEARCH_LIMIT);
    expect(allV21.unfilteredCount).toBeGreaterThan(DEFAULT_SEARCH_LIMIT);
    expect(allV21.unfilteredCount).toBeLessThan(allV22.unfilteredCount);

    // Zero overlapping matches under an impossible combination still reports the full unfilteredCount
    const zeroOverlap = searchIndexWithMeta(index, 'injectBattery', {
      category: 'demos',
      packageId: 'security',
      version: AngularVersion.v22,
    });
    expect(zeroOverlap.results).toEqual([]);
    expect(zeroOverlap.unfilteredCount).toBeGreaterThan(0);
  });

  it('excludes the 6 v22-only browser-web-apis fnVersion entries under Angular v21 while preserving them in v22', () => {
    const v22OnlyComposables: ReadonlyArray<{ fnName: string; route: string }> = [
      { fnName: 'injectVibration', route: '/docs/browser-web-apis/vibration' },
      { fnName: 'injectFileSystemAccess', route: '/docs/browser-web-apis/file-system-access' },
      { fnName: 'injectWebStorage', route: '/docs/browser-web-apis/web-storage' },
      { fnName: 'injectStorageManager', route: '/docs/browser-web-apis/storage-manager' },
      { fnName: 'injectCompression', route: '/docs/browser-web-apis/compression' },
      { fnName: 'injectWebLocks', route: '/docs/browser-web-apis/web-locks' },
    ];

    for (const { fnName, route } of v22OnlyComposables) {
      const v21Results = searchIndexWithMeta(index, fnName, {
        version: AngularVersion.v21,
      }).results;
      expect(
        v21Results.filter((r) => r.queryParams?.['variant'] === 'fn' && r.url === route),
        `Expected zero variant: fn results for ${fnName} under v21`,
      ).toEqual([]);

      const v22Results = searchIndexWithMeta(index, fnName, {
        version: AngularVersion.v22,
      }).results;
      expect(
        v22Results.some((r) => r.queryParams?.['variant'] === 'fn' && r.url === route),
        `Expected variant: fn result for ${fnName} under v22`,
      ).toBe(true);
    }
  });
});
