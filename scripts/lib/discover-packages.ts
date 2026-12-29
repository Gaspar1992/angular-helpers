import * as fs from 'node:fs';
import * as path from 'node:path';
import { findNgPackages } from './ts-package-helpers.ts';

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

const CANONICAL_PACKAGE_ORDER: readonly string[] = [
  'core',
  'browser-web-apis',
  'security',
  'worker-http',
  'storage',
  'openlayers',
  'yjs',
  'ai',
  'testing',
  'schematics',
];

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
  const libsDir = path.resolve(rootDir, 'libs');
  if (!fs.existsSync(libsDir)) {
    return [];
  }

  const dirs = fs
    .readdirSync(libsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  const discovered: DiscoveredPackage[] = [];

  for (const id of dirs) {
    const libDir = path.join(libsDir, id);
    const pkgJsonPath = path.join(libDir, 'package.json');
    if (!fs.existsSync(pkgJsonPath)) continue;

    const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf-8')) as {
      name?: string;
      version?: string;
      description?: string;
      homepage?: string;
      private?: boolean;
      peerDependencies?: Record<string, string>;
    };

    if (pkgJson.private === true || typeof pkgJson.name !== 'string') {
      continue;
    }

    const npmPackage = pkgJson.name;
    const peerRange =
      pkgJson.peerDependencies?.['@angular/core'] ??
      pkgJson.peerDependencies?.['@angular-devkit/core'] ??
      null;
    const { hasNgPackage, entryPoints } = discoverLibraryEntryPoints(rootDir, libDir, npmPackage);
    const varName = DATA_VAR_NAME_OVERRIDES[id] ?? `${toConstantCase(id)}_SERVICES`;

    discovered.push({
      id,
      npmPackage,
      version: pkgJson.version ?? '0.0.0',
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

  const orderIndex = new Map(CANONICAL_PACKAGE_ORDER.map((id, idx) => [id, idx]));
  discovered.sort((a, b) => {
    const ai = orderIndex.get(a.id) ?? Number.MAX_SAFE_INTEGER;
    const bi = orderIndex.get(b.id) ?? Number.MAX_SAFE_INTEGER;
    return ai !== bi ? ai - bi : a.id.localeCompare(b.id);
  });

  return discovered;
}
