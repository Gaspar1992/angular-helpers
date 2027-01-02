#!/usr/bin/env node
/* oxlint-disable no-console */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverWorkspacePackages } from './lib/workspace-packages.mjs';

const VALID_CHANNELS = new Set(['next', 'minor', 'major']);
const SEMVER_PATTERN = /^(\d+)\.(\d+)\.(\d+)(?:-([a-zA-Z0-9-]+)\.(\d+))?$/;

/**
 * Parses a semver string (stable `X.Y.Z` or prerelease `X.Y.Z-<tag>.<num>`).
 * @param {string} version
 */
export function parseSemver(version) {
  const match = SEMVER_PATTERN.exec(version);
  if (!match) {
    throw new Error(`Unsupported semver version format: "${version}".`);
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    preTag: match[4] ?? null,
    preNum: match[5] !== undefined ? Number(match[5]) : null,
  };
}

/**
 * Computes the next package version for the requested release train channel.
 * Returns `null` when no version bump is needed.
 *
 * @param {string} currentVersion
 * @param {{
 *   channel: 'next' | 'minor' | 'major';
 *   hasChanges: boolean;
 *   targetMajor?: number | null;
 *   prerelease?: boolean;
 * }} options
 * @returns {string | null}
 */
export function computeNextVersion(currentVersion, options) {
  const { channel, hasChanges, targetMajor = null, prerelease = false } = options;
  if (!VALID_CHANNELS.has(channel)) {
    throw new Error(`Invalid release channel "${channel}". Expected next, minor, or major.`);
  }

  const parsed = parseSemver(currentVersion);
  const isPrerelease = parsed.preTag !== null;

  if (channel === 'next') {
    if (!hasChanges) {
      return null;
    }
    if (isPrerelease) {
      const nextPre = parsed.preNum !== null ? parsed.preNum + 1 : 0;
      return `${parsed.major}.${parsed.minor}.${parsed.patch}-${parsed.preTag}.${nextPre}`;
    }
    return `${parsed.major}.${parsed.minor + 1}.0-next.0`;
  }

  if (channel === 'minor') {
    if (isPrerelease) {
      return `${parsed.major}.${parsed.minor}.${parsed.patch}`;
    }
    if (!hasChanges) {
      return null;
    }
    return `${parsed.major}.${parsed.minor + 1}.0`;
  }

  // channel === 'major'
  const nextMajor = targetMajor ?? parsed.major + 1;
  if (!Number.isInteger(nextMajor) || nextMajor <= parsed.major) {
    throw new Error(
      `Target major (${nextMajor}) must be an integer greater than current major (${parsed.major}).`,
    );
  }
  return prerelease ? `${nextMajor}.0.0-next.0` : `${nextMajor}.0.0`;
}

function defaultExecGit(args, cwd) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

/**
 * Finds the most recent git tag matching `<pkgName>@*`.
 * @param {string} pkgName
 * @param {string} rootDir
 * @param {(args: string[], cwd: string) => string} [execFn]
 * @returns {string | null}
 */
export function findLatestPackageTag(pkgName, rootDir, execFn = defaultExecGit) {
  try {
    const out = execFn(['tag', '--list', `${pkgName}@*`, '--sort=-creatordate'], rootDir);
    const first = out
      .split('\n')
      .map((line) => line.trim())
      .find(Boolean);
    return first ?? null;
  } catch {
    return null;
  }
}

/**
 * Lists commit summary lines touching `libRelPath` since `lastTag` (or recent history if untagged).
 * @param {string | null} lastTag
 * @param {string} libRelPath
 * @param {string} rootDir
 * @param {(args: string[], cwd: string) => string} [execFn]
 * @returns {string[]}
 */
export function getPackageCommitsSince(lastTag, libRelPath, rootDir, execFn = defaultExecGit) {
  try {
    const args = lastTag
      ? ['log', `${lastTag}..HEAD`, '--oneline', '--no-merges', '--', libRelPath]
      : ['log', '--oneline', '--no-merges', '--max-count=50', '--', libRelPath];
    const out = execFn(args, rootDir);
    if (!out) {
      return [];
    }
    return out
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * Computes the release plan across workspace packages.
 * @param {{
 *   rootDir?: string;
 *   channel: 'next' | 'minor' | 'major';
 *   targetMajor?: number | null;
 *   prerelease?: boolean;
 *   includeSchematics?: boolean;
 *   packageFilter?: Set<string> | null;
 *   execFn?: (args: string[], cwd: string) => string;
 * }} options
 */
export function planRelease(options) {
  const {
    rootDir = process.cwd(),
    channel,
    targetMajor = null,
    prerelease = false,
    includeSchematics = false,
    packageFilter = null,
    execFn = defaultExecGit,
  } = options;

  if (!VALID_CHANNELS.has(channel)) {
    throw new Error(`Invalid release channel "${channel}". Expected next, minor, or major.`);
  }

  const discovered = discoverWorkspacePackages(rootDir, { sortByCanonicalOrder: true });
  const changes = [];
  const skipped = [];

  for (const pkg of discovered.all) {
    if (packageFilter && !packageFilter.has(pkg.slug) && !packageFilter.has(pkg.name)) {
      skipped.push({ slug: pkg.slug, name: pkg.name, reason: 'filtered-out' });
      continue;
    }

    if (channel === 'major' && pkg.isSchematics && !includeSchematics) {
      skipped.push({
        slug: pkg.slug,
        name: pkg.name,
        reason: 'schematics-excluded-from-angular-major',
      });
      continue;
    }

    const libRelPath = path.relative(rootDir, pkg.libDir).replaceAll('\\', '/');
    const lastTag = findLatestPackageTag(pkg.name, rootDir, execFn);
    const commits = getPackageCommitsSince(lastTag, libRelPath, rootDir, execFn);
    const hasChanges = commits.length > 0;

    const toVersion = computeNextVersion(pkg.version, {
      channel,
      hasChanges,
      targetMajor,
      prerelease,
    });

    if (!toVersion || toVersion === pkg.version) {
      skipped.push({ slug: pkg.slug, name: pkg.name, reason: 'no-changes' });
      continue;
    }

    changes.push({
      slug: pkg.slug,
      name: pkg.name,
      manifestPath: pkg.manifestPath,
      fromVersion: pkg.version,
      toVersion,
      lastTag,
      commits,
    });
  }

  return {
    channel,
    targetMajor,
    prerelease,
    changes,
    skipped,
  };
}

/**
 * Applies version bumps from a release plan to `libs/<slug>/package.json`.
 * @param {ReturnType<typeof planRelease>} plan
 * @param {{ dryRun?: boolean }} [options]
 */
export function applyReleasePlan(plan, options = {}) {
  const { dryRun = false } = options;
  if (dryRun) {
    return;
  }

  for (const entry of plan.changes) {
    const raw = fs.readFileSync(entry.manifestPath, 'utf8');
    const pkgJson = JSON.parse(raw);
    pkgJson.version = entry.toVersion;
    fs.writeFileSync(entry.manifestPath, `${JSON.stringify(pkgJson, null, 2)}\n`, 'utf8');
  }
}

/**
 * Formats a Markdown summary for GitHub Step Summary and Release PR descriptions.
 * @param {ReturnType<typeof planRelease>} plan
 * @returns {string}
 */
export function formatReleaseSummary(plan) {
  const lines = [`## Release Train Summary (\`${plan.channel}\`)`, ''];

  if (plan.changes.length === 0) {
    lines.push('No packages require a version bump for this run.');
    return `${lines.join('\n')}\n`;
  }

  lines.push('| Package | From | To | Commits |');
  lines.push('| :--- | :--- | :--- | :--- |');
  for (const entry of plan.changes) {
    lines.push(
      `| \`${entry.name}\` | \`${entry.fromVersion}\` | \`${entry.toVersion}\` | ${entry.commits.length} |`,
    );
  }
  lines.push('');

  for (const entry of plan.changes) {
    if (entry.commits.length === 0) {
      continue;
    }
    lines.push(`### \`${entry.name}\` (\`${entry.fromVersion}\` → \`${entry.toVersion}\`)`);
    if (entry.lastTag) {
      lines.push(`Changes since \`${entry.lastTag}\`:`);
    }
    for (const commit of entry.commits.slice(0, 20)) {
      lines.push(`- ${commit}`);
    }
    if (entry.commits.length > 20) {
      lines.push(`- ...and ${entry.commits.length - 20} more commit(s)`);
    }
    lines.push('');
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Parses CLI flags for `scripts/prepare-release.mjs`.
 * @param {string[]} argv
 */
export function parseArgs(argv) {
  const result = {
    channel: 'next',
    targetMajor: null,
    prerelease: false,
    includeSchematics: false,
    packageFilter: null,
    dryRun: false,
    summaryFile: null,
    json: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--channel') {
      result.channel = argv[i + 1] ?? '';
      i += 1;
    } else if (arg === '--target-major') {
      const raw = argv[i + 1] ?? '';
      if (raw !== '') {
        const parsed = Number(raw);
        if (!Number.isInteger(parsed) || parsed <= 0) {
          throw new Error(`Invalid --target-major value: "${raw}".`);
        }
        result.targetMajor = parsed;
      }
      i += 1;
    } else if (arg === '--prerelease') {
      result.prerelease = true;
    } else if (arg === '--include-schematics') {
      result.includeSchematics = true;
    } else if (arg === '--packages') {
      const raw = argv[i + 1] ?? '';
      i += 1;
      const items = raw
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
      result.packageFilter = items.length > 0 ? new Set(items) : null;
    } else if (arg === '--dry-run') {
      result.dryRun = true;
    } else if (arg === '--summary-file') {
      result.summaryFile = argv[i + 1] ?? null;
      i += 1;
    } else if (arg === '--json') {
      result.json = true;
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage: node scripts/prepare-release.mjs --channel <next|minor|major> [--target-major <N>] [--prerelease] [--include-schematics] [--packages <csv>] [--dry-run] [--summary-file <path>] [--json]',
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: "${arg}".`);
    }
  }

  if (!VALID_CHANNELS.has(result.channel)) {
    throw new Error(
      `Invalid --channel value "${result.channel}". Expected "next", "minor", or "major".`,
    );
  }

  return result;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const plan = planRelease({
    rootDir: process.cwd(),
    channel: args.channel,
    targetMajor: args.targetMajor,
    prerelease: args.prerelease,
    includeSchematics: args.includeSchematics,
    packageFilter: args.packageFilter,
  });

  applyReleasePlan(plan, { dryRun: args.dryRun });
  const summary = formatReleaseSummary(plan);

  if (args.summaryFile) {
    fs.writeFileSync(args.summaryFile, summary, 'utf8');
  }

  if (args.json) {
    console.log(JSON.stringify(plan, null, 2));
  } else {
    console.log(summary);
    if (args.dryRun) {
      console.log('Dry run enabled: no package.json files were modified.');
    }
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main();
}
