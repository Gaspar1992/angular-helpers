import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { verifyDocsChunks } from './verify-docs-chunks.mjs';

const RESOLVER = 'apps/web/src/app/docs/services/service-detail.resolver.ts';
const DETAIL =
  'apps/web/src/app/docs/feature/unified-service-detail/unified-service-detail.component.ts';
const DOCS_ROUTES = 'apps/web/src/app/docs/docs.routes.ts';
const API_TABLE = 'apps/web/src/app/docs/shared/api-table/docs-api-table.component.ts';
const STACKBLITZ = 'apps/web/src/app/docs/utils/stackblitz-providers.ts';

describe('docs chunk boundary verification', () => {
  it('passes when service-detail.resolver.ts has no static edge to unified-service-detail.component.ts and detail stays lazy', () => {
    const stats = {
      inputs: {
        [RESOLVER]: {
          bytes: 4000,
          imports: [
            { path: 'apps/web/src/app/docs/data/v22/core.data.ts', kind: 'dynamic-import' },
          ],
        },
      },
      outputs: {
        'chunk-ROUTES.js': {
          entryPoint: DOCS_ROUTES,
          bytes: 12_000,
          inputs: {
            [DOCS_ROUTES]: { bytesInOutput: 8000 },
            [RESOLVER]: { bytesInOutput: 4000 },
          },
        },
        'chunk-DETAIL.js': {
          entryPoint: DETAIL,
          bytes: 65_000,
          inputs: {
            [DETAIL]: { bytesInOutput: 41_000 },
            [API_TABLE]: { bytesInOutput: 18_000 },
            [STACKBLITZ]: { bytesInOutput: 6000 },
          },
        },
      },
    };

    const result = verifyDocsChunks(stats);
    assert.deepEqual(result.errors, []);
    assert.equal(result.summary.docsRoutesChunk, 'chunk-ROUTES.js');
    assert.equal(result.summary.detailChunk, 'chunk-DETAIL.js');
  });

  it('fails when service-detail.resolver.ts has a static import edge to unified-service-detail.component.ts', () => {
    const stats = {
      inputs: {
        [RESOLVER]: {
          bytes: 4000,
          imports: [{ path: DETAIL, kind: 'import-statement' }],
        },
      },
      outputs: {
        'chunk-ROUTES.js': {
          entryPoint: DOCS_ROUTES,
          bytes: 79_000,
          inputs: {
            [DOCS_ROUTES]: { bytesInOutput: 8000 },
            [RESOLVER]: { bytesInOutput: 4000 },
            [DETAIL]: { bytesInOutput: 41_000 },
            [API_TABLE]: { bytesInOutput: 18_000 },
            [STACKBLITZ]: { bytesInOutput: 6000 },
          },
        },
        'chunk-DETAIL.js': {
          entryPoint: DETAIL,
          bytes: 672,
          inputs: {},
        },
      },
    };

    const { errors } = verifyDocsChunks(stats);
    assert.equal(
      errors.some((err) => err.includes('static import edge(s) (import-statement)')),
      true,
    );
    assert.equal(
      errors.some((err) => err.includes('unexpectedly bundles') && err.includes(DETAIL)),
      true,
    );
    assert.equal(
      errors.some((err) => err.includes('unexpectedly bundles') && err.includes(API_TABLE)),
      true,
    );
    assert.equal(
      errors.some((err) => err.includes('unexpectedly bundles') && err.includes(STACKBLITZ)),
      true,
    );
    assert.equal(
      errors.some((err) => err.includes('collapsed to a stub')),
      true,
    );
  });

  it('fails when required modules or chunks are missing from stats', () => {
    const { errors } = verifyDocsChunks({ inputs: {}, outputs: {} });
    assert.equal(errors.length, 3);
  });
});
