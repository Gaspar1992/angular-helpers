import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { tsImport } from 'tsx/esm/api';
import {
  NON_TS_DOC_LIBRARIES,
  assertSnippetLibraryCoverage,
  checkSnippetLibraryCoverage,
} from './lib/snippet-coverage.ts';
import { discoverWorkspacePackages } from './lib/workspace-packages.mjs';

const { PACKAGE_DOC_DATASETS } = await tsImport('./lib/docs-datasets.ts', import.meta.url);

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERIFY_SNIPPETS_PATH = path.join(REPO_ROOT, 'scripts', 'verify-snippets.ts');
const DEMO_REGISTRY_PATH = path.join(
  REPO_ROOT,
  'apps',
  'web',
  'src',
  'app',
  'demo',
  'shared',
  'demo-registry.ts',
);

const tempDirs = [];

function createTempWorkspace() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-snippet-coverage-'));
  tempDirs.push(dir);
  return dir;
}

function writeManifest(rootDir, slug, manifest) {
  const manifestPath = path.join(rootDir, 'libs', slug, 'package.json');
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
}

/**
 * Extracts demo snippet suite files imported by `apps/web/src/app/demo/shared/demo-registry.ts`
 * and verifies every `*.snippets.ts` suite under `apps/web/src/app/demo/` is registered.
 */
function assertDemoRegistryCoversAllSuites(rootDir) {
  const demoDir = path.join(rootDir, 'apps', 'web', 'src', 'app', 'demo');
  const registrySource = fs.readFileSync(path.join(demoDir, 'shared', 'demo-registry.ts'), 'utf8');

  const snippetFiles = [];
  for (const entry of fs.readdirSync(demoDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === 'shared') {
      continue;
    }
    const subDir = path.join(demoDir, entry.name);
    for (const file of fs.readdirSync(subDir)) {
      if (file.endsWith('.snippets.ts')) {
        snippetFiles.push(`../${entry.name}/${file.replace(/\.ts$/, '')}`);
      }
    }
  }

  const missingSuites = snippetFiles.filter(
    (importPath) =>
      !registrySource.includes(`'${importPath}'`) && !registrySource.includes(`"${importPath}"`),
  );

  assert.deepEqual(
    missingSuites,
    [],
    `demo-registry.ts is missing demo snippet suite(s): ${missingSuites.join(', ')}`,
  );
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('verify-snippets opt-out discovery and workspace library parity', () => {
  it('registers every publishable library under libs/ in PACKAGE_DOC_DATASETS and partitions TS vs NON_TS_DOC_LIBRARIES', () => {
    const tsDocLibraries = PACKAGE_DOC_DATASETS.filter(
      ({ packageId }) => !Object.hasOwn(NON_TS_DOC_LIBRARIES, packageId),
    ).map(({ packageId }) => packageId);
    const nonTsDocLibraries = PACKAGE_DOC_DATASETS.filter(({ packageId }) =>
      Object.hasOwn(NON_TS_DOC_LIBRARIES, packageId),
    ).map(({ packageId }) => packageId);

    const testingDataset = PACKAGE_DOC_DATASETS.find(({ packageId }) => packageId === 'testing');
    assert.ok(tsDocLibraries.includes('testing'), 'Expected testing docs dataset to be registered');
    assert.ok(
      testingDataset && testingDataset.docs.length > 0,
      'Expected testing docs dataset to contain documented entries',
    );
    assert.deepEqual(nonTsDocLibraries, Object.keys(NON_TS_DOC_LIBRARIES));

    const result = assertSnippetLibraryCoverage(REPO_ROOT, tsDocLibraries, NON_TS_DOC_LIBRARIES);
    const discovered = discoverWorkspacePackages(REPO_ROOT);

    assert.deepEqual(result.missingSlugs, []);
    assert.deepEqual(result.overlappingSlugs, []);
    assert.deepEqual(result.unknownRegisteredSlugs, []);
    assert.equal(
      tsDocLibraries.length + nonTsDocLibraries.length,
      discovered.allSlugs.length,
      'Expected every publishable workspace library to be accounted for',
    );
  });

  it('uses DEMO_REGISTRY and shared PACKAGE_DOC_DATASETS without static per-snippet allowlists and preserves strict ngc flags', () => {
    const source = fs.readFileSync(VERIFY_SNIPPETS_PATH, 'utf8');

    assert.match(
      source,
      /import\s*\{\s*DEMO_REGISTRY\s*\}\s*from\s*'\.\.\/apps\/web\/src\/app\/demo\/shared\/demo-registry'/,
    );
    assert.match(
      source,
      /import\s*\{\s*PACKAGE_DOC_DATASETS\s*\}\s*from\s*'\.\/lib\/docs-datasets\.ts'/,
    );
    const testingDataset = PACKAGE_DOC_DATASETS.find(({ packageId }) => packageId === 'testing');
    assert.ok(
      testingDataset &&
        testingDataset.docs.length > 0 &&
        !Object.hasOwn(NON_TS_DOC_LIBRARIES, 'testing'),
      'Expected testing docs dataset to be covered by PACKAGE_DOC_DATASETS for ngc compilation',
    );
    assert.doesNotMatch(source, /COVERED_BROWSER_API_SNIPPET_IDS/);
    assert.doesNotMatch(source, /COVERED_DOC_EXAMPLES/);
    assert.match(source, /strictInjectionParameters:\s*true/);
    assert.match(source, /strictInputAccessModifiers:\s*true/);
    assert.match(source, /strictTemplates:\s*true/);
    assert.match(source, /strictStandalone:\s*true/);
  });

  it('includes every *.snippets.ts demo suite in DEMO_REGISTRY', () => {
    assert.ok(fs.existsSync(DEMO_REGISTRY_PATH), 'Expected demo-registry.ts to exist');
    assert.doesNotThrow(() => assertDemoRegistryCoversAllSuites(REPO_ROOT));
  });

  it('fails with a clear error when a publishable workspace library under libs/ is omitted from snippet verification', () => {
    const workspaceDir = createTempWorkspace();
    writeManifest(workspaceDir, 'core', { name: '@angular-helpers/core' });
    writeManifest(workspaceDir, 'schematics', {
      name: '@angular-helpers/schematics',
      schematics: './collection.json',
    });
    writeManifest(workspaceDir, 'new-analytics', { name: '@angular-helpers/new-analytics' });
    writeManifest(workspaceDir, 'internal-helper', {
      name: '@angular-helpers/internal-helper',
      private: true,
    });

    const result = checkSnippetLibraryCoverage(workspaceDir, ['core'], NON_TS_DOC_LIBRARIES);
    assert.deepEqual(result.missingSlugs, ['new-analytics']);

    assert.throws(
      () => assertSnippetLibraryCoverage(workspaceDir, ['core'], NON_TS_DOC_LIBRARIES),
      (error) => {
        assert.match(error.message, /new-analytics/);
        assert.match(error.message, /scripts\/verify-snippets\.ts/);
        assert.doesNotMatch(error.message, /internal-helper/);
        assert.doesNotMatch(error.message, /schematics/);
        return true;
      },
    );
  });

  it('fails when a library is registered in both TS_DOC_DATASETS and NON_TS_DOC_LIBRARIES or does not exist', () => {
    const workspaceDir = createTempWorkspace();
    writeManifest(workspaceDir, 'core', { name: '@angular-helpers/core' });
    writeManifest(workspaceDir, 'schematics', {
      name: '@angular-helpers/schematics',
      schematics: './collection.json',
    });

    assert.throws(
      () =>
        assertSnippetLibraryCoverage(
          workspaceDir,
          ['core', 'schematics', 'ghost-lib'],
          NON_TS_DOC_LIBRARIES,
        ),
      (error) => {
        assert.match(error.message, /both TS_DOC_DATASETS and NON_TS_DOC_LIBRARIES: schematics/);
        assert.match(error.message, /unknown workspace library dataset\(s\): ghost-lib/);
        return true;
      },
    );
  });
});
