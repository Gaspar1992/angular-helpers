/* oxlint-disable no-console */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const rootDir = path.resolve(import.meta.dirname, '..');
const defaultStatsPath = path.join(rootDir, 'dist', 'angular-helpers', 'browser-stats.json');

const MAIN_ENTRY_MODULE = 'apps/web/src/main.ts';
const LOCALE_SERVICE_MODULE = 'apps/web/src/app/core/services/locale.service.ts';
const BLOG_POSTS_MODULE = 'apps/web/src/app/blog/config/posts.data.ts';

function normalizePath(filePath) {
  return String(filePath ?? '').replaceAll('\\', '/');
}

function matchesModule(candidate, target) {
  const normalized = normalizePath(candidate);
  return normalized === target || normalized.endsWith(`/${target}`);
}

function collectReachableStaticChunks(outputs, entryChunkName) {
  const visited = new Set();
  const queue = [entryChunkName];

  while (queue.length > 0) {
    const chunkName = queue.shift();
    if (!chunkName || visited.has(chunkName)) {
      continue;
    }
    visited.add(chunkName);

    const chunkOutput = outputs[chunkName];
    for (const imp of chunkOutput?.imports ?? []) {
      if (imp?.kind === 'dynamic-import') {
        continue;
      }
      const targetChunk = normalizePath(imp?.path);
      if (targetChunk && outputs[targetChunk] && !visited.has(targetChunk)) {
        queue.push(targetChunk);
      }
    }
  }

  return visited;
}

export function verifyInitialChunks(stats) {
  const errors = [];
  const inputs = stats?.inputs ?? {};
  const outputs = stats?.outputs ?? {};

  const localeKey = Object.keys(inputs).find((key) => matchesModule(key, LOCALE_SERVICE_MODULE));
  if (!localeKey) {
    errors.push(`Could not locate ${LOCALE_SERVICE_MODULE} in browser-stats.json inputs.`);
  } else {
    const localeImports = inputs[localeKey]?.imports ?? [];
    const staticEdgesToBlogPosts = localeImports.filter(
      (imp) => imp?.kind !== 'dynamic-import' && matchesModule(imp?.path, BLOG_POSTS_MODULE),
    );
    if (staticEdgesToBlogPosts.length > 0) {
      const kinds = staticEdgesToBlogPosts.map((imp) => imp.kind ?? 'unknown').join(', ');
      errors.push(
        `${LOCALE_SERVICE_MODULE} has ${staticEdgesToBlogPosts.length} static import edge(s) (${kinds}) to ${BLOG_POSTS_MODULE}. Register blog locale metadata from the lazy blog routes instead.`,
      );
    }
  }

  const mainChunkEntry = Object.entries(outputs).find(([, output]) =>
    matchesModule(output?.entryPoint, MAIN_ENTRY_MODULE),
  );
  let initialChunks = new Set();
  if (!mainChunkEntry) {
    errors.push(
      `Could not locate the initial main bundle chunk for ${MAIN_ENTRY_MODULE} in browser-stats.json outputs.`,
    );
  } else {
    const [mainChunkName] = mainChunkEntry;
    initialChunks = collectReachableStaticChunks(outputs, mainChunkName);
    for (const chunkName of initialChunks) {
      const chunkInputs = Object.keys(outputs[chunkName]?.inputs ?? {});
      if (chunkInputs.some((inputKey) => matchesModule(inputKey, BLOG_POSTS_MODULE))) {
        errors.push(
          `Initial bundle chunk (${chunkName}) unexpectedly bundles ${BLOG_POSTS_MODULE}. Keep blog catalog metadata behind lazy blog/search chunks.`,
        );
      }
    }
  }

  const lazyBlogPostsChunks = Object.entries(outputs)
    .filter(
      ([chunkName, output]) =>
        !initialChunks.has(chunkName) &&
        Object.keys(output?.inputs ?? {}).some((inputKey) =>
          matchesModule(inputKey, BLOG_POSTS_MODULE),
        ),
    )
    .map(([chunkName]) => chunkName);

  if (lazyBlogPostsChunks.length === 0) {
    errors.push(
      `Could not locate ${BLOG_POSTS_MODULE} in any lazy browser chunk in browser-stats.json outputs.`,
    );
  }

  return {
    errors,
    summary: {
      mainChunk: mainChunkEntry?.[0] ?? null,
      mainBytes: mainChunkEntry?.[1]?.bytes ?? null,
      lazyBlogPostsChunks,
    },
  };
}

function parseStatsPath(argv) {
  const statsFlagIndex = argv.indexOf('--stats');
  if (statsFlagIndex !== -1 && argv[statsFlagIndex + 1]) {
    return path.resolve(argv[statsFlagIndex + 1]);
  }
  return defaultStatsPath;
}

function main() {
  const statsPath = parseStatsPath(process.argv.slice(2));
  if (!fs.existsSync(statsPath)) {
    console.error(
      `Browser stats file not found at ${statsPath}. Run "pnpm nx build web --configuration production --stats-json" first.`,
    );
    process.exit(1);
  }

  const stats = JSON.parse(fs.readFileSync(statsPath, 'utf8'));
  const { errors, summary } = verifyInitialChunks(stats);

  if (summary.mainChunk && summary.mainBytes !== null) {
    console.log(
      `Initial chunk check: ${summary.mainChunk} (main.ts) = ${(summary.mainBytes / 1024).toFixed(2)} KiB; posts.data.ts lazy chunks = ${summary.lazyBlogPostsChunks.join(', ') || 'none'}.`,
    );
  }

  if (errors.length > 0) {
    console.error(`\nInitial chunk verification failed with ${errors.length} error(s):`);
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log('Initial chunk verification passed.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
