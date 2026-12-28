import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  assertWorkspacePackageParity,
  discoverWorkspacePackages,
} from './lib/workspace-packages.mjs';
import { getLintPackages } from './lint-packages.mjs';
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

  it('keeps lint-packages.mjs and verify-angular-lts.mjs in parity with libs/*/package.json', () => {
    const lintPackages = getLintPackages(REPO_ROOT);
    const ltsPackages = getLtsPackages(REPO_ROOT);
    const ltsSchematicsPackages = getSchematicsCompatPackages(REPO_ROOT);

    assert.doesNotThrow(() => {
      assertWorkspacePackageParity(REPO_ROOT, {
        lintApfSlugs: lintPackages.apfPackages,
        lintHasSchematics: lintPackages.hasSchematics,
        ltsSlugs: ltsPackages,
        ltsSchematicsPackageNames: ltsSchematicsPackages,
      });
    });

    const schematicsSpec = buildSchematicsCompatSpec(22, ltsSchematicsPackages);
    for (const pkgName of ltsSchematicsPackages) {
      assert.ok(
        schematicsSpec.includes(`"${pkgName}"`),
        `Expected schematics-compat spec to include ${pkgName}`,
      );
    }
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

    assert.deepEqual(lintPackages.apfPackages, ['core', 'synthetic-feature']);
    assert.equal(lintPackages.hasSchematics, true);
    assert.deepEqual(ltsPackages, ['core', 'schematics', 'synthetic-feature']);
    assert.deepEqual(ltsSchematicsPackages, [
      '@angular-helpers/core',
      '@angular-helpers/schematics',
      '@angular-helpers/synthetic-feature',
    ]);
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

    assert.throws(
      () =>
        assertWorkspacePackageParity(workspaceDir, {
          lintApfSlugs: ['core'],
          lintHasSchematics: true,
          ltsSlugs: ['core', 'schematics'],
          ltsSchematicsPackageNames: ['@angular-helpers/core', '@angular-helpers/schematics'],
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
