import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  classifyCiChanges,
  detectCiChanges,
  isDocsPath,
  isPackagePath,
  isSharedRootConfigPath,
  isWebPath,
} from './detect-ci-changes.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CI_WORKFLOW_PATH = path.join(REPO_ROOT, '.github', 'workflows', 'ci.yml');

function getIndent(line) {
  let indent = 0;
  while (indent < line.length && line[indent] === ' ') {
    indent += 1;
  }
  return indent;
}

function extractJobs(workflowYaml) {
  const lines = workflowYaml.replaceAll('\r\n', '\n').split('\n');
  const jobsHeaderIndex = lines.findIndex((line) => /^jobs:\s*(?:#.*)?$/.test(line));
  assert.notEqual(jobsHeaderIndex, -1, 'Expected ci.yml to define top-level "jobs:".');

  const jobs = new Map();
  let currentJobName = null;
  let currentLines = [];
  let jobIndent = -1;

  for (let i = jobsHeaderIndex + 1; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      if (currentJobName) {
        currentLines.push(line);
      }
      continue;
    }

    const indent = getIndent(line);
    if (indent === 0) {
      break;
    }
    if (jobIndent === -1) {
      jobIndent = indent;
    }
    if (indent === jobIndent) {
      const keyMatch = /^([A-Za-z0-9_-]+):\s*(?:#.*)?$/.exec(trimmed);
      if (keyMatch) {
        if (currentJobName) {
          jobs.set(currentJobName, currentLines.join('\n'));
        }
        currentJobName = keyMatch[1];
        currentLines = [line];
        continue;
      }
    }
    if (currentJobName) {
      currentLines.push(line);
    }
  }

  if (currentJobName) {
    jobs.set(currentJobName, currentLines.join('\n'));
  }

  return jobs;
}

function extractJobNeeds(jobYaml) {
  const inlineArrayMatch = /^\s+needs:\s*\[([^\]]+)\]\s*$/m.exec(jobYaml);
  if (inlineArrayMatch) {
    return inlineArrayMatch[1]
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }

  const singleMatch = /^\s+needs:\s*([A-Za-z0-9_-]+)\s*$/m.exec(jobYaml);
  if (singleMatch) {
    return [singleMatch[1]];
  }

  return [];
}

function extractJobOutputs(jobYaml) {
  const lines = jobYaml.split('\n');
  const outputsIdx = lines.findIndex((line) => /^\s+outputs:\s*$/.test(line));
  if (outputsIdx === -1) {
    return [];
  }
  const outputsIndent = getIndent(lines[outputsIdx]);
  const outputs = [];
  for (let i = outputsIdx + 1; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      continue;
    }
    if (getIndent(line) <= outputsIndent) {
      break;
    }
    const match = /^([A-Za-z0-9_-]+):/.exec(trimmed);
    if (match) {
      outputs.push(match[1]);
    }
  }
  return outputs;
}

describe('CI change-detection classification', () => {
  it('enables all jobs on push to main regardless of changed files', () => {
    assert.deepEqual(
      classifyCiChanges({
        eventName: 'push',
        changedFiles: ['README.md'],
        affectedProjects: [],
      }),
      {
        run_full: true,
        run_packages: true,
        run_web: true,
        run_docs: true,
      },
    );
  });

  it('sets run_full=true and enables all jobs when shared root config files change', () => {
    const rootFiles = [
      'package.json',
      'pnpm-lock.yaml',
      'pnpm-workspace.yaml',
      'nx.json',
      'tsconfig.json',
      'tsconfig.build.json',
      'tsconfig.schematics.base.json',
      'vitest.config.ts',
      '.nvmrc',
      '.github/workflows/ci.yml',
      '.github/actions/setup/action.yml',
      'scripts/detect-ci-changes.mjs',
    ];

    for (const file of rootFiles) {
      assert.equal(
        isSharedRootConfigPath(file),
        true,
        `Expected ${file} to be classified as shared root config`,
      );
      assert.deepEqual(
        classifyCiChanges({
          eventName: 'pull_request',
          changedFiles: [file],
          affectedProjects: [],
        }),
        {
          run_full: true,
          run_packages: true,
          run_web: true,
          run_docs: true,
        },
        `Expected ${file} to trigger run_full=true`,
      );
    }
  });

  it('scopes web-only PRs to run_web=true and run_packages=false', () => {
    assert.deepEqual(
      classifyCiChanges({
        eventName: 'pull_request',
        changedFiles: ['apps/web/src/app/shared/copy.ts', 'apps/web-e2e/src/specs/smoke.spec.ts'],
        affectedProjects: ['web', 'web-e2e'],
      }),
      {
        run_full: false,
        run_packages: false,
        run_web: true,
        run_docs: false,
      },
    );

    assert.equal(isWebPath('vite.config.ts'), true);
    assert.deepEqual(
      classifyCiChanges({
        eventName: 'pull_request',
        changedFiles: ['vite.config.ts'],
        affectedProjects: [],
      }),
      {
        run_full: false,
        run_packages: false,
        run_web: true,
        run_docs: false,
      },
    );
  });

  it('scopes library-only PRs to run_packages=true and run_web=false from libs/ paths without Nx', () => {
    assert.equal(isPackagePath('libs/browser-web-apis/src/services/camera.service.ts'), true);
    assert.equal(isPackagePath('libs/schematics/src/index.ts'), true);
    assert.equal(isPackagePath('apps/web/src/app/shared/copy.ts'), false);
    assert.equal(isPackagePath('docs/pr-batching-protocol.md'), false);

    assert.deepEqual(
      classifyCiChanges({
        eventName: 'pull_request',
        changedFiles: ['libs/browser-web-apis/src/services/camera.service.ts'],
      }),
      {
        run_full: false,
        run_packages: true,
        run_web: false,
        run_docs: true,
      },
    );

    assert.deepEqual(
      classifyCiChanges({
        eventName: 'pull_request',
        changedFiles: ['libs/browser-web-apis/src/services/camera.service.spec.ts'],
        affectedProjects: ['@angular-helpers/browser-web-apis', 'web', 'web-e2e'],
      }),
      {
        run_full: false,
        run_packages: true,
        run_web: false,
        run_docs: false,
      },
    );

    assert.deepEqual(
      classifyCiChanges({
        eventName: 'pull_request',
        changedFiles: ['libs/core/README.md'],
      }),
      {
        run_full: false,
        run_packages: true,
        run_web: false,
        run_docs: true,
      },
    );
  });

  it('fetches PR changed files via GitHub API and falls back to run_full=true on error', async () => {
    const requestedUrls = [];
    const outputs = await detectCiChanges({
      eventName: 'pull_request',
      repo: 'Gaspar1992/angular-helpers',
      token: 'test-token',
      prNumber: 42,
      fetchImpl: async (url) => {
        requestedUrls.push(url);
        return {
          ok: true,
          json: async () => [
            { filename: 'libs/core/src/index.ts' },
            { filename: 'libs/core/src/tokens.ts' },
          ],
        };
      },
    });

    assert.equal(requestedUrls.length, 1);
    assert.match(requestedUrls[0], /\/repos\/Gaspar1992\/angular-helpers\/pulls\/42\/files/);
    assert.deepEqual(outputs, {
      run_full: false,
      run_packages: true,
      run_web: false,
      run_docs: true,
    });

    const fallbackOutputs = await detectCiChanges({
      eventName: 'pull_request',
      repo: 'Gaspar1992/angular-helpers',
      token: 'test-token',
      prNumber: 42,
      baseSha: '',
      headSha: '',
      fetchImpl: async () => ({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
      }),
    });

    assert.deepEqual(fallbackOutputs, {
      run_full: true,
      run_packages: true,
      run_web: true,
      run_docs: true,
    });
  });

  it('enables run_docs for docs, blog, landing configs, root READMEs, library sources/manifests, and verify scripts', () => {
    const docPaths = [
      'docs/angular-compatibility.md',
      'apps/web/src/app/docs/data/core.data.ts',
      'apps/web/src/app/demo/demo-layout/demo-layout.component.ts',
      'apps/web/src/app/blog/data/posts.data.ts',
      'apps/web/public/content/blog/en/angular-signals-web-apis.md',
      'apps/web/src/app/core/config/packages.data.ts',
      'apps/web/src/app/home/config/home.config.ts',
      'README.md',
      'README.es.md',
      'libs/core/README.md',
      'libs/ai/package.json',
      'libs/worker-http/docs-allowlist.json',
      'libs/core/ng-package.json',
      'libs/ai/adk/ng-package.json',
      'libs/browser-web-apis/src/services/camera.service.ts',
      'libs/browser-web-apis/a11y/src/index.ts',
      'scripts/verify-snippets.ts',
    ];

    for (const file of docPaths) {
      assert.equal(isDocsPath(file), true, `Expected ${file} to match run_docs`);
    }

    const excludedLibraryPaths = [
      'libs/browser-web-apis/src/services/camera.service.spec.ts',
      'libs/ai/testing/src/ai-testing.spec.ts',
      'libs/core/src/utils.test.ts',
      'libs/ai/adk/src/services/adk.service.bench.ts',
    ];

    for (const file of excludedLibraryPaths) {
      assert.equal(isDocsPath(file), false, `Expected ${file} not to match run_docs`);
    }

    assert.deepEqual(
      classifyCiChanges({
        eventName: 'pull_request',
        changedFiles: ['docs/pr-batching-protocol.md'],
        affectedProjects: [],
      }),
      {
        run_full: false,
        run_packages: false,
        run_web: false,
        run_docs: true,
      },
    );

    assert.deepEqual(
      classifyCiChanges({
        eventName: 'pull_request',
        changedFiles: ['README.md'],
        affectedProjects: [],
      }),
      {
        run_full: false,
        run_packages: false,
        run_web: false,
        run_docs: true,
      },
    );

    assert.deepEqual(
      classifyCiChanges({
        eventName: 'pull_request',
        changedFiles: ['README.es.md'],
        affectedProjects: [],
      }),
      {
        run_full: false,
        run_packages: false,
        run_web: false,
        run_docs: true,
      },
    );

    assert.deepEqual(
      classifyCiChanges({
        eventName: 'pull_request',
        changedFiles: ['apps/web/src/app/docs/data/ai.data.ts'],
        affectedProjects: ['web'],
      }),
      {
        run_full: false,
        run_packages: false,
        run_web: true,
        run_docs: true,
      },
    );

    assert.deepEqual(
      classifyCiChanges({
        eventName: 'pull_request',
        changedFiles: [
          'apps/web/public/content/blog/en/angular-signals-web-apis.md',
          'apps/web/src/app/blog/data/posts.data.ts',
        ],
        affectedProjects: ['web'],
      }),
      {
        run_full: false,
        run_packages: false,
        run_web: true,
        run_docs: true,
      },
    );

    assert.deepEqual(
      classifyCiChanges({
        eventName: 'pull_request',
        changedFiles: [
          'apps/web/src/app/core/config/packages.data.ts',
          'apps/web/src/app/home/config/home.config.ts',
        ],
        affectedProjects: ['web'],
      }),
      {
        run_full: false,
        run_packages: false,
        run_web: true,
        run_docs: true,
      },
    );

    assert.deepEqual(
      classifyCiChanges({
        eventName: 'pull_request',
        changedFiles: ['libs/ai/adk/ng-package.json'],
        affectedProjects: ['@angular-helpers/ai'],
      }),
      {
        run_full: false,
        run_packages: true,
        run_web: false,
        run_docs: true,
      },
    );
  });
});

describe('CI workflow (.github/workflows/ci.yml) change-detection gate and audit merge', () => {
  const workflowYaml = fs.readFileSync(CI_WORKFLOW_PATH, 'utf8');
  const jobs = extractJobs(workflowYaml);

  it('does not add top-level paths filters on pull_request', () => {
    const onSection = workflowYaml.split(/^jobs:/m)[0];
    assert.doesNotMatch(
      onSection,
      /^\s+paths(?:-ignore)?:/m,
      'Expected .github/workflows/ci.yml on.pull_request not to use paths filters.',
    );
  });

  it('removes standalone dependency-audit, pr-hygiene, validate-packages, and lint-and-unit jobs', () => {
    for (const removedJob of [
      'dependency-audit',
      'pr-hygiene',
      'validate-packages',
      'lint-and-unit',
    ]) {
      assert.equal(
        jobs.has(removedJob),
        false,
        `Expected standalone ${removedJob} job to be removed from ci.yml.`,
      );
    }

    const staticJob = jobs.get('static-and-packages');
    assert.ok(staticJob, 'Expected static-and-packages job to exist in ci.yml.');
    assert.match(
      staticJob,
      /run:\s*pnpm run audit:deps/,
      'Expected static-and-packages to execute pnpm run audit:deps.',
    );
  });

  it('defines changes job with shallow checkout, setup-node, read-only PR hygiene, and all four boolean outputs', () => {
    const changesJob = jobs.get('changes');
    assert.ok(changesJob, 'Expected changes job to exist in ci.yml.');
    assert.match(changesJob, /contents:\s*read/);
    assert.match(changesJob, /pull-requests:\s*read/);
    assert.doesNotMatch(changesJob, /:\s*write/);
    assert.match(
      changesJob,
      /uses:\s*actions\/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1/,
      'Expected changes job to use SHA-pinned actions/checkout.',
    );
    assert.doesNotMatch(
      changesJob,
      /fetch-depth:\s*0/,
      'Expected changes job not to use fetch-depth: 0.',
    );
    assert.doesNotMatch(
      changesJob,
      /uses:\s*\.\/\.github\/actions\/setup/,
      'Expected changes job not to use ./.github/actions/setup.',
    );
    assert.match(
      changesJob,
      /uses:\s*actions\/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce/,
      'Expected changes job to use SHA-pinned actions/setup-node.',
    );
    assert.match(changesJob, /node-version-file:\s*\.nvmrc/);
    assert.match(changesJob, /node scripts\/detect-ci-changes\.mjs/);
    assert.match(changesJob, /PR_HYGIENE_STRICT:\s*'false'/);
    assert.match(changesJob, /run:\s*node scripts\/check-pr-hygiene\.mjs/);

    const outputs = extractJobOutputs(changesJob);
    assert.deepEqual(outputs.sort(), ['run_docs', 'run_full', 'run_packages', 'run_web']);
  });

  it('gates package, web, and docs jobs on changes outputs and folds lint:packages into build-packages', () => {
    const changesOutputs = new Set(extractJobOutputs(jobs.get('changes')));

    for (const [jobName, jobYaml] of jobs.entries()) {
      for (const dep of extractJobNeeds(jobYaml)) {
        assert.ok(
          jobs.has(dep),
          `Job "${jobName}" declares dependency "${dep}" which does not exist in ci.yml.`,
        );
      }

      for (const match of jobYaml.matchAll(/needs\.changes\.outputs\.([A-Za-z0-9_-]+)/g)) {
        assert.ok(
          changesOutputs.has(match[1]),
          `Job "${jobName}" references undefined changes output "${match[1]}".`,
        );
      }
    }

    const buildPackages = jobs.get('build-packages');
    assert.ok(buildPackages, 'Expected job "build-packages" to exist.');
    assert.ok(
      extractJobNeeds(buildPackages).includes('changes'),
      'Expected "build-packages" to need changes.',
    );
    assert.match(buildPackages, /if:\s*needs\.changes\.outputs\.run_packages == 'true'/);
    const buildIdx = buildPackages.indexOf('pnpm nx run-many -t build:prod');
    const lintPkgIdx = buildPackages.indexOf('pnpm run lint:packages');
    assert.ok(buildIdx !== -1, 'Expected build-packages to run pnpm nx run-many -t build:prod.');
    assert.ok(lintPkgIdx !== -1, 'Expected build-packages to run pnpm run lint:packages.');
    assert.ok(
      lintPkgIdx > buildIdx,
      'Expected pnpm run lint:packages to run directly after pnpm nx run-many -t build:prod.',
    );

    for (const webJob of ['build-web', 'browser-tests-shard']) {
      const yaml = jobs.get(webJob);
      assert.ok(yaml, `Expected job "${webJob}" to exist.`);
      assert.ok(extractJobNeeds(yaml).includes('changes'), `Expected "${webJob}" to need changes.`);
      assert.match(yaml, /if:\s*needs\.changes\.outputs\.run_web == 'true'/);
    }

    const docsJob = jobs.get('docs-consistency');
    assert.ok(docsJob, 'Expected docs-consistency job to exist.');
    assert.ok(extractJobNeeds(docsJob).includes('changes'));
    assert.match(docsJob, /if:\s*needs\.changes\.outputs\.run_docs == 'true'/);
  });

  it('uses 2 shards on pull_request and 4 shards on push to main for unit-tests and browser-tests-shard', () => {
    const expectedShardExpr =
      /shard:\s*\$\{\{\s*fromJSON\(github\.event_name == 'pull_request' && '\[1, 2\]' \|\| '\[1, 2, 3, 4\]'\)\s*\}\}/;

    for (const shardedJob of ['unit-tests', 'browser-tests-shard']) {
      const yaml = jobs.get(shardedJob);
      assert.ok(yaml, `Expected job "${shardedJob}" to exist.`);
      assert.match(
        yaml,
        expectedShardExpr,
        `Expected "${shardedJob}" to spawn 2 shards on pull_request and 4 shards on push to main.`,
      );
      assert.match(
        yaml,
        /--shard=\$\{\{\s*matrix\.shard\s*\}\}\/\$\{\{\s*strategy\.job-total\s*\}\}/,
        `Expected "${shardedJob}" to pass dynamic strategy.job-total to --shard.`,
      );
    }
  });

  it('preserves aggregator display names and validates conditional skips strictly', () => {
    const unitTestsMerge = jobs.get('unit-tests-merge');
    assert.ok(unitTestsMerge, 'Expected unit-tests-merge job to exist.');
    assert.match(unitTestsMerge, /name:\s*Lint, format and unit tests/);
    assert.deepEqual(extractJobNeeds(unitTestsMerge), [
      'changes',
      'static-and-packages',
      'build-packages',
      'unit-tests',
    ]);
    assert.match(unitTestsMerge, /--merge-reports=\.vitest-reports[\s\S]*--coverage/);
    assert.match(
      unitTestsMerge,
      /RUN_PACKAGES:\s*\$\{\{\s*needs\.changes\.outputs\.run_packages\s*\}\}/,
    );
    assert.match(
      unitTestsMerge,
      /PACKAGES_RESULT:\s*\$\{\{\s*needs\.build-packages\.result\s*\}\}/,
    );

    const browserTests = jobs.get('browser-tests');
    assert.ok(browserTests, 'Expected browser-tests job to exist.');
    assert.match(browserTests, /name:\s*Browser tests \(chromium\)/);
    assert.deepEqual(extractJobNeeds(browserTests), [
      'changes',
      'build-web',
      'browser-tests-shard',
    ]);
    assert.match(browserTests, /RUN_WEB:\s*\$\{\{\s*needs\.changes\.outputs\.run_web\s*\}\}/);

    const crossBrowser = jobs.get('cross-browser-smoke');
    assert.ok(crossBrowser, 'Expected cross-browser-smoke job to exist.');
    assert.match(
      crossBrowser,
      /if:\s*github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'/,
    );
  });

  it('gates stitch/* pull requests behind the ci:run label to prevent runner saturation', () => {
    assert.match(workflowYaml, /types:\s*[\s\S]*-\s*labeled/);

    for (const gatedJob of [
      'changes',
      'static-and-packages',
      'unit-tests',
      'unit-tests-merge',
      'browser-tests',
    ]) {
      const yaml = jobs.get(gatedJob);
      assert.ok(yaml, `Expected job "${gatedJob}" to exist.`);
      assert.match(
        yaml,
        /!startsWith\(github\.head_ref,\s*'stitch\/'\)/,
        `Expected "${gatedJob}" to skip stitch/* branches unless labeled.`,
      );
      assert.match(
        yaml,
        /contains\(github\.event\.pull_request\.labels\.\*\.name,\s*'ci:run'\)/,
        `Expected "${gatedJob}" to allow stitch/* branches when labeled ci:run.`,
      );
    }
  });
});
