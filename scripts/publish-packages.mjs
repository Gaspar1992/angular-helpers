/* oxlint-disable no-console */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import {
  extractPackageEntries,
  formatReleaseNotes,
  parseGitLogOutput,
  sortSemverTagsDesc,
} from './lib/release-notes.mjs';
import { discoverWorkspacePackages } from './lib/workspace-packages.mjs';
import { validatePackumentReadme } from './package-metadata-checks.mjs';

const DEFAULT_NPM_REGISTRY_URL = 'https://registry.npmjs.org';
const DEFAULT_PACKUMENT_RETRIES = 5;
const DEFAULT_PACKUMENT_RETRY_DELAY_MS = 2000;
const DEFAULT_PACKUMENT_TIMEOUT_MS = 10_000;

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Discovers all non-private `@angular-helpers/*` packages and orders them topologically
 * by internal `@angular-helpers/*` entries in `dependencies`, `peerDependencies`, and
 * `optionalDependencies`, with deterministic alphabetical tie-breaking.
 *
 * @param {string} [rootDir]
 * @returns {string[]}
 */
export function getPublishPackages(rootDir) {
  const { all } = discoverWorkspacePackages(rootDir);
  if (all.length === 0) {
    return [];
  }

  const nameToSlug = new Map(all.map((pkg) => [pkg.name, pkg.slug]));
  const inDegree = new Map(all.map((pkg) => [pkg.slug, 0]));
  const dependents = new Map(all.map((pkg) => [pkg.slug, []]));
  const dependencyFields = ['dependencies', 'peerDependencies', 'optionalDependencies'];

  for (const pkg of all) {
    const pkgJson = JSON.parse(fs.readFileSync(pkg.manifestPath, 'utf8'));
    const internalDepSlugs = new Set();

    for (const field of dependencyFields) {
      const deps = pkgJson[field];
      if (!deps || typeof deps !== 'object' || Array.isArray(deps)) {
        continue;
      }

      for (const depName of Object.keys(deps)) {
        const depSlug = nameToSlug.get(depName);
        if (depSlug && depSlug !== pkg.slug) {
          internalDepSlugs.add(depSlug);
        }
      }
    }

    inDegree.set(pkg.slug, internalDepSlugs.size);
    for (const depSlug of internalDepSlugs) {
      dependents.get(depSlug).push(pkg.slug);
    }
  }

  const ready = all
    .filter((pkg) => inDegree.get(pkg.slug) === 0)
    .map((pkg) => pkg.slug)
    .sort((a, b) => a.localeCompare(b));

  const ordered = [];
  while (ready.length > 0) {
    const slug = ready.shift();
    ordered.push(slug);

    for (const dependentSlug of dependents.get(slug)) {
      const nextDegree = inDegree.get(dependentSlug) - 1;
      inDegree.set(dependentSlug, nextDegree);
      if (nextDegree === 0) {
        ready.push(dependentSlug);
        ready.sort((a, b) => a.localeCompare(b));
      }
    }
  }

  if (ordered.length !== all.length) {
    const remaining = all
      .map((pkg) => pkg.slug)
      .filter((slug) => !ordered.includes(slug))
      .sort((a, b) => a.localeCompare(b));
    throw new Error(
      `Circular internal workspace dependency detected among packages: ${remaining.join(', ')}`,
    );
  }

  return ordered;
}

const targetPkg = process.env.TARGET_PACKAGE === undefined ? 'all' : process.env.TARGET_PACKAGE;
const isDryRun = process.env.DRY_RUN === 'true' || process.argv.includes('--dry-run');
const requireTarballsDefault = process.argv.includes('--require-tarballs');

let isTerminating = false;
let currentChild = null;

const cleanupAndExit = (signal) => {
  if (isTerminating) return;
  isTerminating = true;
  console.log(`\n🛑 Received ${signal}. Terminating child processes cleanly...`);
  if (currentChild && !currentChild.killed) {
    currentChild.kill(signal);
  }
  process.exit(130);
};

process.on('SIGINT', () => cleanupAndExit('SIGINT'));
process.on('SIGTERM', () => cleanupAndExit('SIGTERM'));

/**
 * Executes a command asynchronously via spawn with graceful shutdown support.
 */
function runCommand(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    if (isTerminating) {
      return reject(new Error('Process is terminating'));
    }

    const child = spawn(command, args, {
      stdio: 'pipe',
      ...options,
    });
    currentChild = child;

    let stdout = '';
    let stderr = '';

    if (child.stdout) {
      child.stdout.on('data', (chunk) => {
        stdout += chunk.toString();
        if (options.echoStdout) process.stdout.write(chunk);
      });
    }

    if (child.stderr) {
      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString();
        if (options.echoStderr) process.stderr.write(chunk);
      });
    }

    child.on('error', (err) => {
      currentChild = null;
      reject(err);
    });

    child.on('close', (code) => {
      currentChild = null;
      resolve({ code, stdout: stdout.trim(), stderr: stderr.trim() });
    });
  });
}

const KNOWN_PRERELEASE_CHANNELS = new Set(['next', 'alpha', 'beta', 'rc']);
const PRERELEASE_VERSION_RE = /^\d+\.\d+\.\d+-[0-9A-Za-z.-]+$/;

export function isPrereleaseVersion(version) {
  return typeof version === 'string' && PRERELEASE_VERSION_RE.test(version.trim());
}

export function resolveNpmDistTag(version) {
  if (!isPrereleaseVersion(version)) {
    return 'latest';
  }
  const channel = version.trim().split('-')[1]?.split('.')[0]?.toLowerCase();
  return KNOWN_PRERELEASE_CHANNELS.has(channel) ? channel : 'next';
}

export function getTarballFilename(name, version) {
  const normalizedName = name.replace(/^@/, '').replaceAll('/', '-');
  return `${normalizedName}-${version}.tgz`;
}

export function resolveReleaseAssetPaths(pkg, name, version, distRoot = 'dist') {
  const stagingDir = path.resolve(distRoot, 'release-tarballs', pkg);
  const tarballPath = path.join(stagingDir, getTarballFilename(name, version));
  const checksumsPath = path.join(stagingDir, 'SHA256SUMS');
  return { stagingDir, tarballPath, checksumsPath };
}

export function buildNpmPublishArgs(version, isDryRun = false, tarballPath = '') {
  const dryRun = Boolean(isDryRun);

  const args = ['publish'];
  if (dryRun && tarballPath) {
    args.push(tarballPath);
  }
  if (!dryRun) {
    args.push('--provenance');
  }
  args.push('--access', 'public');
  if (isPrereleaseVersion(version)) {
    args.push('--tag', resolveNpmDistTag(version));
  }
  if (dryRun) {
    args.push('--dry-run');
  }
  return args;
}

/**
 * Extracts `package/README.md` from a packed `.tgz` release tarball and validates
 * it with `validatePackumentReadme` before `npm publish` executes.
 *
 * Uses the standard `tar` CLI via `runCmd` so the isolated `publish` job stays
 * free of third-party npm dependencies.
 *
 * @param {string} tag
 * @param {string} tarballPath
 * @param {{
 *   runCmd?: typeof runCommand;
 *   logger?: Pick<Console, 'log' | 'warn' | 'error'>;
 * }} [options]
 */
export async function verifyTarballReadme(tag, tarballPath, options = {}) {
  const { runCmd = runCommand, logger = console } = options;

  const res = await runCmd('tar', ['-xOzf', tarballPath, 'package/README.md']);
  if (res.code !== 0) {
    throw new Error(
      `Pre-publish tarball README verification failed for ${tag} (${tarballPath}): unable to extract package/README.md (exit ${res.code})${res.stderr ? `: ${res.stderr}` : ''}`,
    );
  }

  const validation = validatePackumentReadme(
    tag,
    { readme: res.stdout, readmeFilename: 'README.md' },
    { requireReadmeFilename: true },
  );
  if (!validation.ok) {
    throw new Error(
      `Pre-publish tarball README verification failed for ${tag} (${tarballPath}): ${validation.errors.join(' ')}`,
    );
  }

  logger.log(`✅ Verified packed tarball README and discovery links for ${tag}`);
  return { ok: true, readmeFilename: 'README.md' };
}

/**
 * Fetches the published npm packument after `npm publish` and asserts that the
 * new version is visible, the target `distTag` points to `version`, and
 * `versionDoc.dist.tarball` and `versionDoc.dist.integrity` are populated.
 *
 * For `latest` publishes, also validates that top-level `readme` and
 * `readmeFilename` are non-empty and contain all `REQUIRED_README_DISCOVERY_URLS`.
 * For non-`latest` dist-tags (prereleases), skips top-level packument README
 * checks because npm only updates top-level `packument.readme` on `latest` publishes.
 * Retries briefly to tolerate npm registry CDN propagation delays.
 *
 * @param {string} name
 * @param {string} version
 * @param {{
 *   distTag?: string;
 *   fetchImpl?: typeof fetch;
 *   registryUrl?: string;
 *   retries?: number;
 *   retryDelayMs?: number;
 *   timeoutMs?: number;
 *   sleep?: (ms: number) => Promise<void>;
 *   logger?: Pick<Console, 'log' | 'warn' | 'error'>;
 * }} [options]
 */
export async function verifyPublishedPackument(name, version, options = {}) {
  const {
    fetchImpl = globalThis.fetch,
    registryUrl = DEFAULT_NPM_REGISTRY_URL,
    retries = DEFAULT_PACKUMENT_RETRIES,
    retryDelayMs = DEFAULT_PACKUMENT_RETRY_DELAY_MS,
    timeoutMs = DEFAULT_PACKUMENT_TIMEOUT_MS,
    sleep = defaultSleep,
    logger = console,
  } = options;

  const distTag =
    typeof options.distTag === 'string' && options.distTag.trim().length > 0
      ? options.distTag.trim()
      : resolveNpmDistTag(version);
  const tag = `${name}@${version}`;
  const packumentUrl = `${registryUrl.replace(/\/+$/, '')}/${encodeURIComponent(name)}`;
  let lastErrors = [];

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetchImpl(packumentUrl, {
        headers: {
          accept: 'application/json',
          'cache-control': 'no-cache',
        },
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!res.ok) {
        lastErrors = [`Registry responded with HTTP ${res.status} for ${packumentUrl}.`];
      } else {
        const packument = await res.json();
        const versionDoc = packument?.versions?.[version];
        if (!versionDoc) {
          lastErrors = [`Published version ${tag} is not yet visible in npm packument.`];
        } else {
          const attemptErrors = [];
          const publishedDistTagVersion = packument?.['dist-tags']?.[distTag];
          if (publishedDistTagVersion !== version) {
            attemptErrors.push(
              `Published npm dist-tag "${distTag}" for ${name} is "${publishedDistTagVersion ?? 'missing'}" instead of "${version}".`,
            );
          }

          const tarballUrl =
            typeof versionDoc?.dist?.tarball === 'string' ? versionDoc.dist.tarball.trim() : '';
          const integrity =
            typeof versionDoc?.dist?.integrity === 'string' ? versionDoc.dist.integrity.trim() : '';
          if (tarballUrl.length === 0) {
            attemptErrors.push(
              `Published version ${tag} is missing "dist.tarball" metadata in npm packument.`,
            );
          }
          if (integrity.length === 0) {
            attemptErrors.push(
              `Published version ${tag} is missing "dist.integrity" metadata in npm packument.`,
            );
          }

          let verifiedReadmeFilename = '';
          if (distTag === 'latest') {
            const readme =
              typeof packument?.readme === 'string' && packument.readme.trim().length > 0
                ? packument.readme
                : typeof versionDoc?.readme === 'string'
                  ? versionDoc.readme
                  : '';
            const readmeFilename =
              typeof packument?.readmeFilename === 'string' &&
              packument.readmeFilename.trim().length > 0
                ? packument.readmeFilename
                : typeof versionDoc?.readmeFilename === 'string'
                  ? versionDoc.readmeFilename
                  : '';

            const validation = validatePackumentReadme(
              tag,
              { readme, readmeFilename },
              { requireReadmeFilename: true },
            );
            if (validation.ok) {
              verifiedReadmeFilename = readmeFilename.trim();
            } else {
              attemptErrors.push(...validation.errors);
            }
          }

          if (attemptErrors.length === 0) {
            if (distTag === 'latest') {
              logger.log(
                `✅ Verified npm packument, dist-tag "${distTag}", and README discovery links for ${tag}`,
              );
            } else {
              logger.log(`✅ Verified npm packument and dist-tag "${distTag}" for ${tag}`);
            }
            return { ok: true, distTag, readmeFilename: verifiedReadmeFilename };
          }
          lastErrors = attemptErrors;
        }
      }
    } catch (err) {
      lastErrors = [
        `Failed to fetch npm packument for ${tag}: ${err instanceof Error ? err.message : String(err)}`,
      ];
    }

    if (attempt < retries) {
      const delayMs = retryDelayMs * 2 ** attempt;
      logger.log(
        `⏳ Waiting for npm packument propagation for ${tag} (attempt ${attempt + 1}/${retries + 1}): ${lastErrors.join('; ')}`,
      );
      if (delayMs > 0) {
        await sleep(delayMs);
      }
    }
  }

  throw new Error(`Post-publish packument verification failed for ${tag}: ${lastErrors.join(' ')}`);
}

export function buildGhReleaseArgs({ tag, releaseNotes, isPrerelease, assetPaths = [] }) {
  const validAssetPaths = Array.isArray(assetPaths) ? assetPaths.filter(Boolean) : [];
  return [
    'release',
    'create',
    tag,
    '--title',
    tag,
    '--notes',
    releaseNotes,
    ...(isPrerelease ? ['--prerelease'] : []),
    ...validAssetPaths,
  ];
}

function writeGithubOutput(name, value) {
  const outputPath = process.env.GITHUB_OUTPUT;
  if (!outputPath) return;
  fs.appendFileSync(outputPath, `${name}=${value}\n`, 'utf8');
}

function assertDryRunReleaseAssets({ hasTarball, hasChecksums, tag, tarballPath, checksumsPath }) {
  if (!hasTarball) {
    throw new Error(
      `Packed release tarball missing for ${tag}: ${tarballPath}. Ensure the build job packed release tarballs.`,
    );
  }
  if (!hasChecksums) {
    throw new Error(
      `Release SHA256SUMS missing for ${tag}: ${checksumsPath}. Ensure the build job packed release tarballs.`,
    );
  }
}

/**
 * Resolves `TARGET_PACKAGE` (single slug, comma-separated slugs, string array, `'all'`, or
 * empty/`'none'`) against the topologically ordered list of publishable workspace packages.
 *
 * Returns a deduplicated list preserving the topological order of `packages`.
 * Empty string or `'none'` fails closed by returning `[]` rather than expanding to `'all'`.
 *
 * @param {string | readonly string[] | undefined} targetPackage
 * @param {readonly string[]} packages
 * @returns {string[]}
 */
export function resolveTargetPackages(targetPackage, packages) {
  if (targetPackage === undefined) {
    return [...packages];
  }

  if (Array.isArray(targetPackage)) {
    const requested = targetPackage.map((entry) => String(entry).trim()).filter(Boolean);
    if (requested.length === 0) {
      return [];
    }
    const invalid = requested.filter((slug) => !packages.includes(slug));
    if (invalid.length > 0) {
      throw new Error(
        `Invalid TARGET_PACKAGE "${targetPackage.join(',')}". Allowed values: all, ${packages.join(', ')}`,
      );
    }
    const requestedSet = new Set(requested);
    return packages.filter((pkg) => requestedSet.has(pkg));
  }

  if (typeof targetPackage !== 'string') {
    throw new Error(
      `Invalid TARGET_PACKAGE "${String(targetPackage)}". Allowed values: all, ${packages.join(', ')}`,
    );
  }

  const trimmed = targetPackage.trim();
  if (trimmed === '' || trimmed === 'none') {
    return [];
  }
  if (trimmed === 'all') {
    return [...packages];
  }

  const requested = trimmed
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

  if (requested.length === 0) {
    return [];
  }

  const invalid = requested.filter((slug) => !packages.includes(slug));
  if (invalid.length > 0) {
    throw new Error(
      `Invalid TARGET_PACKAGE "${targetPackage}". Allowed values: all, ${packages.join(', ')}`,
    );
  }

  const requestedSet = new Set(requested);
  return packages.filter((pkg) => requestedSet.has(pkg));
}

export async function main(options = {}) {
  const {
    targetPkg: targetPackage = targetPkg,
    isDryRun: dryRun = isDryRun,
    requireTarballs = requireTarballsDefault,
    packages: providedPackages,
    rootDir = process.cwd(),
    runCmd = runCommand,
    fsImpl = fs,
    logger = console,
    writeOutput = writeGithubOutput,
    fetchImpl = globalThis.fetch,
    registryUrl = DEFAULT_NPM_REGISTRY_URL,
    packumentRetries = DEFAULT_PACKUMENT_RETRIES,
    packumentRetryDelayMs = DEFAULT_PACKUMENT_RETRY_DELAY_MS,
    packumentTimeoutMs = DEFAULT_PACKUMENT_TIMEOUT_MS,
    sleep = defaultSleep,
  } = options;

  const packages = providedPackages ?? getPublishPackages(rootDir);
  const targetLabel = Array.isArray(targetPackage)
    ? targetPackage.join(',') || '(none)'
    : targetPackage || '(none)';
  logger.log(`📦 Publish check started. Target: ${targetLabel} | Dry run: ${dryRun}`);

  const packagesToProcess = resolveTargetPackages(targetPackage, packages);
  const publishedPackages = [];
  const publishedTarballs = new Set();
  const verificationFailures = [];

  if (packagesToProcess.length === 0) {
    logger.log('⏭️  No target packages specified. Skipping publish.');
    writeOutput('published_packages', '');
    writeOutput('published_tarballs', '');
    return { publishedPackages: [], publishedTarballs: [] };
  }

  try {
    for (const pkg of packagesToProcess) {
      if (isTerminating) break;

      const pkgJsonPath = path.resolve(rootDir, 'libs', pkg, 'package.json');
      if (!fsImpl.existsSync(pkgJsonPath)) {
        logger.error(`❌ package.json not found for ${pkg} at ${pkgJsonPath}`);
        continue;
      }

      const pkgJson = JSON.parse(fsImpl.readFileSync(pkgJsonPath, 'utf8'));
      const name = pkgJson.name;
      const version = pkgJson.version;
      const tag = `${name}@${version}`;
      const prerelease = isPrereleaseVersion(version);
      const distTag = resolveNpmDistTag(version);
      const { tarballPath, checksumsPath } = resolveReleaseAssetPaths(
        pkg,
        name,
        version,
        path.resolve(rootDir, 'dist'),
      );
      const relativeTarballPath = path.relative(rootDir, tarballPath).replaceAll(path.sep, '/');

      let isPublished = false;
      let publishedInThisRun = false;
      const res = await runCmd('npm', ['view', tag, 'version']);
      if (res.code === 0 && res.stdout === version) {
        isPublished = true;
      } else if (res.code !== 0 && !res.stderr.includes('E404')) {
        throw new Error(`Unexpected npm view failure for ${tag} (exit ${res.code}): ${res.stderr}`);
      }

      if (isPublished) {
        logger.log(`⏭️  [SKIP] ${tag} is already published on npm.`);
      } else {
        logger.log(`🚀 [NEW RELEASE DETECTED] ${tag} is NOT yet published on npm.`);
        const distPath = path.resolve(rootDir, 'dist', pkg);
        if (!fsImpl.existsSync(distPath)) {
          throw new Error(`Build output directory missing: ${distPath}. Run build:prod first.`);
        }

        if (dryRun) {
          const hasTarball = fsImpl.existsSync(tarballPath);
          const hasChecksums = fsImpl.existsSync(checksumsPath);
          const usePackedTarball = requireTarballs || hasTarball || hasChecksums;

          if (usePackedTarball) {
            assertDryRunReleaseAssets({
              hasTarball,
              hasChecksums,
              tag,
              tarballPath,
              checksumsPath,
            });
            await verifyTarballReadme(tag, tarballPath, { runCmd, logger });
          }

          const publishArgs = usePackedTarball
            ? buildNpmPublishArgs(version, true, tarballPath)
            : buildNpmPublishArgs(version, true);

          logger.log(
            usePackedTarball
              ? `🔍 [DRY-RUN] Validating publish of ${tag} tarball (${relativeTarballPath}) (npm dist-tag: ${distTag})...`
              : `🔍 [DRY-RUN] Validating publish of ${tag} from ${distPath} (npm dist-tag: ${distTag})...`,
          );
          const pubRes = await runCmd('npm', publishArgs, {
            cwd: distPath,
            echoStdout: true,
            echoStderr: true,
          });

          if (pubRes.code === 0) {
            logger.log(`✅ [DRY-RUN] Validation succeeded for ${tag}`);
          } else {
            throw new Error(
              `Dry-run publish validation failed for ${tag} (exit ${pubRes.code}): ${pubRes.stderr}. Aborting remaining packages.`,
            );
          }
        } else {
          if (!fsImpl.existsSync(tarballPath)) {
            throw new Error(
              `Packed release tarball missing: ${tarballPath}. Ensure the build job packed release tarballs.`,
            );
          }
          await verifyTarballReadme(tag, tarballPath, { runCmd, logger });
          logger.log(
            `📤 Publishing ${tag} from ${distPath} with Provenance (dist-tag: ${distTag})...`,
          );
          const pubRes = await runCmd('npm', buildNpmPublishArgs(version, false), {
            cwd: distPath,
            echoStdout: true,
            echoStderr: true,
          });

          if (pubRes.code === 0) {
            logger.log(`✅ Successfully published ${tag}`);
            isPublished = true;
            publishedInThisRun = true;
            publishedPackages.push(pkg);
            publishedTarballs.add(relativeTarballPath);
          } else {
            throw new Error(
              `Failed to publish ${tag} (exit ${pubRes.code}): ${pubRes.stderr}. Aborting remaining packages.`,
            );
          }
        }
      }

      if (isPublished) {
        let hasGhRelease = false;
        try {
          const ghCheck = await runCmd('gh', ['release', 'view', tag]);
          if (ghCheck.code === 0) {
            hasGhRelease = true;
          }
        } catch {
          hasGhRelease = false;
        }

        if (hasGhRelease) {
          logger.log(`⏭️  [SKIP] GitHub Release ${tag} already exists.`);
        } else if (dryRun) {
          const hasTarball = fsImpl.existsSync(tarballPath);
          const hasChecksums = fsImpl.existsSync(checksumsPath);
          const validateAssets = requireTarballs || hasTarball || hasChecksums;

          if (validateAssets) {
            assertDryRunReleaseAssets({
              hasTarball,
              hasChecksums,
              tag,
              tarballPath,
              checksumsPath,
            });
          }

          logger.log(
            validateAssets
              ? `🔍 [DRY-RUN] Would create GitHub ${prerelease ? 'Prerelease' : 'Release'} ${tag} with assets ${tarballPath}, ${checksumsPath}`
              : `🔍 [DRY-RUN] Would create GitHub ${prerelease ? 'Prerelease' : 'Release'} ${tag}`,
          );
        } else {
          logger.log(`🏷️  Creating GitHub Release ${tag}...`);
          let prevTag = '';
          try {
            const tagListRes = await runCmd('git', ['tag', '-l', `${name}@*`]);
            if (tagListRes.code === 0) {
              const tags = sortSemverTagsDesc(
                tagListRes.stdout
                  .split(/\r?\n/)
                  .map((t) => t.trim())
                  .filter((t) => t && t !== tag),
                name,
              );
              prevTag = tags[0] ?? '';
            }
          } catch {
            prevTag = '';
          }

          let commits = [];
          try {
            const range = prevTag ? `${prevTag}..HEAD` : 'HEAD';
            const logRes = await runCmd('git', [
              'log',
              range,
              '--format=%x1e%H%x1f%h%x1f%s%x1f%b%x1f',
              '--name-only',
              '--',
              `libs/${pkg}`,
            ]);
            if (logRes.code === 0) {
              commits = parseGitLogOutput(logRes.stdout);
            }
          } catch {
            commits = [];
          }

          const entries = extractPackageEntries(commits, pkg);
          const releaseNotes = formatReleaseNotes({
            name,
            pkg,
            version,
            prevTag,
            isPrerelease: prerelease,
            distTag,
            entries,
          });

          if (!fsImpl.existsSync(tarballPath)) {
            throw new Error(`Release tarball missing for GitHub Release ${tag}: ${tarballPath}`);
          }
          if (!fsImpl.existsSync(checksumsPath)) {
            throw new Error(
              `Release SHA256SUMS missing for GitHub Release ${tag}: ${checksumsPath}`,
            );
          }

          const ghArgs = buildGhReleaseArgs({
            tag,
            releaseNotes,
            isPrerelease: prerelease,
            assetPaths: [tarballPath, checksumsPath],
          });

          const ghRes = await runCmd('gh', ghArgs, {
            echoStdout: true,
            echoStderr: true,
          });
          if (ghRes.code === 0) {
            logger.log(`✅ Successfully created GitHub Release ${tag}`);
            publishedTarballs.add(relativeTarballPath);
          } else {
            throw new Error(
              `Failed to create GitHub Release ${tag} (exit ${ghRes.code}): ${ghRes.stderr}`,
            );
          }
        }
      } else if (dryRun) {
        logger.log(
          `🔍 [DRY-RUN] Would create GitHub ${prerelease ? 'Prerelease' : 'Release'} ${tag} with assets ${tarballPath}, ${checksumsPath}`,
        );
      }

      if (publishedInThisRun) {
        try {
          await verifyPublishedPackument(name, version, {
            distTag,
            fetchImpl,
            registryUrl,
            retries: packumentRetries,
            retryDelayMs: packumentRetryDelayMs,
            timeoutMs: packumentTimeoutMs,
            sleep,
            logger,
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          logger.error(`❌ ${message}`);
          verificationFailures.push({ pkg, tag, message });
        }
      }
    }
  } finally {
    writeOutput('published_packages', publishedPackages.join(','));
    writeOutput('published_tarballs', [...publishedTarballs].join(','));
  }

  if (verificationFailures.length > 0) {
    const failedTags = verificationFailures.map((failure) => failure.tag).join(', ');
    const details = verificationFailures.map((failure) => failure.message).join(' | ');
    throw new Error(
      `Post-publish packument verification failed for ${verificationFailures.length} package(s) (${failedTags}): ${details}`,
    );
  }

  return { publishedPackages, publishedTarballs: [...publishedTarballs] };
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  main().catch((err) => {
    console.error('Fatal error during publish execution:', err);
    process.exit(1);
  });
}
