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

const targetPkg = process.env.TARGET_PACKAGE || 'all';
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

export function buildNpmPublishArgs(version, isDryRunOrTarball = false, tarballPath = undefined) {
  const isTarballOnly = typeof isDryRunOrTarball === 'string';
  const dryRun = isTarballOnly ? false : Boolean(isDryRunOrTarball);
  const tarball = isTarballOnly ? isDryRunOrTarball : tarballPath;

  const args = ['publish'];
  if (tarball) {
    args.push(tarball);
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
  } = options;

  const packages = providedPackages ?? getPublishPackages(rootDir);
  logger.log(`📦 Publish check started. Target: ${targetPackage} | Dry run: ${dryRun}`);

  if (targetPackage !== 'all' && !packages.includes(targetPackage)) {
    throw new Error(
      `Invalid TARGET_PACKAGE "${targetPackage}". Allowed values: all, ${packages.join(', ')}`,
    );
  }

  const packagesToProcess = targetPackage === 'all' ? packages : [targetPackage];
  const publishedPackages = [];
  const publishedTarballs = new Set();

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
          logger.log(
            `📤 Publishing ${tag} tarball (${relativeTarballPath}) with Provenance (dist-tag: ${distTag})...`,
          );
          const pubRes = await runCmd('npm', buildNpmPublishArgs(version, false, tarballPath), {
            cwd: distPath,
            echoStdout: true,
            echoStderr: true,
          });

          if (pubRes.code === 0) {
            logger.log(`✅ Successfully published ${tag}`);
            isPublished = true;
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
    }
  } finally {
    writeOutput('published_packages', publishedPackages.join(','));
    writeOutput('published_tarballs', [...publishedTarballs].join(','));
  }

  return { publishedPackages, publishedTarballs: [...publishedTarballs] };
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  main().catch((err) => {
    console.error('Fatal error during publish execution:', err);
    process.exit(1);
  });
}
