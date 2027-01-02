#!/usr/bin/env node
/**
 * Build-time generator for the schematics playground preview bundle.
 *
 * Reads canonical `.template` files, `schema.json` manifests, `API_PRESETS`,
 * and workspace managed package versions from `libs/schematics/src/` and
 * `libs/{browser-web-apis,core}/package.json`, then emits a formatted
 * browser-safe TypeScript module at
 * `apps/web/src/app/demo/schematics/schematics-preview.generated.ts`.
 *
 * Run with: pnpm exec tsx scripts/generate-schematics-preview.ts
 */

/* oxlint-disable no-console */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { writeFileIfChangedFormatted } from './lib/format-with-oxfmt.ts';
import { getSchematicsVersionManifestSources } from './lib/schematics-require-validator.mjs';

export const WORKSPACE_ROOT = path.resolve(import.meta.dirname, '..');

export const SCHEMATICS_PREVIEW_OUTPUT_REL_PATH =
  'apps/web/src/app/demo/schematics/schematics-preview.generated.ts';

export const SCHEMATICS_PREVIEW_OUTPUT_PATH = path.resolve(
  WORKSPACE_ROOT,
  SCHEMATICS_PREVIEW_OUTPUT_REL_PATH,
);

const SCHEMATICS_SRC_REL_DIR = 'libs/schematics/src';

export interface ApiPresetMetadata {
  readonly injectFn: string | null;
  readonly importPath: string | null;
  readonly refPropName: string;
  readonly description: string;
}

export interface SchematicsPreviewBundleData {
  readonly managedVersions: Readonly<Record<string, string>>;
  readonly apiPresetOrder: readonly string[];
  readonly apiPresets: Readonly<Record<string, ApiPresetMetadata>>;
  readonly defaults: {
    readonly ngAdd: {
      readonly skipInstall: boolean;
      readonly skipBrowserWebApis: boolean;
    };
    readonly apiService: {
      readonly api: string;
      readonly flat: boolean;
      readonly skipTests: boolean;
    };
    readonly signalStore: {
      readonly flat: boolean;
      readonly skipTests: boolean;
    };
  };
  readonly templates: {
    readonly apiService: {
      readonly service: string;
      readonly spec: string;
    };
    readonly signalStore: {
      readonly store: string;
      readonly spec: string;
    };
  };
}

export function normalizeLineEndings(source: string): string {
  return source.replace(/\r\n/g, '\n');
}

function getPropertyNameText(name: ts.PropertyName): string | null {
  if (
    ts.isIdentifier(name) ||
    ts.isStringLiteral(name) ||
    ts.isNoSubstitutionTemplateLiteral(name)
  ) {
    return name.text;
  }
  return null;
}

function evaluateStaticStringOrNull(
  expr: ts.Expression,
  stringConstants: ReadonlyMap<string, string>,
): string | null {
  if (expr.kind === ts.SyntaxKind.NullKeyword) {
    return null;
  }
  if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
    return expr.text;
  }
  if (ts.isIdentifier(expr)) {
    const resolved = stringConstants.get(expr.text);
    if (resolved !== undefined) {
      return resolved;
    }
    throw new Error(`Unresolved identifier "${expr.text}" while reading API_PRESETS.`);
  }
  if (ts.isTemplateExpression(expr)) {
    let result = expr.head.text;
    for (const span of expr.templateSpans) {
      const value = evaluateStaticStringOrNull(span.expression, stringConstants);
      if (value === null) {
        throw new Error('Unexpected null inside template literal while reading API_PRESETS.');
      }
      result += value + span.literal.text;
    }
    return result;
  }
  throw new Error(`Unsupported expression kind (${ts.SyntaxKind[expr.kind]}) in API_PRESETS.`);
}

function collectTopLevelStringConstants(
  sourceFile: ts.SourceFile,
  seed: ReadonlyMap<string, string> = new Map(),
): Map<string, string> {
  const constants = new Map<string, string>(seed);
  for (const stmt of sourceFile.statements) {
    if (!ts.isVariableStatement(stmt)) {
      continue;
    }
    for (const decl of stmt.declarationList.declarations) {
      if (!ts.isIdentifier(decl.name) || !decl.initializer) {
        continue;
      }
      if (
        ts.isStringLiteral(decl.initializer) ||
        ts.isNoSubstitutionTemplateLiteral(decl.initializer) ||
        ts.isTemplateExpression(decl.initializer)
      ) {
        const value = evaluateStaticStringOrNull(decl.initializer, constants);
        if (value !== null) {
          constants.set(decl.name.text, value);
        }
      }
    }
  }
  return constants;
}

/**
 * Extracts `API_PRESETS` from `libs/schematics/src/api-service/index.ts` using
 * the TypeScript AST so codegen remains pure, deterministic, and independent of
 * `@angular-devkit/schematics` runtime loading.
 */
export function extractApiPresets(
  rootDir: string = WORKSPACE_ROOT,
): Record<string, ApiPresetMetadata> {
  const versionsPath = path.resolve(rootDir, SCHEMATICS_SRC_REL_DIR, 'utils/versions.ts');
  const versionsSource = fs.readFileSync(versionsPath, 'utf8');
  const versionsAst = ts.createSourceFile(
    versionsPath,
    versionsSource,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const versionConstants = collectTopLevelStringConstants(versionsAst);

  const apiServiceIndexPath = path.resolve(rootDir, SCHEMATICS_SRC_REL_DIR, 'api-service/index.ts');
  const apiServiceSource = fs.readFileSync(apiServiceIndexPath, 'utf8');
  const apiServiceAst = ts.createSourceFile(
    apiServiceIndexPath,
    apiServiceSource,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const constants = collectTopLevelStringConstants(apiServiceAst, versionConstants);

  let presetsObject: ts.ObjectLiteralExpression | null = null;
  for (const stmt of apiServiceAst.statements) {
    if (!ts.isVariableStatement(stmt)) {
      continue;
    }
    for (const decl of stmt.declarationList.declarations) {
      if (
        ts.isIdentifier(decl.name) &&
        decl.name.text === 'API_PRESETS' &&
        decl.initializer &&
        ts.isObjectLiteralExpression(decl.initializer)
      ) {
        presetsObject = decl.initializer;
        break;
      }
    }
  }

  if (!presetsObject) {
    throw new Error(`Could not locate API_PRESETS object literal in ${apiServiceIndexPath}.`);
  }

  const presets: Record<string, ApiPresetMetadata> = {};
  for (const prop of presetsObject.properties) {
    if (!ts.isPropertyAssignment(prop) || !ts.isObjectLiteralExpression(prop.initializer)) {
      continue;
    }
    const presetName = getPropertyNameText(prop.name);
    if (!presetName) {
      continue;
    }

    const fields = new Map<string, string | null>();
    for (const field of prop.initializer.properties) {
      if (!ts.isPropertyAssignment(field)) {
        continue;
      }
      const fieldName = getPropertyNameText(field.name);
      if (!fieldName) {
        continue;
      }
      fields.set(fieldName, evaluateStaticStringOrNull(field.initializer, constants));
    }

    const refPropName = fields.get('refPropName');
    const description = fields.get('description');
    if (typeof refPropName !== 'string' || typeof description !== 'string') {
      throw new Error(
        `Incomplete API_PRESETS entry for "${presetName}" in ${apiServiceIndexPath}.`,
      );
    }

    presets[presetName] = {
      injectFn: fields.get('injectFn') ?? null,
      importPath: fields.get('importPath') ?? null,
      refPropName,
      description,
    };
  }

  return presets;
}

/**
 * Reads managed package caret version ranges from workspace `package.json`
 * manifests using the shared `getSchematicsVersionManifestSources()` helper.
 */
export function readManagedVersions(rootDir: string = WORKSPACE_ROOT): Record<string, string> {
  const managedVersions: Record<string, string> = {};
  for (const [pkgName, pkgJsonPath] of getSchematicsVersionManifestSources(rootDir)) {
    const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8')) as { version?: unknown };
    if (typeof pkgJson.version !== 'string' || pkgJson.version.trim().length === 0) {
      throw new Error(`Missing valid "version" in ${pkgJsonPath} for ${pkgName}`);
    }
    managedVersions[pkgName] = `^${pkgJson.version.trim()}`;
  }
  return managedVersions;
}

interface SchemaJson {
  readonly properties?: Record<
    string,
    {
      readonly default?: unknown;
      readonly enum?: readonly string[];
    }
  >;
}

function readSchemaJson(rootDir: string, relPath: string): SchemaJson {
  return JSON.parse(fs.readFileSync(path.resolve(rootDir, relPath), 'utf8')) as SchemaJson;
}

function readBooleanDefault(schema: SchemaJson, propName: string, fallback = false): boolean {
  const value = schema.properties?.[propName]?.default;
  return typeof value === 'boolean' ? value : fallback;
}

function readStringDefault(schema: SchemaJson, propName: string, fallback: string): string {
  const value = schema.properties?.[propName]?.default;
  return typeof value === 'string' ? value : fallback;
}

/**
 * Collects all canonical schematic templates, schemas, presets, and managed
 * dependency versions from the workspace.
 */
export function collectSchematicsPreviewBundle(
  rootDir: string = WORKSPACE_ROOT,
): SchematicsPreviewBundleData {
  const managedVersions = readManagedVersions(rootDir);
  const apiPresets = extractApiPresets(rootDir);

  const ngAddSchema = readSchemaJson(rootDir, `${SCHEMATICS_SRC_REL_DIR}/ng-add/schema.json`);
  const apiServiceSchema = readSchemaJson(
    rootDir,
    `${SCHEMATICS_SRC_REL_DIR}/api-service/schema.json`,
  );
  const signalStoreSchema = readSchemaJson(
    rootDir,
    `${SCHEMATICS_SRC_REL_DIR}/signal-store/schema.json`,
  );

  const schemaPresets = apiServiceSchema.properties?.['api']?.enum;
  if (!Array.isArray(schemaPresets) || schemaPresets.length === 0) {
    throw new Error('Missing api enum list in libs/schematics/src/api-service/schema.json.');
  }

  for (const preset of schemaPresets) {
    if (!apiPresets[preset]) {
      throw new Error(
        `Preset "${preset}" in api-service/schema.json is missing from API_PRESETS in api-service/index.ts.`,
      );
    }
  }

  const readTemplate = (relPath: string): string =>
    normalizeLineEndings(
      fs.readFileSync(path.resolve(rootDir, SCHEMATICS_SRC_REL_DIR, relPath), 'utf8'),
    );

  return {
    managedVersions,
    apiPresetOrder: [...schemaPresets],
    apiPresets,
    defaults: {
      ngAdd: {
        skipInstall: readBooleanDefault(ngAddSchema, 'skipInstall', false),
        skipBrowserWebApis: readBooleanDefault(ngAddSchema, 'skipBrowserWebApis', false),
      },
      apiService: {
        api: readStringDefault(apiServiceSchema, 'api', 'custom'),
        flat: readBooleanDefault(apiServiceSchema, 'flat', false),
        skipTests: readBooleanDefault(apiServiceSchema, 'skipTests', false),
      },
      signalStore: {
        flat: readBooleanDefault(signalStoreSchema, 'flat', false),
        skipTests: readBooleanDefault(signalStoreSchema, 'skipTests', false),
      },
    },
    templates: {
      apiService: {
        service: readTemplate('api-service/files/__name@dasherize__.service.ts.template'),
        spec: readTemplate('api-service/files/__name@dasherize__.service.spec.ts.template'),
      },
      signalStore: {
        store: readTemplate('signal-store/files/__name@dasherize__.store.ts.template'),
        spec: readTemplate('signal-store/files/__name@dasherize__.store.spec.ts.template'),
      },
    },
  };
}

export function renderSchematicsPreviewModule(bundle: SchematicsPreviewBundleData): string {
  const presetUnion = bundle.apiPresetOrder.map((preset) => JSON.stringify(preset)).join(' | ');

  return [
    '// AUTO-GENERATED FILE — DO NOT EDIT DIRECTLY.',
    '// Generated by scripts/generate-schematics-preview.ts from libs/schematics/src/ and workspace package.json manifests.',
    '',
    `export type BrowserApiPreset = ${presetUnion};`,
    '',
    'export interface ApiPresetMetadata {',
    '  readonly injectFn: string | null;',
    '  readonly importPath: string | null;',
    '  readonly refPropName: string;',
    '  readonly description: string;',
    '}',
    '',
    `export const SCHEMATICS_PREVIEW_BUNDLE = ${JSON.stringify(bundle, null, 2)} as const satisfies {`,
    '  readonly managedVersions: Readonly<Record<string, string>>;',
    '  readonly apiPresetOrder: readonly BrowserApiPreset[];',
    '  readonly apiPresets: Readonly<Record<BrowserApiPreset, ApiPresetMetadata>>;',
    '  readonly defaults: {',
    '    readonly ngAdd: {',
    '      readonly skipInstall: boolean;',
    '      readonly skipBrowserWebApis: boolean;',
    '    };',
    '    readonly apiService: {',
    '      readonly api: BrowserApiPreset;',
    '      readonly flat: boolean;',
    '      readonly skipTests: boolean;',
    '    };',
    '    readonly signalStore: {',
    '      readonly flat: boolean;',
    '      readonly skipTests: boolean;',
    '    };',
    '  };',
    '  readonly templates: {',
    '    readonly apiService: {',
    '      readonly service: string;',
    '      readonly spec: string;',
    '    };',
    '    readonly signalStore: {',
    '      readonly store: string;',
    '      readonly spec: string;',
    '    };',
    '  };',
    '};',
    '',
  ].join('\n');
}

function main(): void {
  const bundle = collectSchematicsPreviewBundle(WORKSPACE_ROOT);
  const rendered = renderSchematicsPreviewModule(bundle);
  const updated = writeFileIfChangedFormatted(SCHEMATICS_PREVIEW_OUTPUT_PATH, rendered);
  console.log(
    `✅ Generated ${SCHEMATICS_PREVIEW_OUTPUT_REL_PATH} (${updated ? 'updated' : 'unchanged'}) from libs/schematics/src/`,
  );
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  main();
}
