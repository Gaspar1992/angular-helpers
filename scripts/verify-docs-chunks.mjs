/* oxlint-disable no-console */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const rootDir = path.resolve(import.meta.dirname, '..');
const defaultStatsPath = path.join(rootDir, 'dist', 'angular-helpers', 'browser-stats.json');

const RESOLVER_MODULE = 'apps/web/src/app/docs/services/service-detail.resolver.ts';
const DETAIL_COMPONENT_MODULE =
  'apps/web/src/app/docs/feature/unified-service-detail/unified-service-detail.component.ts';
const DOCS_ROUTES_MODULE = 'apps/web/src/app/docs/docs.routes.ts';
const FORBIDDEN_DOCS_ROUTES_MODULES = [
  DETAIL_COMPONENT_MODULE,
  'apps/web/src/app/docs/shared/api-table/docs-api-table.component.ts',
  'apps/web/src/app/docs/utils/stackblitz-providers.ts',
];

function normalizePath(filePath) {
  return String(filePath ?? '').replaceAll('\\', '/');
}

function matchesModule(candidate, target) {
  const normalized = normalizePath(candidate);
  return normalized === target || normalized.endsWith(`/${target}`);
}

export function verifyDocsChunks(stats) {
  const errors = [];
  const inputs = stats?.inputs ?? {};
  const outputs = stats?.outputs ?? {};

  const resolverKey = Object.keys(inputs).find((key) => matchesModule(key, RESOLVER_MODULE));
  if (!resolverKey) {
    errors.push(`Could not locate ${RESOLVER_MODULE} in browser-stats.json inputs.`);
  } else {
    const resolverImports = inputs[resolverKey]?.imports ?? [];
    const staticEdgesToDetail = resolverImports.filter(
      (imp) => imp?.kind !== 'dynamic-import' && matchesModule(imp?.path, DETAIL_COMPONENT_MODULE),
    );
    if (staticEdgesToDetail.length > 0) {
      const kinds = staticEdgesToDetail.map((imp) => imp.kind ?? 'unknown').join(', ');
      errors.push(
        `${RESOLVER_MODULE} has ${staticEdgesToDetail.length} static import edge(s) (${kinds}) to ${DETAIL_COMPONENT_MODULE}. Use top-level "import type" declarations so verbatimModuleSyntax elides the import.`,
      );
    }
  }

  const docsRoutesEntry = Object.entries(outputs).find(([, output]) =>
    matchesModule(output?.entryPoint, DOCS_ROUTES_MODULE),
  );
  if (!docsRoutesEntry) {
    errors.push(
      `Could not locate the output chunk for ${DOCS_ROUTES_MODULE} in browser-stats.json outputs.`,
    );
  } else {
    const [docsRoutesChunk, docsRoutesOutput] = docsRoutesEntry;
    const chunkInputs = Object.keys(docsRoutesOutput?.inputs ?? {});
    for (const forbiddenModule of FORBIDDEN_DOCS_ROUTES_MODULES) {
      if (chunkInputs.some((inputKey) => matchesModule(inputKey, forbiddenModule))) {
        errors.push(
          `${DOCS_ROUTES_MODULE} chunk (${docsRoutesChunk}) unexpectedly bundles ${forbiddenModule}.`,
        );
      }
    }
  }

  const detailChunkEntry = Object.entries(outputs).find(([, output]) =>
    matchesModule(output?.entryPoint, DETAIL_COMPONENT_MODULE),
  );
  if (!detailChunkEntry) {
    errors.push(
      `Could not locate lazy entry chunk for ${DETAIL_COMPONENT_MODULE} in browser-stats.json outputs.`,
    );
  } else {
    const [detailChunkName, detailOutput] = detailChunkEntry;
    const detailInputs = Object.keys(detailOutput?.inputs ?? {});
    if (!detailInputs.some((inputKey) => matchesModule(inputKey, DETAIL_COMPONENT_MODULE))) {
      errors.push(
        `Lazy entry chunk ${detailChunkName} for ${DETAIL_COMPONENT_MODULE} does not contain the component module (collapsed to a stub).`,
      );
    }
  }

  return {
    errors,
    summary: {
      docsRoutesChunk: docsRoutesEntry?.[0] ?? null,
      docsRoutesBytes: docsRoutesEntry?.[1]?.bytes ?? null,
      detailChunk: detailChunkEntry?.[0] ?? null,
      detailBytes: detailChunkEntry?.[1]?.bytes ?? null,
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
  const { errors, summary } = verifyDocsChunks(stats);

  if (summary.docsRoutesChunk && summary.detailChunk) {
    console.log(
      `Docs chunk check: ${summary.docsRoutesChunk} (docs.routes.ts) = ${(summary.docsRoutesBytes / 1024).toFixed(2)} KiB; ${summary.detailChunk} (unified-service-detail.component.ts) = ${(summary.detailBytes / 1024).toFixed(2)} KiB.`,
    );
  }

  if (errors.length > 0) {
    console.error(`\nDocs chunk verification failed with ${errors.length} error(s):`);
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log('Docs chunk verification passed.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
