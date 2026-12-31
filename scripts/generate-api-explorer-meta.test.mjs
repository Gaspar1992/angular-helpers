import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildApiExplorerMetaFromSources,
  renderApiExplorerMetaModule,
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
          },
          {
            id: 'legacy-api',
            description: 'Legacy `API` description.',
            importPath: '@angular-helpers/core',
            fnVersion: { name: 'injectLegacyApi' },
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
      },
      {
        route: '/docs/core/legacy-api',
        description: 'Legacy API description.',
        fnName: 'injectLegacyApi',
        apiName: null,
        ssrSupport: null,
        deprecated: true,
        importPath: '@angular-helpers/core',
      },
    ]);

    const rendered = renderApiExplorerMetaModule(entries);
    assert.match(rendered, /readonly deprecated: boolean;/);
    assert.match(rendered, /"deprecated": true/);
    assert.match(rendered, /"deprecated": false/);
    assert.doesNotMatch(rendered, /Long migration prose/);
  });
});
