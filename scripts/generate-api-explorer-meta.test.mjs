import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildApiExplorerMetaByPackageFromSources,
  buildApiExplorerMetaFromSources,
  renderApiExplorerMetaBarrelModule,
  renderApiExplorerMetaShardModule,
} from './lib/api-explorer-meta.ts';

describe('generate-api-explorer-meta', () => {
  it('emits lightweight boolean deprecated flags without serializing deprecation prose', () => {
    const entries = buildApiExplorerMetaFromSources([
      {
        packageId: 'core',
        docs: [
          {
            id: 'active-api',
            description: 'Active `API` description.',
            importPath: '@angular-helpers/core',
            ssrSupport: 'ssr-safe',
            symbolKind: 'service',
          },
          {
            id: 'legacy-api',
            description: 'Legacy `API` description.',
            importPath: '@angular-helpers/core',
            fnVersion: { name: 'injectLegacyApi' },
            symbolKind: 'function',
            deprecated: {
              message: 'Use `ActiveApi` instead. Long migration prose should not be serialized.',
              replacement: 'ActiveApi',
              since: 'v22',
            },
          },
        ],
      },
    ]);

    assert.deepEqual(entries, [
      {
        route: '/docs/core/active-api',
        description: 'Active API description.',
        fnName: null,
        apiName: null,
        ssrSupport: 'ssr-safe',
        deprecated: false,
        importPath: '@angular-helpers/core',
        symbolKind: 'service',
      },
      {
        route: '/docs/core/legacy-api',
        description: 'Legacy API description.',
        fnName: 'injectLegacyApi',
        apiName: null,
        ssrSupport: null,
        deprecated: true,
        importPath: '@angular-helpers/core',
        symbolKind: 'function',
      },
    ]);

    const barrel = renderApiExplorerMetaBarrelModule(['core']);
    assert.match(barrel, /readonly deprecated: boolean;/);
    assert.match(
      barrel,
      /readonly symbolKind: 'service' \| 'function' \| 'component' \| 'directive' \| 'class' \| 'schematic' \| 'utility';/,
    );

    const shard = renderApiExplorerMetaShardModule('core', entries);
    assert.match(shard, /"deprecated": true/);
    assert.match(shard, /"deprecated": false/);
    assert.match(shard, /"symbolKind": "service"/);
    assert.match(shard, /"symbolKind": "function"/);
    assert.doesNotMatch(shard, /Long migration prose/);
  });

  it('partitions entries by package and renders deterministic shard and static barrel modules', () => {
    const byPackage = buildApiExplorerMetaByPackageFromSources([
      {
        packageId: 'core',
        docs: [
          {
            id: 'inject-platform',
            description: 'Platform helper.',
            importPath: '@angular-helpers/core',
            ssrSupport: 'ssr-safe',
            symbolKind: 'function',
          },
        ],
      },
      {
        packageId: 'browser-web-apis',
        docs: [
          {
            id: 'resize-observer',
            description: 'Resize observer.',
            importPath: '@angular-helpers/browser-web-apis',
            ssrSupport: 'browser-only',
            symbolKind: 'service',
          },
        ],
      },
    ]);

    assert.deepEqual(Object.keys(byPackage), ['core', 'browser-web-apis']);
    assert.equal(byPackage.core.length, 1);
    assert.equal(byPackage['browser-web-apis'].length, 1);

    const shard = renderApiExplorerMetaShardModule(
      'browser-web-apis',
      byPackage['browser-web-apis'],
    );
    assert.match(
      shard,
      /import type \{ ApiExplorerDocMeta \} from '\.\.\/api-explorer-meta\.generated';/,
    );
    assert.match(shard, /export const API_EXPLORER_DOC_META: readonly ApiExplorerDocMeta\[\] = \[/);
    assert.match(shard, /"route": "\/docs\/browser-web-apis\/resize-observer"/);

    const barrel = renderApiExplorerMetaBarrelModule(['core', 'browser-web-apis']);
    assert.match(
      barrel,
      /import \{ API_EXPLORER_DOC_META as BROWSER_WEB_APIS_API_EXPLORER_DOC_META \} from '\.\/api-explorer-meta\/browser-web-apis\.generated';/,
    );
    assert.match(
      barrel,
      /import \{ API_EXPLORER_DOC_META as CORE_API_EXPLORER_DOC_META \} from '\.\/api-explorer-meta\/core\.generated';/,
    );
    assert.match(
      barrel,
      /export const API_EXPLORER_DOC_META: readonly ApiExplorerDocMeta\[\] = \[\n  \.\.\.CORE_API_EXPLORER_DOC_META,\n  \.\.\.BROWSER_WEB_APIS_API_EXPLORER_DOC_META,\n\];/,
    );
  });
});
