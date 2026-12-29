#!/usr/bin/env node
/**
 * Package Metadata Generator
 *
 * This script generates metadata from actual TypeScript entry-point exports,
 * ensuring documentation stays in sync with the library implementation.
 *
 * Run: pnpm run generate:metadata
 *
 * Generates: apps/web/src/app/core/config/packages.generated.ts
 */

/* oxlint-disable no-console */

import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { findNgPackages, isRuntimeSymbol } from './lib/ts-package-helpers.ts';

export interface PackageMetadata {
  serviceCount: number;
  injectFnCount: number;
  experimentalServiceCount: number;
  services: string[];
  injectFunctions: string[];
  experimentalServices: string[];
  version: string;
  nextVersion: string | null;
}

export const PACKAGE_METADATA_REL_PATH = 'apps/web/src/app/core/config/packages.generated.ts';

export const PACKAGE_METADATA_OUTPUT_PATH = path.resolve(
  import.meta.dirname,
  '..',
  PACKAGE_METADATA_REL_PATH,
);

const INTERNAL_INJECT_HELPERS: ReadonlySet<string> = new Set(['injectIsBrowser']);

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  isPrerelease: boolean;
  raw: string;
}

function parseSemver(version: string): ParsedSemver | null {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/.exec(version.trim());
  if (!match) {
    return null;
  }

  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    isPrerelease: Boolean(match[4]),
    raw: version.trim(),
  };
}

function compareSemverDesc(a: ParsedSemver, b: ParsedSemver): number {
  if (a.major !== b.major) return b.major - a.major;
  if (a.minor !== b.minor) return b.minor - a.minor;
  if (a.patch !== b.patch) return b.patch - a.patch;
  if (a.isPrerelease !== b.isPrerelease) return a.isPrerelease ? 1 : -1;
  return 0;
}

function getLatestStableGitTagVersion(): string | null {
  try {
    const raw = execFileSync('git', ['tag', '--list', '@angular-helpers/*'], {
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const stableVersions: ParsedSemver[] = [];
    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      const idx = trimmed.lastIndexOf('@');
      if (idx === -1) continue;
      const parsed = parseSemver(trimmed.slice(idx + 1));
      if (parsed && !parsed.isPrerelease && parsed.major >= 20) {
        stableVersions.push(parsed);
      }
    }
    stableVersions.sort(compareSemverDesc);
    return stableVersions[0]?.raw ?? null;
  } catch {
    return null;
  }
}

function getWorkspaceReleaseVersions(libsDir: string): {
  version: string;
  nextVersion: string | null;
} {
  if (!fs.existsSync(libsDir)) {
    return { version: 'unknown', nextVersion: null };
  }

  const versions: ParsedSemver[] = [];
  for (const entry of fs.readdirSync(libsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue;
    }

    const pkgPath = path.join(libsDir, entry.name, 'package.json');
    if (!fs.existsSync(pkgPath)) {
      continue;
    }

    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as { version?: unknown };
    if (typeof pkg.version !== 'string') {
      continue;
    }

    const parsed = parseSemver(pkg.version);
    if (parsed) {
      versions.push(parsed);
    }
  }

  versions.sort(compareSemverDesc);
  const highestStablePkg = versions.find((v) => !v.isPrerelease && v.major >= 20);
  const highestPrerelease = versions.find((v) => v.isPrerelease && v.major >= 20);

  let version = highestStablePkg?.raw ?? getLatestStableGitTagVersion();
  if (!version) {
    if (highestPrerelease) {
      version = `${highestPrerelease.major}.${Math.max(0, highestPrerelease.minor - 1)}.0`;
    } else {
      version = versions[0]?.raw ?? 'unknown';
    }
  }

  const stableParsed = parseSemver(version);
  const nextVersion =
    highestPrerelease && (!stableParsed || compareSemverDesc(highestPrerelease, stableParsed) < 0)
      ? highestPrerelease.raw
      : null;

  return { version, nextVersion };
}

function resolveAliasedSymbol(checker: ts.TypeChecker, sym: ts.Symbol): ts.Symbol {
  let resolved = sym;
  const seen = new Set<ts.Symbol>([resolved]);
  while (resolved.flags & ts.SymbolFlags.Alias) {
    const next = checker.getAliasedSymbol(resolved);
    if (!next || next === resolved || seen.has(next)) break;
    seen.add(next);
    resolved = next;
  }
  return resolved;
}

function isConcreteClassSymbol(symbol: ts.Symbol): boolean {
  if ((symbol.flags & ts.SymbolFlags.Class) === 0) {
    return false;
  }
  const declarations = symbol.getDeclarations() ?? [];
  return !declarations.some(
    (decl) =>
      ts.isClassDeclaration(decl) &&
      decl.modifiers?.some((mod) => mod.kind === ts.SyntaxKind.AbstractKeyword),
  );
}

function isFunctionSymbol(symbol: ts.Symbol): boolean {
  return (symbol.flags & ts.SymbolFlags.Function) !== 0;
}

export function buildPackageMetadata(
  rootDir = path.resolve(import.meta.dirname, '..'),
): PackageMetadata {
  const libsDir = path.join(rootDir, 'libs');
  const browserWebApisDir = path.join(libsDir, 'browser-web-apis');

  const configPath = path.join(rootDir, 'tsconfig.json');
  const configFile = ts.readConfigFile(configPath, ts.sys.readFile);
  const parsedConfig = ts.parseJsonConfigFileContent(configFile.config, ts.sys, rootDir);

  const entryPoints: Array<{ entryPoint: string; file: string }> = [];
  for (const pkgPath of findNgPackages(browserWebApisDir).sort()) {
    const cfg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as { lib?: { entryFile?: string } };
    const entryRel = cfg.lib?.entryFile;
    if (!entryRel) continue;
    const entryAbs = path.resolve(path.dirname(pkgPath), entryRel);
    const relDir =
      path.relative(browserWebApisDir, path.dirname(pkgPath)).replace(/\\/g, '/') || '.';
    entryPoints.push({ entryPoint: relDir, file: entryAbs });
  }

  const program = ts.createProgram(
    entryPoints.map((ep) => ep.file),
    {
      ...parsedConfig.options,
      noEmit: true,
      skipLibCheck: true,
    },
  );
  const checker = program.getTypeChecker();

  const primaryServiceSet = new Set<string>();
  const experimentalServiceSet = new Set<string>();
  const injectFunctionSet = new Set<string>();

  for (const ep of entryPoints) {
    const sourceFile = program.getSourceFile(ep.file);
    if (!sourceFile) continue;

    const moduleSymbol = checker.getSymbolAtLocation(sourceFile);
    if (!moduleSymbol) continue;

    const isExperimentalEntryPoint = ep.entryPoint === 'experimental';

    for (const exp of checker.getExportsOfModule(moduleSymbol)) {
      if (!isRuntimeSymbol(checker, exp)) continue;

      const symbolName = exp.getName();
      const resolved = resolveAliasedSymbol(checker, exp);

      if (symbolName.endsWith('Service') && isConcreteClassSymbol(resolved)) {
        if (isExperimentalEntryPoint) {
          experimentalServiceSet.add(symbolName);
        } else {
          primaryServiceSet.add(symbolName);
        }
      } else if (
        symbolName.startsWith('inject') &&
        isFunctionSymbol(resolved) &&
        !INTERNAL_INJECT_HELPERS.has(symbolName)
      ) {
        injectFunctionSet.add(symbolName);
      }
    }
  }

  const experimentalServices = [...experimentalServiceSet].sort();
  const services = [...primaryServiceSet]
    .filter((name) => !experimentalServiceSet.has(name))
    .sort();
  const injectFunctions = [...injectFunctionSet].sort();

  const { version, nextVersion } = getWorkspaceReleaseVersions(libsDir);

  return {
    serviceCount: services.length + experimentalServices.length,
    injectFnCount: injectFunctions.length,
    experimentalServiceCount: experimentalServices.length,
    services,
    injectFunctions,
    experimentalServices,
    version,
    nextVersion,
  };
}

function renderPackageMetadataModule(metadata: PackageMetadata): string {
  return `// Auto-generated by scripts/generate-package-metadata.ts
// Do not edit manually - run: pnpm run generate:metadata

export const GENERATED_METADATA = {
  version: '${metadata.version}',
  nextVersion: ${metadata.nextVersion ? `'${metadata.nextVersion}'` : 'null'},
  browserWebApis: {
    serviceCount: ${metadata.serviceCount},
    injectFnCount: ${metadata.injectFnCount},
    experimentalServiceCount: ${metadata.experimentalServiceCount},
    services: ${JSON.stringify(metadata.services, null, 2)},
    injectFunctions: ${JSON.stringify(metadata.injectFunctions, null, 2)},
    experimentalServices: ${JSON.stringify(metadata.experimentalServices, null, 2)},
  },
} as const;

// Convenience exports
export const SERVICE_COUNT = GENERATED_METADATA.browserWebApis.serviceCount;
export const INJECT_FN_COUNT = GENERATED_METADATA.browserWebApis.injectFnCount;
`;
}

function formatWithOxfmt(filePath: string): void {
  const rootDir = path.resolve(import.meta.dirname, '..');
  const localOxfmt = path.join(rootDir, 'node_modules', '.bin', 'oxfmt');
  if (fs.existsSync(localOxfmt)) {
    execFileSync(localOxfmt, [filePath], { cwd: rootDir, stdio: 'inherit' });
  } else {
    execFileSync('pnpm', ['exec', 'oxfmt', filePath], { cwd: rootDir, stdio: 'inherit' });
  }
}

function main(): void {
  console.log('🔍 Generating package metadata from TypeScript exports...\n');

  const metadata = buildPackageMetadata();

  console.log(`📦 browser-web-apis v${metadata.version}`);
  console.log(`   Services: ${metadata.serviceCount}`);
  console.log(`   - Primary: ${metadata.services.length}`);
  console.log(`   - Experimental: ${metadata.experimentalServiceCount}`);
  console.log(`   Inject Functions: ${metadata.injectFnCount}\n`);

  const content = renderPackageMetadataModule(metadata);
  fs.mkdirSync(path.dirname(PACKAGE_METADATA_OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(PACKAGE_METADATA_OUTPUT_PATH, content, 'utf-8');
  formatWithOxfmt(PACKAGE_METADATA_OUTPUT_PATH);

  console.log(`✅ Generated: ${PACKAGE_METADATA_REL_PATH}`);
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  main();
}
