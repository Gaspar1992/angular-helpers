import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SETUP_ACTION_PATH = path.join(REPO_ROOT, '.github', 'actions', 'setup', 'action.yml');
const PACKAGE_JSON_PATH = path.join(REPO_ROOT, 'package.json');
const WORKSPACE_YAML_PATH = path.join(REPO_ROOT, 'pnpm-workspace.yaml');

describe('shared setup composite action', () => {
  const actionYaml = fs.readFileSync(SETUP_ACTION_PATH, 'utf8');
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
});
