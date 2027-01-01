import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';

import {
  detectChangedVersionPackages,
  isZeroSha,
  main,
  parsePackageVersion,
} from './detect-version-changes.mjs';

const tempDirs = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function git(cwd, args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function createTempGitRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-detect-versions-'));
  tempDirs.push(dir);
  git(dir, ['init', '-b', 'main']);
  git(dir, ['config', 'user.email', 'test@example.com']);
  git(dir, ['config', 'user.name', 'Test User']);
  return dir;
}

function writeManifest(repoDir, slug, manifest) {
  const manifestPath = path.join(repoDir, 'libs', slug, 'package.json');
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

function commitAll(repoDir, message) {
  git(repoDir, ['add', '-A']);
  git(repoDir, ['commit', '-m', message]);
  return git(repoDir, ['rev-parse', 'HEAD']);
}

const silentLogger = {
  log() {},
  warn() {},
  error() {},
};

describe('detect-version-changes helpers', () => {
  it('identifies zero, empty, and non-zero SHAs accurately', () => {
    assert.equal(isZeroSha(''), true);
    assert.equal(isZeroSha('   '), true);
    assert.equal(isZeroSha(null), true);
    assert.equal(isZeroSha(undefined), true);
    assert.equal(isZeroSha('0000000000000000000000000000000000000000'), true);
    assert.equal(isZeroSha('abc1234'), false);
    assert.equal(isZeroSha('0123456789abcdef0123456789abcdef01234567'), false);
  });

  it('parses trimmed non-empty package versions safely', () => {
    assert.equal(
      parsePackageVersion('{"name":"@angular-helpers/core","version":"22.11.0"}'),
      '22.11.0',
    );
    assert.equal(parsePackageVersion('{"version":" 22.11.0-next.0 "}'), '22.11.0-next.0');
    assert.equal(parsePackageVersion('{"name":"@angular-helpers/core"}'), null);
    assert.equal(parsePackageVersion('{"version":""}'), null);
    assert.equal(parsePackageVersion(null), null);
    assert.equal(parsePackageVersion(''), null);
  });
});

describe('detectChangedVersionPackages', () => {
  it('returns shouldRelease: false when only non-version fields (exports, dependencies) change in libs/*/package.json', () => {
    const repoDir = createTempGitRepo();
    writeManifest(repoDir, 'core', {
      name: '@angular-helpers/core',
      version: '22.11.0',
    });
    writeManifest(repoDir, 'worker-http', {
      name: '@angular-helpers/worker-http',
      version: '22.10.0',
      exports: { '.': { default: './index.mjs' } },
      peerDependencies: { '@angular-helpers/core': '^22.10.0' },
    });
    const baseSha = commitAll(repoDir, 'initial commit with previously bumped core');

    // Simulates PR #1006: adds ./testing export and updates dependencies without changing version
    writeManifest(repoDir, 'worker-http', {
      name: '@angular-helpers/worker-http',
      version: '22.10.0',
      exports: {
        '.': { default: './index.mjs' },
        './testing': { default: './testing/index.mjs' },
      },
      peerDependencies: { '@angular-helpers/core': '^22.11.0' },
    });
    const headSha = commitAll(repoDir, 'feat(worker-http): add ./testing export');

    const result = detectChangedVersionPackages({
      beforeSha: baseSha,
      afterSha: headSha,
      rootDir: repoDir,
      logger: silentLogger,
    });

    assert.equal(result.shouldRelease, false);
    assert.deepEqual(result.changedPackages, []);
  });

  it('detects only package A when package A version changes, ignoring unrelated package B bumped earlier', () => {
    const repoDir = createTempGitRepo();
    writeManifest(repoDir, 'core', {
      name: '@angular-helpers/core',
      version: '22.10.0',
    });
    writeManifest(repoDir, 'worker-http', {
      name: '@angular-helpers/worker-http',
      version: '22.10.0',
      peerDependencies: { '@angular-helpers/core': '^22.10.0' },
    });
    commitAll(repoDir, 'initial');

    // Earlier commit bumped core (simulating PR #966)
    writeManifest(repoDir, 'core', {
      name: '@angular-helpers/core',
      version: '22.11.0',
    });
    const beforeSha = commitAll(repoDir, 'chore(core): bump to 22.11.0');

    // Current push only bumps worker-http
    writeManifest(repoDir, 'worker-http', {
      name: '@angular-helpers/worker-http',
      version: '22.11.0',
      peerDependencies: { '@angular-helpers/core': '^22.11.0' },
    });
    const afterSha = commitAll(repoDir, 'chore(worker-http): bump to 22.11.0');

    const result = detectChangedVersionPackages({
      beforeSha,
      afterSha,
      rootDir: repoDir,
      logger: silentLogger,
    });

    assert.equal(result.shouldRelease, true);
    assert.deepEqual(result.changedPackages, ['worker-http']);
  });

  it('returns multiple changed packages in topological publish order and ignores private packages', () => {
    const repoDir = createTempGitRepo();
    writeManifest(repoDir, 'core', {
      name: '@angular-helpers/core',
      version: '22.10.0',
    });
    writeManifest(repoDir, 'worker-http', {
      name: '@angular-helpers/worker-http',
      version: '22.10.0',
      peerDependencies: { '@angular-helpers/core': '^22.10.0' },
    });
    writeManifest(repoDir, 'internal-tools', {
      name: '@angular-helpers/internal-tools',
      private: true,
      version: '1.0.0',
    });
    const beforeSha = commitAll(repoDir, 'initial');

    writeManifest(repoDir, 'worker-http', {
      name: '@angular-helpers/worker-http',
      version: '22.11.0',
      peerDependencies: { '@angular-helpers/core': '^22.11.0' },
    });
    writeManifest(repoDir, 'core', {
      name: '@angular-helpers/core',
      version: '22.11.0',
    });
    writeManifest(repoDir, 'internal-tools', {
      name: '@angular-helpers/internal-tools',
      private: true,
      version: '2.0.0',
    });
    const afterSha = commitAll(repoDir, 'chore(release): bump core and worker-http');

    const result = detectChangedVersionPackages({
      beforeSha,
      afterSha,
      rootDir: repoDir,
      logger: silentLogger,
    });

    assert.equal(result.shouldRelease, true);
    assert.deepEqual(result.changedPackages, ['core', 'worker-http']);
  });

  it('detects newly added publishable packages and ignores deleted packages', () => {
    const repoDir = createTempGitRepo();
    writeManifest(repoDir, 'core', {
      name: '@angular-helpers/core',
      version: '22.10.0',
    });
    writeManifest(repoDir, 'legacy', {
      name: '@angular-helpers/legacy',
      version: '22.1.0',
    });
    const beforeSha = commitAll(repoDir, 'initial');

    writeManifest(repoDir, 'ai', {
      name: '@angular-helpers/ai',
      version: '22.0.0-next.0',
    });
    fs.rmSync(path.join(repoDir, 'libs', 'legacy'), { recursive: true, force: true });
    const afterSha = commitAll(repoDir, 'feat: add ai package and remove legacy');

    const result = detectChangedVersionPackages({
      beforeSha,
      afterSha,
      rootDir: repoDir,
      logger: silentLogger,
    });

    assert.equal(result.shouldRelease, true);
    assert.deepEqual(result.changedPackages, ['ai']);
  });

  it('handles zero-SHA on initial root commit and when a parent commit exists', () => {
    const repoDir = createTempGitRepo();
    writeManifest(repoDir, 'core', {
      name: '@angular-helpers/core',
      version: '22.10.0',
    });
    const rootSha = commitAll(repoDir, 'initial root commit');

    // Root commit with zero-SHA (no parent): all publishable packages are newly introduced
    const rootResult = detectChangedVersionPackages({
      beforeSha: '0000000000000000000000000000000000000000',
      afterSha: rootSha,
      rootDir: repoDir,
      logger: silentLogger,
    });
    assert.equal(rootResult.shouldRelease, true);
    assert.deepEqual(rootResult.changedPackages, ['core']);

    // Subsequent commit with zero-SHA (parent exists): compares against parent commit
    writeManifest(repoDir, 'core', {
      name: '@angular-helpers/core',
      version: '22.10.0',
      description: 'non-version edit',
    });
    const secondSha = commitAll(repoDir, 'docs: update core description');

    const secondResult = detectChangedVersionPackages({
      beforeSha: '0000000000000000000000000000000000000000',
      afterSha: secondSha,
      rootDir: repoDir,
      logger: silentLogger,
    });
    assert.equal(secondResult.shouldRelease, false);
    assert.deepEqual(secondResult.changedPackages, []);
  });

  it('recovers from shallow clone by fetching base commit from origin and throws when base commit is unreachable', () => {
    const originDir = createTempGitRepo();
    writeManifest(originDir, 'core', {
      name: '@angular-helpers/core',
      version: '22.10.0',
    });
    const firstSha = commitAll(originDir, 'initial');

    writeManifest(originDir, 'core', {
      name: '@angular-helpers/core',
      version: '22.11.0',
    });
    const secondSha = commitAll(originDir, 'chore(core): bump to 22.11.0');

    // Create a shallow clone (depth 1) missing firstSha
    const shallowDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-detect-shallow-'));
    tempDirs.push(shallowDir);
    git(shallowDir, ['clone', '--depth', '1', `file://${originDir}`, '.']);

    // With allowFetch: false, missing base commit throws a clear error
    assert.throws(
      () =>
        detectChangedVersionPackages({
          beforeSha: firstSha,
          afterSha: secondSha,
          rootDir: shallowDir,
          allowFetch: false,
          logger: silentLogger,
        }),
      /is not available in local git history/,
    );

    // With allowFetch: true (default), shallow clone fetches history and detects the bump
    const recovered = detectChangedVersionPackages({
      beforeSha: firstSha,
      afterSha: secondSha,
      rootDir: shallowDir,
      allowFetch: true,
      logger: silentLogger,
    });
    assert.equal(recovered.shouldRelease, true);
    assert.deepEqual(recovered.changedPackages, ['core']);

    // Completely non-existent commit SHA still throws even with allowFetch: true
    assert.throws(
      () =>
        detectChangedVersionPackages({
          beforeSha: 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef',
          afterSha: secondSha,
          rootDir: shallowDir,
          allowFetch: true,
          logger: silentLogger,
        }),
      /is not available in local git history/,
    );
  });

  it('writes should_release, changed_packages, and target_packages outputs in main()', () => {
    const repoDir = createTempGitRepo();
    writeManifest(repoDir, 'core', {
      name: '@angular-helpers/core',
      version: '22.10.0',
    });
    const baseSha = commitAll(repoDir, 'initial');

    writeManifest(repoDir, 'core', {
      name: '@angular-helpers/core',
      version: '22.10.0',
      keywords: ['angular'],
    });
    const nonVersionSha = commitAll(repoDir, 'chore: update keywords');

    const skipOutputs = [];
    const skipResult = main({
      beforeSha: baseSha,
      afterSha: nonVersionSha,
      rootDir: repoDir,
      logger: silentLogger,
      writeOutput: (name, value) => skipOutputs.push({ name, value }),
    });
    assert.equal(skipResult.shouldRelease, false);
    assert.deepEqual(skipOutputs, [
      { name: 'should_release', value: 'false' },
      { name: 'changed_packages', value: '' },
      { name: 'target_packages', value: '' },
    ]);

    writeManifest(repoDir, 'core', {
      name: '@angular-helpers/core',
      version: '22.11.0',
      keywords: ['angular'],
    });
    const bumpedSha = commitAll(repoDir, 'chore(core): bump to 22.11.0');

    const releaseOutputs = [];
    const releaseResult = main({
      beforeSha: nonVersionSha,
      afterSha: bumpedSha,
      rootDir: repoDir,
      logger: silentLogger,
      writeOutput: (name, value) => releaseOutputs.push({ name, value }),
    });
    assert.equal(releaseResult.shouldRelease, true);
    assert.deepEqual(releaseOutputs, [
      { name: 'should_release', value: 'true' },
      { name: 'changed_packages', value: 'core' },
      { name: 'target_packages', value: 'core' },
    ]);
  });
});
