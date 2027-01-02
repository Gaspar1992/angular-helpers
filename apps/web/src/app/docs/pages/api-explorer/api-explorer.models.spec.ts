import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AI_SERVICES } from '../../data/ai.data';
import { BROWSER_WEB_APIS_SERVICES } from '../../data/browser-web-apis.data';
import { CORE_SERVICES } from '../../data/core.data';
import { OPENLAYERS_SERVICES } from '../../data/openlayers.data';
import { SCHEMATICS_SERVICES } from '../../data/schematics.data';
import { SECURITY_SERVICES } from '../../data/security.data';
import { STORAGE_SERVICES } from '../../data/storage.data';
import { TESTING_SERVICES } from '../../data/testing.data';
import { WORKER_HTTP_ENTRIES } from '../../data/worker-http.data';
import { YJS_SERVICES } from '../../data/yjs.data';
import { AngularVersion } from '../../models/angular-version.model';
import type { ServiceDoc } from '../../models/doc-meta.model';
import { API_EXPLORER_DOC_META, type ApiExplorerDocMeta } from './api-explorer-meta.generated';
import {
  API_SYMBOL_KIND_LABELS,
  DEFAULT_API_STATUSES,
  buildApiCatalogForVersion,
  buildStatusOptionsForVersion,
  buildSymbolKindOptionsForVersion,
  isDefaultStatusSelection,
  parseStatusParam,
} from './api-explorer.models';

const PACKAGE_DOC_SOURCES: readonly { packageId: string; docs: readonly ServiceDoc[] }[] = [
  { packageId: 'core', docs: CORE_SERVICES },
  { packageId: 'browser-web-apis', docs: BROWSER_WEB_APIS_SERVICES },
  { packageId: 'security', docs: SECURITY_SERVICES },
  { packageId: 'worker-http', docs: WORKER_HTTP_ENTRIES },
  { packageId: 'storage', docs: STORAGE_SERVICES },
  { packageId: 'openlayers', docs: OPENLAYERS_SERVICES },
  { packageId: 'yjs', docs: YJS_SERVICES },
  { packageId: 'ai', docs: AI_SERVICES },
  { packageId: 'testing', docs: TESTING_SERVICES },
  { packageId: 'schematics', docs: SCHEMATICS_SERVICES },
];

function buildExpectedMeta(): ApiExplorerDocMeta[] {
  const entries: ApiExplorerDocMeta[] = [];
  for (const { packageId, docs } of PACKAGE_DOC_SOURCES) {
    for (const doc of docs) {
      entries.push({
        route: `/docs/${packageId}/${doc.id}`,
        description: doc.description.replace(/`/g, '').trim(),
        fnName: doc.fnVersion?.name ?? null,
        apiName: doc.apiName ?? null,
        ssrSupport: doc.ssrSupport ?? null,
        deprecated: Boolean(doc.deprecated),
        importPath: doc.importPath,
        symbolKind: doc.symbolKind,
      });
    }
  }
  return entries;
}

describe('api-explorer.models metadata index', () => {
  it('does not statically import any full *.data.ts documentation datasets in api-explorer.models.ts', () => {
    const modelsSource = fs.readFileSync(
      path.join(import.meta.dirname, 'api-explorer.models.ts'),
      'utf8',
    );

    expect(modelsSource).not.toMatch(/from\s+['"][^'"]*docs\/data\/[^'"]*\.data['"]/);
    expect(modelsSource).not.toMatch(/from\s+['"]\.\.\/\.\.\/data\/[^'"]*\.data['"]/);
    expect(modelsSource).toContain('./api-explorer-meta.generated');
  });

  it('keeps generated API_EXPLORER_DOC_META strictly in sync with all 9 source documentation datasets', () => {
    const expected = buildExpectedMeta();
    expect(API_EXPLORER_DOC_META).toEqual(expected);
  });

  it('populates stripped descriptions and fnName from the generated metadata index', () => {
    const catalog = buildApiCatalogForVersion(AngularVersion.v22);
    const resizeObserver = catalog.find(
      (entry) => entry.route === '/docs/browser-web-apis/resize-observer',
    );

    expect(resizeObserver).toBeDefined();
    expect(resizeObserver?.fnName).toBe('injectResizeObserver');
    expect(resizeObserver?.description).not.toContain('`');
    expect(resizeObserver?.searchHaystack).toContain('injectresizeobserver');
    expect(resizeObserver?.ssrSupport).toBe('browser-only');

    const injectPlatform = catalog.find((entry) => entry.route === '/docs/core/inject-platform');
    expect(injectPlatform?.ssrSupport).toBe('ssr-safe');
    expect(injectPlatform?.searchHaystack).toContain('ssr-safe');

    const workerPool = catalog.find((entry) => entry.route === '/docs/core/worker-pool');
    expect(workerPool?.ssrSupport).toBe('ssr-noop');
  });

  it('indexes importPath and keyboard utilities in the search haystack', () => {
    const catalog = buildApiCatalogForVersion(AngularVersion.v22);

    const coreFormsMatches = catalog.filter((entry) =>
      entry.searchHaystack.includes('@angular-helpers/core/forms'),
    );
    expect(coreFormsMatches.length).toBeGreaterThanOrEqual(4);
    expect(
      coreFormsMatches.every((entry) => entry.importPath === '@angular-helpers/core/forms'),
    ).toBe(true);

    const domMatches = catalog.filter((entry) =>
      entry.searchHaystack.includes('@angular-helpers/browser-web-apis/dom'),
    );
    expect(domMatches.map((entry) => entry.label)).toEqual(
      expect.arrayContaining(['injectKeyStroke', 'injectMagicKeys', 'injectKeyModifier']),
    );

    for (const helper of ['injectkeystroke', 'injectmagickeys', 'injectkeymodifier']) {
      expect(catalog.some((entry) => entry.searchHaystack.includes(helper))).toBe(true);
    }
  });

  it('exposes symbolKind on every catalog entry, indexes kind names in searchHaystack, and builds per-version symbol-kind options', () => {
    const v22Catalog = buildApiCatalogForVersion(AngularVersion.v22);
    expect(v22Catalog.length).toBeGreaterThan(0);

    const resizeObserver = v22Catalog.find(
      (entry) => entry.route === '/docs/browser-web-apis/resize-observer',
    );
    expect(resizeObserver?.symbolKind).toBe('service');
    expect(resizeObserver?.searchHaystack).toContain('service');

    const copyButton = v22Catalog.find(
      (entry) => entry.route === '/docs/browser-web-apis/copy-button-directive',
    );
    expect(copyButton?.symbolKind).toBe('directive');
    expect(copyButton?.searchHaystack).toContain('directive');

    const olMap = v22Catalog.find((entry) => entry.route === '/docs/openlayers/map');
    expect(olMap?.symbolKind).toBe('component');
    expect(olMap?.searchHaystack).toContain('component');

    const ngAdd = v22Catalog.find((entry) => entry.route === '/docs/schematics/ng-add');
    expect(ngAdd?.symbolKind).toBe('schematic');
    expect(ngAdd?.searchHaystack).toContain('schematic');

    const v22Options = buildSymbolKindOptionsForVersion(AngularVersion.v22);
    expect(v22Options.map((opt) => opt.id)).toEqual([
      'service',
      'function',
      'component',
      'directive',
      'class',
      'schematic',
      'utility',
    ]);
    expect(v22Options.reduce((sum, opt) => sum + opt.count, 0)).toBe(v22Catalog.length);
    for (const opt of v22Options) {
      expect(opt.label).toBe(API_SYMBOL_KIND_LABELS[opt.id]);
      expect(opt.count).toBeGreaterThan(0);
    }

    const v21Catalog = buildApiCatalogForVersion(AngularVersion.v21);
    const v21Options = buildSymbolKindOptionsForVersion(AngularVersion.v21);
    expect(v21Options.reduce((sum, opt) => sum + opt.count, 0)).toBe(v21Catalog.length);
    expect(v21Catalog.length).toBeLessThan(v22Catalog.length);
  });

  it('parses ?status= query params and maps legacy ?exp=1 to experimental status', () => {
    expect(parseStatusParam([], false)).toEqual(DEFAULT_API_STATUSES);
    expect(parseStatusParam([], true)).toEqual(['experimental']);
    expect(parseStatusParam(['deprecated'], false)).toEqual(['deprecated']);
    expect(parseStatusParam(['deprecated,stable'], false)).toEqual(['stable', 'deprecated']);
    expect(parseStatusParam(['stable'], true)).toEqual(['stable']);
    expect(parseStatusParam(['invalid'], false)).toEqual(DEFAULT_API_STATUSES);

    expect(isDefaultStatusSelection(['stable', 'experimental'])).toBe(true);
    expect(isDefaultStatusSelection(['experimental', 'stable'])).toBe(true);
    expect(isDefaultStatusSelection(['stable', 'experimental', 'deprecated'])).toBe(false);
    expect(isDefaultStatusSelection(['experimental'])).toBe(false);
  });

  it('builds per-version status options with accurate counts for v22 and v21', () => {
    const v22Catalog = buildApiCatalogForVersion(AngularVersion.v22);
    const v22Statuses = buildStatusOptionsForVersion(AngularVersion.v22);
    expect(v22Statuses.map((opt) => ({ id: opt.id, label: opt.label, count: opt.count }))).toEqual([
      {
        id: 'stable',
        label: 'Stable',
        count: v22Catalog.filter((entry) => entry.status === 'stable').length,
      },
      {
        id: 'experimental',
        label: 'Experimental',
        count: v22Catalog.filter((entry) => entry.status === 'experimental').length,
      },
      {
        id: 'deprecated',
        label: 'Deprecated',
        count: v22Catalog.filter((entry) => entry.status === 'deprecated').length,
      },
    ]);
    expect(v22Statuses.reduce((sum, opt) => sum + opt.count, 0)).toBe(v22Catalog.length);
    expect(v22Statuses.find((opt) => opt.id === 'stable')?.count).toBeGreaterThan(0);
    expect(v22Statuses.find((opt) => opt.id === 'experimental')?.count).toBeGreaterThan(0);

    const v21Catalog = buildApiCatalogForVersion(AngularVersion.v21);
    const v21Statuses = buildStatusOptionsForVersion(AngularVersion.v21);
    expect(v21Statuses.map((opt) => ({ id: opt.id, count: opt.count }))).toEqual([
      { id: 'stable', count: v21Catalog.length },
      { id: 'experimental', count: 0 },
      { id: 'deprecated', count: 0 },
    ]);
    expect(v21Statuses.reduce((sum, opt) => sum + opt.count, 0)).toBe(v21Catalog.length);
  });

  it('omits fnName and fn search tokens for the 6 v22-only composables in v21 while preserving them in v22', () => {
    const v22OnlyComposables: ReadonlyArray<{ route: string; fnName: string }> = [
      { route: '/docs/browser-web-apis/vibration', fnName: 'injectVibration' },
      { route: '/docs/browser-web-apis/file-system-access', fnName: 'injectFileSystemAccess' },
      { route: '/docs/browser-web-apis/web-storage', fnName: 'injectWebStorage' },
      { route: '/docs/browser-web-apis/storage-manager', fnName: 'injectStorageManager' },
      { route: '/docs/browser-web-apis/compression', fnName: 'injectCompression' },
      { route: '/docs/browser-web-apis/web-locks', fnName: 'injectWebLocks' },
    ];

    const v21Catalog = buildApiCatalogForVersion(AngularVersion.v21);
    const v22Catalog = buildApiCatalogForVersion(AngularVersion.v22);

    for (const { route, fnName } of v22OnlyComposables) {
      const v21Entry = v21Catalog.find((entry) => entry.route === route);
      expect(v21Entry, `Expected ${route} in v21 catalog`).toBeDefined();
      expect(v21Entry?.hasFn).toBe(false);
      expect(v21Entry?.fnName).toBeNull();
      expect(v21Entry?.searchHaystack).not.toContain(fnName.toLowerCase());
      expect(v21Entry?.searchHaystack).not.toContain('fn function inject');

      const v22Entry = v22Catalog.find((entry) => entry.route === route);
      expect(v22Entry, `Expected ${route} in v22 catalog`).toBeDefined();
      expect(v22Entry?.hasFn).toBe(true);
      expect(v22Entry?.fnName).toBe(fnName);
      expect(v22Entry?.searchHaystack).toContain(fnName.toLowerCase());
    }
  });
});
