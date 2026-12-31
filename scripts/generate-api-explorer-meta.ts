#!/usr/bin/env node
/**
 * Build-time generator for the lightweight API Explorer metadata index.
 *
 * Reads all workspace package documentation datasets and writes only the fields
 * required by API Explorer (`route`, `description` with Markdown backticks
 * stripped, `fnName`, and `apiName`) into a single generated module.
 *
 * Run with: pnpm exec tsx scripts/generate-api-explorer-meta.ts
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { AI_SERVICES } from '../apps/web/src/app/docs/data/ai.data';
import { BROWSER_WEB_APIS_SERVICES } from '../apps/web/src/app/docs/data/browser-web-apis.data';
import { CORE_SERVICES } from '../apps/web/src/app/docs/data/core.data';
import { OPENLAYERS_SERVICES } from '../apps/web/src/app/docs/data/openlayers.data';
import { SCHEMATICS_SERVICES } from '../apps/web/src/app/docs/data/schematics.data';
import { SECURITY_SERVICES } from '../apps/web/src/app/docs/data/security.data';
import { STORAGE_SERVICES } from '../apps/web/src/app/docs/data/storage.data';
import { TESTING_SERVICES } from '../apps/web/src/app/docs/data/testing.data';
import { WORKER_HTTP_ENTRIES } from '../apps/web/src/app/docs/data/worker-http.data';
import { YJS_SERVICES } from '../apps/web/src/app/docs/data/yjs.data';
import type { ServiceDoc } from '../apps/web/src/app/docs/models/doc-meta.model';
import {
  buildApiExplorerMetaFromSources,
  renderApiExplorerMetaModule,
  type ApiExplorerDocMeta,
} from './lib/api-explorer-meta.ts';
import { formatWithOxfmt } from './lib/format-with-oxfmt.ts';

export type { ApiExplorerDocMeta };

export const API_EXPLORER_META_REL_PATH =
  'apps/web/src/app/docs/pages/api-explorer/api-explorer-meta.generated.ts';

export const API_EXPLORER_META_OUTPUT_PATH = path.resolve(
  import.meta.dirname,
  '..',
  API_EXPLORER_META_REL_PATH,
);

const PACKAGE_DOC_SOURCES: readonly { packageId: string; docs: readonly ServiceDoc[] }[] = [
  { packageId: 'core', docs: CORE_SERVICES },
  { packageId: 'browser-web-apis', docs: BROWSER_WEB_APIS_SERVICES },
  { packageId: 'security', docs: SECURITY_SERVICES },
  { packageId: 'worker-http', docs: WORKER_HTTP_ENTRIES },
  { packageId: 'storage', docs: STORAGE_SERVICES },
  { packageId: 'openlayers', docs: OPENLAYERS_SERVICES },
  { packageId: 'yjs', docs: YJS_SERVICES },
  { packageId: 'ai', docs: AI_SERVICES },
  { packageId: 'testing', docs: TESTING_SERVICES },
  { packageId: 'schematics', docs: SCHEMATICS_SERVICES },
];

export function buildApiExplorerMeta(): ApiExplorerDocMeta[] {
  return buildApiExplorerMetaFromSources(PACKAGE_DOC_SOURCES);
}

function main(): void {
  const entries = buildApiExplorerMeta();
  const content = renderApiExplorerMetaModule(entries);
  fs.mkdirSync(path.dirname(API_EXPLORER_META_OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(API_EXPLORER_META_OUTPUT_PATH, content, 'utf8');
  formatWithOxfmt(API_EXPLORER_META_OUTPUT_PATH);
  console.log(
    `✅ Generated ${API_EXPLORER_META_REL_PATH} with ${entries.length} API Explorer metadata entries`,
  );
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  main();
}
