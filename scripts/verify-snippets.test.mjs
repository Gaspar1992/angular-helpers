import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  NON_TS_DOC_LIBRARIES,
  assertSnippetLibraryCoverage,
  checkSnippetLibraryCoverage,
} from './lib/snippet-coverage.ts';
import { discoverWorkspacePackages } from './lib/workspace-packages.mjs';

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
 * Extracts top-level keys from a `const <CONST_NAME>: ... = { ... };` object literal
 * in `scripts/verify-snippets.ts`.
 */
function parseObjectLiteralKeys(source, constName) {
  const startMatch = new RegExp(`const\\s+${constName}\\b[^=]*=\\s*\\{`).exec(source);
  assert.ok(startMatch, `Expected ${constName} object literal in scripts/verify-snippets.ts`);

  const keys = [];
  let i = startMatch.index + startMatch[0].length;
  let depth = 1;
  let quote = null;

  while (i < source.length && depth > 0) {
    const ch = source[i];
    const prev = source[i - 1];

    if (quote) {
      if (ch === quote && prev !== '\\') {
        quote = null;
      }
      i++;
      continue;
    }

    if (ch === '/' && source[i + 1] === '/') {
      const nl = source.indexOf('\n', i);
      i = nl === -1 ? source.length : nl + 1;
      continue;
    }

    if (ch === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      i = end === -1 ? source.length : end + 2;
      continue;
    }

    if (ch === '{') {
      depth++;
      i++;
      continue;
    }

    if (ch === '}') {
      depth--;
      i++;
      continue;
    }

    if (depth === 1) {
      const rest = source.slice(i);
      const keyMatch = /^(?:(['"])([a-z0-9-]+)\1|([a-zA-Z0-9_$]+))\s*:/.exec(rest);
      if (keyMatch) {
        keys.push(keyMatch[2] ?? keyMatch[3]);
        i += keyMatch[0].length;
        continue;
      }
    }

    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
    }
    i++;
  }

  return keys;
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
  it('registers every publishable library under libs/ in TS_DOC_DATASETS or NON_TS_DOC_LIBRARIES', () => {
    const source = fs.readFileSync(VERIFY_SNIPPETS_PATH, 'utf8');
    const tsDocLibraries = parseObjectLiteralKeys(source, 'TS_DOC_DATASETS');
    const nonTsDocLibraries = parseObjectLiteralKeys(source, 'NON_TS_DOC_DATASETS');

    assert.ok(tsDocLibraries.includes('testing'), 'Expected testing docs dataset to be registered');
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

  it('uses DEMO_REGISTRY and TESTING_SERVICES without static per-snippet allowlists and preserves strict ngc flags', () => {
    const source = fs.readFileSync(VERIFY_SNIPPETS_PATH, 'utf8');

    assert.match(
      source,
      /import\s*\{\s*DEMO_REGISTRY\s*\}\s*from\s*'\.\.\/apps\/web\/src\/app\/demo\/shared\/demo-registry'/,
    );
    assert.match(
      source,
      /import\s*\{\s*TESTING_SERVICES\s*\}\s*from\s*'\.\.\/apps\/web\/src\/app\/docs\/data\/testing\.data'/,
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
