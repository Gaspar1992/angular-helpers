import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  checkNoStaticImportEdge,
  defaultStatsPath,
  matchesModule,
  normalizePath,
  parseStatsPath,
} from './chunk-stats-verifier.mjs';

describe('chunk stats verifier helpers', () => {
  it('resolves defaultStatsPath to dist/angular-helpers/browser-stats.json at the repo root', () => {
    const expected = path.resolve(
      import.meta.dirname,
      '..',
      '..',
      'dist',
      'angular-helpers',
      'browser-stats.json',
    );
    assert.equal(defaultStatsPath, expected);
  });

  it('normalizes Windows backslashes and nullish values', () => {
    assert.equal(normalizePath('apps\\web\\src\\main.ts'), 'apps/web/src/main.ts');
    assert.equal(normalizePath('apps/web/src/main.ts'), 'apps/web/src/main.ts');
    assert.equal(normalizePath(null), '');
    assert.equal(normalizePath(undefined), '');
  });

  it('matches exact and suffix module paths across path separators', () => {
    assert.equal(matchesModule('apps/web/src/main.ts', 'apps/web/src/main.ts'), true);
    assert.equal(matchesModule('/repo/apps/web/src/main.ts', 'apps/web/src/main.ts'), true);
    assert.equal(matchesModule('C:\\repo\\apps\\web\\src\\main.ts', 'apps/web/src/main.ts'), true);
    assert.equal(matchesModule('my-apps/web/src/main.ts', 'apps/web/src/main.ts'), false);
    assert.equal(matchesModule(undefined, 'apps/web/src/main.ts'), false);
  });

  it('parses --stats flag or falls back to defaultStatsPath', () => {
    assert.equal(parseStatsPath([]), defaultStatsPath);
    assert.equal(parseStatsPath(['--stats']), defaultStatsPath);
    assert.equal(
      parseStatsPath(['--stats', 'tmp/custom-stats.json']),
      path.resolve('tmp/custom-stats.json'),
    );
  });

  it('reports missing source module in checkNoStaticImportEdge', () => {
    const errors = checkNoStaticImportEdge(
      {},
      {
        sourceModule: 'apps/web/src/a.ts',
        targetModule: 'apps/web/src/b.ts',
        remediation: 'Use dynamic import.',
      },
    );
    assert.deepEqual(errors, ['Could not locate apps/web/src/a.ts in browser-stats.json inputs.']);
  });

  it('ignores dynamic imports and flags static import edges with remediation', () => {
    const sourceModule = 'apps/web/src/a.ts';
    const targetModule = 'apps/web/src/b.ts';

    const dynamicOnlyErrors = checkNoStaticImportEdge(
      {
        [sourceModule]: {
          imports: [{ path: targetModule, kind: 'dynamic-import' }],
        },
      },
      { sourceModule, targetModule, remediation: 'Use dynamic import.' },
    );
    assert.deepEqual(dynamicOnlyErrors, []);

    const staticErrors = checkNoStaticImportEdge(
      {
        [sourceModule]: {
          imports: [
            { path: targetModule, kind: 'import-statement' },
            { path: `/abs/${targetModule}` },
          ],
        },
      },
      { sourceModule, targetModule, remediation: 'Use dynamic import.' },
    );
    assert.deepEqual(staticErrors, [
      `${sourceModule} has 2 static import edge(s) (import-statement, unknown) to ${targetModule}. Use dynamic import.`,
    ]);
  });
});
