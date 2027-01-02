import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  checkNoStaticImportEdge,
  matchesModule,
  normalizePath,
  runChunkVerificationCli,
} from './lib/chunk-stats-verifier.mjs';

const MAIN_ENTRY_MODULE = 'apps/web/src/main.ts';
const LOCALE_SERVICE_MODULE = 'apps/web/src/app/core/services/locale.service.ts';
const BLOG_POSTS_MODULE = 'apps/web/src/app/blog/config/posts.data.ts';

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

  errors.push(
    ...checkNoStaticImportEdge(inputs, {
      sourceModule: LOCALE_SERVICE_MODULE,
      targetModule: BLOG_POSTS_MODULE,
      remediation: 'Register blog locale metadata from the lazy blog routes instead.',
    }),
  );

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

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runChunkVerificationCli({
    label: 'Initial chunk verification',
    verify: verifyInitialChunks,
    formatSummary: (summary) =>
      summary.mainChunk && summary.mainBytes !== null
        ? `Initial chunk check: ${summary.mainChunk} (main.ts) = ${(summary.mainBytes / 1024).toFixed(2)} KiB; posts.data.ts lazy chunks = ${summary.lazyBlogPostsChunks.join(', ') || 'none'}.`
        : null,
  });
}
