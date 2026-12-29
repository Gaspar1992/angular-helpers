import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkLibraryExportCoverage } from './lib/docs-consistency-coverage.ts';

describe('checkLibraryExportCoverage', () => {
  it('fails with a clear deduplicated error when a discovered library is missing from DOCS_BY_LIBRARY', () => {
    const result = checkLibraryExportCoverage({
      entryPoints: [
        { pkg: 'core', entryPoint: 'core', file: '/repo/libs/core/src/index.ts' },
        { pkg: 'ai', entryPoint: 'ai', file: '/repo/libs/ai/src/index.ts' },
        { pkg: 'ai', entryPoint: 'ai/webmcp', file: '/repo/libs/ai/webmcp/src/index.ts' },
      ],
      docsByLibrary: {
        core: {
          file: 'apps/web/src/app/docs/data/core.data.ts',
          corpus: 'injectSignalState',
        },
      },
      getEntryPointExports: (ep) => {
        if (ep.entryPoint === 'core') {
          return ['injectSignalState'];
        }
        return ['injectLanguageModel'];
      },
    });

    assert.equal(result.verifiedEntryPoints, 1);
    assert.equal(result.checkedRuntimeExports, 1);
    assert.equal(result.skippedAllowlistedEntryPoints, 0);
    assert.deepEqual(result.skippedAllowlistedLibraries, []);
    assert.deepEqual(result.unregisteredLibraries, ['ai']);
    assert.equal(result.issues.length, 1);
    assert.match(result.issues[0].message, /"ai"/);
    assert.match(result.issues[0].message, /DOCS_BY_LIBRARY/);
    assert.equal(result.issues[0].file, 'scripts/verify-docs-consistency.ts');
  });

  it('skips libraries explicitly allowlisted in UNDOCUMENTED_LIBRARIES without inflating verifiedEntryPoints', () => {
    const result = checkLibraryExportCoverage({
      entryPoints: [
        { pkg: 'core', entryPoint: 'core', file: '/repo/libs/core/src/index.ts' },
        { pkg: 'internal', entryPoint: 'internal', file: '/repo/libs/internal/src/index.ts' },
        {
          pkg: 'internal',
          entryPoint: 'internal/sub',
          file: '/repo/libs/internal/sub/src/index.ts',
        },
      ],
      docsByLibrary: {
        core: {
          file: 'apps/web/src/app/docs/data/core.data.ts',
          corpus: 'injectSignalState',
        },
      },
      undocumentedLibraries: new Set(['internal']),
      getEntryPointExports: (ep) => {
        if (ep.entryPoint === 'core') {
          return ['injectSignalState'];
        }
        throw new Error(`Should not inspect allowlisted entry point: ${ep.entryPoint}`);
      },
    });

    assert.equal(result.issues.length, 0);
    assert.equal(result.verifiedEntryPoints, 1);
    assert.equal(result.checkedRuntimeExports, 1);
    assert.equal(result.skippedAllowlistedEntryPoints, 2);
    assert.deepEqual(result.skippedAllowlistedLibraries, ['internal']);
    assert.deepEqual(result.unregisteredLibraries, []);
  });

  it('reports missing documented exports, respects symbol exclusions, and excludes unreadable entry points from verifiedEntryPoints', () => {
    const result = checkLibraryExportCoverage({
      entryPoints: [
        { pkg: 'ai', entryPoint: 'ai', file: '/repo/libs/ai/src/index.ts' },
        { pkg: 'ai', entryPoint: 'ai/webmcp', file: '/repo/libs/ai/webmcp/src/index.ts' },
        { pkg: 'ai', entryPoint: 'ai/broken', file: '/repo/libs/ai/broken/src/index.ts' },
      ],
      docsByLibrary: {
        ai: {
          file: 'apps/web/src/app/docs/data/ai.data.ts',
          corpus: 'injectLanguageModel\nexposeSignalAsTool',
        },
      },
      getEntryPointExports: (ep) => {
        if (ep.entryPoint === 'ai') {
          return ['injectLanguageModel', 'INTERNAL_TOKEN', 'undocumentedHelper'];
        }
        if (ep.entryPoint === 'ai/webmcp') {
          return ['exposeSignalAsTool'];
        }
        return null;
      },
      isExcludedSymbol: (_entryPoint, symbolName) => symbolName === 'INTERNAL_TOKEN',
    });

    assert.equal(result.verifiedEntryPoints, 2);
    assert.equal(result.checkedRuntimeExports, 3);
    assert.equal(result.skippedAllowlistedEntryPoints, 0);
    assert.deepEqual(result.unregisteredLibraries, []);
    assert.equal(result.issues.length, 2);
    assert.match(
      result.issues[0].message,
      /Public runtime export "undocumentedHelper" from "@angular-helpers\/ai" is not documented/,
    );
    assert.equal(result.issues[0].file, 'apps/web/src/app/docs/data/ai.data.ts');
    assert.match(result.issues[1].message, /Could not load entry point source file/);
    assert.equal(result.issues[1].file, '/repo/libs/ai/broken/src/index.ts');
  });
});
