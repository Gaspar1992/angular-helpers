import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  checkNoStaticImportEdge,
  matchesModule,
  runChunkVerificationCli,
} from './lib/chunk-stats-verifier.mjs';

const RESOLVER_MODULE = 'apps/web/src/app/docs/services/service-detail.resolver.ts';
const DETAIL_COMPONENT_MODULE =
  'apps/web/src/app/docs/feature/unified-service-detail/unified-service-detail.component.ts';
const DOCS_ROUTES_MODULE = 'apps/web/src/app/docs/docs.routes.ts';
const FORBIDDEN_DOCS_ROUTES_MODULES = [
  DETAIL_COMPONENT_MODULE,
  'apps/web/src/app/docs/shared/api-table/docs-api-table.component.ts',
  'apps/web/src/app/docs/utils/stackblitz-providers.ts',
];

export function verifyDocsChunks(stats) {
  const errors = [];
  const inputs = stats?.inputs ?? {};
  const outputs = stats?.outputs ?? {};

  errors.push(
    ...checkNoStaticImportEdge(inputs, {
      sourceModule: RESOLVER_MODULE,
      targetModule: DETAIL_COMPONENT_MODULE,
      remediation:
        'Use top-level "import type" declarations so verbatimModuleSyntax elides the import.',
    }),
  );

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

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runChunkVerificationCli({
    label: 'Docs chunk verification',
    verify: verifyDocsChunks,
    formatSummary: (summary) =>
      summary.docsRoutesChunk && summary.detailChunk
        ? `Docs chunk check: ${summary.docsRoutesChunk} (docs.routes.ts) = ${(summary.docsRoutesBytes / 1024).toFixed(2)} KiB; ${summary.detailChunk} (unified-service-detail.component.ts) = ${(summary.detailBytes / 1024).toFixed(2)} KiB.`
        : null,
  });
}
