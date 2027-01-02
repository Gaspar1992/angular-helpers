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

export function classifyCiChanges({ eventName, changedFiles = [], affectedProjects = [] }) {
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

  const runPackages = affectedProjects.some((project) =>
    project.trim().startsWith('@angular-helpers/'),
  );
  const runWeb = normalizedFiles.some(isWebPath);
  const runDocs = normalizedFiles.some(isDocsPath);

  return {
    run_full: false,
    run_packages: runPackages,
    run_web: runWeb,
    run_docs: runDocs,
  };
}

function getChangedFiles(baseSha, headSha, cwd) {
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

function getAffectedProjects(baseSha, headSha, cwd) {
  const output = execFileSync(
    'pnpm',
    ['nx', 'show', 'projects', '--affected', `--base=${baseSha}`, `--head=${headSha}`],
    {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, NX_DAEMON: 'false' },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function detectCiChanges({
  eventName = process.env.EVENT_NAME || 'pull_request',
  baseSha = process.env.BASE_SHA || '',
  headSha = process.env.HEAD_SHA || 'HEAD',
  cwd = process.cwd(),
} = {}) {
  if (eventName !== 'pull_request') {
    return classifyCiChanges({ eventName });
  }

  if (!baseSha || !headSha) {
    console.warn('Missing BASE_SHA or HEAD_SHA; falling back to full CI run.');
    return {
      run_full: true,
      run_packages: true,
      run_web: true,
      run_docs: true,
    };
  }

  try {
    const changedFiles = getChangedFiles(baseSha, headSha, cwd);
    const preliminary = classifyCiChanges({
      eventName,
      changedFiles,
      affectedProjects: [],
    });

    if (preliminary.run_full) {
      return preliminary;
    }

    const affectedProjects = getAffectedProjects(baseSha, headSha, cwd);
    return classifyCiChanges({
      eventName,
      changedFiles,
      affectedProjects,
    });
  } catch (error) {
    console.warn(
      `Change detection failed (${error instanceof Error ? error.message : String(error)}); falling back to full CI run.`,
    );
    return {
      run_full: true,
      run_packages: true,
      run_web: true,
      run_docs: true,
    };
  }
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
  const outputs = detectCiChanges();
  writeGithubOutputs(outputs, process.env.GITHUB_OUTPUT);
}
