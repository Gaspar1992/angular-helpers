#!/usr/bin/env node
/**
 * Build-time AST generator for the documentation source-link index.
 *
 * Scans primary and secondary `ng-package.json` entry points across all publishable
 * workspace libraries using the TypeScript Compiler API, plus `libs/schematics/collection.json`
 * for schematic factories, and maps each documented API route (`/docs/<packageId>/<docId>`)
 * to its exact repo-relative `sourcePath`, `startLine`, and `endLine` (plus optional `fnSource`
 * when `ServiceDoc.fnVersion` has a distinct declaration).
 *
 * Run with: pnpm exec tsx scripts/generate-docs-source-map.ts
 */

/* oxlint-disable no-console */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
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
import { discoverPublishablePackages } from './lib/discover-packages.ts';
import { writeFileIfChangedFormatted } from './lib/format-with-oxfmt.ts';
import { resolveAliasedSymbol } from './lib/ts-package-helpers.ts';

export interface DocsSourceLocation {
  readonly sourcePath: string;
  readonly startLine: number;
  readonly endLine: number;
}

export interface DocsSourceEntry extends DocsSourceLocation {
  readonly fnSource?: DocsSourceLocation;
}

export const DOCS_SOURCE_MAP_REL_PATH = 'apps/web/src/app/docs/data/docs-source-map.generated.ts';

export const DOCS_SOURCE_MAP_OUTPUT_PATH = path.resolve(
  import.meta.dirname,
  '..',
  DOCS_SOURCE_MAP_REL_PATH,
);

export const DOCS_SOURCE_MAP_SHARDS_REL_DIR = 'apps/web/src/app/docs/data/docs-source-map';

export const DOCS_SOURCE_MAP_SHARDS_OUTPUT_DIR = path.resolve(
  import.meta.dirname,
  '..',
  DOCS_SOURCE_MAP_SHARDS_REL_DIR,
);

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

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

export const DOCS_SOURCE_MAP_PACKAGE_IDS: readonly string[] = PACKAGE_DOC_SOURCES.map(
  ({ packageId }) => packageId,
);

export function getDocsSourceMapShardRelPath(packageId: string): string {
  return `${DOCS_SOURCE_MAP_SHARDS_REL_DIR}/${packageId}.generated.ts`;
}

export function getDocsSourceMapShardOutputPath(packageId: string): string {
  return path.resolve(DOCS_SOURCE_MAP_SHARDS_OUTPUT_DIR, `${packageId}.generated.ts`);
}

interface SchematicCollectionManifest {
  readonly schematics?: Readonly<
    Record<
      string,
      {
        readonly factory?: string;
      }
    >
  >;
}

function toRepoRelPath(absPath: string): string {
  return path.relative(ROOT_DIR, absPath).replace(/\\/g, '/');
}

function isSameLocation(a: DocsSourceLocation, b: DocsSourceLocation): boolean {
  return a.sourcePath === b.sourcePath && a.startLine === b.startLine && a.endLine === b.endLine;
}

function getCompilerOptions(): ts.CompilerOptions {
  const tsconfigPath = path.join(ROOT_DIR, 'tsconfig.json');
  const configFile = ts.readConfigFile(tsconfigPath, (filePath) =>
    fs.readFileSync(filePath, 'utf8'),
  );
  if (configFile.error) {
    throw new Error(ts.flattenDiagnosticMessageText(configFile.error.messageText, '\n'));
  }
  const parsed = ts.parseJsonConfigFileContent(configFile.config, ts.sys, ROOT_DIR);
  return {
    ...parsed.options,
    noEmit: true,
    skipLibCheck: true,
  };
}

function getEnclosingDeclarationNode(decl: ts.Declaration): ts.Node {
  if (
    ts.isVariableDeclaration(decl) &&
    decl.parent &&
    ts.isVariableDeclarationList(decl.parent) &&
    decl.parent.parent &&
    ts.isVariableStatement(decl.parent.parent)
  ) {
    return decl.parent.parent;
  }
  return decl;
}

function extractLocationFromSymbol(
  checker: ts.TypeChecker,
  rawSymbol: ts.Symbol,
): DocsSourceLocation | null {
  let resolved = resolveAliasedSymbol(checker, rawSymbol);

  // Follow `export default someIdentifier;` to the underlying symbol declaration
  const initialDecls = resolved.getDeclarations() ?? [];
  if (initialDecls.length === 1 && ts.isExportAssignment(initialDecls[0])) {
    const expr = initialDecls[0].expression;
    if (ts.isIdentifier(expr)) {
      const targetSym = checker.getSymbolAtLocation(expr);
      if (targetSym) {
        resolved = resolveAliasedSymbol(checker, targetSym);
      }
    }
  }

  const declarations = (resolved.getDeclarations() ?? []).filter((decl) => {
    const sf = decl.getSourceFile();
    if (sf.isDeclarationFile) return false;
    const rel = toRepoRelPath(sf.fileName);
    return rel.startsWith('libs/') && !rel.includes('node_modules');
  });

  if (declarations.length === 0) {
    return null;
  }

  // Prefer runtime value declarations over type-only declarations when both exist
  const runtimeDecls = declarations.filter(
    (d) =>
      ts.isClassDeclaration(d) ||
      ts.isFunctionDeclaration(d) ||
      ts.isVariableDeclaration(d) ||
      ts.isEnumDeclaration(d),
  );
  const chosenDecls = runtimeDecls.length > 0 ? runtimeDecls : declarations;

  const primaryFile = chosenDecls[0].getSourceFile();
  const sameFileDecls = chosenDecls.filter((d) => d.getSourceFile() === primaryFile);

  let startLine = Number.POSITIVE_INFINITY;
  let endLine = 0;

  for (const decl of sameFileDecls) {
    const node = getEnclosingDeclarationNode(decl);
    const startPos = node.getStart(primaryFile);
    const endPos = node.getEnd();
    const sLine = primaryFile.getLineAndCharacterOfPosition(startPos).line + 1;
    const eLine = primaryFile.getLineAndCharacterOfPosition(endPos).line + 1;
    if (sLine < startLine) startLine = sLine;
    if (eLine > endLine) endLine = eLine;
  }

  if (!Number.isFinite(startLine) || endLine < startLine) {
    return null;
  }

  return {
    sourcePath: toRepoRelPath(primaryFile.fileName),
    startLine,
    endLine,
  };
}

function indexEntryPoints(
  entryPoints: readonly { importPath: string; entryFile: string }[],
  compilerOptions: ts.CompilerOptions,
): Map<string, Map<string, DocsSourceLocation>> {
  const entryAbsFiles = entryPoints.map((ep) => path.resolve(ROOT_DIR, ep.entryFile));
  const program = ts.createProgram(entryAbsFiles, compilerOptions);
  const checker = program.getTypeChecker();

  const byImportPath = new Map<string, Map<string, DocsSourceLocation>>();

  for (const ep of entryPoints) {
    const absFile = path.resolve(ROOT_DIR, ep.entryFile);
    const sf = program.getSourceFile(absFile);
    const symbolMap = new Map<string, DocsSourceLocation>();
    byImportPath.set(ep.importPath, symbolMap);

    if (!sf) continue;
    const modSym = checker.getSymbolAtLocation(sf);
    if (!modSym) continue;

    for (const exportedSym of checker.getExportsOfModule(modSym)) {
      const loc = extractLocationFromSymbol(checker, exportedSym);
      if (loc) {
        symbolMap.set(exportedSym.getName(), loc);
      }
    }
  }

  return byImportPath;
}

function indexSchematics(compilerOptions: ts.CompilerOptions): Map<string, DocsSourceLocation> {
  const collectionPath = path.join(ROOT_DIR, 'libs/schematics/collection.json');
  const manifest = JSON.parse(
    fs.readFileSync(collectionPath, 'utf8'),
  ) as SchematicCollectionManifest;
  const schematics = manifest.schematics ?? {};

  const factorySpecs: { id: string; sourceFile: string; exportName: string }[] = [];

  for (const [id, spec] of Object.entries(schematics)) {
    if (!spec.factory) continue;
    const [rawModulePath, exportName] = spec.factory.split('#');
    if (!rawModulePath || !exportName) continue;
    const normalizedRel = rawModulePath.replace(/^\.\//, '').replace(/\.(?:cjs|mjs|js)$/, '.ts');
    const sourceFile = path.resolve(ROOT_DIR, 'libs/schematics/src', normalizedRel);
    if (fs.existsSync(sourceFile)) {
      factorySpecs.push({ id, sourceFile, exportName });
    }
  }

  const program = ts.createProgram(
    factorySpecs.map((spec) => spec.sourceFile),
    compilerOptions,
  );
  const checker = program.getTypeChecker();
  const result = new Map<string, DocsSourceLocation>();

  for (const spec of factorySpecs) {
    const sf = program.getSourceFile(spec.sourceFile);
    if (!sf) continue;
    const modSym = checker.getSymbolAtLocation(sf);
    if (!modSym) continue;

    const match = checker
      .getExportsOfModule(modSym)
      .find((sym) => sym.getName() === spec.exportName);
    if (match) {
      const loc = extractLocationFromSymbol(checker, match);
      if (loc) {
        result.set(spec.id, loc);
      }
    }
  }

  return result;
}

function getCandidateSymbolNames(doc: ServiceDoc): string[] {
  const candidates: string[] = [];
  const seen = new Set<string>();

  const add = (value: string | undefined): void => {
    const trimmed = value?.trim();
    if (!trimmed || seen.has(trimmed)) return;
    if (IDENTIFIER_RE.test(trimmed)) {
      seen.add(trimmed);
      candidates.push(trimmed);
    }
  };

  // 1. Exact doc name
  add(doc.name);

  // 2. Identifier tokens split from compound names (e.g. "WorkerPool / injectWorkerPool",
  //    "Pausable & createPausable", "SecurityValidators (Reactive Forms)")
  for (const part of doc.name.split(/[/&,()]+/)) {
    add(part);
  }

  // 3. apiName when it is a TypeScript identifier
  add(doc.apiName);

  // 4. Exported method/function names for module-group docs
  for (const method of doc.methods) {
    add(method.name);
  }

  return candidates;
}

function getFallbackSignatureCandidates(doc: ServiceDoc): string[] {
  const candidates: string[] = [];
  const seen = new Set<string>();
  for (const method of doc.methods) {
    const tokens = method.signature.match(/[A-Z][A-Za-z0-9_$]*/g) ?? [];
    for (const token of tokens) {
      if (!seen.has(token) && token !== doc.name) {
        seen.add(token);
        candidates.push(token);
      }
    }
  }
  return candidates;
}

function lookupByFileStemInPackage(
  docId: string,
  preferredImportPath: string,
  byImportPath: ReadonlyMap<string, ReadonlyMap<string, DocsSourceLocation>>,
): DocsSourceLocation | null {
  const matchInMap = (
    symbolMap: ReadonlyMap<string, DocsSourceLocation>,
  ): DocsSourceLocation | null => {
    for (const loc of symbolMap.values()) {
      const stem = path.basename(loc.sourcePath, '.ts');
      if (stem === docId) {
        return loc;
      }
    }
    return null;
  };

  const preferredMap = byImportPath.get(preferredImportPath);
  if (preferredMap) {
    const hit = matchInMap(preferredMap);
    if (hit) return hit;
  }

  for (const [importPath, symbolMap] of byImportPath.entries()) {
    if (importPath === preferredImportPath) continue;
    const hit = matchInMap(symbolMap);
    if (hit) return hit;
  }

  return null;
}

function lookupSymbolInPackage(
  symbolNames: readonly string[],
  preferredImportPath: string,
  byImportPath: ReadonlyMap<string, ReadonlyMap<string, DocsSourceLocation>>,
): DocsSourceLocation | null {
  const preferredMap = byImportPath.get(preferredImportPath);
  if (preferredMap) {
    for (const name of symbolNames) {
      const loc = preferredMap.get(name);
      if (loc) return loc;
    }
  }

  for (const [importPath, symbolMap] of byImportPath.entries()) {
    if (importPath === preferredImportPath) continue;
    for (const name of symbolNames) {
      const loc = symbolMap.get(name);
      if (loc) return loc;
    }
  }

  return null;
}

function sortSourceMapEntries(
  entries: Readonly<Record<string, DocsSourceEntry>>,
): Record<string, DocsSourceEntry> {
  return Object.fromEntries(Object.entries(entries).sort(([a], [b]) => a.localeCompare(b)));
}

function toPackageConstName(packageId: string): string {
  return `${packageId.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_DOCS_SOURCE_MAP`;
}

export function buildDocsSourceMapByPackage(): Record<string, Record<string, DocsSourceEntry>> {
  const compilerOptions = getCompilerOptions();
  const discoveredPackages = discoverPublishablePackages(ROOT_DIR);
  const pkgById = new Map(discoveredPackages.map((pkg) => [pkg.id, pkg]));

  const schematicsMap = indexSchematics(compilerOptions);
  const byPackage: Record<string, Record<string, DocsSourceEntry>> = {};
  const unresolved: string[] = [];

  for (const { packageId, docs } of PACKAGE_DOC_SOURCES) {
    const entries: Record<string, DocsSourceEntry> = {};

    if (packageId === 'schematics') {
      for (const doc of docs) {
        const route = `/docs/${packageId}/${doc.id}`;
        const loc = schematicsMap.get(doc.id);
        if (!loc) {
          unresolved.push(
            `${route} (schematic factory not found in libs/schematics/collection.json)`,
          );
          continue;
        }
        entries[route] = loc;
      }
      byPackage[packageId] = sortSourceMapEntries(entries);
      continue;
    }

    const pkg = pkgById.get(packageId);
    if (!pkg || pkg.entryPoints.length === 0) {
      throw new Error(`No ng-package.json entry points discovered for package "${packageId}"`);
    }

    const byImportPath = indexEntryPoints(pkg.entryPoints, compilerOptions);

    for (const doc of docs) {
      const route = `/docs/${packageId}/${doc.id}`;
      const primaryCandidates = getCandidateSymbolNames(doc);
      const primaryLoc =
        lookupSymbolInPackage(primaryCandidates, doc.importPath, byImportPath) ??
        lookupByFileStemInPackage(doc.id, doc.importPath, byImportPath) ??
        lookupSymbolInPackage(getFallbackSignatureCandidates(doc), doc.importPath, byImportPath);

      if (!primaryLoc) {
        unresolved.push(`${route} (name="${doc.name}", importPath="${doc.importPath}")`);
        continue;
      }

      let fnSource: DocsSourceLocation | undefined;
      if (doc.fnVersion) {
        const fnLoc = lookupSymbolInPackage(
          [doc.fnVersion.name],
          doc.fnVersion.importPath,
          byImportPath,
        );
        if (fnLoc && !isSameLocation(primaryLoc, fnLoc)) {
          fnSource = fnLoc;
        }
      }

      entries[route] = fnSource ? { ...primaryLoc, fnSource } : primaryLoc;
    }

    byPackage[packageId] = sortSourceMapEntries(entries);
  }

  if (unresolved.length > 0) {
    throw new Error(
      `Failed to resolve AST source locations for ${unresolved.length} documented API route(s):\n` +
        unresolved.map((item) => `  - ${item}`).join('\n'),
    );
  }

  return byPackage;
}

export function buildDocsSourceMap(): Record<string, DocsSourceEntry> {
  const byPackage = buildDocsSourceMapByPackage();
  const merged: Record<string, DocsSourceEntry> = {};
  for (const packageMap of Object.values(byPackage)) {
    Object.assign(merged, packageMap);
  }
  return sortSourceMapEntries(merged);
}

function renderDocsSourceMapShardModule(
  packageId: string,
  sourceMap: Readonly<Record<string, DocsSourceEntry>>,
): string {
  const sorted = sortSourceMapEntries(sourceMap);
  return [
    '// AUTO-GENERATED FILE — DO NOT EDIT DIRECTLY.',
    `// Generated by scripts/generate-docs-source-map.ts for package "${packageId}".`,
    '',
    "import type { DocsSourceEntry } from '../docs-source-map.generated';",
    '',
    `export const DOCS_SOURCE_MAP: Readonly<Record<string, DocsSourceEntry>> = ${JSON.stringify(sorted, null, 2)};`,
    '',
  ].join('\n');
}

function renderDocsSourceMapBarrelModule(packageIds: readonly string[]): string {
  const sortedPackageIds = [...packageIds].sort((a, b) => a.localeCompare(b));
  const imports = sortedPackageIds.map(
    (packageId) =>
      `import { DOCS_SOURCE_MAP as ${toPackageConstName(packageId)} } from './docs-source-map/${packageId}.generated';`,
  );
  const spreads = sortedPackageIds.map((packageId) => `  ...${toPackageConstName(packageId)},`);

  return [
    '// AUTO-GENERATED FILE — DO NOT EDIT DIRECTLY.',
    '// Generated by scripts/generate-docs-source-map.ts from workspace TypeScript AST & libs/schematics/collection.json.',
    '',
    ...imports,
    '',
    'export interface DocsSourceLocation {',
    '  readonly sourcePath: string;',
    '  readonly startLine: number;',
    '  readonly endLine: number;',
    '}',
    '',
    'export interface DocsSourceEntry extends DocsSourceLocation {',
    '  readonly fnSource?: DocsSourceLocation;',
    '}',
    '',
    "const GITHUB_BLOB_BASE = 'https://github.com/Gaspar1992/angular-helpers/blob/main';",
    '',
    'export const DOCS_SOURCE_MAP: Readonly<Record<string, DocsSourceEntry>> = {',
    ...spreads,
    '};',
    '',
    'export function buildGithubSourceUrl(location: DocsSourceLocation): string {',
    '  return `${GITHUB_BLOB_BASE}/${location.sourcePath}#L${location.startLine}-L${location.endLine}`;',
    '}',
    '',
    "export function resolveDocsSourceUrl(route: string, variant: 'service' | 'fn' = 'service'): string | undefined {",
    '  const entry = DOCS_SOURCE_MAP[route];',
    '  if (!entry) return undefined;',
    "  const location = variant === 'fn' && entry.fnSource ? entry.fnSource : entry;",
    '  return buildGithubSourceUrl(location);',
    '}',
    '',
  ].join('\n');
}

function main(): void {
  const byPackage = buildDocsSourceMapByPackage();
  let count = 0;
  let fnCount = 0;
  let updatedShards = 0;

  for (const packageId of DOCS_SOURCE_MAP_PACKAGE_IDS) {
    const packageMap = byPackage[packageId];
    const entries = Object.values(packageMap);
    count += entries.length;
    fnCount += entries.filter((entry) => Boolean(entry.fnSource)).length;

    const shardPath = getDocsSourceMapShardOutputPath(packageId);
    const shardContent = renderDocsSourceMapShardModule(packageId, packageMap);
    if (writeFileIfChangedFormatted(shardPath, shardContent)) {
      updatedShards += 1;
    }
  }

  const barrelContent = renderDocsSourceMapBarrelModule(DOCS_SOURCE_MAP_PACKAGE_IDS);
  const barrelUpdated = writeFileIfChangedFormatted(DOCS_SOURCE_MAP_OUTPUT_PATH, barrelContent);

  console.log(
    `✅ Generated ${DOCS_SOURCE_MAP_SHARDS_REL_DIR} (${DOCS_SOURCE_MAP_PACKAGE_IDS.length} package shards, ${updatedShards} updated; barrel ${barrelUpdated ? 'updated' : 'unchanged'}) with ${count} API source routes (${fnCount} with distinct fnSource)`,
  );
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  main();
}
