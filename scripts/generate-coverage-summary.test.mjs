import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  buildCoverageSummaryMarkdown,
  evaluateCoverageThresholds,
  formatCoverageAnnotation,
  getStatusBadge,
  parseCoverageThresholds,
  run,
} from './generate-coverage-summary.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VITEST_CONFIG_PATH = path.join(REPO_ROOT, 'vitest.config.ts');

function makeMetric(covered, total) {
  const pct = total > 0 ? Math.round((covered / total) * 10000) / 100 : 100;
  return { total, covered, skipped: 0, pct };
}

describe('generate-coverage-summary', () => {
  it('parses global and per-glob coverageThresholds from vitest.config.ts', () => {
    const thresholds = parseCoverageThresholds(VITEST_CONFIG_PATH);
    assert.ok(thresholds, 'Expected coverageThresholds to be parsed from vitest.config.ts');
    assert.deepEqual(thresholds.global, {
      lines: 90,
      functions: 90,
      branches: 75,
      statements: 90,
    });
    assert.deepEqual(thresholds.globs['libs/core/**/*.ts'], {
      lines: 95,
      functions: 95,
      branches: 90,
      statements: 95,
    });
    assert.deepEqual(thresholds.globs['libs/openlayers/**/*.ts'], {
      lines: 90,
      functions: 90,
      branches: 70,
      statements: 90,
    });
    assert.deepEqual(thresholds.globs['apps/web/src/**/*.ts'], {
      lines: 85,
      functions: 85,
      branches: 80,
      statements: 85,
    });
  });

  it('emits GitHub ::error:: annotations for global and per-glob threshold breaches', () => {
    const thresholds = parseCoverageThresholds(VITEST_CONFIG_PATH);
    const summary = {
      total: {
        lines: makeMetric(88, 100),
        statements: makeMetric(91, 100),
        functions: makeMetric(92, 100),
        branches: makeMetric(74, 100),
      },
      [path.join(REPO_ROOT, 'libs/core/src/index.ts')]: {
        lines: makeMetric(92, 100),
        statements: makeMetric(96, 100),
        functions: makeMetric(95, 100),
        branches: makeMetric(88, 100),
      },
      [path.join(REPO_ROOT, 'apps/web/src/app/app.component.ts')]: {
        lines: makeMetric(90, 100),
        statements: makeMetric(90, 100),
        functions: makeMetric(90, 100),
        branches: makeMetric(85, 100),
      },
    };

    const breaches = evaluateCoverageThresholds(summary, thresholds, REPO_ROOT);
    const annotations = breaches.map(formatCoverageAnnotation);

    assert.deepEqual(annotations, [
      '::error title=Coverage threshold failed::Global lines coverage (88%) is below the configured threshold (90%)',
      '::error title=Coverage threshold failed::Global branches coverage (74%) is below the configured threshold (75%)',
      '::error title=Coverage threshold failed::libs/core/**/*.ts lines coverage (92%) is below the configured threshold (95%)',
      '::error title=Coverage threshold failed::libs/core/**/*.ts branches coverage (88%) is below the configured threshold (90%)',
    ]);
  });

  it('emits zero annotations when global and per-glob thresholds are satisfied', () => {
    const thresholds = parseCoverageThresholds(VITEST_CONFIG_PATH);
    const summary = {
      total: {
        lines: makeMetric(95, 100),
        statements: makeMetric(95, 100),
        functions: makeMetric(95, 100),
        branches: makeMetric(85, 100),
      },
      [path.join(REPO_ROOT, 'libs/core/src/index.ts')]: {
        lines: makeMetric(96, 100),
        statements: makeMetric(96, 100),
        functions: makeMetric(95, 100),
        branches: makeMetric(91, 100),
      },
    };

    const breaches = evaluateCoverageThresholds(summary, thresholds, REPO_ROOT);
    assert.equal(breaches.length, 0);
  });

  it('aligns status badges with configured thresholds rather than hardcoded 80%/60% cutoffs', () => {
    assert.equal(getStatusBadge(85, 90), '🔴');
    assert.equal(getStatusBadge(90, 90), '🟢');
    assert.equal(getStatusBadge(76, 75), '🟢');
    assert.equal(getStatusBadge(74.9, 75), '🔴');

    const thresholds = parseCoverageThresholds(VITEST_CONFIG_PATH);
    const summary = {
      total: {
        lines: makeMetric(88, 100),
        statements: makeMetric(91, 100),
        functions: makeMetric(92, 100),
        branches: makeMetric(76, 100),
      },
      [path.join(REPO_ROOT, 'libs/core/src/index.ts')]: {
        lines: makeMetric(92, 100),
        statements: makeMetric(96, 100),
        functions: makeMetric(95, 100),
        branches: makeMetric(91, 100),
      },
    };

    const breaches = evaluateCoverageThresholds(summary, thresholds, REPO_ROOT);
    const markdown = buildCoverageSummaryMarkdown(summary, thresholds, breaches);

    assert.match(markdown, /\| \*\*Lines\*\* \| \*\*88%\*\* \| 90% \| 🔴 \|/);
    assert.match(markdown, /\| \*\*Branches\*\* \| \*\*76%\*\* \| 75% \| 🟢 \|/);
    assert.match(markdown, /\| `libs\/core` \| 92% 🔴 \| 96% 🟢 \| 95% 🟢 \| 91% 🟢 \|/);
    assert.match(markdown, /### ❌ Coverage Threshold Failures/);
  });

  it('exits cleanly without annotations when coverage/coverage-summary.json is absent', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'coverage-summary-missing-'));
    try {
      const logs = [];
      const result = run({
        rootDir: tmpDir,
        vitestConfigPath: VITEST_CONFIG_PATH,
        stepSummaryPath: '',
        log: (...args) => logs.push(args.join(' ')),
      });

      assert.equal(result.skipped, true);
      assert.deepEqual(result.annotations, []);
      assert.ok(logs.some((line) => line.includes('No coverage summary found')));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('prints annotations and appends markdown to GITHUB_STEP_SUMMARY on run()', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'coverage-summary-run-'));
    try {
      const coverageDir = path.join(tmpDir, 'coverage');
      fs.mkdirSync(coverageDir, { recursive: true });
      const summaryFile = path.join(coverageDir, 'coverage-summary.json');
      const stepSummaryFile = path.join(tmpDir, 'step-summary.md');

      const summary = {
        total: {
          lines: makeMetric(85, 100),
          statements: makeMetric(92, 100),
          functions: makeMetric(92, 100),
          branches: makeMetric(80, 100),
        },
        [path.join(tmpDir, 'libs/openlayers/src/index.ts')]: {
          lines: makeMetric(91, 100),
          statements: makeMetric(91, 100),
          functions: makeMetric(91, 100),
          branches: makeMetric(65, 100),
        },
      };
      fs.writeFileSync(summaryFile, JSON.stringify(summary), 'utf8');

      const logs = [];
      const result = run({
        rootDir: tmpDir,
        summaryPath: summaryFile,
        vitestConfigPath: VITEST_CONFIG_PATH,
        stepSummaryPath: stepSummaryFile,
        log: (...args) => logs.push(args.join(' ')),
      });

      assert.equal(result.skipped, false);
      assert.equal(result.annotations.length, 2);
      assert.ok(
        logs.includes(
          '::error title=Coverage threshold failed::Global lines coverage (85%) is below the configured threshold (90%)',
        ),
      );
      assert.ok(
        logs.includes(
          '::error title=Coverage threshold failed::libs/openlayers/**/*.ts branches coverage (65%) is below the configured threshold (70%)',
        ),
      );

      const writtenSummary = fs.readFileSync(stepSummaryFile, 'utf8');
      assert.match(writtenSummary, /## 📊 Test Coverage Summary/);
      assert.match(writtenSummary, /libs\/openlayers\/\*\*\/\*\.ts/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
