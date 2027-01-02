import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SHARED_ROOT_EXACT_FILES = new Set([
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'nx.json',
  'vitest.config.ts',
  '.nvmrc',
  '.github/workflows/ci.yml',
]);

const DOCS_EXACT_FILES = new Set([
  'README.md',
  'README.es.md',
  'apps/web/src/app/core/config/packages.data.ts',
  'apps/web/src/app/home/config/home.config.ts',
]);

function normalizePath(filePath) {
  return String(filePath).replaceAll('\\', '/').replace(/^\.\//, '');
}

export function isSharedRootConfigPath(filePath) {
  const normalized = normalizePath(filePath);
  if (SHARED_ROOT_EXACT_FILES.has(normalized)) {
    return true;
  }
  if (/^tsconfig[^/]*\.json$/.test(normalized)) {
    return true;
  }
  if (normalized.startsWith('.github/actions/setup/')) {
    return true;
  }
  if (normalized.startsWith('scripts/')) {
    return true;
  }
  return false;
}

export function isPackagePath(filePath) {
  const normalized = normalizePath(filePath);
  return normalized.startsWith('libs/');
}

export function isWebPath(filePath) {
  const normalized = normalizePath(filePath);
  return (
    normalized === 'vite.config.ts' ||
    normalized.startsWith('apps/web/') ||
    normalized.startsWith('apps/web-e2e/')
  );
}

export function isDocsPath(filePath) {
  const normalized = normalizePath(filePath);
  if (DOCS_EXACT_FILES.has(normalized)) {
    return true;
  }
  const isLibrarySourcePath =
    /^libs\/.+\/src\/.+\.ts$/.test(normalized) && !/\.(?:spec|test|bench)\.ts$/.test(normalized);
  return (
    normalized.startsWith('docs/') ||
    normalized.startsWith('apps/web/src/app/docs/') ||
    normalized.startsWith('apps/web/src/app/demo/') ||
    normalized.startsWith('apps/web/src/app/blog/') ||
    normalized.startsWith('apps/web/public/content/blog/') ||
    /^libs\/[^/]+\/README\.md$/.test(normalized) ||
    /^libs\/[^/]+\/package\.json$/.test(normalized) ||
    /^libs\/[^/]+\/docs-allowlist\.json$/.test(normalized) ||
    /^libs\/.+\/ng-package\.json$/.test(normalized) ||
    isLibrarySourcePath ||
    normalized.startsWith('scripts/verify-')
  );
}

export function classifyCiChanges({ eventName, changedFiles = [] }) {
  if (eventName !== 'pull_request') {
    return {
      run_full: true,
      run_packages: true,
      run_web: true,
      run_docs: true,
    };
  }

  const normalizedFiles = changedFiles.map(normalizePath).filter(Boolean);
  const runFull = normalizedFiles.some(isSharedRootConfigPath);

  if (runFull) {
    return {
      run_full: true,
      run_packages: true,
      run_web: true,
      run_docs: true,
    };
  }

  const runPackages = normalizedFiles.some(isPackagePath);
  const runWeb = normalizedFiles.some(isWebPath);
  const runDocs = normalizedFiles.some(isDocsPath);

  return {
    run_full: false,
    run_packages: runPackages,
    run_web: runWeb,
    run_docs: runDocs,
  };
}

function getChangedFilesFromGit(baseSha, headSha, cwd) {
  const output = execFileSync('git', ['diff', '--name-only', `${baseSha}...${headSha}`], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export async function fetchPullRequestChangedFiles({
  repo,
  prNumber,
  token,
  fetchImpl = fetch,
  apiBaseUrl = 'https://api.github.com',
}) {
  const files = [];
  const maxPages = 30;
  let hasMore = false;

  for (let page = 1; page <= maxPages; page += 1) {
    const url = `${apiBaseUrl}/repos/${repo}/pulls/${prNumber}/files?per_page=100&page=${page}`;
    const headers = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'angular-helpers-ci-changes',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetchImpl(url, { headers });
    if (!response.ok) {
      throw new Error(`GitHub API ${response.status} ${response.statusText} for ${url}`);
    }

    const pageFiles = await response.json();
    if (!Array.isArray(pageFiles) || pageFiles.length === 0) {
      hasMore = false;
      break;
    }

    for (const file of pageFiles) {
      if (file?.filename) {
        files.push(normalizePath(file.filename));
      }
    }

    if (pageFiles.length < 100) {
      hasMore = false;
      break;
    }
    hasMore = true;
  }

  if (hasMore) {
    throw new Error('PR changed file count reached GitHub API pagination limit.');
  }

  return files;
}

const FULL_CI_OUTPUTS = {
  run_full: true,
  run_packages: true,
  run_web: true,
  run_docs: true,
};

export async function detectCiChanges({
  eventName = process.env.EVENT_NAME || 'pull_request',
  baseSha = process.env.BASE_SHA || '',
  headSha = process.env.HEAD_SHA || 'HEAD',
  repo = process.env.GITHUB_REPOSITORY || '',
  token = process.env.GITHUB_TOKEN || '',
  prNumber = Number(process.env.PR_NUMBER || ''),
  fetchImpl = fetch,
  apiBaseUrl = 'https://api.github.com',
  cwd = process.cwd(),
} = {}) {
  if (eventName !== 'pull_request') {
    return classifyCiChanges({ eventName });
  }

  let changedFiles = null;

  if (repo && token && Number.isFinite(prNumber) && prNumber > 0) {
    try {
      changedFiles = await fetchPullRequestChangedFiles({
        repo,
        prNumber,
        token,
        fetchImpl,
        apiBaseUrl,
      });
    } catch (error) {
      console.warn(
        `GitHub API PR file lookup failed (${error instanceof Error ? error.message : String(error)}); trying local git diff.`,
      );
    }
  }

  if (changedFiles === null) {
    if (!baseSha || !headSha) {
      console.warn('Missing BASE_SHA or HEAD_SHA; falling back to full CI run.');
      return { ...FULL_CI_OUTPUTS };
    }

    try {
      changedFiles = getChangedFilesFromGit(baseSha, headSha, cwd);
    } catch (error) {
      console.warn(
        `Change detection failed (${error instanceof Error ? error.message : String(error)}); falling back to full CI run.`,
      );
      return { ...FULL_CI_OUTPUTS };
    }
  }

  return classifyCiChanges({ eventName, changedFiles });
}

function writeGithubOutputs(outputs, outputPath) {
  const lines = [
    `run_full=${String(outputs.run_full)}`,
    `run_packages=${String(outputs.run_packages)}`,
    `run_web=${String(outputs.run_web)}`,
    `run_docs=${String(outputs.run_docs)}`,
  ];

  for (const line of lines) {
    console.log(line);
  }

  if (outputPath) {
    fs.appendFileSync(outputPath, `${lines.join('\n')}\n`, 'utf8');
  }
}

const isDirectExecution =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  const outputs = await detectCiChanges();
  writeGithubOutputs(outputs, process.env.GITHUB_OUTPUT);
}
