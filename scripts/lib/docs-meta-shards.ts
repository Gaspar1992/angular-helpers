import * as fs from 'node:fs';
import * as path from 'node:path';

export interface PackageShardDescriptor {
  readonly shardKey: string;
  readonly filePath: string;
  readonly varName: string;
}

export interface RoutableServiceDoc {
  readonly id: string;
  readonly importPath: string;
  readonly category?: string;
}

const EXPORTED_ARRAY_RE = /export\s+const\s+([A-Z0-9_]+)(?:\s*:\s*ServiceDoc\[\])?\s*=\s*\[/;

/**
 * Extracts the exported `ServiceDoc[]` array constant name from a shard or dataset file.
 */
export function extractExportedArrayVarName(content: string): string | null {
  const match = EXPORTED_ARRAY_RE.exec(content);
  return match?.[1] ?? null;
}

/**
 * Discovers shard files under `apps/web/src/app/docs/data/<pkgName>/*.data.ts`
 * relative to the package's barrel `dataFilePath`.
 *
 * Returns an empty array for single-file (non-sharded) packages.
 */
export function discoverPackageShards(
  dataFilePath: string,
  pkgName: string,
): PackageShardDescriptor[] {
  const shardDir = path.join(path.dirname(dataFilePath), pkgName);
  if (!fs.existsSync(shardDir) || !fs.statSync(shardDir).isDirectory()) {
    return [];
  }

  const entries = fs
    .readdirSync(shardDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.data.ts'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  const shards: PackageShardDescriptor[] = [];
  for (const fileName of entries) {
    const filePath = path.join(shardDir, fileName);
    const content = fs.readFileSync(filePath, 'utf-8');
    const varName = extractExportedArrayVarName(content);
    if (!varName) {
      throw new Error(`Could not find exported ServiceDoc[] declaration in shard file ${filePath}`);
    }
    shards.push({
      shardKey: fileName.slice(0, -'.data.ts'.length),
      filePath,
      varName,
    });
  }

  return shards;
}

/**
 * Resolves the target shard key for a newly discovered `ServiceDoc`.
 *
 * Resolution order:
 * 1. Matching secondary entry point subpath (`@angular-helpers/<pkg>/<subpath>`).
 * 2. Matching `service.category` (used by category-sharded packages such as `browser-web-apis`).
 * 3. Root entry point (`@angular-helpers/<pkg>`) routed to `root` when present.
 * 4. Deterministic fallback (`root` -> `system` -> first available shard key).
 */
export function resolveShardKeyForService(
  pkgName: string,
  service: RoutableServiceDoc,
  availableShardKeys: readonly string[],
): string {
  if (availableShardKeys.length === 0) {
    throw new Error(`No shards available for package "${pkgName}"`);
  }

  const shardSet = new Set(availableShardKeys);
  const rootImportPath = `@angular-helpers/${pkgName}`;
  const secondaryPrefix = `${rootImportPath}/`;

  if (service.importPath.startsWith(secondaryPrefix)) {
    const subpathKey = service.importPath.slice(secondaryPrefix.length).replace(/\//g, '-');
    if (shardSet.has(subpathKey)) {
      return subpathKey;
    }
  }

  if (service.category && shardSet.has(service.category)) {
    return service.category;
  }

  if (service.importPath === rootImportPath && shardSet.has('root')) {
    return 'root';
  }

  if (shardSet.has('root')) {
    return 'root';
  }

  if (shardSet.has('system')) {
    return 'system';
  }

  return availableShardKeys[0];
}

/**
 * Partitions merged services into per-shard arrays, preserving existing shard
 * membership for known `ServiceDoc` IDs and routing newly discovered entries
 * to their matching entry-point or category shard.
 */
export function partitionServicesIntoShards<T extends RoutableServiceDoc>(
  pkgName: string,
  services: readonly T[],
  shards: readonly PackageShardDescriptor[],
  existingIdToShardKey: ReadonlyMap<string, string>,
): Map<string, T[]> {
  const availableShardKeys = shards.map((shard) => shard.shardKey);
  const buckets = new Map<string, T[]>();
  for (const key of availableShardKeys) {
    buckets.set(key, []);
  }

  for (const service of services) {
    const existingShardKey = existingIdToShardKey.get(service.id);
    const targetShardKey =
      existingShardKey && buckets.has(existingShardKey)
        ? existingShardKey
        : resolveShardKeyForService(pkgName, service, availableShardKeys);
    buckets.get(targetShardKey)!.push(service);
  }

  return buckets;
}
