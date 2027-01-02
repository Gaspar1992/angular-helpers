import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import eslintConfig from '../eslint.config.js';
import { PUBLISHED_PACKAGES } from './lib/published-packages.mjs';
import {
  CANONICAL_PACKAGE_ORDER,
  assertWorkspacePackageParity,
  discoverWorkspacePackages,
  parseReleaseWorkflowPackageOptions,
} from './lib/workspace-packages.mjs';
import { getLintPackages } from './lint-packages.mjs';
import { getPublishPackages } from './publish-packages.mjs';
import {
  ENTRY_POINT_MIN_ANGULAR_MAJOR,
  buildBrowserSubentriesSpec,
  buildSchematicsCompatSpec,
  getLtsPackages,
  getSchematicsCompatPackages,
} from './verify-angular-lts.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempDirs = [];

function createTempWorkspace() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-workspace-parity-'));
  tempDirs.push(dir);
  return dir;
}

function writeManifest(rootDir, slug, manifest) {
  const manifestPath = path.join(rootDir, 'libs', slug, 'package.json');
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
}

function writeReleaseWorkflow(rootDir, options) {
  const workflowPath = path.join(rootDir, '.github', 'workflows', 'release.yml');
  fs.mkdirSync(path.dirname(workflowPath), { recursive: true });
  const optionLines = options.map((opt) => `          - ${opt}`).join('\n');
  const content = [
    'name: Release',
    'on:',
    '  workflow_dispatch:',
    '    inputs:',
    '      package:',
    "        description: 'Package to release'",
    '        required: true',
    "        default: 'all'",
    '        type: choice',
    '        options:',
    optionLines,
    '      dry_run:',
    '        type: boolean',
    '',
  ].join('\n');
  fs.writeFileSync(workflowPath, content, 'utf8');
}

function writeProjectConfig(rootDir, slug, projectConfig) {
  const projectPath = path.join(rootDir, 'libs', slug, 'project.json');
  fs.mkdirSync(path.dirname(projectPath), { recursive: true });
  fs.writeFileSync(projectPath, JSON.stringify(projectConfig, null, 2), 'utf8');
}

function getModuleBoundaryRuleOptions(config, filesMatcher) {
  const block = config.find(
    (entry) =>
      Array.isArray(entry?.files) &&
      filesMatcher(entry.files) &&
      Array.isArray(entry?.rules?.['@nx/enforce-module-boundaries']),
  );
  assert.ok(block, 'Expected @nx/enforce-module-boundaries rule block in eslint.config.js');
  const [, options] = block.rules['@nx/enforce-module-boundaries'];
  return options;
}

function assertEslintScopeParity(rootDir, config) {
  const discovered = discoverWorkspacePackages(rootDir);
  const baseOptions = getModuleBoundaryRuleOptions(config, (files) => files.includes('**/*.ts'));
  const schematicsOptions = getModuleBoundaryRuleOptions(config, (files) =>
    files.includes('libs/*/schematics/**/*.ts'),
  );

  assert.equal(
    baseOptions?.enforceBuildableLibDependency,
    true,
    'Expected base @nx/enforce-module-boundaries rule to set enforceBuildableLibDependency: true',
  );
  assert.ok(
    Array.isArray(baseOptions?.depConstraints),
    'Expected base @nx/enforce-module-boundaries rule to define depConstraints',
  );

  const configuredSourceTags = new Set(
    baseOptions.depConstraints
      .map((constraint) => constraint?.sourceTag)
      .filter((tag) => typeof tag === 'string'),
  );

  const missingScopes = [];
  for (const pkg of discovered.all) {
    const projectJsonPath = path.join(rootDir, 'libs', pkg.slug, 'project.json');
    assert.ok(
      fs.existsSync(projectJsonPath),
      `Expected libs/${pkg.slug}/project.json to exist for ${pkg.name}`,
    );
    const projectJson = JSON.parse(fs.readFileSync(projectJsonPath, 'utf8'));
    const scopeTags = Array.isArray(projectJson.tags)
      ? projectJson.tags.filter((tag) => typeof tag === 'string' && tag.startsWith('scope:'))
      : [];
    assert.ok(
      scopeTags.length > 0,
      `Expected libs/${pkg.slug}/project.json to declare at least one scope:* tag`,
    );

    for (const scopeTag of scopeTags) {
      if (!configuredSourceTags.has(scopeTag)) {
        missingScopes.push(`${scopeTag} (from libs/${pkg.slug}/project.json)`);
      }
    }
  }

  assert.deepEqual(
    missingScopes,
    [],
    `eslint.config.js @nx/enforce-module-boundaries depConstraints is missing library scope(s): ${missingScopes.join(', ')}. Add a depConstraints entry for each scope in eslint.config.js.`,
  );

  assert.equal(
    schematicsOptions?.enforceBuildableLibDependency,
    true,
    'Expected libs/*/schematics/**/*.ts @nx/enforce-module-boundaries override to preserve enforceBuildableLibDependency: true',
  );
  assert.deepEqual(
    schematicsOptions?.depConstraints,
    baseOptions.depConstraints,
    'Expected libs/*/schematics/**/*.ts @nx/enforce-module-boundaries override to preserve base depConstraints',
  );
  assert.ok(
    Array.isArray(schematicsOptions?.allow) && schematicsOptions.allow.length > 0,
    'Expected libs/*/schematics/**/*.ts @nx/enforce-module-boundaries override to preserve schematics allow list',
  );
}

function assertEslintScriptsToolsParity(rootDir, config) {
  const baseBlock = config.find(
    (entry) =>
      Array.isArray(entry?.files) &&
      entry.files.includes('**/*.ts') &&
      Array.isArray(entry?.rules?.['@nx/enforce-module-boundaries']),
  );
  assert.ok(baseBlock, 'Expected shared ESLint rule block matching **/*.ts in eslint.config.js');

  for (const requiredGlob of [
    '**/*.ts',
    '**/*.mts',
    '**/*.tsx',
    '**/*.js',
    '**/*.jsx',
    '**/*.mjs',
    '**/*.cjs',
  ]) {
    assert.ok(
      baseBlock.files.includes(requiredGlob),
      `Expected eslint.config.js shared rule block to include ${requiredGlob}`,
    );
  }
  assert.ok(
    Array.isArray(baseBlock.rules?.['no-restricted-imports']),
    'Expected eslint.config.js shared rule block to enforce no-restricted-imports',
  );

  const packageJsonPath = path.join(rootDir, 'package.json');
  assert.ok(fs.existsSync(packageJsonPath), `Expected package.json to exist at ${packageJsonPath}`);
  const pkgJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
  const lintScript = pkgJson.scripts?.lint ?? '';
  const lintScriptsCmd = pkgJson.scripts?.['lint:scripts'] ?? '';

  assert.match(
    lintScriptsCmd,
    /\beslint\b.*--max-warnings=0.*\bscripts\b.*\btools\b/,
    'Expected package.json scripts["lint:scripts"] to run eslint --max-warnings=0 on scripts and tools',
  );
  assert.match(
    lintScript,
    /\bpnpm run lint:scripts\b/,
    'Expected package.json scripts.lint to invoke pnpm run lint:scripts',
  );

  const lintStaged = pkgJson['lint-staged'] ?? {};
  const eslintStagedEntry = Object.entries(lintStaged).find(
    ([, command]) => typeof command === 'string' && /\beslint\b.*--max-warnings=0/.test(command),
  );
  assert.ok(
    eslintStagedEntry,
    'Expected package.json lint-staged to define an eslint --max-warnings=0 entry',
  );
  const [eslintStagedGlob] = eslintStagedEntry;
  for (const ext of ['ts', 'mts', 'js', 'mjs', 'cjs', 'html']) {
    assert.ok(
      new RegExp(`\\{[^}]*\\b${ext}\\b[^}]*\\}`).test(eslintStagedGlob),
      `Expected package.json lint-staged ESLint glob "${eslintStagedGlob}" to include .${ext}`,
    );
  }
}

function getWebWorkerRestrictedImportsBlock(config) {
  const block = config.find((entry) => {
    if (!Array.isArray(entry?.files)) {
      return false;
    }
    const rule = entry?.rules?.['no-restricted-imports'];
    if (!Array.isArray(rule) || rule[0] !== 'error') {
      return false;
    }
    const [, options] = rule;
    return (
      Array.isArray(options?.paths) && options.paths.some((item) => item?.name === '@angular/core')
    );
  });
  assert.ok(
    block,
    'Expected Web Worker no-restricted-imports rule block (blocking @angular/core) in eslint.config.js',
  );
  return block;
}

const SKIPPED_WORKER_SCAN_DIRS = new Set(['node_modules', 'dist', 'coverage', 'schematics']);

function isWorkerExportKey(exportKey) {
  return (
    exportKey === './worker' ||
    exportKey === './workers' ||
    exportKey.endsWith('/worker') ||
    exportKey.endsWith('/workers')
  );
}

function collectExportedWorkerSrcDirs(pkgSlug, exportsField) {
  if (!exportsField || typeof exportsField !== 'object') {
    return [];
  }

  const dirs = new Set();
  const collectTarget = (target) => {
    if (typeof target === 'string') {
      const normalized = path.posix.join('libs', pkgSlug, target);
      const dir = path.posix.dirname(normalized);
      dirs.add(dir);
      return;
    }
    if (target && typeof target === 'object') {
      for (const nested of Object.values(target)) {
        collectTarget(nested);
      }
    }
  };

  for (const [exportKey, target] of Object.entries(exportsField)) {
    if (isWorkerExportKey(exportKey)) {
      collectTarget(target);
    }
  }

  return [...dirs].sort();
}

function collectFilesystemWorkerSrcDirs(libDir, pkgSlug) {
  const dirs = new Set();

  const walk = (absDir, relSegments, insideSrc) => {
    if (!fs.existsSync(absDir)) {
      return;
    }

    for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) {
        continue;
      }
      if (entry.name.startsWith('.') || SKIPPED_WORKER_SCAN_DIRS.has(entry.name)) {
        continue;
      }

      const nextAbs = path.join(absDir, entry.name);
      const nextRel = [...relSegments, entry.name];
      const nextInsideSrc = insideSrc || entry.name === 'src';

      if (entry.name === 'worker' || entry.name === 'workers') {
        if (insideSrc) {
          dirs.add(path.posix.join('libs', pkgSlug, ...nextRel));
        } else if (fs.existsSync(path.join(nextAbs, 'src'))) {
          dirs.add(path.posix.join('libs', pkgSlug, ...nextRel, 'src'));
        }
      }

      walk(nextAbs, nextRel, nextInsideSrc);
    }
  };

  walk(libDir, [], false);
  return [...dirs].sort();
}

function assertEslintWorkerGlobParity(rootDir, config) {
  const discovered = discoverWorkspacePackages(rootDir);
  const workerBlock = getWebWorkerRestrictedImportsBlock(config);
  const workerGlobs = workerBlock.files.filter((glob) => typeof glob === 'string');
  const uncoveredDirs = [];

  for (const pkg of discovered.apfPackages) {
    const pkgJson = JSON.parse(fs.readFileSync(pkg.manifestPath, 'utf8'));
    const workerDirs = new Map();

    for (const dir of collectExportedWorkerSrcDirs(pkg.slug, pkgJson.exports)) {
      workerDirs.set(dir, `from libs/${pkg.slug}/package.json exports`);
    }
    for (const dir of collectFilesystemWorkerSrcDirs(pkg.libDir, pkg.slug)) {
      if (!workerDirs.has(dir)) {
        workerDirs.set(dir, `from libs/${pkg.slug} source tree`);
      }
    }

    for (const [workerDir, origin] of [...workerDirs.entries()].sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      const probeFiles = [`${workerDir}/index.ts`, `${workerDir}/nested/helper.ts`];
      const isCovered = probeFiles.every((probeFile) =>
        workerGlobs.some((glob) => path.posix.matchesGlob(probeFile, glob)),
      );
      if (!isCovered) {
        uncoveredDirs.push(`${workerDir} (${origin})`);
      }
    }
  }

  assert.deepEqual(
    uncoveredDirs,
    [],
    `eslint.config.js Web Worker no-restricted-imports files globs do not cover worker source directory(ies): ${uncoveredDirs.join(', ')}. Add matching globs to eslint.config.js.`,
  );
}

function assertEslintLibraryOnPushParity(config) {
  const expectedIgnores = ['**/*.spec.ts', '**/*.test.ts', '**/*.bench.ts'];

  const preferOnPushBlock = config.find(
    (entry) =>
      Array.isArray(entry?.files) &&
      entry.files.includes('libs/**/*.ts') &&
      entry?.rules?.['@angular-eslint/prefer-on-push-component-change-detection'] === 'error',
  );
  assert.ok(
    preferOnPushBlock,
    'Expected eslint.config.js to enforce @angular-eslint/prefer-on-push-component-change-detection at error severity on libs/**/*.ts',
  );
  assert.ok(
    preferOnPushBlock.files.includes('apps/web/src/app/**/*.ts'),
    'Expected @angular-eslint/prefer-on-push-component-change-detection rule block to also cover apps/web/src/app/**/*.ts',
  );
  for (const ignorePattern of expectedIgnores) {
    assert.ok(
      Array.isArray(preferOnPushBlock.ignores) && preferOnPushBlock.ignores.includes(ignorePattern),
      `Expected @angular-eslint/prefer-on-push-component-change-detection rule block to ignore ${ignorePattern}`,
    );
  }

  const explicitOnPushBlock = config.find(
    (entry) =>
      Array.isArray(entry?.files) &&
      entry.files.includes('libs/**/*.ts') &&
      Array.isArray(entry?.rules?.['no-restricted-syntax']) &&
      entry.rules['no-restricted-syntax'][0] === 'error',
  );
  assert.ok(
    explicitOnPushBlock,
    'Expected eslint.config.js to enforce explicit ChangeDetectionStrategy.OnPush via no-restricted-syntax on libs/**/*.ts',
  );
  assert.ok(
    !explicitOnPushBlock.files.includes('apps/web/src/app/**/*.ts'),
    'Expected explicit OnPush no-restricted-syntax rule block to stay scoped to libs/**/*.ts without apps/web/src/app/**/*.ts',
  );
  for (const ignorePattern of expectedIgnores) {
    assert.ok(
      Array.isArray(explicitOnPushBlock.ignores) &&
        explicitOnPushBlock.ignores.includes(ignorePattern),
      `Expected explicit OnPush no-restricted-syntax rule block to ignore ${ignorePattern}`,
    );
  }

  const restrictedEntries = explicitOnPushBlock.rules['no-restricted-syntax'].slice(1);
  const selectors = restrictedEntries
    .map((item) => (typeof item === 'string' ? item : item?.selector))
    .filter((selector) => typeof selector === 'string');

  assert.ok(
    selectors.some(
      (selector) =>
        selector.includes('Component') &&
        selector.includes('changeDetection') &&
        selector.includes(':not('),
    ),
    'Expected explicit OnPush no-restricted-syntax rules to reject @Component decorators omitting changeDetection',
  );
  assert.ok(
    selectors.some(
      (selector) =>
        selector.includes('Component') &&
        selector.includes('ChangeDetectionStrategy') &&
        selector.includes('OnPush'),
    ),
    'Expected explicit OnPush no-restricted-syntax rules to reject @Component decorators not set to ChangeDetectionStrategy.OnPush',
  );
}

function parseVitestCoverageThresholdGlobs(rootDir) {
  const vitestConfigPath = path.join(rootDir, 'vitest.config.ts');
  assert.ok(
    fs.existsSync(vitestConfigPath),
    `Expected vitest.config.ts to exist at ${vitestConfigPath}`,
  );
  const source = fs.readFileSync(vitestConfigPath, 'utf8');
  const startMatch = /const\s+coverageThresholds\s*=\s*\{/.exec(source);
  assert.ok(startMatch, 'Expected coverageThresholds object in vitest.config.ts');

  const globs = [];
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

    if (depth === 1 && (ch === "'" || ch === '"')) {
      const start = i + 1;
      let end = start;
      while (end < source.length && !(source[end] === ch && source[end - 1] !== '\\')) {
        end++;
      }
      const key = source.slice(start, end);
      let next = end + 1;
      while (next < source.length && /\s/.test(source[next])) {
        next++;
      }
      if (source[next] === ':' && key.startsWith('libs/')) {
        globs.push(key);
      }
      i = end + 1;
      continue;
    }

    if (ch === "'" || ch === '"') {
      quote = ch;
    }
    i++;
  }

  return globs;
}

function extractExportedSrcDirs(pkgSlug, exportsField) {
  if (!exportsField || typeof exportsField !== 'object') {
    return [];
  }

  const dirs = new Set();
  const collectTarget = (target) => {
    if (typeof target === 'string') {
      const normalized = path.posix.join('libs', pkgSlug, target);
      const dir = path.posix.dirname(normalized);
      if (dir === `libs/${pkgSlug}/src` || dir.endsWith('/src') || dir.includes('/src/')) {
        dirs.add(dir);
      }
      return;
    }
    if (target && typeof target === 'object') {
      for (const nested of Object.values(target)) {
        collectTarget(nested);
      }
    }
  };

  for (const target of Object.values(exportsField)) {
    collectTarget(target);
  }

  return [...dirs].sort();
}

function assertVitestCoverageThresholdParity(rootDir, thresholdGlobs) {
  const discovered = discoverWorkspacePackages(rootDir);
  const libGlobs = thresholdGlobs.filter(
    (glob) => typeof glob === 'string' && glob.startsWith('libs/'),
  );
  const missingDirs = [];

  for (const pkg of discovered.apfPackages) {
    const pkgJson = JSON.parse(fs.readFileSync(pkg.manifestPath, 'utf8'));
    const exportedSrcDirs = extractExportedSrcDirs(pkg.slug, pkgJson.exports);
    assert.ok(
      exportedSrcDirs.length > 0,
      `Expected libs/${pkg.slug}/package.json to declare at least one exported src entry point`,
    );

    for (const srcDir of exportedSrcDirs) {
      const probeFile = `${srcDir}/index.ts`;
      const isCovered = libGlobs.some((glob) => path.posix.matchesGlob(probeFile, glob));
      if (!isCovered) {
        missingDirs.push(`${srcDir} (from libs/${pkg.slug}/package.json)`);
      }
    }
  }

  assert.deepEqual(
    missingDirs,
    [],
    `vitest.config.ts coverageThresholds is missing libs/ glob(s) covering exported src directories: ${missingDirs.join(', ')}. Add a package-wide or subpath glob in vitest.config.ts.`,
  );
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('workspace package discovery and CI parity', () => {
  it('discovers all non-private @angular-helpers/* packages and classifies APF libs separately from schematics', () => {
    const discovered = discoverWorkspacePackages(REPO_ROOT);

    assert.ok(discovered.allSlugs.includes('ai'), 'Expected @angular-helpers/ai to be discovered');
    assert.ok(
      discovered.apfSlugs.includes('ai'),
      'Expected @angular-helpers/ai to be classified as an APF library',
    );
    assert.ok(
      !discovered.apfSlugs.includes('schematics'),
      'Expected schematics to be classified separately from APF libraries',
    );
    assert.equal(discovered.schematicsPackage?.slug, 'schematics');
    assert.equal(discovered.schematicsPackage?.name, '@angular-helpers/schematics');
    assert.equal(discovered.all.length, discovered.apfPackages.length + 1);
    assert.ok(
      discovered.schematicsPackageNames.includes('@angular-helpers/ai'),
      'Expected @angular-helpers/ai to be included in ng-add schematics packages',
    );
  });

  it('keeps lint, LTS, release publishing, and release workflow options in parity with libs/*/package.json', () => {
    const lintPackages = getLintPackages(REPO_ROOT);
    const ltsPackages = getLtsPackages(REPO_ROOT);
    const ltsSchematicsPackages = getSchematicsCompatPackages(REPO_ROOT);
    const publishPackages = getPublishPackages(REPO_ROOT);
    const releaseWorkflowOptions = parseReleaseWorkflowPackageOptions(REPO_ROOT);

    assert.doesNotThrow(() => {
      assertWorkspacePackageParity(REPO_ROOT, {
        lintApfSlugs: lintPackages.apfPackages,
        lintHasSchematics: lintPackages.hasSchematics,
        ltsSlugs: ltsPackages,
        ltsSchematicsPackageNames: ltsSchematicsPackages,
        publishSlugs: publishPackages,
        releaseWorkflowOptions,
      });
    });

    assert.ok(publishPackages.includes('ai'), 'Expected publish packages to include ai');
    assert.ok(
      releaseWorkflowOptions.includes('ai'),
      'Expected release workflow dispatch options to include ai',
    );
    const coreIdx = publishPackages.indexOf('core');
    assert.ok(coreIdx !== -1, 'Expected publish packages to include core');
    for (const dependent of ['browser-web-apis', 'security', 'storage', 'testing', 'worker-http']) {
      assert.ok(
        coreIdx < publishPackages.indexOf(dependent),
        `Expected core to be published before ${dependent}`,
      );
    }
    const testingIdx = publishPackages.indexOf('testing');
    const openlayersIdx = publishPackages.indexOf('openlayers');
    assert.ok(testingIdx !== -1, 'Expected publish packages to include testing');
    assert.ok(openlayersIdx !== -1, 'Expected publish packages to include openlayers');
    assert.ok(testingIdx < openlayersIdx, 'Expected testing to be published before openlayers');

    const schematicsSpec = buildSchematicsCompatSpec(22, ltsSchematicsPackages);
    for (const pkgName of ltsSchematicsPackages) {
      assert.ok(
        schematicsSpec.includes(`"${pkgName}"`),
        `Expected schematics-compat spec to include ${pkgName}`,
      );
    }
  });

  it('keeps eslint.config.js @nx/enforce-module-boundaries scopes and schematics override in parity with libs/*/project.json', () => {
    assert.doesNotThrow(() => {
      assertEslintScopeParity(REPO_ROOT, eslintConfig);
    });

    const baseOptions = getModuleBoundaryRuleOptions(eslintConfig, (files) =>
      files.includes('**/*.ts'),
    );
    const aiConstraint = baseOptions.depConstraints.find(
      (constraint) => constraint.sourceTag === 'scope:ai',
    );
    assert.deepEqual(aiConstraint, {
      sourceTag: 'scope:ai',
      onlyDependOnLibsWithTags: ['scope:ai'],
    });
  });

  it('reports missing scope:<name> tags clearly when eslint.config.js omits a library scope', () => {
    const workspaceDir = createTempWorkspace();
    writeManifest(workspaceDir, 'core', { name: '@angular-helpers/core' });
    writeProjectConfig(workspaceDir, 'core', { tags: ['type:lib', 'scope:core'] });
    writeManifest(workspaceDir, 'unconfigured-lib', {
      name: '@angular-helpers/unconfigured-lib',
    });
    writeProjectConfig(workspaceDir, 'unconfigured-lib', {
      tags: ['type:lib', 'scope:unconfigured-lib'],
    });

    assert.throws(
      () => assertEslintScopeParity(workspaceDir, eslintConfig),
      (error) => {
        assert.match(error.message, /scope:unconfigured-lib/);
        assert.match(error.message, /eslint\.config\.js/);
        return true;
      },
    );
  });

  it('keeps eslint.config.js .mjs/.cjs globs and package.json scripts/tools linting in parity', () => {
    assert.doesNotThrow(() => {
      assertEslintScriptsToolsParity(REPO_ROOT, eslintConfig);
    });
  });

  it('fails scripts/tools ESLint parity when .mjs/.cjs globs or package.json coverage are missing', () => {
    const workspaceDir = createTempWorkspace();
    fs.writeFileSync(
      path.join(workspaceDir, 'package.json'),
      JSON.stringify(
        {
          scripts: {
            lint: 'oxlint --deny-warnings . && nx run-many -t lint && pnpm run lint:tokens',
          },
          'lint-staged': {
            '*.{ts,mts,html}': 'eslint --max-warnings=0',
          },
        },
        null,
        2,
      ),
      'utf8',
    );

    const configWithoutMjsCjs = eslintConfig.map((entry) =>
      Array.isArray(entry?.files) && entry.files.includes('**/*.ts')
        ? { ...entry, files: ['**/*.ts', '**/*.mts', '**/*.tsx', '**/*.js', '**/*.jsx'] }
        : entry,
    );

    assert.throws(
      () => assertEslintScriptsToolsParity(workspaceDir, configWithoutMjsCjs),
      /\*\*\/\*\.mjs/,
    );
    assert.throws(() => assertEslintScriptsToolsParity(workspaceDir, eslintConfig), /lint:scripts/);
  });

  it('keeps eslint.config.js Web Worker no-restricted-imports globs in parity with worker entry points and source directories', () => {
    assert.doesNotThrow(() => {
      assertEslintWorkerGlobParity(REPO_ROOT, eslintConfig);
    });

    const workerBlock = getWebWorkerRestrictedImportsBlock(eslintConfig);
    const workerGlobs = workerBlock.files;

    for (const workerFile of [
      'libs/storage/worker/src/index.ts',
      'libs/storage/worker/src/services/storage-transport.ts',
      'libs/security/regex/src/workers/regex.worker.inline.ts',
      'libs/core/src/workers/worker-pool.ts',
      'libs/storage/src/worker/storage.worker.ts',
    ]) {
      assert.ok(
        workerGlobs.some((glob) => path.posix.matchesGlob(workerFile, glob)),
        `Expected eslint.config.js Web Worker globs to cover ${workerFile}`,
      );
    }

    for (const mainThreadFile of [
      'libs/worker-http/backend/src/index.ts',
      'libs/worker-http/realtime/src/index.ts',
    ]) {
      assert.ok(
        !workerGlobs.some((glob) => path.posix.matchesGlob(mainThreadFile, glob)),
        `Expected eslint.config.js Web Worker globs NOT to cover main-thread entry point ${mainThreadFile}`,
      );
    }
  });

  it('reports missing Web Worker globs clearly when eslint.config.js omits a worker subpath or secondary workers directory', () => {
    const workspaceDir = createTempWorkspace();
    writeManifest(workspaceDir, 'storage', {
      name: '@angular-helpers/storage',
      exports: {
        '.': './src/public-api.ts',
        './worker': './worker/src/index.ts',
      },
    });
    fs.mkdirSync(path.join(workspaceDir, 'libs', 'storage', 'worker', 'src'), {
      recursive: true,
    });
    writeManifest(workspaceDir, 'security', {
      name: '@angular-helpers/security',
      exports: {
        '.': './src/index.ts',
        './regex': './regex/src/index.ts',
      },
    });
    fs.mkdirSync(path.join(workspaceDir, 'libs', 'security', 'regex', 'src', 'workers'), {
      recursive: true,
    });

    const narrowWorkerConfig = eslintConfig.map((entry) => {
      const rule = entry?.rules?.['no-restricted-imports'];
      if (
        Array.isArray(entry?.files) &&
        Array.isArray(rule) &&
        rule[1]?.paths?.some((item) => item?.name === '@angular/core')
      ) {
        return {
          ...entry,
          files: ['libs/*/src/worker/**/*.ts', 'libs/*/src/workers/**/*.ts', '**/*.worker.ts'],
        };
      }
      return entry;
    });

    assert.throws(
      () => assertEslintWorkerGlobParity(workspaceDir, narrowWorkerConfig),
      (error) => {
        assert.match(error.message, /libs\/storage\/worker\/src/);
        assert.match(error.message, /libs\/security\/regex\/src\/workers/);
        assert.match(error.message, /eslint\.config\.js/);
        return true;
      },
    );

    writeManifest(workspaceDir, 'nested-feature', {
      name: '@angular-helpers/nested-feature',
      exports: {
        '.': './src/index.ts',
        './feature/worker': './feature/worker/src/index.ts',
      },
    });
    fs.mkdirSync(path.join(workspaceDir, 'libs', 'nested-feature', 'feature', 'worker', 'src'), {
      recursive: true,
    });

    assert.throws(
      () => assertEslintWorkerGlobParity(workspaceDir, eslintConfig),
      (error) => {
        assert.match(error.message, /libs\/nested-feature\/feature\/worker\/src/);
        assert.match(error.message, /eslint\.config\.js/);
        return true;
      },
    );
  });

  it('keeps eslint.config.js OnPush opt-out and explicit OnPush rules enforced on libs/**/*.ts', () => {
    assert.doesNotThrow(() => {
      assertEslintLibraryOnPushParity(eslintConfig);
    });

    assert.throws(
      () =>
        assertEslintLibraryOnPushParity([
          {
            files: ['apps/web/src/app/**/*.ts'],
            ignores: ['**/*.spec.ts', '**/*.test.ts'],
            rules: {
              '@angular-eslint/prefer-on-push-component-change-detection': 'error',
            },
          },
        ]),
      /prefer-on-push-component-change-detection.*libs\/\*\*\/\*\.ts/,
    );

    assert.throws(
      () =>
        assertEslintLibraryOnPushParity([
          {
            files: ['apps/web/src/app/**/*.ts', 'libs/**/*.ts'],
            ignores: ['**/*.spec.ts', '**/*.test.ts', '**/*.bench.ts'],
            rules: {
              '@angular-eslint/prefer-on-push-component-change-detection': 'error',
            },
          },
        ]),
      /explicit ChangeDetectionStrategy\.OnPush.*libs\/\*\*\/\*\.ts/,
    );
  });

  it('keeps vitest.config.ts coverageThresholds in parity with APF package exports under libs/*/package.json', () => {
    const thresholdGlobs = parseVitestCoverageThresholdGlobs(REPO_ROOT);

    assert.ok(
      thresholdGlobs.includes('libs/ai/providers/src/**/*.ts'),
      'Expected vitest.config.ts coverageThresholds to include libs/ai/providers/src/**/*.ts',
    );
    assert.doesNotThrow(() => {
      assertVitestCoverageThresholdParity(REPO_ROOT, thresholdGlobs);
    });
  });

  it('reports missing coverage threshold globs clearly when vitest.config.ts omits an exported subpath', () => {
    const workspaceDir = createTempWorkspace();
    writeManifest(workspaceDir, 'core', {
      name: '@angular-helpers/core',
      exports: {
        '.': './src/public-api.ts',
        './forms': './forms/src/index.ts',
      },
    });
    writeManifest(workspaceDir, 'ai', {
      name: '@angular-helpers/ai',
      exports: {
        '.': './src/index.ts',
        './tasks': './tasks/src/index.ts',
        './untracked': './untracked/src/index.ts',
      },
    });
    writeManifest(workspaceDir, 'schematics', {
      name: '@angular-helpers/schematics',
      schematics: './collection.json',
    });

    assert.throws(
      () =>
        assertVitestCoverageThresholdParity(workspaceDir, [
          'libs/core/**/*.ts',
          'libs/ai/src/**/*.ts',
          'libs/ai/tasks/src/**/*.ts',
        ]),
      (error) => {
        assert.match(error.message, /libs\/ai\/untracked\/src/);
        assert.match(error.message, /vitest\.config\.ts/);
        assert.doesNotMatch(error.message, /libs\/core/);
        assert.doesNotMatch(error.message, /schematics/);
        return true;
      },
    );
  });

  it('automatically discovers new non-private libs and ignores private or non-scoped libs', () => {
    const workspaceDir = createTempWorkspace();
    writeManifest(workspaceDir, 'core', {
      name: '@angular-helpers/core',
      schematics: './schematics/collection.json',
    });
    writeManifest(workspaceDir, 'synthetic-feature', {
      name: '@angular-helpers/synthetic-feature',
      schematics: './schematics/collection.json',
      dependencies: {
        '@angular-helpers/core': '^22.0.0',
      },
    });
    writeManifest(workspaceDir, 'schematics', {
      name: '@angular-helpers/schematics',
      schematics: './collection.json',
    });
    writeManifest(workspaceDir, 'internal-only', {
      name: '@angular-helpers/internal-only',
      private: true,
    });
    writeManifest(workspaceDir, 'other-scope', {
      name: '@other/pkg',
    });

    const discovered = discoverWorkspacePackages(workspaceDir);
    assert.deepEqual(discovered.allSlugs, ['core', 'schematics', 'synthetic-feature']);
    assert.deepEqual(discovered.apfSlugs, ['core', 'synthetic-feature']);
    assert.deepEqual(discovered.schematicsPackageNames, [
      '@angular-helpers/core',
      '@angular-helpers/schematics',
      '@angular-helpers/synthetic-feature',
    ]);

    const lintPackages = getLintPackages(workspaceDir);
    const ltsPackages = getLtsPackages(workspaceDir);
    const ltsSchematicsPackages = getSchematicsCompatPackages(workspaceDir);
    const publishPackages = getPublishPackages(workspaceDir);

    assert.deepEqual(lintPackages.apfPackages, ['core', 'synthetic-feature']);
    assert.equal(lintPackages.hasSchematics, true);
    assert.deepEqual(ltsPackages, ['core', 'schematics', 'synthetic-feature']);
    assert.deepEqual(ltsSchematicsPackages, [
      '@angular-helpers/core',
      '@angular-helpers/schematics',
      '@angular-helpers/synthetic-feature',
    ]);
    assert.deepEqual(publishPackages, ['core', 'schematics', 'synthetic-feature']);
  });

  it('supports includePrivate, requireScope, sortByCanonicalOrder, and ignoreInvalidJson options', () => {
    const workspaceDir = createTempWorkspace();
    writeManifest(workspaceDir, 'ai', {
      name: '@angular-helpers/ai',
      version: '22.1.0',
      description: 'AI helpers',
    });
    writeManifest(workspaceDir, 'core', {
      name: '@angular-helpers/core',
      version: '22.10.0',
      description: 'Core helpers',
    });
    writeManifest(workspaceDir, 'storage', {
      name: '@angular-helpers/storage',
      version: '22.9.0',
    });
    writeManifest(workspaceDir, 'security', {
      name: '@angular-helpers/security',
      version: '22.13.0',
    });
    writeManifest(workspaceDir, 'zeta-custom', {
      name: '@angular-helpers/zeta-custom',
      version: '1.0.0',
    });
    writeManifest(workspaceDir, 'internal-only', {
      name: '@angular-helpers/internal-only',
      version: '0.1.0',
      private: true,
    });
    writeManifest(workspaceDir, 'other-scope', {
      name: '@other/pkg',
      version: '3.2.1',
    });
    const brokenManifestPath = path.join(workspaceDir, 'libs', 'broken-json', 'package.json');
    fs.mkdirSync(path.dirname(brokenManifestPath), { recursive: true });
    fs.writeFileSync(brokenManifestPath, '{ invalid json', 'utf8');

    assert.throws(() => discoverWorkspacePackages(workspaceDir), SyntaxError);

    const canonical = discoverWorkspacePackages(workspaceDir, {
      sortByCanonicalOrder: true,
      ignoreInvalidJson: true,
    });
    assert.deepEqual(canonical.allSlugs, ['core', 'storage', 'security', 'ai', 'zeta-custom']);
    assert.equal(canonical.all[0].version, '22.10.0');
    assert.equal(canonical.all[0].manifest.description, 'Core helpers');
    assert.equal(canonical.all[0].libDir, path.join(workspaceDir, 'libs', 'core'));

    const allWithPrivateAndUnscoped = discoverWorkspacePackages(workspaceDir, {
      includePrivate: true,
      requireScope: false,
      ignoreInvalidJson: true,
    });
    assert.deepEqual(allWithPrivateAndUnscoped.allSlugs, [
      'ai',
      'core',
      'internal-only',
      'other-scope',
      'security',
      'storage',
      'zeta-custom',
    ]);
    assert.equal(
      allWithPrivateAndUnscoped.all.find((pkg) => pkg.slug === 'internal-only')?.version,
      '0.1.0',
    );
    assert.equal(
      allWithPrivateAndUnscoped.all.find((pkg) => pkg.slug === 'other-scope')?.version,
      '3.2.1',
    );

    assert.equal(PUBLISHED_PACKAGES, CANONICAL_PACKAGE_ORDER);
  });

  it('orders publish packages topologically with deterministic alphabetical tie-breaking', () => {
    const workspaceDir = createTempWorkspace();
    writeManifest(workspaceDir, 'alpha-consumer', {
      name: '@angular-helpers/alpha-consumer',
      dependencies: {
        '@angular-helpers/mid-layer': '^1.0.0',
      },
    });
    writeManifest(workspaceDir, 'mid-layer', {
      name: '@angular-helpers/mid-layer',
      dependencies: {
        '@angular-helpers/zeta-base': '^1.0.0',
      },
    });
    writeManifest(workspaceDir, 'zeta-base', {
      name: '@angular-helpers/zeta-base',
    });
    writeManifest(workspaceDir, 'beta-independent', {
      name: '@angular-helpers/beta-independent',
    });

    assert.deepEqual(getPublishPackages(workspaceDir), [
      'beta-independent',
      'zeta-base',
      'mid-layer',
      'alpha-consumer',
    ]);
  });

  it('throws when a circular internal workspace dependency exists', () => {
    const workspaceDir = createTempWorkspace();
    writeManifest(workspaceDir, 'pkg-a', {
      name: '@angular-helpers/pkg-a',
      dependencies: { '@angular-helpers/pkg-b': '^1.0.0' },
    });
    writeManifest(workspaceDir, 'pkg-b', {
      name: '@angular-helpers/pkg-b',
      dependencies: { '@angular-helpers/pkg-a': '^1.0.0' },
    });

    assert.throws(
      () => getPublishPackages(workspaceDir),
      /Circular internal workspace dependency detected among packages: pkg-a, pkg-b/,
    );
  });

  it('orders publish packages using internal peerDependencies and optionalDependencies', () => {
    const workspaceDir = createTempWorkspace();
    writeManifest(workspaceDir, 'alpha-peer-consumer', {
      name: '@angular-helpers/alpha-peer-consumer',
      peerDependencies: {
        '@angular-helpers/zeta-peer': 'workspace:*',
      },
    });
    writeManifest(workspaceDir, 'beta-optional-consumer', {
      name: '@angular-helpers/beta-optional-consumer',
      optionalDependencies: {
        '@angular-helpers/omega-optional': 'workspace:*',
      },
    });
    writeManifest(workspaceDir, 'zeta-peer', {
      name: '@angular-helpers/zeta-peer',
      optionalDependencies: {
        '@angular-helpers/omega-optional': 'workspace:*',
      },
    });
    writeManifest(workspaceDir, 'omega-optional', {
      name: '@angular-helpers/omega-optional',
    });

    assert.deepEqual(getPublishPackages(workspaceDir), [
      'omega-optional',
      'beta-optional-consumer',
      'zeta-peer',
      'alpha-peer-consumer',
    ]);
  });

  it('deduplicates internal dependencies across fields and ignores devDependencies and self-references', () => {
    const workspaceDir = createTempWorkspace();
    writeManifest(workspaceDir, 'alpha-consumer', {
      name: '@angular-helpers/alpha-consumer',
      dependencies: {
        '@angular-helpers/zeta-shared': 'workspace:*',
        '@angular-helpers/alpha-consumer': 'workspace:*',
      },
      peerDependencies: {
        '@angular-helpers/zeta-shared': 'workspace:*',
      },
      optionalDependencies: {
        '@angular-helpers/zeta-shared': 'workspace:*',
      },
    });
    writeManifest(workspaceDir, 'zeta-shared', {
      name: '@angular-helpers/zeta-shared',
      devDependencies: {
        '@angular-helpers/alpha-consumer': 'workspace:*',
      },
    });

    assert.deepEqual(getPublishPackages(workspaceDir), ['zeta-shared', 'alpha-consumer']);
  });

  it('throws when a cross-field circular internal workspace dependency exists', () => {
    const workspaceDir = createTempWorkspace();
    writeManifest(workspaceDir, 'pkg-a', {
      name: '@angular-helpers/pkg-a',
      peerDependencies: { '@angular-helpers/pkg-b': 'workspace:*' },
    });
    writeManifest(workspaceDir, 'pkg-b', {
      name: '@angular-helpers/pkg-b',
      optionalDependencies: { '@angular-helpers/pkg-a': 'workspace:*' },
    });

    assert.throws(
      () => getPublishPackages(workspaceDir),
      /Circular internal workspace dependency detected among packages: pkg-a, pkg-b/,
    );
  });

  it('fails parity validation when a synthetic non-private library under libs/ is omitted', () => {
    const workspaceDir = createTempWorkspace();
    writeManifest(workspaceDir, 'core', {
      name: '@angular-helpers/core',
      schematics: './schematics/collection.json',
    });
    writeManifest(workspaceDir, 'schematics', {
      name: '@angular-helpers/schematics',
      schematics: './collection.json',
    });
    writeManifest(workspaceDir, 'missing-lib', {
      name: '@angular-helpers/missing-lib',
      schematics: './schematics/collection.json',
    });
    writeReleaseWorkflow(workspaceDir, ['all', 'core', 'schematics']);

    const parsedOptions = parseReleaseWorkflowPackageOptions(workspaceDir);
    assert.deepEqual(parsedOptions, ['all', 'core', 'schematics']);

    assert.throws(
      () =>
        assertWorkspacePackageParity(workspaceDir, {
          lintApfSlugs: ['core'],
          lintHasSchematics: true,
          ltsSlugs: ['core', 'schematics'],
          ltsSchematicsPackageNames: ['@angular-helpers/core', '@angular-helpers/schematics'],
          publishSlugs: ['core', 'schematics'],
          releaseWorkflowOptions: parsedOptions,
        }),
      (error) => {
        assert.match(
          error.message,
          /scripts\/lint-packages\.mjs is missing APF workspace package\(s\): missing-lib/,
        );
        assert.match(
          error.message,
          /scripts\/verify-angular-lts\.mjs is missing workspace package\(s\): missing-lib/,
        );
        assert.match(
          error.message,
          /scripts\/verify-angular-lts\.mjs ng-add checks are missing schematics package\(s\): @angular-helpers\/missing-lib/,
        );
        assert.match(
          error.message,
          /scripts\/publish-packages\.mjs is missing workspace package\(s\): missing-lib/,
        );
        assert.match(
          error.message,
          /\.github\/workflows\/release\.yml workflow_dispatch\.inputs\.package\.options is missing workspace package\(s\): missing-lib/,
        );
        return true;
      },
    );
  });
});

describe('verify-angular-lts version-gated entry points', () => {
  it('registers minimum Angular major requirements for signal-forms (21) and ai/webmcp (22)', () => {
    assert.equal(ENTRY_POINT_MIN_ANGULAR_MAJOR['@angular-helpers/security/signal-forms'], 21);
    assert.equal(ENTRY_POINT_MIN_ANGULAR_MAJOR['@angular-helpers/ai/webmcp'], 22);
  });

  it('evaluates per-entry-point minimum Angular majors for Angular 20, 21, and 22', () => {
    const spec20 = buildBrowserSubentriesSpec(
      20,
      [{ specifier: '@angular-helpers/ai' }, { specifier: '@angular-helpers/security' }],
      [
        { specifier: '@angular-helpers/security/signal-forms' },
        { specifier: '@angular-helpers/ai/webmcp' },
      ],
    );
    assert.match(
      spec20,
      /EXPECTED_GATED_ENTRY_POINTS: readonly string\[] = \[\s*"@angular-helpers\/ai\/webmcp",\s*"@angular-helpers\/security\/signal-forms"\s*\];/,
    );
    assert.match(spec20, /EXPECTED_INCLUDED_ENTRY_POINTS: readonly string\[] = \[\];/);
    assert.match(spec20, /@angular\/forms\/signals/);
    assert.match(spec20, /declareExperimentalWebMcpTool/);

    const spec21 = buildBrowserSubentriesSpec(
      21,
      [
        { specifier: '@angular-helpers/ai' },
        { specifier: '@angular-helpers/security/signal-forms' },
      ],
      [{ specifier: '@angular-helpers/ai/webmcp' }],
    );
    assert.match(
      spec21,
      /EXPECTED_GATED_ENTRY_POINTS: readonly string\[] = \[\s*"@angular-helpers\/ai\/webmcp"\s*\];/,
    );
    assert.match(
      spec21,
      /EXPECTED_INCLUDED_ENTRY_POINTS: readonly string\[] = \[\s*"@angular-helpers\/security\/signal-forms"\s*\];/,
    );
    assert.doesNotMatch(spec21, /@angular\/forms\/signals/);
    assert.match(spec21, /declareExperimentalWebMcpTool/);

    const spec22 = buildBrowserSubentriesSpec(
      22,
      [
        { specifier: '@angular-helpers/ai' },
        { specifier: '@angular-helpers/ai/webmcp' },
        { specifier: '@angular-helpers/security/signal-forms' },
      ],
      [],
    );
    assert.match(spec22, /EXPECTED_GATED_ENTRY_POINTS: readonly string\[] = \[\];/);
    assert.match(
      spec22,
      /EXPECTED_INCLUDED_ENTRY_POINTS: readonly string\[] = \[\s*"@angular-helpers\/ai\/webmcp",\s*"@angular-helpers\/security\/signal-forms"\s*\];/,
    );
    assert.doesNotMatch(spec22, /@angular\/forms\/signals/);
    assert.doesNotMatch(spec22, /declareExperimentalWebMcpTool/);
  });
});

function collectValidDocRoutes(rootDir) {
  const navDir = path.join(rootDir, 'apps', 'web', 'src', 'app', 'docs', 'config', 'nav');
  const routes = new Set(['/docs', '/docs/api']);
  if (!fs.existsSync(navDir)) {
    return routes;
  }

  for (const entry of fs.readdirSync(navDir)) {
    if (!entry.endsWith('.nav.ts')) continue;
    const content = fs.readFileSync(path.join(navDir, entry), 'utf8');
    for (const match of content.matchAll(/(?:overviewRoute|route):\s*['"](\/docs[^'"]+)['"]/g)) {
      routes.add(match[1]);
    }
  }
  return routes;
}

function extractDocsRoutesFromMarkdown(markdown) {
  const routes = [];
  const withoutCode = markdown.replace(/```[\s\S]*?```/g, '').replace(/~~~[\s\S]*?~~~/g, '');
  const linkRe = /\[[^\]]*\]\(([^)\s]+)\)/g;
  for (const match of withoutCode.matchAll(linkRe)) {
    const rawTarget = match[1].trim();
    const docsMatch =
      /^(?:https?:\/\/gaspar1992\.github\.io\/angular-helpers)?(\/docs(?:\/[^?#)]*)?)/.exec(
        rawTarget,
      );
    if (docsMatch) {
      routes.push(docsMatch[1].replace(/\/+$/, ''));
    }
  }
  return routes;
}

function assertDocsCompatibilityAndReadmeParity(
  rootDir,
  {
    validDocRoutes = collectValidDocRoutes(rootDir),
    versionGatedEntryPoints = Object.keys(ENTRY_POINT_MIN_ANGULAR_MAJOR),
  } = {},
) {
  const discovered = discoverWorkspacePackages(rootDir, { sortByCanonicalOrder: true });
  const expectedPackages = discovered.all.map((pkg) => pkg.name);
  const errors = [];

  const guideFiles = [
    { relPath: 'docs/angular-compatibility.md', checkDocRoutes: false },
    { relPath: 'README.md', checkDocRoutes: true },
    { relPath: 'README.es.md', checkDocRoutes: true },
  ];

  for (const { relPath, checkDocRoutes } of guideFiles) {
    const absPath = path.join(rootDir, relPath);
    if (!fs.existsSync(absPath)) {
      errors.push(`Missing required documentation file: ${relPath}`);
      continue;
    }

    const content = fs.readFileSync(absPath, 'utf8');

    for (const pkgName of expectedPackages) {
      if (!content.includes(`\`${pkgName}\``)) {
        errors.push(`${relPath} is missing publishable package "${pkgName}"`);
      }
    }

    for (const gatedEntryPoint of versionGatedEntryPoints) {
      if (!content.includes(`\`${gatedEntryPoint}\``)) {
        errors.push(
          `${relPath} is missing version-gated entry point "${gatedEntryPoint}" from ENTRY_POINT_MIN_ANGULAR_MAJOR`,
        );
      }
    }

    if (relPath === 'docs/angular-compatibility.md') {
      const totalCount = discovered.all.length;
      const runtimeCount = discovered.apfPackages.length;
      if (!new RegExp(`\\b${totalCount}\\s+publishable\\b`, 'i').test(content)) {
        errors.push(`docs/angular-compatibility.md must report ${totalCount} publishable packages`);
      }
      if (!new RegExp(`\\b${runtimeCount}\\s+runtime\\s+packages\\b`, 'i').test(content)) {
        errors.push(`docs/angular-compatibility.md must report ${runtimeCount} runtime packages`);
      }
    }

    if (checkDocRoutes) {
      for (const route of extractDocsRoutesFromMarkdown(content)) {
        if (!validDocRoutes.has(route)) {
          errors.push(`${relPath} links to unknown doc route "${route}"`);
        }
      }

      if (!content.includes('`@angular-helpers/browser-web-apis/a11y`')) {
        errors.push(
          `${relPath} is missing domain entry point "@angular-helpers/browser-web-apis/a11y"`,
        );
      }

      const routerRow = content
        .split(/\r?\n/)
        .find((line) => line.includes('`@angular-helpers/browser-web-apis/router`'));
      if (routerRow && !routerRow.includes('/docs/browser-web-apis/permission-guard')) {
        errors.push(
          `${relPath} @angular-helpers/browser-web-apis/router row must link to /docs/browser-web-apis/permission-guard`,
        );
      }
    }
  }

  if (errors.length > 0) {
    throw new Error(`Docs compatibility & README parity check failed:\n- ${errors.join('\n- ')}`);
  }
}

describe('docs/angular-compatibility.md and root README parity', () => {
  it('lists every canonical workspace package, version-gated entry point, and valid doc route ID across docs/angular-compatibility.md, README.md, and README.es.md', () => {
    const discovered = discoverWorkspacePackages(REPO_ROOT, { sortByCanonicalOrder: true });
    assert.deepEqual(discovered.allSlugs, [...CANONICAL_PACKAGE_ORDER]);

    assert.doesNotThrow(() => {
      assertDocsCompatibilityAndReadmeParity(REPO_ROOT);
    });
  });

  it('fails clearly when a package, version-gated entry point, or valid doc route is missing from compatibility guide or READMEs', () => {
    const workspaceDir = createTempWorkspace();
    writeManifest(workspaceDir, 'core', { name: '@angular-helpers/core' });
    writeManifest(workspaceDir, 'ai', { name: '@angular-helpers/ai' });
    writeManifest(workspaceDir, 'schematics', {
      name: '@angular-helpers/schematics',
      schematics: './collection.json',
    });

    fs.mkdirSync(path.join(workspaceDir, 'docs'), { recursive: true });
    fs.writeFileSync(
      path.join(workspaceDir, 'docs', 'angular-compatibility.md'),
      [
        '# Angular Version Compatibility',
        'All 2 publishable `@angular-helpers/*` packages.',
        '- `@angular-helpers/core`',
        '- `@angular-helpers/schematics`',
        '- Clean imports across all 1 runtime packages.',
      ].join('\n'),
      'utf8',
    );
    fs.writeFileSync(
      path.join(workspaceDir, 'README.md'),
      [
        '`@angular-helpers/core` `@angular-helpers/ai` `@angular-helpers/schematics`',
        '`@angular-helpers/security/signal-forms` `@angular-helpers/ai/webmcp`',
        '| [`@angular-helpers/browser-web-apis/router`](libs/browser-web-apis/README.md) | [Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/broken-route) |',
      ].join('\n'),
      'utf8',
    );
    fs.writeFileSync(
      path.join(workspaceDir, 'README.es.md'),
      [
        '`@angular-helpers/core` `@angular-helpers/ai` `@angular-helpers/schematics`',
        '`@angular-helpers/security/signal-forms` `@angular-helpers/ai/webmcp`',
        '`@angular-helpers/browser-web-apis/a11y`',
      ].join('\n'),
      'utf8',
    );

    assert.throws(
      () =>
        assertDocsCompatibilityAndReadmeParity(workspaceDir, {
          validDocRoutes: new Set(['/docs', '/docs/browser-web-apis/permission-guard']),
        }),
      (error) => {
        assert.match(
          error.message,
          /docs\/angular-compatibility\.md is missing publishable package "@angular-helpers\/ai"/,
        );
        assert.match(
          error.message,
          /docs\/angular-compatibility\.md is missing version-gated entry point "@angular-helpers\/ai\/webmcp"/,
        );
        assert.match(
          error.message,
          /docs\/angular-compatibility\.md must report 3 publishable packages/,
        );
        assert.match(
          error.message,
          /docs\/angular-compatibility\.md must report 2 runtime packages/,
        );
        assert.match(
          error.message,
          /README\.md links to unknown doc route "\/docs\/browser-web-apis\/broken-route"/,
        );
        assert.match(
          error.message,
          /README\.md is missing domain entry point "@angular-helpers\/browser-web-apis\/a11y"/,
        );
        assert.match(
          error.message,
          /README\.md @angular-helpers\/browser-web-apis\/router row must link to \/docs\/browser-web-apis\/permission-guard/,
        );
        return true;
      },
    );
  });
});
