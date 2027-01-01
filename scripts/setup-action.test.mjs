import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SETUP_ACTION_PATH = path.join(REPO_ROOT, '.github', 'actions', 'setup', 'action.yml');
const CI_WORKFLOW_PATH = path.join(REPO_ROOT, '.github', 'workflows', 'ci.yml');
const EXHAUSTIVE_CHECKS_WORKFLOW_PATH = path.join(
  REPO_ROOT,
  '.github',
  'workflows',
  'exhaustive-checks.yml',
);
const CACHE_PRUNE_WORKFLOW_PATH = path.join(REPO_ROOT, '.github', 'workflows', 'cache-prune.yml');
const PACKAGE_JSON_PATH = path.join(REPO_ROOT, 'package.json');
const WORKSPACE_YAML_PATH = path.join(REPO_ROOT, 'pnpm-workspace.yaml');

const MAIN_PUSH_CONDITION = "github.event_name == 'push' && github.ref == 'refs/heads/main'";
const READONLY_PR_CONDITION = "github.event_name != 'push' || github.ref != 'refs/heads/main'";

describe('shared setup composite action', () => {
  const actionYaml = fs.readFileSync(SETUP_ACTION_PATH, 'utf8');
  const ciYaml = fs.readFileSync(CI_WORKFLOW_PATH, 'utf8');
  const exhaustiveChecksYaml = fs.readFileSync(EXHAUSTIVE_CHECKS_WORKFLOW_PATH, 'utf8');
  const cachePruneYaml = fs.readFileSync(CACHE_PRUNE_WORKFLOW_PATH, 'utf8');
  const packageJson = JSON.parse(fs.readFileSync(PACKAGE_JSON_PATH, 'utf8'));
  const workspaceYaml = fs.readFileSync(WORKSPACE_YAML_PATH, 'utf8');

  it('enables node-modules-cache by default', () => {
    assert.match(
      actionYaml,
      /node-modules-cache:\n(?:\s+(?:description|required):.*\n)*\s+default:\s*'true'/,
      'Expected node-modules-cache input in .github/actions/setup/action.yml to default to true.',
    );
  });

  it('installs the pinned packageManager pnpm version directly without pnpm/action-setup bootstrap switching', () => {
    assert.match(
      packageJson.packageManager ?? '',
      /^pnpm@\d+\.\d+\.\d+/,
      'Expected package.json packageManager to pin an exact pnpm version.',
    );
    assert.doesNotMatch(
      actionYaml,
      /uses:\s*pnpm\/action-setup/,
      'Expected .github/actions/setup/action.yml to install the pinned pnpm version directly instead of bootstrapping via pnpm/action-setup.',
    );
    assert.match(actionYaml, /packageManager/);
    assert.match(actionYaml, /npm install --prefix/);
  });

  it('suppresses husky in CI while keeping local prepare script intact', () => {
    assert.match(
      actionYaml,
      /HUSKY=0/,
      'Expected .github/actions/setup/action.yml to export HUSKY=0 to GITHUB_ENV.',
    );
    assert.equal(
      packageJson.scripts?.prepare,
      'husky',
      'Expected package.json prepare script to remain "husky" for local developers.',
    );
  });

  it('gates actions/setup-node pnpm store cache on install-deps == true', () => {
    assert.match(
      actionYaml,
      /if:\s*inputs\.install-deps == 'true' && inputs\.node-modules-cache != 'true'[\s\S]*?cache:\s*pnpm/,
      'Expected actions/setup-node cache: pnpm to run only when install-deps is true and node-modules-cache is not true.',
    );
    assert.match(
      actionYaml,
      /if:\s*inputs\.install-deps != 'true' \|\| inputs\.node-modules-cache == 'true'/,
      'Expected actions/setup-node without cache: pnpm to run when install-deps is false or node-modules-cache is true.',
    );
  });

  it('skips verifyDepsBeforeRun only on exact node_modules cache hits while keeping minimumReleaseAge enforced on installs', () => {
    assert.match(
      actionYaml,
      /if:\s*inputs\.install-deps == 'true' && inputs\.node-modules-cache == 'true' && steps\.node-modules-cache\.outputs\.cache-hit == 'true'[\s\S]*?pnpm_config_verify_deps_before_run=false/,
      'Expected pnpm_config_verify_deps_before_run=false to be exported only on node_modules cache hits.',
    );
    assert.match(
      actionYaml,
      /run:\s*pnpm install --frozen-lockfile/,
      'Expected cache misses to still run pnpm install --frozen-lockfile.',
    );
    assert.match(
      workspaceYaml,
      /^minimumReleaseAge:\s*1440\s*$/m,
      'Expected pnpm-workspace.yaml to keep minimumReleaseAge: 1440.',
    );
  });

  it('restores node_modules and Playwright caches read-only and saves node_modules only on pushes to main', () => {
    assert.doesNotMatch(
      actionYaml,
      /uses:\s*actions\/cache@/,
      'Expected .github/actions/setup/action.yml to use actions/cache/restore and actions/cache/save instead of bare actions/cache.',
    );
    assert.match(
      actionYaml,
      /id:\s*node-modules-cache\n\s+if:\s*inputs\.install-deps == 'true' && inputs\.node-modules-cache == 'true'\n\s+uses:\s*actions\/cache\/restore@[0-9a-f]{40}/,
      'Expected node-modules-cache step to use SHA-pinned actions/cache/restore.',
    );
    assert.match(
      actionYaml,
      /if:\s*inputs\.install-deps == 'true' && inputs\.node-modules-cache == 'true' && steps\.node-modules-cache\.outputs\.cache-hit != 'true' && github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'\n\s+uses:\s*actions\/cache\/save@[0-9a-f]{40}/,
      'Expected node_modules cache save step to run only on cache misses during pushes to refs/heads/main.',
    );
    assert.match(
      actionYaml,
      /id:\s*playwright-cache\n\s+if:\s*inputs\.playwright-cache == 'true'\n\s+uses:\s*actions\/cache\/restore@[0-9a-f]{40}/,
      'Expected playwright-cache step to use SHA-pinned actions/cache/restore.',
    );
    assert.match(
      actionYaml,
      /value:\s*\$\{\{\s*steps\.node-modules-cache\.outputs\.cache-hit\s*\}\}/,
      'Expected node-modules-cache-hit output to remain wired to steps.node-modules-cache.outputs.cache-hit.',
    );
    assert.match(
      actionYaml,
      /value:\s*\$\{\{\s*steps\.playwright-cache\.outputs\.cache-hit\s*\}\}/,
      'Expected playwright-cache-hit output to remain wired to steps.playwright-cache.outputs.cache-hit.',
    );
  });

  it('keeps CI workflow cache writes restricted to pushes to main and restores read-only on pull requests', () => {
    const assertWorkflowCacheGuards = (workflowYaml, workflowLabel, minCacheSteps) => {
      // Every actions/cache@ or actions/cache/save@ must be gated on push to refs/heads/main.
      const cacheSteps = workflowYaml.matchAll(
        /-\s+name:[^\n]+\n\s+if:\s*([^\n]+)\n\s+uses:\s*(actions\/cache(?:\/(?:restore|save))?@[0-9a-f]{40})/g,
      );
      const matched = [...cacheSteps];
      assert.ok(
        matched.length >= minCacheSteps,
        `Expected at least ${minCacheSteps} gated cache steps in ${workflowLabel}, found ${matched.length}.`,
      );

      const allCacheUses = [
        ...workflowYaml.matchAll(/uses:\s*actions\/cache(?:\/(?:restore|save))?@[^\s#]+/g),
      ];
      assert.equal(
        matched.length,
        allCacheUses.length,
        `Expected every actions/cache* step in .github/workflows/${workflowLabel} to have an explicit if condition and 40-char SHA pin.`,
      );

      for (const [, condition, uses] of matched) {
        if (uses.startsWith('actions/cache/restore@')) {
          assert.ok(
            condition.includes(READONLY_PR_CONDITION),
            `Expected ${uses} step in ${workflowLabel} to run on non-main-push events (got if: ${condition}).`,
          );
        } else {
          assert.ok(
            condition.includes(MAIN_PUSH_CONDITION),
            `Expected cache-writing step ${uses} in ${workflowLabel} to be gated on ${MAIN_PUSH_CONDITION} (got if: ${condition}).`,
          );
        }
      }
    };

    assertWorkflowCacheGuards(ciYaml, 'ci.yml', 8);
    assertWorkflowCacheGuards(exhaustiveChecksYaml, 'exhaustive-checks.yml', 4);

    // npm-parity cache lives in exhaustive-checks.yml and must be content-hashed without github.sha.
    assert.doesNotMatch(
      exhaustiveChecksYaml,
      /npm-parity-[^\n]*github\.sha/,
      'Expected npm-parity cache key not to embed github.sha.',
    );
    assert.match(
      exhaustiveChecksYaml,
      /key:\s*\$\{\{\s*runner\.os\s*\}\}-npm-parity-\$\{\{\s*hashFiles\('libs\/\*\/package\.json',\s*'scripts\/verify-npm-parity\.mjs'\)\s*\}\}/,
      'Expected npm-parity cache key to hash libs/*/package.json and scripts/verify-npm-parity.mjs.',
    );

    // Playwright cache saves on main after Chromium and Firefox installs.
    assert.match(
      ciYaml,
      /Save Playwright Chromium cache\n\s+if:\s*steps\.setup\.outputs\.playwright-cache-hit != 'true' && github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'[\s\S]*?uses:\s*actions\/cache\/save@[0-9a-f]{40}[\s\S]*?key:\s*playwright-\$\{\{\s*runner\.os\s*\}\}-chromium-\$\{\{\s*hashFiles\('pnpm-lock\.yaml'\)\s*\}\}/,
      'Expected browser-tests-shard to save Chromium Playwright cache on main pushes after install.',
    );
    assert.match(
      ciYaml,
      /Save Playwright Firefox cache\n\s+if:\s*steps\.setup\.outputs\.playwright-cache-hit != 'true' && github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'\n\s+uses:\s*actions\/cache\/save@[0-9a-f]{40}[\s\S]*?key:\s*playwright-\$\{\{\s*runner\.os\s*\}\}-firefox-\$\{\{\s*hashFiles\('pnpm-lock\.yaml'\)\s*\}\}/,
      'Expected cross-browser-smoke to save Firefox Playwright cache on main pushes after install.',
    );
  });

  it('prunes old CodeQL overlay caches on main with least-privilege permissions', () => {
    assert.match(
      cachePruneYaml,
      /^permissions:\s*\{\}\s*$/m,
      'Expected .github/workflows/cache-prune.yml to declare top-level permissions: {}.',
    );
    assert.match(
      cachePruneYaml,
      /schedule:\n\s+-\s+cron:\s*'0 \*\/6 \* \* \*'/,
      'Expected .github/workflows/cache-prune.yml to run every 6 hours via schedule.',
    );
    assert.match(
      cachePruneYaml,
      /workflow_dispatch:/,
      'Expected .github/workflows/cache-prune.yml to support manual workflow_dispatch.',
    );
    assert.match(
      cachePruneYaml,
      /permissions:\n\s+actions:\s*write\n\s+steps:/,
      'Expected pruning job in .github/workflows/cache-prune.yml to grant only actions: write.',
    );
    assert.match(
      cachePruneYaml,
      /CACHE_REF:\s*refs\/heads\/main/,
      'Expected cache-prune workflow to target refs/heads/main.',
    );
    assert.match(
      cachePruneYaml,
      /CACHE_KEY_PREFIX:\s*codeql-overlay-base-database-2-/,
      'Expected cache-prune workflow to target codeql-overlay-base-database-2-* entries.',
    );
    assert.match(
      cachePruneYaml,
      /KEEP_COUNT:\s*'2'/,
      'Expected cache-prune workflow to retain the 2 newest CodeQL cache entries.',
    );
  });
});
