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
 * by internal `@angular-helpers/*` entries in `dependencies`, with deterministic
 * alphabetical tie-breaking.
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

  for (const pkg of all) {
    const pkgJson = JSON.parse(fs.readFileSync(pkg.manifestPath, 'utf8'));
    const deps =
      pkgJson.dependencies && typeof pkgJson.dependencies === 'object'
        ? Object.keys(pkgJson.dependencies)
        : [];
    const internalDepSlugs = new Set();

    for (const depName of deps) {
      const depSlug = nameToSlug.get(depName);
      if (depSlug && depSlug !== pkg.slug) {
        internalDepSlugs.add(depSlug);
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

export function buildNpmPublishArgs(version, tarballPath) {
  const args = ['publish'];
  if (tarballPath) {
    args.push(tarballPath);
  }
  args.push('--provenance', '--access', 'public');
  if (isPrereleaseVersion(version)) {
    args.push('--tag', resolveNpmDistTag(version));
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

async function main() {
  const packages = getPublishPackages();
  console.log(`📦 Publish check started. Target: ${targetPkg} | Dry run: ${isDryRun}`);

  if (targetPkg !== 'all' && !packages.includes(targetPkg)) {
    throw new Error(
      `Invalid TARGET_PACKAGE "${targetPkg}". Allowed values: all, ${packages.join(', ')}`,
    );
  }

  const packagesToProcess = targetPkg === 'all' ? packages : [targetPkg];
  const publishedPackages = [];
  const publishedTarballs = new Set();

  for (const pkg of packagesToProcess) {
    if (isTerminating) break;

    const pkgJsonPath = path.resolve(`libs/${pkg}/package.json`);
    if (!fs.existsSync(pkgJsonPath)) {
      console.error(`❌ package.json not found for ${pkg} at ${pkgJsonPath}`);
      continue;
    }

    const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
    const name = pkgJson.name;
    const version = pkgJson.version;
    const tag = `${name}@${version}`;
    const prerelease = isPrereleaseVersion(version);
    const distTag = resolveNpmDistTag(version);
    const { tarballPath, checksumsPath } = resolveReleaseAssetPaths(pkg, name, version);
    const relativeTarballPath = path.relative(process.cwd(), tarballPath).replaceAll(path.sep, '/');

    let isPublished = false;
    const res = await runCommand('npm', ['view', tag, 'version']);
    if (res.code === 0 && res.stdout === version) {
      isPublished = true;
    } else if (res.code !== 0 && !res.stderr.includes('E404')) {
      throw new Error(`Unexpected npm view failure for ${tag} (exit ${res.code}): ${res.stderr}`);
    }

    if (isPublished && !isDryRun) {
      console.log(`⏭️  [SKIP] ${tag} is already published on npm.`);
    } else {
      console.log(`🚀 [NEW RELEASE DETECTED] ${tag} is NOT yet published on npm.`);
      const distPath = path.resolve(`dist/${pkg}`);
      if (!fs.existsSync(distPath)) {
        throw new Error(`Build output directory missing: ${distPath}. Run build:prod first.`);
      }

      if (isDryRun) {
        console.log(
          `🔍 [DRY-RUN] Would publish ${tag} tarball ${tarballPath} (npm dist-tag: ${distTag})`,
        );
      } else {
        if (!fs.existsSync(tarballPath)) {
          throw new Error(
            `Packed release tarball missing: ${tarballPath}. Ensure the build job packed release tarballs.`,
          );
        }
        console.log(
          `📤 Publishing ${tag} tarball (${relativeTarballPath}) with Provenance (dist-tag: ${distTag})...`,
        );
        const pubRes = await runCommand('npm', buildNpmPublishArgs(version, tarballPath), {
          cwd: distPath,
          echoStdout: true,
          echoStderr: true,
        });

        if (pubRes.code === 0) {
          console.log(`✅ Successfully published ${tag}`);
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

    if (isPublished && !isDryRun) {
      let hasGhRelease = false;
      try {
        const ghCheck = await runCommand('gh', ['release', 'view', tag]);
        if (ghCheck.code === 0) {
          hasGhRelease = true;
        }
      } catch {
        hasGhRelease = false;
      }

      if (hasGhRelease) {
        console.log(`⏭️  [SKIP] GitHub Release ${tag} already exists.`);
      } else {
        console.log(`🏷️  Creating GitHub Release ${tag}...`);
        let prevTag = '';
        try {
          const tagListRes = await runCommand('git', ['tag', '-l', `${name}@*`]);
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
          const logRes = await runCommand('git', [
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

        if (!fs.existsSync(tarballPath)) {
          throw new Error(`Release tarball missing for GitHub Release ${tag}: ${tarballPath}`);
        }
        if (!fs.existsSync(checksumsPath)) {
          throw new Error(`Release SHA256SUMS missing for GitHub Release ${tag}: ${checksumsPath}`);
        }

        const ghArgs = buildGhReleaseArgs({
          tag,
          releaseNotes,
          isPrerelease: prerelease,
          assetPaths: [tarballPath, checksumsPath],
        });

        const ghRes = await runCommand('gh', ghArgs, {
          echoStdout: true,
          echoStderr: true,
        });
        if (ghRes.code === 0) {
          console.log(`✅ Successfully created GitHub Release ${tag}`);
          publishedTarballs.add(relativeTarballPath);
        } else {
          throw new Error(
            `Failed to create GitHub Release ${tag} (exit ${ghRes.code}): ${ghRes.stderr}`,
          );
        }
      }
    } else if (isDryRun) {
      console.log(
        `🔍 [DRY-RUN] Would check/create GitHub ${prerelease ? 'Prerelease' : 'Release'} ${tag} with assets ${tarballPath}, ${checksumsPath}`,
      );
    }
  }

  writeGithubOutput('published_packages', publishedPackages.join(','));
  writeGithubOutput('published_tarballs', [...publishedTarballs].join(','));
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  main().catch((err) => {
    console.error('Fatal error during publish execution:', err);
    process.exit(1);
  });
}
