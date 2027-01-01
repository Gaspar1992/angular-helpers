import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEPENDABOT_CONFIG_PATH = path.join(REPO_ROOT, '.github', 'dependabot.yml');
const PNPM_WORKSPACE_PATH = path.join(REPO_ROOT, 'pnpm-workspace.yaml');

function getIndent(line) {
  let indent = 0;
  while (indent < line.length && line[indent] === ' ') {
    indent += 1;
  }
  return indent;
}

function stripInlineComment(value) {
  let quote = null;
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (ch === '#' && (i === 0 || /\s/.test(value[i - 1]))) {
      return value.slice(0, i).trim();
    }
  }
  return value.trim();
}

function unquoteScalar(value) {
  const cleaned = stripInlineComment(value);
  if (
    cleaned.length >= 2 &&
    ((cleaned.startsWith("'") && cleaned.endsWith("'")) ||
      (cleaned.startsWith('"') && cleaned.endsWith('"')))
  ) {
    return cleaned.slice(1, -1);
  }
  return cleaned;
}

/**
 * Extract the YAML lines belonging to a specific `package-ecosystem` entry under `updates:`.
 * @param {string} rawYaml
 * @param {string} ecosystem
 * @returns {string[]}
 */
function extractEcosystemBlock(rawYaml, ecosystem) {
  const lines = rawYaml.replaceAll('\r\n', '\n').split('\n');
  const updatesIndex = lines.findIndex((line) => /^updates:\s*(?:#.*)?$/.test(line));
  assert.notEqual(
    updatesIndex,
    -1,
    'Expected .github/dependabot.yml to define top-level updates:.',
  );

  let itemStart = -1;
  let itemIndent = -1;

  for (let i = updatesIndex + 1; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      continue;
    }
    const indent = getIndent(line);
    if (indent === 0) {
      break;
    }
    const match = /^-\s+package-ecosystem:\s*(.+)$/.exec(trimmed);
    if (match && unquoteScalar(match[1]) === ecosystem) {
      itemStart = i;
      itemIndent = indent;
      break;
    }
  }

  assert.notEqual(
    itemStart,
    -1,
    `Expected .github/dependabot.yml to include a "${ecosystem}" package-ecosystem entry.`,
  );

  const blockLines = [lines[itemStart]];
  for (let i = itemStart + 1; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed !== '' && !trimmed.startsWith('#') && getIndent(line) <= itemIndent) {
      break;
    }
    blockLines.push(line);
  }

  return blockLines;
}

/**
 * Extract a named group block under `groups:` inside an ecosystem entry.
 * @param {string[]} ecosystemLines
 * @param {string} groupName
 * @returns {string[]}
 */
function extractGroupBlock(ecosystemLines, groupName) {
  const groupsIndex = ecosystemLines.findIndex((line) => /^\s+groups:\s*(?:#.*)?$/.test(line));
  assert.notEqual(groupsIndex, -1, 'Expected npm ecosystem entry to define a "groups:" section.');

  const groupsIndent = getIndent(ecosystemLines[groupsIndex]);
  let groupStart = -1;
  let groupIndent = -1;

  for (let i = groupsIndex + 1; i < ecosystemLines.length; i += 1) {
    const line = ecosystemLines[i];
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      continue;
    }
    const indent = getIndent(line);
    if (indent <= groupsIndent) {
      break;
    }
    const keyMatch = /^([A-Za-z0-9_-]+):\s*(?:#.*)?$/.exec(trimmed);
    if (keyMatch && keyMatch[1] === groupName) {
      groupStart = i;
      groupIndent = indent;
      break;
    }
  }

  assert.notEqual(groupStart, -1, `Expected npm groups to define "${groupName}".`);

  const groupLines = [ecosystemLines[groupStart]];
  for (let i = groupStart + 1; i < ecosystemLines.length; i += 1) {
    const line = ecosystemLines[i];
    const trimmed = line.trim();
    if (trimmed !== '' && !trimmed.startsWith('#') && getIndent(line) <= groupIndent) {
      break;
    }
    groupLines.push(line);
  }

  return groupLines;
}

/**
 * Extract key/value entries under `peerDependencyRules.allowedVersions` from `pnpm-workspace.yaml`.
 * @param {string} rawYaml
 * @returns {Map<string, string>}
 */
function extractAllowedPeerVersions(rawYaml) {
  const lines = rawYaml.replaceAll('\r\n', '\n').split('\n');
  const rulesIndex = lines.findIndex((line) => /^peerDependencyRules:\s*(?:#.*)?$/.test(line));
  assert.notEqual(
    rulesIndex,
    -1,
    'Expected pnpm-workspace.yaml to define top-level peerDependencyRules:.',
  );

  let allowedIndex = -1;
  let allowedIndent = -1;

  for (let i = rulesIndex + 1; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      continue;
    }
    const indent = getIndent(line);
    if (indent === 0) {
      break;
    }
    if (/^allowedVersions:\s*(?:#.*)?$/.test(trimmed)) {
      allowedIndex = i;
      allowedIndent = indent;
      break;
    }
  }

  assert.notEqual(
    allowedIndex,
    -1,
    'Expected peerDependencyRules in pnpm-workspace.yaml to define allowedVersions:.',
  );

  const allowedVersions = new Map();
  for (let i = allowedIndex + 1; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      continue;
    }
    if (getIndent(line) <= allowedIndent) {
      break;
    }
    const colonIndex = trimmed.indexOf(':');
    assert.notEqual(
      colonIndex,
      -1,
      `Expected key: value entry under peerDependencyRules.allowedVersions, got: ${trimmed}`,
    );
    const key = unquoteScalar(trimmed.slice(0, colonIndex));
    const value = unquoteScalar(trimmed.slice(colonIndex + 1));
    allowedVersions.set(key, value);
  }

  return allowedVersions;
}

describe('.github/dependabot.yml configuration', () => {
  const dependabotYaml = fs.readFileSync(DEPENDABOT_CONFIG_PATH, 'utf8');

  it('uses Dependabot schema version 2 with weekly github-actions and npm updates', () => {
    assert.match(dependabotYaml, /^version:\s*2\s*$/m, 'Expected version: 2 in dependabot.yml.');

    const actionsBlock = extractEcosystemBlock(dependabotYaml, 'github-actions').join('\n');
    assert.match(actionsBlock, /directory:\s*['"]?\/['"]?/);
    assert.match(actionsBlock, /interval:\s*weekly/);

    const npmBlock = extractEcosystemBlock(dependabotYaml, 'npm').join('\n');
    assert.match(npmBlock, /directory:\s*['"]?\/['"]?/);
    assert.match(npmBlock, /interval:\s*weekly/);
    assert.match(npmBlock, /open-pull-requests-limit:\s*10/);
  });

  it('groups npm security updates with applies-to: security-updates and wildcard pattern', () => {
    const npmLines = extractEcosystemBlock(dependabotYaml, 'npm');
    const securityGroup = extractGroupBlock(npmLines, 'security-updates').join('\n');

    assert.match(
      securityGroup,
      /^\s+applies-to:\s*security-updates\s*$/m,
      'Expected security-updates group to specify applies-to: security-updates.',
    );
    assert.match(
      securityGroup,
      /^\s+patterns:\s*\n\s+-\s+['"]?\*['"]?\s*$/m,
      'Expected security-updates group to match all packages via patterns: ["*"].',
    );
    assert.doesNotMatch(
      securityGroup,
      /^\s+update-types:/m,
      'Dependabot security-updates groups must not specify update-types.',
    );
    assert.doesNotMatch(
      securityGroup,
      /^\s+dependency-type:/m,
      'Dependabot security-updates groups must not specify dependency-type.',
    );
  });

  it('preserves weekly minor-and-patch version-update grouping for npm', () => {
    const npmLines = extractEcosystemBlock(dependabotYaml, 'npm');
    const minorAndPatchGroup = extractGroupBlock(npmLines, 'minor-and-patch').join('\n');

    assert.match(minorAndPatchGroup, /^\s+patterns:\s*\n\s+-\s+['"]?\*['"]?\s*$/m);
    assert.match(minorAndPatchGroup, /^\s+-\s+minor\s*$/m);
    assert.match(minorAndPatchGroup, /^\s+-\s+patch\s*$/m);
  });
});

describe('pnpm-workspace.yaml peerDependencyRules', () => {
  const workspaceYaml = fs.readFileSync(PNPM_WORKSPACE_PATH, 'utf8');

  it('keeps strictPeerDependencies enabled', () => {
    assert.match(
      workspaceYaml,
      /^strictPeerDependencies:\s*true\s*(?:#.*)?$/m,
      'Expected pnpm-workspace.yaml to keep strictPeerDependencies: true.',
    );
  });

  it('allows 2.x prereleases for @emnapi/core and @emnapi/runtime rather than bare wildcard', () => {
    const allowedVersions = extractAllowedPeerVersions(workspaceYaml);

    for (const pkg of ['@emnapi/core', '@emnapi/runtime']) {
      const range = allowedVersions.get(pkg);
      assert.equal(
        typeof range,
        'string',
        `Expected peerDependencyRules.allowedVersions to include "${pkg}".`,
      );
      assert.notEqual(
        range,
        '*',
        `Expected "${pkg}" in peerDependencyRules.allowedVersions not to use bare "*" because semver "*" excludes 2.x prereleases under strictPeerDependencies: true.`,
      );
      assert.match(
        range,
        /(?:^|\|\|\s*)>=2\.0\.0-alpha\.0\s+<3\.0\.0(?:\s*\|\||$)/,
        `Expected "${pkg}" in peerDependencyRules.allowedVersions to allow 2.x prereleases (e.g. "^1.7.1 || >=2.0.0-alpha.0 <3.0.0"), got "${range}".`,
      );
    }
  });
});
