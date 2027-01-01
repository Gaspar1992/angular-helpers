/* oxlint-disable no-console */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { getPublishPackages } from './publish-packages.mjs';

const ZERO_SHA_RE = /^0+$/;
const PACKAGE_MANIFEST_PATH_RE = /^libs\/([^/]+)\/package\.json$/;

/**
 * Returns true when a git SHA is absent, empty, or all-zeros (e.g. initial push / branch creation).
 *
 * @param {string | null | undefined} sha
 * @returns {boolean}
 */
export function isZeroSha(sha) {
  if (typeof sha !== 'string') {
    return true;
  }
  const trimmed = sha.trim();
  return trimmed.length === 0 || ZERO_SHA_RE.test(trimmed);
}

/**
 * Safely parses a package.json string and extracts a trimmed non-empty `version` string, or `null`.
 *
 * @param {string | null | undefined} rawJson
 * @returns {string | null}
 */
export function parsePackageVersion(rawJson) {
  if (typeof rawJson !== 'string' || rawJson.trim().length === 0) {
    return null;
  }
  const parsed = JSON.parse(rawJson);
  if (typeof parsed?.version !== 'string') {
    return null;
  }
  const version = parsed.version.trim();
  return version.length > 0 ? version : null;
}

/**
 * Runs a git command synchronously and returns `{ ok, stdout, stderr }`.
 *
 * @param {string[]} args
 * @param {string} cwd
 * @returns {{ ok: boolean; stdout: string; stderr: string }}
 */
function defaultRunGit(args, cwd) {
  try {
    const stdout = execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true, stdout: stdout.trim(), stderr: '' };
  } catch (error) {
    return {
      ok: false,
      stdout: typeof error?.stdout === 'string' ? error.stdout.trim() : '',
      stderr: typeof error?.stderr === 'string' ? error.stderr.trim() : String(error),
    };
  }
}

function commitExists(ref, cwd, runGit) {
  return runGit(['cat-file', '-e', `${ref}^{commit}`], cwd).ok;
}

function readGitFile(ref, relativePath, cwd, runGit) {
  const res = runGit(['show', `${ref}:${relativePath}`], cwd);
  return res.ok ? res.stdout : null;
}

function ensureCommitAvailable(ref, cwd, runGit, allowFetch, logger) {
  if (commitExists(ref, cwd, runGit)) {
    return true;
  }

  if (!allowFetch) {
    return false;
  }

  logger.log(`⏳ Commit ${ref} not found locally (shallow clone). Attempting to fetch...`);
  const directFetch = runGit(['fetch', '--no-tags', '--depth=1', 'origin', ref], cwd);
  if (directFetch.ok && commitExists(ref, cwd, runGit)) {
    return true;
  }

  const shallowCheck = runGit(['rev-parse', '--is-shallow-repository'], cwd);
  if (shallowCheck.ok && shallowCheck.stdout === 'true') {
    const unshallow = runGit(['fetch', '--no-tags', '--unshallow', 'origin'], cwd);
    if (unshallow.ok && commitExists(ref, cwd, runGit)) {
      return true;
    }
  }

  return false;
}

/**
 * Detects which publishable workspace packages under `libs/<slug>/package.json` actually changed
 * their `version` field between `beforeSha` and `afterSha`.
 *
 * Results are returned in topological publish order (matching `getPublishPackages`).
 *
 * @param {{
 *   beforeSha?: string;
 *   afterSha?: string;
 *   rootDir?: string;
 *   packages?: string[];
 *   allowFetch?: boolean;
 *   runGit?: (args: string[], cwd: string) => { ok: boolean; stdout: string; stderr: string };
 *   logger?: Pick<Console, 'log' | 'warn' | 'error'>;
 * }} [options]
 */
export function detectChangedVersionPackages(options = {}) {
  const {
    beforeSha = process.env.BEFORE_SHA ?? '',
    afterSha = process.env.AFTER_SHA || 'HEAD',
    rootDir = process.cwd(),
    packages: providedPackages,
    allowFetch = true,
    runGit = defaultRunGit,
    logger = console,
  } = options;

  const publishablePackages = providedPackages ?? getPublishPackages(rootDir);
  const publishableSet = new Set(publishablePackages);

  const normalizedAfter = afterSha.trim() || 'HEAD';
  if (!commitExists(normalizedAfter, rootDir, runGit)) {
    throw new Error(`Target commit "${normalizedAfter}" does not exist in repository ${rootDir}.`);
  }

  let effectiveBefore = null;
  if (isZeroSha(beforeSha)) {
    const parentRes = runGit(['rev-parse', '--verify', '--quiet', `${normalizedAfter}^`], rootDir);
    if (parentRes.ok && parentRes.stdout.length > 0) {
      effectiveBefore = parentRes.stdout;
      logger.log(
        `ℹ️  Zero/empty BEFORE_SHA received; comparing against parent commit ${effectiveBefore}.`,
      );
    } else {
      logger.log(
        `ℹ️  Zero/empty BEFORE_SHA with no parent commit (initial push); inspecting all publishable packages at ${normalizedAfter}.`,
      );
    }
  } else {
    const normalizedBefore = beforeSha.trim();
    if (!ensureCommitAvailable(normalizedBefore, rootDir, runGit, allowFetch, logger)) {
      throw new Error(
        `Base commit "${normalizedBefore}" is not available in local git history (shallow clone or unreachable commit). Ensure checkout uses fetch-depth: 0.`,
      );
    }
    effectiveBefore = normalizedBefore;
  }

  let candidateSlugs;
  if (effectiveBefore === null) {
    candidateSlugs = [...publishablePackages];
  } else {
    const diffRes = runGit(
      ['diff', '--name-only', effectiveBefore, normalizedAfter, '--', 'libs/*/package.json'],
      rootDir,
    );
    if (!diffRes.ok) {
      throw new Error(
        `Failed to diff package manifests between ${effectiveBefore} and ${normalizedAfter}: ${diffRes.stderr}`,
      );
    }

    const touchedSlugs = new Set();
    for (const rawLine of diffRes.stdout.split(/\r?\n/)) {
      const filePath = rawLine.trim();
      const match = PACKAGE_MANIFEST_PATH_RE.exec(filePath);
      if (match && publishableSet.has(match[1])) {
        touchedSlugs.add(match[1]);
      }
    }

    candidateSlugs = publishablePackages.filter((slug) => touchedSlugs.has(slug));
  }

  const changedPackages = [];
  for (const slug of candidateSlugs) {
    const relPath = `libs/${slug}/package.json`;
    const beforeRaw =
      effectiveBefore === null ? null : readGitFile(effectiveBefore, relPath, rootDir, runGit);
    const afterRaw = readGitFile(normalizedAfter, relPath, rootDir, runGit);

    const beforeVersion = parsePackageVersion(beforeRaw);
    const afterVersion = parsePackageVersion(afterRaw);

    if (afterVersion !== null && afterVersion !== beforeVersion) {
      logger.log(
        `📦 Version change detected for "${slug}": ${beforeVersion ?? '(new)'} -> ${afterVersion}`,
      );
      changedPackages.push(slug);
    } else {
      logger.log(
        `⏭️  Ignoring non-version manifest change in libs/${slug}/package.json (version unchanged: ${afterVersion ?? 'none'}).`,
      );
    }
  }

  return {
    changedPackages,
    shouldRelease: changedPackages.length > 0,
    beforeSha: effectiveBefore,
    afterSha: normalizedAfter,
  };
}

function writeGithubOutput(name, value) {
  const outputPath = process.env.GITHUB_OUTPUT;
  if (!outputPath) return;
  fs.appendFileSync(outputPath, `${name}=${value}\n`, 'utf8');
}

export function main(options = {}) {
  const { writeOutput = writeGithubOutput, logger = console, ...detectOptions } = options;

  const result = detectChangedVersionPackages({ ...detectOptions, logger });
  const packageList = result.changedPackages.join(',');

  writeOutput('should_release', result.shouldRelease ? 'true' : 'false');
  writeOutput('changed_packages', packageList);
  writeOutput('target_packages', packageList);

  if (result.shouldRelease) {
    logger.log(`🚀 Releasing package(s) with changed versions: ${packageList}`);
  } else {
    logger.log(
      '⏭️  No publishable package version changes detected in libs/*/package.json. Skipping release jobs.',
    );
  }

  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  try {
    main();
  } catch (err) {
    console.error('Fatal error during version-change detection:', err);
    process.exit(1);
  }
}
