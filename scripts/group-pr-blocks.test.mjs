import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  DEFAULT_HARD_CAP,
  DEFAULT_ISOLATION_LOC_THRESHOLD,
  DEFAULT_SOFT_CAP,
  LOCKFILE_FREEZE_FILES,
  SURFACE_LABELS,
  classifyPath,
  evaluateTask,
  formatPlanAsMarkdown,
  groupPrBlocks,
  isLockfileFreezePath,
  isSharedRootConfigPath,
  normalizeRepoPath,
  parseCliArgs,
  parseManifest,
} from './group-pr-blocks.mjs';

const SCRIPT_PATH = path.resolve(import.meta.dirname, 'group-pr-blocks.mjs');

/**
 * Fixture modeled on the 55-minute burst from PR #883 to PR #890.
 */
const BURST_883_TO_890_FIXTURE = [
  {
    id: '883',
    title: 'fix(web): gate desktop install button on package demo routes',
    paths: [
      'apps/web/src/app/demo/demo-layout/demo-layout.component.ts',
      'apps/web/src/app/demo/demo-layout/demo-layout.component.spec.ts',
    ],
    estimatedLoc: 143,
  },
  {
    id: '884',
    title: 'feat(web): wrap install commands in shared component and widen /es grid',
    paths: [
      'apps/web/src/app/es/es-home.component.ts',
      'apps/web/src/app/home/home.component.ts',
      'apps/web/src/app/shared/components/package-install-command/package-install-command.component.ts',
      'apps/web/src/app/shared/components/package-install-command/package-install-command.component.spec.ts',
    ],
    estimatedLoc: 466,
  },
  {
    id: '885',
    title: 'feat(web): localize search modal and promote discovery shortcuts on open',
    paths: [
      'apps/web-e2e/src/specs/docs/navigation-and-search.spec.ts',
      'apps/web/src/app/core/services/locale.service.ts',
      'apps/web/src/app/core/services/locale.service.spec.ts',
      'apps/web/src/app/shared/components/search-modal/search-modal.component.ts',
      'apps/web/src/app/shared/components/search-modal/search-modal.component.spec.ts',
    ],
    estimatedLoc: 741,
  },
  {
    id: '886',
    title: 'fix(web): prevent blog table inline code wrapping and stacked margins',
    paths: [
      'apps/web-e2e/src/specs/a11y/control-border-contrast.spec.ts',
      'apps/web/src/app/blog/feature/blog-post/blog-post.component.css',
    ],
    estimatedLoc: 31,
  },
  {
    id: '887',
    title: 'feat(web): streamline Getting Started header and above-the-fold install layout',
    paths: [
      'apps/web/src/app/docs/feature/getting-started/getting-started.component.ts',
      'apps/web/src/app/docs/feature/getting-started/getting-started.component.spec.ts',
    ],
    estimatedLoc: 118,
  },
  {
    id: '888',
    title: 'feat(web): consolidate mobile demo bar and show full hero context',
    paths: [
      'apps/web/src/app/demo/demo-layout/demo-layout.component.ts',
      'apps/web/src/app/demo/demo-layout/demo-layout.component.spec.ts',
      'apps/web/src/app/demo/shared/demo-hero.component.ts',
      'apps/web/src/app/demo/shared/demo-hero.component.spec.ts',
    ],
    estimatedLoc: 122,
  },
  {
    id: '889',
    title: 'fix(web): replace flex-wrap blog headings with block layout',
    paths: [
      'apps/web/src/app/blog/feature/blog-post/blog-post.component.css',
      'apps/web/src/app/blog/feature/blog-post/blog-post.component.spec.ts',
      'apps/web/src/app/blog/services/blog-post.resolver.spec.ts',
    ],
    estimatedLoc: 145,
  },
  {
    id: '890',
    title: 'fix(web): add semantic camelCase wrapping and container bounds to overview cards',
    paths: [
      'apps/web/src/app/docs/feature/unified-overview/unified-overview.component.ts',
      'apps/web/src/app/docs/feature/unified-overview/unified-overview.component.spec.ts',
      'apps/web/src/styles.css',
    ],
    estimatedLoc: 117,
  },
];

describe('PR block batching script (group-pr-blocks)', () => {
  it('exposes expected default caps and surface labels', () => {
    assert.equal(DEFAULT_SOFT_CAP, 500);
    assert.equal(DEFAULT_HARD_CAP, 600);
    assert.equal(DEFAULT_ISOLATION_LOC_THRESHOLD, 500);
    assert.equal(SURFACE_LABELS.demo, 'Demo shell');
    assert.equal(SURFACE_LABELS.blog, 'Blog surface');
    assert.equal(SURFACE_LABELS['docs-landing'], 'Docs & landing surface');
  });

  it('normalizes paths and classifies primary surfaces, e2e specs, libs, and root configs', () => {
    assert.equal(
      normalizeRepoPath('.\\apps\\web\\src\\app\\demo\\demo-layout.ts'),
      'apps/web/src/app/demo/demo-layout.ts',
    );
    assert.equal(isSharedRootConfigPath('package.json'), true);
    assert.equal(isSharedRootConfigPath('nx.json'), true);
    assert.equal(isSharedRootConfigPath('.github/workflows/ci.yml'), true);
    assert.equal(isSharedRootConfigPath('.github/dependabot.yml'), true);
    assert.equal(isSharedRootConfigPath('apps/web/src/app/demo/x.ts'), false);
    assert.equal(isLockfileFreezePath('pnpm-workspace.yaml'), true);
    assert.equal(isLockfileFreezePath('./pnpm-lock.yaml'), true);
    assert.equal(isLockfileFreezePath('package.json'), false);
    assert.deepEqual([...LOCKFILE_FREEZE_FILES].toSorted(), [
      'pnpm-lock.yaml',
      'pnpm-workspace.yaml',
    ]);

    assert.deepEqual(classifyPath('apps/web/src/app/demo/demo-layout.ts'), {
      kind: 'primary-surface',
      surface: 'demo',
    });
    assert.deepEqual(classifyPath('apps/web-e2e/src/specs/demo/demo-shell.spec.ts'), {
      kind: 'primary-surface',
      surface: 'demo',
    });
    assert.deepEqual(classifyPath('apps/web/src/app/blog/feature/blog-post.css'), {
      kind: 'primary-surface',
      surface: 'blog',
    });
    assert.deepEqual(classifyPath('apps/web-e2e/src/specs/blog/blog-post.spec.ts'), {
      kind: 'primary-surface',
      surface: 'blog',
    });
    assert.deepEqual(classifyPath('apps/web/src/app/docs/getting-started.ts'), {
      kind: 'primary-surface',
      surface: 'docs-landing',
    });
    assert.deepEqual(classifyPath('apps/web/src/app/home/home.component.ts'), {
      kind: 'primary-surface',
      surface: 'docs-landing',
    });
    assert.deepEqual(classifyPath('apps/web/src/app/es/es-home.component.ts'), {
      kind: 'primary-surface',
      surface: 'docs-landing',
    });
    assert.deepEqual(classifyPath('apps/web-e2e/src/specs/home/landing.spec.ts'), {
      kind: 'primary-surface',
      surface: 'docs-landing',
    });
    assert.deepEqual(classifyPath('libs/ai/src/lib/prompt.ts'), {
      kind: 'lib',
      surface: null,
    });
    assert.deepEqual(classifyPath('.github/workflows/ci.yml'), {
      kind: 'root-config',
      surface: null,
    });
  });

  it('groups burst PRs #883 to #890 into Demo, Blog, and Docs blocks while isolating #885', () => {
    const plan = groupPrBlocks(BURST_883_TO_890_FIXTURE);

    assert.equal(plan.summary.totalTasks, 8);
    assert.equal(plan.summary.totalEstimatedLoc, 1883);
    assert.equal(plan.summary.isolatedPrCount, 1);

    // #883 and #888 grouped in a Demo block
    const demoBlocks = plan.blocks.filter((block) => block.surface === 'demo');
    assert.equal(demoBlocks.length, 1);
    assert.deepEqual(demoBlocks[0].taskIds, ['883', '888']);
    assert.equal(demoBlocks[0].totalEstimatedLoc, 265);
    assert.deepEqual(demoBlocks[0].sharedFiles, [
      'apps/web/src/app/demo/demo-layout/demo-layout.component.spec.ts',
      'apps/web/src/app/demo/demo-layout/demo-layout.component.ts',
    ]);

    // #886 and #889 grouped in a Blog block
    const blogBlocks = plan.blocks.filter((block) => block.surface === 'blog');
    assert.equal(blogBlocks.length, 1);
    assert.deepEqual(blogBlocks[0].taskIds, ['886', '889']);
    assert.equal(blogBlocks[0].totalEstimatedLoc, 176);
    assert.deepEqual(blogBlocks[0].sharedFiles, [
      'apps/web/src/app/blog/feature/blog-post/blog-post.component.css',
    ]);

    // #887 and #890 grouped in a Docs block (#884 stays in its own Docs block under 500 LOC soft cap)
    const docsBlocks = plan.blocks.filter((block) => block.surface === 'docs-landing');
    assert.equal(docsBlocks.length, 2);
    const docsBlockWith887And890 = docsBlocks.find(
      (block) => block.taskIds.includes('887') && block.taskIds.includes('890'),
    );
    assert.ok(docsBlockWith887And890, 'Expected #887 and #890 to be grouped in a Docs block');
    assert.deepEqual(docsBlockWith887And890.taskIds, ['887', '890']);
    assert.equal(docsBlockWith887And890.totalEstimatedLoc, 235);

    const docsBlockWith884 = docsBlocks.find((block) => block.taskIds.includes('884'));
    assert.ok(docsBlockWith884, 'Expected #884 to remain in a Docs & landing block');
    assert.deepEqual(docsBlockWith884.taskIds, ['884']);
    assert.equal(docsBlockWith884.totalEstimatedLoc, 466);

    // #885 (741 LOC) isolated in its own PR
    assert.equal(plan.isolated.length, 1);
    assert.deepEqual(plan.isolated[0].taskIds, ['885']);
    assert.equal(plan.isolated[0].totalEstimatedLoc, 741);
    assert.equal(
      plan.isolated[0].reasons.some((reason) => reason.includes('741 LOC')),
      true,
    );

    // All three overlapping files resolved in same-block
    assert.equal(plan.fileOverlaps.length, 3);
    assert.equal(
      plan.fileOverlaps.every((overlap) => overlap.resolution === 'same-block'),
      true,
    );
  });

  it('always isolates any task modifying libs/** with a clear reason', () => {
    const plan = groupPrBlocks([
      {
        id: 'lib-ai-1',
        paths: ['libs/ai/src/lib/prompt-session.ts', 'apps/web/src/app/blog/post.component.css'],
        estimatedLoc: 45,
      },
      {
        id: 'blog-1',
        paths: ['apps/web/src/app/blog/post.component.css'],
        estimatedLoc: 60,
      },
    ]);

    assert.equal(plan.isolated.length, 1);
    assert.deepEqual(plan.isolated[0].taskIds, ['lib-ai-1']);
    assert.equal(
      plan.isolated[0].reasons.some((reason) => reason.includes('libs/**')),
      true,
    );

    assert.equal(plan.blocks.length, 1);
    assert.deepEqual(plan.blocks[0].taskIds, ['blog-1']);

    // Direct overlap between batch block and isolated PR gets explicit ordered-merge
    assert.equal(plan.fileOverlaps.length, 1);
    assert.equal(plan.fileOverlaps[0].resolution, 'ordered-merge');
    assert.deepEqual(plan.isolated[0].mergeAfter, ['blog-1']);
    assert.equal(plan.isolated[0].mergeOrder, 2);
  });

  it('isolates tasks touching shared root configuration files and single tasks over 500 LOC', () => {
    const plan = groupPrBlocks([
      {
        id: 'cfg-pkg',
        paths: ['package.json'],
        estimatedLoc: 12,
      },
      {
        id: 'cfg-nx',
        paths: ['nx.json'],
        estimatedLoc: 8,
      },
      {
        id: 'cfg-ci',
        paths: ['.github/workflows/ci.yml'],
        estimatedLoc: 20,
      },
      {
        id: 'exact-500',
        paths: ['apps/web/src/app/demo/a.ts'],
        estimatedLoc: 500,
      },
      {
        id: 'over-500',
        paths: ['apps/web/src/app/demo/b.ts'],
        estimatedLoc: 501,
      },
    ]);

    assert.equal(plan.blocks.length, 1);
    assert.deepEqual(plan.blocks[0].taskIds, ['exact-500']);

    const isolatedIds = plan.isolated.map((item) => item.taskIds[0]);
    assert.deepEqual(isolatedIds, ['cfg-pkg', 'cfg-nx', 'cfg-ci', 'over-500']);

    for (const cfgId of ['cfg-pkg', 'cfg-nx', 'cfg-ci']) {
      const entry = plan.isolated.find((item) => item.taskIds[0] === cfgId);
      assert.ok(entry);
      assert.equal(
        entry.reasons.some((reason) => reason.includes('shared root configuration')),
        true,
      );
    }
  });

  it('keeps directly overlapping tasks together up to the 600 LOC hard cap and splits overflows into ordered blocks by shared file affinity', () => {
    // Case A: Overlapping tasks totaling 560 LOC (above 500 soft cap, within 600 hard cap) stay together
    const withinHardCap = groupPrBlocks([
      {
        id: 'd1',
        paths: ['apps/web/src/app/demo/demo-layout/demo-layout.component.ts'],
        estimatedLoc: 290,
      },
      {
        id: 'd2',
        paths: ['apps/web/src/app/demo/demo-layout/demo-layout.component.ts'],
        estimatedLoc: 270,
      },
    ]);

    assert.equal(withinHardCap.blocks.length, 1);
    assert.deepEqual(withinHardCap.blocks[0].taskIds, ['d1', 'd2']);
    assert.equal(withinHardCap.blocks[0].totalEstimatedLoc, 560);
    assert.equal(withinHardCap.blocks[0].exceedsSoftCap, true);
    assert.equal(withinHardCap.fileOverlaps[0].resolution, 'same-block');

    // Case B: Overlapping tasks totaling 750 LOC (> 600 hard cap) split into ordered blocks
    const overHardCap = groupPrBlocks([
      {
        id: 'b1',
        paths: ['apps/web/src/app/blog/feature/blog-post/blog-post.component.css'],
        estimatedLoc: 280,
      },
      {
        id: 'b2',
        paths: ['apps/web/src/app/blog/feature/blog-post/blog-post.component.css'],
        estimatedLoc: 260,
      },
      {
        id: 'b3',
        paths: ['apps/web/src/app/blog/feature/blog-post/blog-post.component.css'],
        estimatedLoc: 210,
      },
    ]);

    assert.equal(overHardCap.blocks.length, 2);
    assert.equal(
      overHardCap.blocks.every((block) => block.totalEstimatedLoc <= 600),
      true,
    );
    assert.equal(overHardCap.blocks[0].mergeOrder, 1);
    assert.deepEqual(overHardCap.blocks[0].mergeAfter, []);
    assert.equal(overHardCap.blocks[1].mergeOrder, 2);
    assert.deepEqual(overHardCap.blocks[1].mergeAfter, [overHardCap.blocks[0].blockId]);
    assert.equal(overHardCap.fileOverlaps[0].resolution, 'ordered-merge');
  });

  it('isolates tasks spanning multiple primary UI surfaces', () => {
    const evaluation = evaluateTask({
      id: 'cross-1',
      paths: [
        'apps/web/src/app/demo/demo-layout/demo-layout.component.ts',
        'apps/web/src/app/blog/feature/blog-post/blog-post.component.css',
      ],
      estimatedLoc: 80,
    });

    assert.equal(evaluation.surface, null);
    assert.deepEqual(evaluation.primarySurfaces, ['demo', 'blog']);
    assert.equal(
      evaluation.isolationReasons.some((reason) => reason.includes('multiple primary UI surfaces')),
      true,
    );
  });

  it('validates manifest structure and CLI arguments', () => {
    assert.deepEqual(parseManifest({ tasks: [] }), []);
    assert.throws(() => parseManifest('invalid'), /JSON array/);
    assert.throws(
      () =>
        parseManifest([
          { id: 'dup', paths: ['apps/web/src/app/demo/a.ts'], estimatedLoc: 10 },
          { id: 'dup', paths: ['apps/web/src/app/demo/b.ts'], estimatedLoc: 10 },
        ]),
      /Duplicate task id/,
    );
    assert.throws(
      () =>
        parseManifest([{ id: 'bad-loc', paths: ['apps/web/src/app/demo/a.ts'], estimatedLoc: -5 }]),
      /estimatedLoc/,
    );

    assert.deepEqual(parseCliArgs(['tasks.json', '--markdown', '--soft-cap', '450']), {
      inputPath: 'tasks.json',
      format: 'markdown',
      softCap: 450,
      hardCap: 600,
      showHelp: false,
    });
    assert.throws(() => parseCliArgs(['--format', 'yaml']), /Unsupported --format/);
  });

  it('enforces lockfile-freeze sequencing across pnpm-workspace.yaml and pnpm-lock.yaml while keeping unrelated PRs in Wave 1', () => {
    const plan = groupPrBlocks([
      {
        id: 'dec8f6f1',
        title: 'fix(security): update minimatch override and inject-ai-agent fallback',
        paths: ['pnpm-workspace.yaml', 'libs/ai/src/fns/inject-ai-agent.ts'],
        estimatedLoc: 120,
      },
      {
        id: '801',
        title: 'chore(deps): bump minimatch in lockfile',
        paths: ['pnpm-lock.yaml'],
        estimatedLoc: 37,
      },
      {
        id: '838',
        title: 'chore(lint): align ESLint scripts and tools',
        paths: ['eslint.config.js', 'scripts/lint-design-tokens.mjs'],
        estimatedLoc: 95,
      },
      {
        id: '849',
        title: 'feat(ai): modernize schematics and docs',
        paths: ['libs/ai/schematics/ng-add/index.ts'],
        estimatedLoc: 180,
      },
      {
        id: '866',
        title: 'feat(security): add SessionIdleService cross-tab sync',
        paths: ['libs/security/src/services/session-idle.service.ts'],
        estimatedLoc: 210,
      },
    ]);

    assert.equal(plan.summary.lockfileWriterCount, 2);
    assert.deepEqual(plan.lockfileWriters, ['isolated-dec8f6f1', 'isolated-801']);

    const firstWriter = plan.isolated.find((pr) => pr.blockId === 'isolated-dec8f6f1');
    const secondWriter = plan.isolated.find((pr) => pr.blockId === 'isolated-801');
    assert.ok(firstWriter);
    assert.ok(secondWriter);
    assert.equal(firstWriter.mergeOrder, 1);
    assert.deepEqual(firstWriter.mergeAfter, []);
    assert.equal(secondWriter.mergeOrder, 2);
    assert.deepEqual(secondWriter.mergeAfter, ['isolated-dec8f6f1']);

    // Unrelated single-domain PRs stay isolated in Wave 1 with zero coupling
    for (const independentId of ['isolated-838', 'isolated-849', 'isolated-866']) {
      const pr = plan.isolated.find((item) => item.blockId === independentId);
      assert.ok(pr, `Expected ${independentId} to remain isolated`);
      assert.equal(pr.mergeOrder, 1);
      assert.deepEqual(pr.mergeAfter, []);
    }

    const markdown = formatPlanAsMarkdown(plan);
    assert.equal(markdown.includes('## Lockfile-Freeze Sequencing'), true);
    assert.equal(markdown.includes('`isolated-dec8f6f1` -> `isolated-801`'), true);
  });

  it('executes as a CLI script for JSON and Markdown output', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'group-pr-blocks-'));
    const fixturePath = path.join(tmpDir, 'burst-fixture.json');
    try {
      fs.writeFileSync(fixturePath, JSON.stringify({ tasks: BURST_883_TO_890_FIXTURE }, null, 2));

      const jsonStdout = execFileSync(process.execPath, [SCRIPT_PATH, fixturePath], {
        encoding: 'utf8',
      });
      const parsed = JSON.parse(jsonStdout);
      assert.equal(parsed.summary.totalTasks, 8);
      assert.equal(parsed.isolated.length, 1);
      assert.deepEqual(parsed.isolated[0].taskIds, ['885']);

      const mdStdout = execFileSync(
        process.execPath,
        [SCRIPT_PATH, fixturePath, '--format', 'markdown'],
        { encoding: 'utf8' },
      );
      assert.equal(mdStdout.includes('# PR Block Grouping Plan'), true);
      assert.equal(mdStdout.includes('Demo shell'), true);
      assert.equal(mdStdout.includes('isolated-885'), true);
      assert.equal(mdStdout.trim(), formatPlanAsMarkdown(parsed).trim());
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
