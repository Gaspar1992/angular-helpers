import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  KNOWN_COLLATERAL_PATHS,
  analyzePrHygiene,
  fetchOpenPullRequests,
  fetchPullRequestFiles,
  formatHygieneAnnotations,
  formatHygieneSummaryMarkdown,
  parseCliArgs,
  runPrHygieneCheck,
} from './check-pr-hygiene.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT_PATH = path.join(REPO_ROOT, 'scripts', 'check-pr-hygiene.mjs');

describe('scripts/check-pr-hygiene.mjs scope drift and collateral detection', () => {
  it('flags collateral cross-domain file on fixture modeled on PR #999 (apps/web + scripts/publish-packages.mjs)', () => {
    const analysis = analyzePrHygiene({
      currentPr: {
        number: 999,
        title: 'feat(web): improve demo playground toolbar spacing',
        paths: [
          'apps/web/src/app/demo/demo-layout/demo-layout.component.ts',
          'apps/web/src/app/demo/demo-layout/demo-layout.component.spec.ts',
          'scripts/publish-packages.mjs',
        ],
        estimatedLoc: 145,
      },
      openPrs: [],
    });

    assert.equal(analysis.hasDrift, true);
    assert.equal(analysis.hasBlockingDrift, true);
    assert.equal(analysis.scopeDrift.primaryDomain, 'web');

    const collateralPaths = analysis.scopeDrift.collateralFiles.map((item) => item.path);
    assert.ok(
      collateralPaths.includes('scripts/publish-packages.mjs'),
      'Expected scripts/publish-packages.mjs to be listed as collateral.',
    );

    const annotations = formatHygieneAnnotations(analysis, { strict: false });
    assert.ok(
      annotations.some(
        (line) =>
          line.startsWith('::warning ') &&
          line.includes('file=scripts/publish-packages.mjs') &&
          line.includes('Cross-domain scope drift'),
      ),
      'Expected cross-domain ::warning annotation targeting scripts/publish-packages.mjs.',
    );
    assert.ok(
      annotations.some(
        (line) =>
          line.startsWith('::warning ') &&
          line.includes('file=scripts/publish-packages.mjs') &&
          line.includes('Known high-churn collateral file'),
      ),
      'Expected known collateral ::warning annotation targeting scripts/publish-packages.mjs.',
    );

    const markdown = formatHygieneSummaryMarkdown(analysis, { strict: false });
    assert.match(markdown, /scripts\/publish-packages\.mjs/);
    assert.match(markdown, /Advisory \(non-blocking\)/);
  });

  it('flags unrelated collateral a11y/dom files on fixture modeled on PR #971', () => {
    assert.equal(
      KNOWN_COLLATERAL_PATHS.some(
        (entry) => entry.path === 'apps/web/src/app/core/config/packages.generated.ts',
      ),
      false,
      'Expected KNOWN_COLLATERAL_PATHS to exclude gitignored packages.generated.ts.',
    );

    const analysis = analyzePrHygiene({
      currentPr: {
        number: 971,
        title: 'fix(browser-web-apis): guard camera stream cleanup',
        paths: [
          'libs/browser-web-apis/src/services/camera.service.ts',
          'libs/browser-web-apis/src/services/camera.service.spec.ts',
          'libs/browser-web-apis/a11y/src/fns/inject-focus-trap.ts',
          'libs/browser-web-apis/dom/src/fns/inject-scroll-lock.ts',
        ],
        estimatedLoc: 162,
      },
      openPrs: [],
    });

    assert.equal(analysis.hasDrift, true);
    assert.equal(analysis.hasBlockingDrift, true);

    const collateralPaths = analysis.scopeDrift.collateralFiles.map((item) => item.path);
    assert.deepEqual(collateralPaths, [
      'libs/browser-web-apis/a11y/src/fns/inject-focus-trap.ts',
      'libs/browser-web-apis/dom/src/fns/inject-scroll-lock.ts',
    ]);

    const annotations = formatHygieneAnnotations(analysis, { strict: false });
    for (const expectedFile of collateralPaths) {
      assert.ok(
        annotations.some(
          (line) => line.startsWith('::warning ') && line.includes(`file=${expectedFile}`),
        ),
        `Expected ::warning annotation for collateral file ${expectedFile}.`,
      );
    }
  });

  it('allows clean single-domain PRs and dedicated collateral fix PRs without false positives', () => {
    const cleanCases = [
      {
        name: 'dedicated ai-testing.spec.ts fix',
        currentPr: {
          number: 1011,
          title: 'test(ai): stabilize flushMicrotasks timing in ai-testing.spec.ts',
          paths: ['libs/ai/testing/src/ai-testing.spec.ts'],
          estimatedLoc: 4,
        },
      },
      {
        name: 'dedicated publish-packages script update',
        currentPr: {
          number: 1012,
          title: 'chore(release): harden publish-packages dry-run logging',
          paths: ['scripts/publish-packages.mjs', 'scripts/publish-packages.test.mjs'],
          estimatedLoc: 48,
        },
      },
      {
        name: 'clean single-surface web PR with no concurrent overlaps',
        currentPr: {
          number: 1013,
          title: 'fix(web): align blog heading spacing',
          paths: [
            'apps/web/src/app/blog/feature/blog-post/blog-post.component.css',
            'apps/web/src/app/blog/feature/blog-post/blog-post.component.spec.ts',
          ],
          estimatedLoc: 64,
        },
      },
      {
        name: 'CI workflow, scripts, and docs policy PR',
        currentPr: {
          number: 1014,
          title: 'ci: add advisory PR hygiene check and policy rules',
          paths: [
            '.github/workflows/ci.yml',
            'package.json',
            'scripts/check-pr-hygiene.mjs',
            'scripts/check-pr-hygiene.test.mjs',
            'AGENTS.md',
            'docs/pr-batching-protocol.md',
          ],
          estimatedLoc: 320,
        },
      },
    ];

    for (const testCase of cleanCases) {
      const result = runPrHygieneCheck({
        currentPr: testCase.currentPr,
        openPrs: [],
        strict: true,
        stepSummaryPath: null,
        log: () => {},
      });

      assert.equal(
        result.analysis.hasDrift,
        false,
        `Expected "${testCase.name}" to have no drift (got: ${JSON.stringify(result.analysis.scopeDrift.findings)}).`,
      );
      assert.equal(result.annotations.length, 0, `Expected "${testCase.name}" to emit 0 warnings.`);
      assert.equal(
        result.exitCode,
        0,
        `Expected "${testCase.name}" to exit 0 even in strict mode.`,
      );
    }
  });
});

describe('scripts/check-pr-hygiene.mjs cross-PR overlap and micro-PR wave detection', () => {
  it('flags concurrent apps/web micro-PRs (#958, #959, #965, #967) and renders group-pr-blocks consolidation plan', () => {
    const analysis = analyzePrHygiene({
      currentPr: {
        number: 967,
        title: 'fix(web): refine demo sidebar focus ring',
        paths: [
          'apps/web/src/app/demo/demo-layout/demo-layout.component.ts',
          'apps/web/src/app/demo/demo-layout/demo-layout.component.spec.ts',
        ],
        estimatedLoc: 124,
      },
      openPrs: [
        {
          number: 958,
          title: 'fix(web): adjust demo header padding',
          paths: [
            'apps/web/src/app/demo/demo-layout/demo-layout.component.ts',
            'apps/web/src/app/demo/demo-layout/demo-layout.component.css',
          ],
          estimatedLoc: 117,
        },
        {
          number: 959,
          title: 'fix(web): tighten demo toolbar spacing',
          paths: [
            'apps/web/src/app/demo/shared/demo-hero.component.ts',
            'apps/web/src/app/demo/shared/demo-hero.component.spec.ts',
          ],
          estimatedLoc: 132,
        },
        {
          number: 965,
          title: 'fix(web): improve demo drawer keyboard trap',
          paths: [
            'apps/web/src/app/demo/demo-layout/demo-layout.component.ts',
            'apps/web/src/app/demo/shared/demo-drawer.component.ts',
          ],
          estimatedLoc: 139,
        },
      ],
    });

    assert.equal(analysis.hasDrift, true);
    assert.equal(analysis.comparedOpenPrCount, 3);
    assert.equal(analysis.directOverlaps.length, 1);
    assert.equal(
      analysis.directOverlaps[0].path,
      'apps/web/src/app/demo/demo-layout/demo-layout.component.ts',
    );
    assert.deepEqual(analysis.directOverlaps[0].otherPrIds, ['#958', '#965']);
    assert.equal(analysis.directOverlaps[0].resolution, 'same-block');

    assert.ok(analysis.microPrWave, 'Expected unbatched micro-PR wave to be detected.');
    assert.equal(analysis.microPrWave.surface, 'demo');
    assert.deepEqual(analysis.microPrWave.peerPrIds, ['#958', '#959', '#965']);
    assert.equal(analysis.microPrWave.combinedLoc, 124 + 117 + 132 + 139);

    const annotations = formatHygieneAnnotations(analysis, { strict: false });
    assert.ok(
      annotations.some(
        (line) =>
          line.startsWith('::warning ') &&
          line.includes('file=apps/web/src/app/demo/demo-layout/demo-layout.component.ts') &&
          line.includes('Cross-PR file overlap'),
      ),
    );
    assert.ok(
      annotations.some(
        (line) =>
          line.startsWith('::warning ') && line.includes('Unbatched apps/web micro-PR wave'),
      ),
    );

    const markdown = formatHygieneSummaryMarkdown(analysis, { strict: false });
    assert.match(markdown, /# PR Block Grouping Plan/);
    assert.match(markdown, /## Surface PR Blocks/);
    assert.match(markdown, /## Direct File Overlaps/);
    assert.match(markdown, /#958/);
    assert.match(markdown, /#965/);
  });

  it('reports duplicate ai-testing.spec.ts edits across unrelated PRs with ordered-merge plan', () => {
    const analysis = analyzePrHygiene({
      currentPr: {
        number: 981,
        title: 'feat(yjs): improve broadcast channel reconnection',
        paths: [
          'libs/yjs/src/providers/broadcast-channel.provider.ts',
          'libs/yjs/src/providers/broadcast-channel.provider.spec.ts',
          'libs/ai/testing/src/ai-testing.spec.ts',
        ],
        estimatedLoc: 185,
      },
      openPrs: [
        {
          number: 974,
          title: 'docs(web): update API table labels',
          paths: [
            'apps/web/src/app/docs/data/ai.data.ts',
            'libs/ai/testing/src/ai-testing.spec.ts',
          ],
          estimatedLoc: 92,
        },
        {
          number: 978,
          title: 'fix(browser-web-apis): guard speech synthesis cleanup',
          paths: [
            'libs/browser-web-apis/src/services/speech.service.ts',
            'libs/ai/testing/src/ai-testing.spec.ts',
          ],
          estimatedLoc: 110,
        },
      ],
    });

    assert.equal(analysis.hasDrift, true);
    assert.equal(analysis.directOverlaps.length, 1);
    assert.equal(analysis.directOverlaps[0].path, 'libs/ai/testing/src/ai-testing.spec.ts');
    assert.equal(analysis.directOverlaps[0].resolution, 'ordered-merge');
    assert.deepEqual(analysis.directOverlaps[0].otherPrIds, ['#974', '#978']);

    assert.ok(
      analysis.scopeDrift.collateralFiles.some(
        (item) => item.path === 'libs/ai/testing/src/ai-testing.spec.ts',
      ),
      'Expected ai-testing.spec.ts to be flagged as collateral.',
    );

    const markdown = formatHygieneSummaryMarkdown(analysis, { strict: false });
    assert.match(markdown, /libs\/ai\/testing\/src\/ai-testing\.spec\.ts/);
    assert.match(markdown, /# PR Block Grouping Plan/);
    assert.match(markdown, /ordered-merge/);
  });

  it('detects lockfile-freeze sequencing conflicts across concurrent open PRs', () => {
    const analysis = analyzePrHygiene({
      currentPr: {
        number: 1020,
        title: 'chore(deps): bump vitest catalog version',
        paths: ['pnpm-workspace.yaml', 'pnpm-lock.yaml'],
        estimatedLoc: 140,
      },
      openPrs: [
        {
          number: 1019,
          title: 'chore(deps): weekly security overrides',
          paths: ['pnpm-lock.yaml'],
          estimatedLoc: 90,
        },
      ],
    });

    assert.equal(analysis.lockfileConflict, true);
    assert.equal(analysis.hasBlockingDrift, true);
    const annotations = formatHygieneAnnotations(analysis, { strict: false });
    assert.ok(
      annotations.some((line) => line.includes('Lockfile-freeze sequencing conflict')),
      'Expected lockfile-freeze annotation.',
    );

    const markdown = formatHygieneSummaryMarkdown(analysis, { strict: false });
    assert.match(markdown, /Lockfile-Freeze Sequencing/);
  });
});

describe('scripts/check-pr-hygiene.mjs CLI modes, exit codes, and GitHub API helpers', () => {
  it('parses CLI flags and PR_HYGIENE_STRICT env variable', () => {
    assert.equal(parseCliArgs([], {}).strict, false);
    assert.equal(parseCliArgs(['--fail-on-drift'], {}).strict, true);
    assert.equal(parseCliArgs([], { PR_HYGIENE_STRICT: 'true' }).strict, true);
    assert.equal(parseCliArgs(['--advisory'], { PR_HYGIENE_STRICT: 'true' }).strict, false);
    assert.equal(parseCliArgs([], { PR_HYGIENE_MODE: 'strict' }).strict, true);
  });

  it('exits 0 in advisory mode and writes GITHUB_STEP_SUMMARY, and exits 1 in strict mode on drift', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-hygiene-test-'));
    const fixturePath = path.join(tempDir, 'fixture.json');
    const summaryPath = path.join(tempDir, 'step-summary.md');

    try {
      fs.writeFileSync(
        fixturePath,
        JSON.stringify({
          currentPr: {
            number: 999,
            title: 'feat(web): demo polish with collateral script',
            paths: [
              'apps/web/src/app/demo/demo-layout/demo-layout.component.ts',
              'scripts/publish-packages.mjs',
            ],
            estimatedLoc: 112,
          },
          openPrs: [],
        }),
        'utf8',
      );

      // 1. Advisory mode (default): exits 0, emits ::warning::, writes GITHUB_STEP_SUMMARY
      const advisoryRun = spawnSync(process.execPath, [SCRIPT_PATH, '--fixture', fixturePath], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        env: {
          ...process.env,
          GITHUB_STEP_SUMMARY: summaryPath,
          PR_HYGIENE_STRICT: 'false',
        },
      });

      assert.equal(advisoryRun.status, 0, `Expected advisory mode exit 0: ${advisoryRun.stderr}`);
      assert.match(advisoryRun.stdout, /::warning file=scripts\/publish-packages\.mjs/);
      const summaryContent = fs.readFileSync(summaryPath, 'utf8');
      assert.match(summaryContent, /## PR Hygiene & Overlap Check/);
      assert.match(summaryContent, /scripts\/publish-packages\.mjs/);

      // 2. Strict mode via CLI flag: exits 1 and emits ::error::
      const strictFlagRun = spawnSync(
        process.execPath,
        [SCRIPT_PATH, '--fixture', fixturePath, '--fail-on-drift'],
        {
          cwd: REPO_ROOT,
          encoding: 'utf8',
          env: {
            ...process.env,
            GITHUB_STEP_SUMMARY: '',
            PR_HYGIENE_STRICT: 'false',
          },
        },
      );

      assert.equal(strictFlagRun.status, 1, 'Expected --fail-on-drift to exit 1 on drift.');
      assert.match(strictFlagRun.stdout, /::error file=scripts\/publish-packages\.mjs/);

      // 3. Strict mode via env variable: exits 1
      const strictEnvRun = spawnSync(process.execPath, [SCRIPT_PATH, '--fixture', fixturePath], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        env: {
          ...process.env,
          GITHUB_STEP_SUMMARY: '',
          PR_HYGIENE_STRICT: 'true',
        },
      });

      assert.equal(strictEnvRun.status, 1, 'Expected PR_HYGIENE_STRICT=true to exit 1 on drift.');
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('fetches PR files and open PRs via GitHub REST API helper without duplicating current PR', async () => {
    const responses = new Map([
      [
        'https://api.github.test/repos/Gaspar1992/angular-helpers/pulls/999/files?per_page=100&page=1',
        [
          {
            filename: 'apps/web/src/app/demo/demo-layout/demo-layout.component.ts',
            additions: 40,
            deletions: 10,
          },
          { filename: 'scripts/publish-packages.mjs', additions: 5, deletions: 2 },
        ],
      ],
      [
        'https://api.github.test/repos/Gaspar1992/angular-helpers/pulls?state=open&base=main&per_page=50',
        [
          {
            number: 999,
            title: 'Current PR',
            html_url: 'https://github.com/Gaspar1992/angular-helpers/pull/999',
          },
          {
            number: 958,
            title: 'Peer PR',
            html_url: 'https://github.com/Gaspar1992/angular-helpers/pull/958',
          },
        ],
      ],
      [
        'https://api.github.test/repos/Gaspar1992/angular-helpers/pulls/958/files?per_page=100&page=1',
        [
          {
            filename: 'apps/web/src/app/demo/demo-layout/demo-layout.component.ts',
            additions: 80,
            deletions: 20,
          },
        ],
      ],
    ]);

    const mockFetch = async (url) => {
      const data = responses.get(url);
      if (!data) {
        return { ok: false, status: 404, statusText: 'Not Found', json: async () => ({}) };
      }
      return { ok: true, status: 200, statusText: 'OK', json: async () => data };
    };

    const currentDiff = await fetchPullRequestFiles({
      repo: 'Gaspar1992/angular-helpers',
      prNumber: 999,
      token: 'test-token',
      fetchImpl: mockFetch,
      apiBaseUrl: 'https://api.github.test',
    });

    assert.deepEqual(currentDiff, {
      paths: [
        'apps/web/src/app/demo/demo-layout/demo-layout.component.ts',
        'scripts/publish-packages.mjs',
      ],
      estimatedLoc: 57,
    });

    const openPrs = await fetchOpenPullRequests({
      repo: 'Gaspar1992/angular-helpers',
      baseRef: 'main',
      currentPrNumber: 999,
      token: 'test-token',
      fetchImpl: mockFetch,
      apiBaseUrl: 'https://api.github.test',
    });

    assert.equal(openPrs.length, 1);
    assert.equal(openPrs[0].number, 958);
    assert.equal(openPrs[0].estimatedLoc, 100);
    assert.deepEqual(openPrs[0].paths, [
      'apps/web/src/app/demo/demo-layout/demo-layout.component.ts',
    ]);
  });

  it('prints help text with --help', () => {
    const output = execFileSync(process.execPath, [SCRIPT_PATH, '--help'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    });
    assert.match(output, /--fail-on-drift/);
    assert.match(output, /PR_HYGIENE_STRICT/);
  });
});
