import * as fs from 'node:fs';
import * as path from 'node:path';

export interface PackageShardInfo {
  readonly shardId: string;
  readonly filePath: string;
  readonly varName: string;
}

export interface ShardRoutableDoc {
  readonly id: string;
  readonly importPath: string;
  readonly category?: string;
}

const EXPORTED_ARRAY_RE =
  /export\s+const\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?::\s*ServiceDoc\[\])?\s*=\s*\[/;

/**
 * Extracts the exported `ServiceDoc[]` variable name from a shard file.
 */
export function extractExportedArrayVarName(content: string, filePath: string): string {
  const match = EXPORTED_ARRAY_RE.exec(content);
  if (!match) {
    throw new Error(`Could not find exported ServiceDoc[] declaration in shard file ${filePath}.`);
  }
  return match[1];
}

/**
 * Detects a shard directory matching `apps/web/src/app/docs/data/<package>/`
 * for a given package data barrel file (`.../<package>.data.ts`).
 *
 * Returns an empty array when the package uses a single monolithic data file.
 */
export function discoverPackageShards(dataFilePath: string): PackageShardInfo[] {
  const resolvedBarrel = path.resolve(dataFilePath);
  const packageId = path.basename(resolvedBarrel, '.data.ts');
  const shardDir = path.join(path.dirname(resolvedBarrel), packageId);

  if (!fs.existsSync(shardDir) || !fs.statSync(shardDir).isDirectory()) {
    return [];
  }

  const entries = fs
    .readdirSync(shardDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.data.ts'))
    .sort((a, b) => a.name.localeCompare(b.name));

  return entries.map((entry) => {
    const filePath = path.join(shardDir, entry.name);
    const content = fs.readFileSync(filePath, 'utf8');
    return {
      shardId: entry.name.slice(0, -'.data.ts'.length),
      filePath,
      varName: extractExportedArrayVarName(content, filePath),
    };
  });
}

function resolveEntryPointSubpath(packageId: string, importPath: string): string | null {
  const prefix = `@angular-helpers/${packageId}`;
  if (importPath === prefix) {
    return 'root';
  }
  if (importPath.startsWith(`${prefix}/`)) {
    const subpath = importPath.slice(prefix.length + 1);
    return subpath || 'root';
  }
  return null;
}

/**
 * Resolves the target shard ID for a `ServiceDoc` entry.
 *
 * 1. Existing IDs always preserve their current shard membership.
 * 2. For entry-point-sharded packages (those with a `root` shard), newly
 *    discovered entries route by secondary entry-point subpath (or `root`).
 * 3. For category-sharded packages (those without a `root` shard, such as
 *    `browser-web-apis`), newly discovered entries route by `category`.
 * 4. Falls back to `root` when available, otherwise throws if no matching shard exists.
 */
export function resolveShardForEntry(
  packageId: string,
  entry: ShardRoutableDoc,
  availableShardIds: readonly string[],
  existingShardById?: ReadonlyMap<string, string>,
): string {
  if (availableShardIds.length === 0) {
    throw new Error(`No shards available for package "${packageId}".`);
  }

  const shardSet = new Set(availableShardIds);

  const existingShard = existingShardById?.get(entry.id);
  if (existingShard && shardSet.has(existingShard)) {
    return existingShard;
  }

  const isEntryPointSharded = shardSet.has('root');
  const subpath = resolveEntryPointSubpath(packageId, entry.importPath);
  const category = typeof entry.category === 'string' ? entry.category.trim() : '';

  if (isEntryPointSharded) {
    if (subpath && shardSet.has(subpath)) {
      return subpath;
    }
    if (category && shardSet.has(category)) {
      return category;
    }
    return 'root';
  }

  if (category && shardSet.has(category)) {
    return category;
  }
  if (subpath && shardSet.has(subpath)) {
    return subpath;
  }

  throw new Error(
    `Could not route "${entry.id}" in @angular-helpers/${packageId} (importPath="${entry.importPath}", category="${category || 'none'}") to any shard (${availableShardIds.join(', ')}).`,
  );
}

/**
 * Partitions merged `ServiceDoc` entries back into their target shards,
 * preserving each shard's existing element order and appending newly discovered
 * entries to their routed shard.
 */
export function partitionServicesByShard<T extends ShardRoutableDoc>(
  packageId: string,
  shards: readonly PackageShardInfo[],
  existingByShard: ReadonlyMap<string, readonly T[]>,
  mergedServices: readonly T[],
): Map<string, T[]> {
  const shardIds = shards.map((shard) => shard.shardId);
  const existingShardById = new Map<string, string>();
  const buckets = new Map<string, T[]>();

  for (const shardId of shardIds) {
    buckets.set(shardId, []);
    for (const existing of existingByShard.get(shardId) ?? []) {
      existingShardById.set(existing.id, shardId);
    }
  }

  const mergedById = new Map(mergedServices.map((service) => [service.id, service]));
  const placedIds = new Set<string>();

  // Preserve exact per-shard ordering for all existing entries first
  for (const shardId of shardIds) {
    const bucket = buckets.get(shardId)!;
    for (const existing of existingByShard.get(shardId) ?? []) {
      const updated = mergedById.get(existing.id);
      if (updated) {
        bucket.push(updated);
        placedIds.add(existing.id);
      }
    }
  }

  // Route any newly discovered entries to their matching shard
  for (const service of mergedServices) {
    if (placedIds.has(service.id)) {
      continue;
    }
    const targetShard = resolveShardForEntry(packageId, service, shardIds, existingShardById);
    buckets.get(targetShard)!.push(service);
    placedIds.add(service.id);
  }

  return buckets;
}
