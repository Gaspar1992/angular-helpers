#!/usr/bin/env node
/* oxlint-disable no-console */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import ts from 'typescript';
import { discoverPublishablePackages } from './lib/discover-packages.ts';
import {
  discoverPackageShards,
  partitionServicesByShard,
  type PackageShardInfo,
} from './lib/docs-meta-shards.ts';
import { writeFileIfChangedFormatted } from './lib/format-with-oxfmt.ts';
import { findNgPackages, isRuntimeSymbol } from './lib/ts-package-helpers.ts';

interface MethodDoc {
  name: string;
  signature: string;
  description: string;
  returns: string;
}

interface InputDoc {
  name: string;
  type: string;
  defaultValue?: string;
  description: string;
}

interface OutputDoc {
  name: string;
  type: string;
  description: string;
}

interface ServiceDoc {
  id: string;
  name: string;
  description: string;
  scope: 'root' | 'component' | 'provided';
  importPath: string;
  methods: MethodDoc[];
  example: string;
  browserSupport: string;
  requiresSecureContext: boolean;
  notes: string[];
  inputs?: InputDoc[];
  outputs?: OutputDoc[];
  [key: string]: any;
}

interface PackageConfig {
  name: string;
  libRoot: string;
  dataFile: string;
  varName: string;
}

interface EntryPointInfo {
  importPath: string;
  entryFile: string;
  srcDir: string;
}

const PACKAGES: PackageConfig[] = discoverPublishablePackages()
  .filter((pkg) => pkg.hasNgPackage)
  .map((pkg) => ({
    name: pkg.id,
    libRoot: pkg.libRoot,
    dataFile: pkg.dataFile,
    varName: pkg.varName,
  }));

const args = new Set(process.argv.slice(2));
const DRY_RUN = args.has('--dry-run');
const INCLUDE_UNTAGGED = args.has('--include-untagged');

console.log(`🤖 Starting Docs-as-Code Metadata Generator${DRY_RUN ? ' (dry-run)' : ''}...\n`);

/**
 * Discovers primary and secondary entry points for a library by scanning `ng-package.json` files.
 */
function discoverEntryPoints(pkg: PackageConfig): EntryPointInfo[] {
  const results: EntryPointInfo[] = [];
  const rootAbs = path.resolve(pkg.libRoot);

  for (const fullPath of findNgPackages(rootAbs, ['node_modules', 'dist', 'coverage', 'test'])) {
    try {
      const cfg = JSON.parse(fs.readFileSync(fullPath, 'utf-8')) as {
        lib?: { entryFile?: string };
      };
      const entryRel = cfg.lib?.entryFile;
      if (!entryRel) continue;
      const entryDir = path.dirname(fullPath);
      const entryFile = path.resolve(entryDir, entryRel);
      const subPath = path.relative(rootAbs, entryDir).replace(/\\/g, '/');
      const importPath = subPath
        ? `@angular-helpers/${pkg.name}/${subPath}`
        : `@angular-helpers/${pkg.name}`;
      results.push({
        importPath,
        entryFile,
        srcDir: path.dirname(entryFile),
      });
    } catch (err) {
      console.warn(`⚠️ Failed to parse ${fullPath}:`, err);
    }
  }

  results.sort((a, b) => a.importPath.localeCompare(b.importPath));
  return results;
}

// Recursive scanner for .ts files
function getTsFiles(dir: string): string[] {
  let results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  const list = fs.readdirSync(dir);
  for (const file of list) {
    const filePath = path.join(dir, file);
    const stat = fs.statSync(filePath);
    if (stat && stat.isDirectory()) {
      if (file !== 'node_modules' && file !== 'dist' && file !== 'coverage' && file !== 'test') {
        results = results.concat(getTsFiles(filePath));
      }
    } else if (
      filePath.endsWith('.ts') &&
      !filePath.endsWith('.spec.ts') &&
      !filePath.endsWith('.bench.ts') &&
      !filePath.endsWith('.d.ts')
    ) {
      results.push(filePath);
    }
  }
  return results;
}

function getJSDocComment(node: ts.Node): string {
  const jsDocNode = (node as any).jsDoc?.[0];
  if (jsDocNode) {
    if (typeof jsDocNode.comment === 'string') {
      return jsDocNode.comment.trim();
    }
    if (Array.isArray(jsDocNode.comment)) {
      return jsDocNode.comment
        .map((part: any) => part.text)
        .join('')
        .trim();
    }
  }
  return '';
}

function cleanTypeString(typeStr: string): string {
  return typeStr.replace(/import\("[^"]+"\)\./g, '');
}

function parseClassMethods(node: ts.ClassDeclaration): MethodDoc[] {
  const methods: MethodDoc[] = [];
  for (const member of node.members) {
    if (ts.isMethodDeclaration(member)) {
      const modifiers = ts.getModifiers(member);
      const isPrivateOrProtected = modifiers?.some(
        (mod) =>
          mod.kind === ts.SyntaxKind.PrivateKeyword || mod.kind === ts.SyntaxKind.ProtectedKeyword,
      );
      if (isPrivateOrProtected) continue;

      const isInternal = ts.getJSDocTags(member).some((tag) => tag.tagName.text === 'internal');
      if (isInternal) continue;

      const name = member.name.getText();
      if (
        name.startsWith('_') ||
        name === 'ngOnInit' ||
        name === 'ngOnDestroy' ||
        name === 'constructor' ||
        name.startsWith('ngOn')
      ) {
        continue;
      }

      const params = member.parameters
        .map((p) => {
          const pName = p.name.getText();
          const pType = p.type ? cleanTypeString(p.type.getText()) : 'any';
          const isOptional = p.questionToken ? '?' : '';
          return `${pName}${isOptional}: ${pType}`;
        })
        .join(', ');

      const returnType = member.type ? cleanTypeString(member.type.getText()) : 'void';
      const signature = `${name}(${params}): ${returnType}`;
      const description = getJSDocComment(member);

      methods.push({
        name,
        signature,
        description,
        returns: returnType,
      });
    }
  }
  return methods;
}

function parseClassInputsOutputs(node: ts.ClassDeclaration): {
  inputs: InputDoc[];
  outputs: OutputDoc[];
} {
  const inputs: InputDoc[] = [];
  const outputs: OutputDoc[] = [];

  for (const member of node.members) {
    if (ts.isPropertyDeclaration(member) && member.initializer) {
      const propName = member.name.getText();
      const init = member.initializer;

      let isInput = false;
      let isOutput = false;
      let isRequired = false;
      let typeArg = 'any';
      let defaultValue = undefined;

      if (ts.isCallExpression(init)) {
        const exprText = init.expression.getText();
        if (exprText === 'input' || exprText === 'input.required') {
          isInput = true;
          isRequired = exprText.endsWith('.required');
        } else if (exprText === 'output' || exprText === 'output.required') {
          isOutput = true;
          isRequired = exprText.endsWith('.required');
        }

        if (isInput || isOutput) {
          if (init.typeArguments && init.typeArguments.length > 0) {
            typeArg = cleanTypeString(init.typeArguments[0].getText());
          }
          if (init.arguments && init.arguments.length > 0) {
            defaultValue = init.arguments[0].getText();
          }
        }
      }

      const description =
        getJSDocComment(member) || `Reactive ${isInput ? 'input' : 'output'} property.`;

      if (isInput) {
        inputs.push({
          name: propName,
          type: typeArg,
          defaultValue:
            defaultValue !== undefined ? defaultValue : isRequired ? undefined : 'undefined',
          description,
        });
      } else if (isOutput) {
        outputs.push({
          name: propName,
          type: typeArg,
          description,
        });
      }
    }
  }
  return { inputs, outputs };
}

function formatValue(val: any, depth = 0): string {
  const indent = '  '.repeat(depth);
  if (val === null) return 'null';
  if (val === undefined) return 'undefined';
  if (typeof val === 'boolean' || typeof val === 'number') return String(val);
  if (typeof val === 'string') {
    if (val.includes('\n') || val.includes('`')) {
      const escaped = val.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\${/g, '\\${');
      return `\`${escaped}\``;
    }
    const escaped = val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    return `'${escaped}'`;
  }
  if (Array.isArray(val)) {
    if (val.length === 0) return '[]';
    const items = val.map((item) => `${indent}  ${formatValue(item, depth + 1)}`).join(',\n');
    return `[\n${items}\n${indent}]`;
  }
  if (typeof val === 'object') {
    const keys = Object.keys(val);
    if (keys.length === 0) return '{}';
    const props = keys
      .map((k) => {
        const keyStr = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(k) ? k : `'${k}'`;
        return `${indent}  ${keyStr}: ${formatValue(val[k], depth + 1)}`;
      })
      .join(',\n');
    return `{\n${props}\n${indent}}`;
  }
  return 'undefined';
}

function replaceArrayInContent(content: string, varName: string, newArrayString: string): string {
  const sf = ts.createSourceFile('data.ts', content, ts.ScriptTarget.Latest, true);
  let arrayLit: ts.ArrayLiteralExpression | undefined;

  for (const stmt of sf.statements) {
    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (
          ts.isIdentifier(decl.name) &&
          decl.name.text === varName &&
          decl.initializer &&
          ts.isArrayLiteralExpression(decl.initializer)
        ) {
          arrayLit = decl.initializer;
        }
      }
    }
  }

  if (!arrayLit) {
    throw new Error(`Could not find declaration for ${varName} in metadata file.`);
  }

  const start = arrayLit.getStart(sf);
  const end = arrayLit.getEnd();
  const replacement = newArrayString ? `[\n${newArrayString}\n]` : '[]';

  return `${content.substring(0, start)}${replacement}${content.substring(end)}`;
}

function collectDocumentedSymbols(services: ServiceDoc[]): Set<string> {
  const symbols = new Set<string>();
  for (const s of services) {
    symbols.add(s.id);
    for (const part of s.name.split('/')) {
      symbols.add(part.trim());
    }
    if (s.apiName) symbols.add(s.apiName);
    if (s.fnVersion?.name) symbols.add(s.fnVersion.name);
    for (const m of s.methods ?? []) {
      symbols.add(m.name);
    }
  }
  return symbols;
}

async function run() {
  const configPath = path.resolve('tsconfig.base.json');
  const configFile = ts.readConfigFile(configPath, ts.sys.readFile);
  const parsedConfig = ts.parseJsonConfigFileContent(configFile.config, ts.sys, process.cwd());

  for (const pkg of PACKAGES) {
    const entryPoints = discoverEntryPoints(pkg);
    console.log(
      `📦 Processing package: @angular-helpers/${pkg.name} (${entryPoints.length} entry point${entryPoints.length === 1 ? '' : 's'})`,
    );

    if (entryPoints.length === 0) {
      console.log(`⚠️ No entry points found for ${pkg.name}. Skipping.`);
      continue;
    }

    const fileToImportPath = new Map<string, string>();
    const allFilesSet = new Set<string>();

    for (const ep of entryPoints) {
      allFilesSet.add(ep.entryFile);
      fileToImportPath.set(ep.entryFile, ep.importPath);
      for (const file of getTsFiles(ep.srcDir)) {
        const abs = path.resolve(file);
        allFilesSet.add(abs);
        if (!fileToImportPath.has(abs)) {
          fileToImportPath.set(abs, ep.importPath);
        }
      }
    }

    const files = [...allFilesSet];
    if (files.length === 0) {
      console.log(`⚠️ No source files found for ${pkg.name}. Skipping.`);
      continue;
    }

    // Load existing metadata to merge (supporting both sharded directories and single files)
    const dataFilePath = path.resolve(pkg.dataFile);
    const shards: PackageShardInfo[] = discoverPackageShards(dataFilePath);
    const existingByShard = new Map<string, ServiceDoc[]>();
    let existingServices: ServiceDoc[] = [];

    if (shards.length > 0) {
      for (const shard of shards) {
        try {
          const shardMod = await import(pathToFileURL(shard.filePath).href);
          const shardDocs = (shardMod[shard.varName] || []) as ServiceDoc[];
          existingByShard.set(shard.shardId, shardDocs);
        } catch (err) {
          console.warn(`⚠️ Could not parse shard ${shard.filePath}:`, err);
          existingByShard.set(shard.shardId, []);
        }
      }
    }

    if (fs.existsSync(dataFilePath)) {
      try {
        const module = await import(pathToFileURL(dataFilePath).href);
        existingServices = module[pkg.varName] || [];
      } catch (err) {
        console.warn(`⚠️ Could not parse existing metadata for ${pkg.name}:`, err);
      }
    }

    const parsedServicesMap = new Map<
      string,
      Partial<ServiceDoc> & { isPublicBarrelExport?: boolean }
    >();

    // Create TypeScript compiler session covering primary & secondary entry points
    const program = ts.createProgram(files, {
      ...parsedConfig.options,
      noEmit: true,
      skipLibCheck: true,
    });
    const checker = program.getTypeChecker();

    // Discover public runtime exports per entry-point barrel
    const publicExportsByName = new Map<string, string>();
    for (const ep of entryPoints) {
      const sf = program.getSourceFile(ep.entryFile);
      if (!sf) continue;
      const modSym = checker.getSymbolAtLocation(sf);
      if (!modSym) continue;
      for (const exp of checker.getExportsOfModule(modSym)) {
        if (isRuntimeSymbol(checker, exp)) {
          publicExportsByName.set(exp.getName(), ep.importPath);
        }
      }
    }

    for (const sourceFile of program.getSourceFiles()) {
      if (sourceFile.isDeclarationFile) continue;
      const absPath = path.resolve(sourceFile.fileName);
      const importPath = fileToImportPath.get(absPath);
      if (!importPath) continue;

      ts.forEachChild(sourceFile, (node) => {
        let name = '';
        let description = '';
        let methods: MethodDoc[] = [];
        let inputs: InputDoc[] = [];
        let outputs: OutputDoc[] = [];
        let isClass = false;

        const modifiers = ts.getModifiers(node as any);
        const isExported =
          modifiers?.some((mod) => mod.kind === ts.SyntaxKind.ExportKeyword) ?? false;

        if (!isExported) return;

        if (ts.isClassDeclaration(node) && node.name) {
          name = node.name.getText();
          isClass = true;
          description = getJSDocComment(node);
          methods = parseClassMethods(node);
          const parsedIO = parseClassInputsOutputs(node);
          inputs = parsedIO.inputs;
          outputs = parsedIO.outputs;
        } else if (ts.isFunctionDeclaration(node) && node.name) {
          name = node.name.getText();
          description = getJSDocComment(node);
        } else {
          return;
        }

        const id = name
          .replace(/Service$/, '')
          .replace(/Component$/, '')
          .replace(/Directive$/, '')
          .replace(/([A-Z])/g, '-$1')
          .toLowerCase()
          .replace(/^-/, '');

        let category: any = undefined;
        if (pkg.name === 'openlayers') {
          if (name.includes('Layer')) category = 'ol-layers';
          else if (name.includes('Control')) category = 'ol-controls';
          else if (name.includes('Military')) category = 'ol-military';
          else if (name.includes('Overlay') || name.includes('Popup')) category = 'ol-overlays';
          else category = 'ol-core';
        } else if (pkg.name === 'core' && importPath === '@angular-helpers/core/state') {
          category = 'state';
        } else if (pkg.name === 'ai') {
          category = importPath === '@angular-helpers/ai/webmcp' ? 'webmcp' : 'prompt-api';
        }

        const resolvedImportPath = publicExportsByName.get(name) ?? importPath;
        parsedServicesMap.set(id, {
          id,
          name,
          description: description || `Helper ${name}.`,
          scope: isClass ? 'provided' : 'provided',
          importPath: resolvedImportPath,
          methods,
          inputs: inputs.length > 0 ? inputs : undefined,
          outputs: outputs.length > 0 ? outputs : undefined,
          category,
          isPublicBarrelExport: publicExportsByName.has(name),
        });
      });
    }

    // Merge logic: preserve manual metadata fields
    const mergedServices: ServiceDoc[] = [];
    const documentedSymbols = collectDocumentedSymbols(existingServices);

    // 1. Keep existing services, updating methods, inputs, and outputs if parsed
    const missingMethodDocs: string[] = [];
    const stubPattern = /^Public method \w+\.$/;

    for (const existing of existingServices) {
      const parsed = parsedServicesMap.get(existing.id);
      if (parsed) {
        const existingMethodMap = new Map(existing.methods.map((m) => [m.name, m]));
        const parsedMethods =
          parsed.methods && parsed.methods.length > 0 ? parsed.methods : existing.methods;
        const mergedMethods = (parsedMethods || []).map((m) => {
          const existingDesc = existingMethodMap.get(m.name)?.description?.trim() ?? '';
          const resolvedDesc =
            m.description.trim() || (!stubPattern.test(existingDesc) ? existingDesc : '');
          if (!resolvedDesc) {
            missingMethodDocs.push(`${existing.name}.${m.name}`);
          }
          return {
            ...m,
            description: resolvedDesc,
          };
        });

        const merged: ServiceDoc = {
          ...existing,
          methods: mergedMethods,
        };
        if (parsed.inputs !== undefined) merged.inputs = parsed.inputs;
        if (parsed.outputs !== undefined) merged.outputs = parsed.outputs;
        mergedServices.push(merged);
        parsedServicesMap.delete(existing.id);
      } else {
        mergedServices.push(existing);
      }
    }

    if (missingMethodDocs.length > 0) {
      throw new Error(
        `Missing JSDoc descriptions for public methods in @angular-helpers/${pkg.name}: ${missingMethodDocs.join(', ')}`,
      );
    }

    // 2. Discover new exports without silently dropping untagged public barrel exports
    let untaggedPublicCount = 0;
    for (const [id, parsed] of parsedServicesMap.entries()) {
      const comment = parsed.description || '';
      const hasDocsTag = comment.includes('@docs') || comment.includes('@service');
      const alreadyCovered = Boolean(parsed.name && documentedSymbols.has(parsed.name));

      if (hasDocsTag || (INCLUDE_UNTAGGED && parsed.isPublicBarrelExport && !alreadyCovered)) {
        console.log(
          `✨ Discovered new API entry: ${parsed.name} (${id}) from ${parsed.importPath}`,
        );
        const cleanDesc = comment
          .replace(/@docs/g, '')
          .replace(/@service/g, '')
          .trim();
        mergedServices.push({
          id: parsed.id!,
          name: parsed.name!,
          description: cleanDesc || `Helper ${parsed.name}.`,
          scope: parsed.scope!,
          importPath: parsed.importPath!,
          methods: parsed.methods || [],
          inputs: parsed.inputs,
          outputs: parsed.outputs,
          browserSupport: 'All modern browsers',
          requiresSecureContext: false,
          notes: [`Auto-generated note for ${parsed.name}. Please enrich.`],
          example: `// Example for ${parsed.name}`,
          category: parsed.category,
        });
      } else if (parsed.isPublicBarrelExport && !alreadyCovered) {
        untaggedPublicCount++;
        console.log(
          `📋 Undocumented public export (untagged): ${parsed.name} (${parsed.importPath}) — pass --include-untagged or add @docs to scaffold`,
        );
      }
    }

    if (untaggedPublicCount > 0) {
      console.log(
        `ℹ️ Found ${untaggedPublicCount} untagged undocumented public export(s) in @angular-helpers/${pkg.name}`,
      );
    }

    if (DRY_RUN) {
      const shardInfo = shards.length > 0 ? ` across ${shards.length} shards` : '';
      console.log(
        `✅ [dry-run] Verified ${pkg.dataFile} (${mergedServices.length} entries${shardInfo})\n`,
      );
      continue;
    }

    // Write back to file(s) in clean, human-readable TypeScript syntax via writeFileIfChangedFormatted
    if (shards.length > 0) {
      const partitioned = partitionServicesByShard(
        pkg.name,
        shards,
        existingByShard,
        mergedServices,
      );
      let updatedShards = 0;
      let unchangedShards = 0;

      for (const shard of shards) {
        const existingShardServices = existingByShard.get(shard.shardId) ?? [];
        const nextShardServices = partitioned.get(shard.shardId) ?? [];

        if (isDeepStrictEqual(existingShardServices, nextShardServices)) {
          unchangedShards++;
          continue;
        }

        const originalShardContent = fs.readFileSync(shard.filePath, 'utf-8');
        const arrayItems = nextShardServices
          .map((srv) => {
            const formatted = formatValue(srv, 1);
            return `  ${formatted}`;
          })
          .join(',\n');

        try {
          const updatedContent = replaceArrayInContent(
            originalShardContent,
            shard.varName,
            arrayItems,
          );
          const didWrite = writeFileIfChangedFormatted(shard.filePath, updatedContent);
          if (didWrite) {
            updatedShards++;
            console.log(`✅ Updated shard ${path.relative(process.cwd(), shard.filePath)}`);
          } else {
            unchangedShards++;
          }
        } catch (err: any) {
          console.error(`❌ Error updating shard ${shard.filePath}:`, err.message);
        }
      }

      console.log(
        `✅ Processed ${pkg.dataFile} (${updatedShards} shard(s) updated, ${unchangedShards} unchanged)\n`,
      );
    } else if (fs.existsSync(dataFilePath)) {
      if (isDeepStrictEqual(existingServices, mergedServices)) {
        console.log(`✅ Unchanged ${pkg.dataFile}\n`);
        continue;
      }

      const originalContent = fs.readFileSync(dataFilePath, 'utf-8');
      const arrayItems = mergedServices
        .map((srv) => {
          const formatted = formatValue(srv, 1);
          return `  ${formatted}`;
        })
        .join(',\n');

      try {
        const updatedContent = replaceArrayInContent(originalContent, pkg.varName, arrayItems);
        const didWrite = writeFileIfChangedFormatted(dataFilePath, updatedContent);
        console.log(
          didWrite ? `✅ Successfully updated ${pkg.dataFile}\n` : `✅ Unchanged ${pkg.dataFile}\n`,
        );
      } catch (err: any) {
        console.error(`❌ Error updating ${pkg.dataFile}:`, err.message);
      }
    } else {
      console.log(`⚠️ Metadata file does not exist at ${pkg.dataFile}. Skipping write.`);
    }
  }
  console.log('🏁 Docs-as-Code Metadata Generation complete!');
}

run().catch((err) => {
  console.error('💥 Fatal error running generator:', err);
  process.exit(1);
});
