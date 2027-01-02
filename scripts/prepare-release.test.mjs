import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  applyReleasePlan,
  computeNextVersion,
  formatReleaseSummary,
  parseArgs,
  parseSemver,
  planRelease,
} from './prepare-release.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RELEASE_TRAIN_WORKFLOW_PATH = path.join(
  REPO_ROOT,
  '.github',
  'workflows',
  'release-train.yml',
);

describe('scripts/prepare-release.mjs semver helpers', () => {
  it('parses stable and prerelease semver strings', () => {
    assert.deepEqual(parseSemver('22.13.0'), {
      major: 22,
      minor: 13,
      patch: 0,
      preTag: null,
      preNum: null,
    });
    assert.deepEqual(parseSemver('22.13.0-next.2'), {
      major: 22,
      minor: 13,
      patch: 0,
      preTag: 'next',
      preNum: 2,
    });
    assert.throws(() => parseSemver('invalid'), /Unsupported semver/);
  });

  it('computes next versions for weekly next channel', () => {
    assert.equal(computeNextVersion('22.13.0', { channel: 'next', hasChanges: false }), null);
    assert.equal(
      computeNextVersion('22.13.0', { channel: 'next', hasChanges: true }),
      '22.14.0-next.0',
    );
    assert.equal(
      computeNextVersion('22.14.0-next.0', { channel: 'next', hasChanges: true }),
      '22.14.0-next.1',
    );
    assert.equal(
      computeNextVersion('22.14.0-next.0', { channel: 'next', hasChanges: false }),
      null,
    );
  });

  it('computes next versions for monthly minor channel', () => {
    assert.equal(
      computeNextVersion('22.14.0-next.3', { channel: 'minor', hasChanges: false }),
      '22.14.0',
    );
    assert.equal(computeNextVersion('22.13.0', { channel: 'minor', hasChanges: true }), '22.14.0');
    assert.equal(computeNextVersion('22.13.0', { channel: 'minor', hasChanges: false }), null);
  });

  it('computes next versions for major channel', () => {
    assert.equal(computeNextVersion('22.13.0', { channel: 'major', hasChanges: false }), '23.0.0');
    assert.equal(
      computeNextVersion('22.13.0-next.2', {
        channel: 'major',
        hasChanges: false,
        targetMajor: 24,
        prerelease: true,
      }),
      '24.0.0-next.0',
    );
    assert.throws(
      () => computeNextVersion('22.13.0', { channel: 'major', hasChanges: true, targetMajor: 22 }),
      /greater than current major/,
    );
  });

  it('parses CLI arguments cleanly', () => {
    assert.deepEqual(
      parseArgs([
        '--channel',
        'major',
        '--target-major',
        '23',
        '--prerelease',
        '--include-schematics',
        '--packages',
        'core,ai',
        '--dry-run',
      ]),
      {
        channel: 'major',
        targetMajor: 23,
        prerelease: true,
        includeSchematics: true,
        packageFilter: new Set(['core', 'ai']),
        dryRun: true,
        summaryFile: null,
        json: false,
      },
    );
    assert.throws(() => parseArgs(['--channel', 'patch']), /Invalid --channel/);
  });
});

describe('scripts/prepare-release.mjs planning and applying', () => {
  it('plans, formats, and applies version bumps in an isolated workspace', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-train-test-'));
    try {
      const coreDir = path.join(tmpDir, 'libs', 'core');
      const schematicsDir = path.join(tmpDir, 'libs', 'schematics');
      fs.mkdirSync(coreDir, { recursive: true });
      fs.mkdirSync(schematicsDir, { recursive: true });

      fs.writeFileSync(
        path.join(coreDir, 'package.json'),
        JSON.stringify({ name: '@angular-helpers/core', version: '22.11.0-next.1' }, null, 2),
      );
      fs.writeFileSync(
        path.join(schematicsDir, 'package.json'),
        JSON.stringify({ name: '@angular-helpers/schematics', version: '1.0.3-next.1' }, null, 2),
      );

      const execFn = (args) => {
        if (args[0] === 'tag') {
          return args[2].startsWith('@angular-helpers/core')
            ? '@angular-helpers/core@22.11.0-next.1'
            : '@angular-helpers/schematics@1.0.3-next.1';
        }
        if (args[0] === 'log') {
          return args[args.length - 1] === 'libs/core' ? 'abc1234 feat(core): add helper' : '';
        }
        return '';
      };

      const nextPlan = planRelease({ rootDir: tmpDir, channel: 'next', execFn });
      assert.equal(nextPlan.changes.length, 1);
      assert.equal(nextPlan.changes[0].slug, 'core');
      assert.equal(nextPlan.changes[0].toVersion, '22.11.0-next.2');

      applyReleasePlan(nextPlan, { dryRun: true });
      const dryRunCore = JSON.parse(fs.readFileSync(path.join(coreDir, 'package.json'), 'utf8'));
      assert.equal(dryRunCore.version, '22.11.0-next.1');

      applyReleasePlan(nextPlan, { dryRun: false });
      const updatedCore = JSON.parse(fs.readFileSync(path.join(coreDir, 'package.json'), 'utf8'));
      assert.equal(updatedCore.version, '22.11.0-next.2');

      const summary = formatReleaseSummary(nextPlan);
      assert.match(summary, /@angular-helpers\/core/);
      assert.match(summary, /22\.11\.0-next\.1/);
      assert.match(summary, /22\.11\.0-next\.2/);
      assert.match(summary, /abc1234 feat\(core\): add helper/);

      const majorPlan = planRelease({
        rootDir: tmpDir,
        channel: 'major',
        targetMajor: 23,
        execFn,
      });
      assert.equal(majorPlan.changes.length, 1);
      assert.equal(majorPlan.changes[0].slug, 'core');
      assert.equal(majorPlan.changes[0].toVersion, '23.0.0');
      assert.ok(
        majorPlan.skipped.some(
          (entry) =>
            entry.slug === 'schematics' &&
            entry.reason === 'schematics-excluded-from-angular-major',
        ),
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('.github/workflows/release-train.yml guardrails', () => {
  it('defines weekly next and monthly minor crons, safe defaults, and SHA-pinned actions', () => {
    const yaml = fs.readFileSync(RELEASE_TRAIN_WORKFLOW_PATH, 'utf8');

    assert.match(yaml, /cron:\s*'0 8 \* \* 1'/);
    assert.match(yaml, /cron:\s*'0 9 1 \* \*'/);
    assert.match(yaml, /workflow_dispatch:/);
    assert.match(yaml, /dry_run:[\s\S]*default:\s*true/);
    assert.match(yaml, /^permissions:\s*\{\}/m);
    assert.match(yaml, /persist-credentials:\s*false/);
    assert.match(yaml, /uses:\s*actions\/checkout@[0-9a-f]{40}/);
    assert.match(yaml, /uses:\s*actions\/setup-node@[0-9a-f]{40}/);
  });
});
