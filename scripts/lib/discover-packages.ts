import * as fs from 'node:fs';
import * as path from 'node:path';
import { findNgPackages } from './ts-package-helpers.ts';
import { discoverWorkspacePackages } from './workspace-packages.mjs';

export interface DiscoveredEntryPoint {
  readonly subpath: string;
  readonly importPath: string;
  readonly entryFile: string;
}

export interface DiscoveredPackage {
  readonly id: string;
  readonly npmPackage: string;
  readonly version: string;
  readonly description: string;
  readonly homepage: string;
  readonly docsRoute: string;
  readonly libRoot: string;
  readonly peerRange: string | null;
  readonly angularRange: string | null;
  readonly hasNgPackage: boolean;
  readonly entryPoints: readonly DiscoveredEntryPoint[];
  readonly dataFile: string;
  readonly varName: string;
}

const DATA_VAR_NAME_OVERRIDES: Readonly<Record<string, string>> = {
  'worker-http': 'WORKER_HTTP_ENTRIES',
};

function toConstantCase(id: string): string {
  return id.replace(/-/g, '_').toUpperCase();
}

function formatAngularRange(peerRange: string | null): string | null {
  if (!peerRange) return null;
  const majors = new Set<number>();
  for (const match of peerRange.matchAll(/(?:^|[\s|^~>=<])(\d+)\.\d+\.\d+/g)) {
    majors.add(Number(match[1]));
  }
  if (majors.size === 0) return null;
  const sorted = [...majors].sort((a, b) => a - b);
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  return min === max ? `Angular v${min}` : `Angular v${min}–v${max}`;
}

function discoverLibraryEntryPoints(
  rootDir: string,
  libDir: string,
  npmPackage: string,
): { hasNgPackage: boolean; entryPoints: DiscoveredEntryPoint[] } {
  const ngPkgFiles = findNgPackages(libDir, ['node_modules', 'dist', 'coverage', 'test']).sort();
  if (ngPkgFiles.length === 0) {
    return { hasNgPackage: false, entryPoints: [] };
  }

  const entryPoints: DiscoveredEntryPoint[] = [];
  for (const fullPath of ngPkgFiles) {
    const cfg = JSON.parse(fs.readFileSync(fullPath, 'utf-8')) as {
      lib?: { entryFile?: string };
    };
    const entryRel = cfg.lib?.entryFile;
    if (!entryRel) continue;
    const entryDir = path.dirname(fullPath);
    const entryFileAbs = path.resolve(entryDir, entryRel);
    const subPath = path.relative(libDir, entryDir).replace(/\\/g, '/');
    const importPath = subPath ? `${npmPackage}/${subPath}` : npmPackage;
    entryPoints.push({
      subpath: subPath || '.',
      importPath,
      entryFile: path.relative(rootDir, entryFileAbs).replace(/\\/g, '/'),
    });
  }

  entryPoints.sort((a, b) => {
    if (a.subpath === '.') return -1;
    if (b.subpath === '.') return 1;
    return a.importPath.localeCompare(b.importPath);
  });

  return { hasNgPackage: true, entryPoints };
}

/**
 * Scans `libs/*\/package.json` and `ng-package.json` manifests to discover all publishable
 * `@angular-helpers/*` packages in the workspace.
 */
export function discoverPublishablePackages(rootDir = process.cwd()): DiscoveredPackage[] {
  const { all } = discoverWorkspacePackages(rootDir, { sortByCanonicalOrder: true });
  const discovered: DiscoveredPackage[] = [];

  for (const pkg of all) {
    if (typeof pkg.name !== 'string') {
      continue;
    }

    const id = pkg.slug;
    const npmPackage = pkg.name;
    const pkgJson = pkg.manifest as {
      description?: string;
      homepage?: string;
      peerDependencies?: Record<string, string>;
    };
    const peerRange =
      pkgJson.peerDependencies?.['@angular/core'] ??
      pkgJson.peerDependencies?.['@angular-devkit/core'] ??
      null;
    const { hasNgPackage, entryPoints } = discoverLibraryEntryPoints(
      rootDir,
      pkg.libDir,
      npmPackage,
    );
    const varName = DATA_VAR_NAME_OVERRIDES[id] ?? `${toConstantCase(id)}_SERVICES`;

    discovered.push({
      id,
      npmPackage,
      version: pkg.version ?? '0.0.0',
      description: pkgJson.description ?? '',
      homepage: pkgJson.homepage ?? `https://gaspar1992.github.io/angular-helpers/docs/${id}`,
      docsRoute: `/docs/${id}`,
      libRoot: `libs/${id}`,
      peerRange,
      angularRange: formatAngularRange(peerRange),
      hasNgPackage,
      entryPoints,
      dataFile: `apps/web/src/app/docs/data/${id}.data.ts`,
      varName,
    });
  }

  return discovered;
}
