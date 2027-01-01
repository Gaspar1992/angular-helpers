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

import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  buildApiExplorerMetaByPackageFromSources,
  buildApiExplorerMetaFromSources,
  renderApiExplorerMetaBarrelModule,
  renderApiExplorerMetaShardModule,
  type ApiExplorerDocMeta,
} from './lib/api-explorer-meta.ts';
import { PACKAGE_DOC_DATASETS } from './lib/docs-datasets.ts';
import { writeFileIfChangedFormatted } from './lib/format-with-oxfmt.ts';

export type { ApiExplorerDocMeta };

export const API_EXPLORER_META_REL_PATH =
  'apps/web/src/app/docs/pages/api-explorer/api-explorer-meta.generated.ts';

export const API_EXPLORER_META_OUTPUT_PATH = path.resolve(
  import.meta.dirname,
  '..',
  API_EXPLORER_META_REL_PATH,
);

export const API_EXPLORER_META_SHARDS_REL_DIR =
  'apps/web/src/app/docs/pages/api-explorer/api-explorer-meta';

export const API_EXPLORER_META_SHARDS_OUTPUT_DIR = path.resolve(
  import.meta.dirname,
  '..',
  API_EXPLORER_META_SHARDS_REL_DIR,
);

export const API_EXPLORER_META_PACKAGE_IDS: readonly string[] = PACKAGE_DOC_DATASETS.map(
  ({ packageId }) => packageId,
);

export function getApiExplorerMetaShardRelPath(packageId: string): string {
  return `${API_EXPLORER_META_SHARDS_REL_DIR}/${packageId}.generated.ts`;
}

export function getApiExplorerMetaShardOutputPath(packageId: string): string {
  return path.resolve(API_EXPLORER_META_SHARDS_OUTPUT_DIR, `${packageId}.generated.ts`);
}

export function buildApiExplorerMetaByPackage(): Record<string, ApiExplorerDocMeta[]> {
  return buildApiExplorerMetaByPackageFromSources(PACKAGE_DOC_DATASETS);
}

export function buildApiExplorerMeta(): ApiExplorerDocMeta[] {
  return buildApiExplorerMetaFromSources(PACKAGE_DOC_DATASETS);
}

function main(): void {
  const byPackage = buildApiExplorerMetaByPackage();
  let totalEntries = 0;
  let updatedShards = 0;

  for (const packageId of API_EXPLORER_META_PACKAGE_IDS) {
    const entries = byPackage[packageId];
    totalEntries += entries.length;
    const shardPath = getApiExplorerMetaShardOutputPath(packageId);
    const shardContent = renderApiExplorerMetaShardModule(packageId, entries);
    if (writeFileIfChangedFormatted(shardPath, shardContent)) {
      updatedShards += 1;
    }
  }

  const barrelContent = renderApiExplorerMetaBarrelModule(API_EXPLORER_META_PACKAGE_IDS);
  const barrelUpdated = writeFileIfChangedFormatted(API_EXPLORER_META_OUTPUT_PATH, barrelContent);

  console.log(
    `✅ Generated ${API_EXPLORER_META_SHARDS_REL_DIR} (${API_EXPLORER_META_PACKAGE_IDS.length} package shards, ${updatedShards} updated; barrel ${barrelUpdated ? 'updated' : 'unchanged'}) with ${totalEntries} API Explorer metadata entries`,
  );
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  main();
}
