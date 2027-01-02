import { SCHEMATICS_PREVIEW_BUNDLE, type BrowserApiPreset } from './schematics-preview.generated';

export interface GeneratedFilePreview {
  readonly path: string;
  readonly language: string;
  readonly content: string;
}

export interface NgAddPreviewOptions {
  readonly skipBrowserWebApis?: boolean;
}

export interface ApiServicePreviewOptions {
  readonly name: string;
  readonly api?: BrowserApiPreset;
  readonly path?: string;
  readonly flat?: boolean;
  readonly skipTests?: boolean;
}

export interface SignalStorePreviewOptions {
  readonly name: string;
  readonly entity?: string;
  readonly path?: string;
  readonly flat?: boolean;
  readonly skipTests?: boolean;
}

type TemplateContext = Readonly<Record<string, string | boolean | null | undefined>>;

const STRING_DASHERIZE_REGEXP = /[ _]/g;
const STRING_DECAMELIZE_REGEXP = /([a-z\d])([A-Z])/g;
const STRING_CAMELIZE_REGEXP = /(-|_|\.|\s)+(.)?/g;
const VALID_SCHEMATIC_NAME_REGEXP = /^[a-zA-Z][a-zA-Z0-9-_]*$/;

const EJS_TAG_REGEXP = /<%([=#-]?)([\s\S]*?)%>/g;
const HELPER_CALL_REGEXP = /^(dasherize|classify)\(\s*([a-zA-Z_$][\w$]*)\s*\)$/;
const IDENTIFIER_REGEXP = /^[a-zA-Z_$][\w$]*$/;
const IF_OPEN_REGEXP = /^if\s*\(\s*(!?)\s*([a-zA-Z_$][\w$]*)\s*\)\s*\{$/;
const ELSE_BRANCH_REGEXP = /^\}\s*else\s*\{$/;

const BROWSER_WEB_APIS_PKG = '@angular-helpers/browser-web-apis';
const CORE_PKG = '@angular-helpers/core';

/**
 * Browser-safe `dasherize()` matching `@angular-devkit/core` `strings.dasherize()`.
 */
export function dasherize(str: string): string {
  return str
    .replace(STRING_DECAMELIZE_REGEXP, '$1_$2')
    .toLowerCase()
    .replace(STRING_DASHERIZE_REGEXP, '-');
}

function camelize(str: string): string {
  return str
    .replace(STRING_CAMELIZE_REGEXP, (_match, _separator, chr: string | undefined) =>
      chr ? chr.toUpperCase() : '',
    )
    .replace(/^([A-Z])/, (match) => match.toLowerCase());
}

function capitalize(str: string): string {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

/**
 * Browser-safe `classify()` matching `@angular-devkit/core` `strings.classify()`.
 */
export function classify(str: string): string {
  return str
    .split('.')
    .map((part) => capitalize(camelize(part)))
    .join('');
}

/**
 * Normalizes a user-typed schematic name into a safe dasherized identifier,
 * falling back to `fallback` when empty or punctuation-only.
 */
export function normalizeSchematicName(raw: string, fallback: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return fallback;
  }
  if (VALID_SCHEMATIC_NAME_REGEXP.test(trimmed)) {
    return dasherize(trimmed);
  }
  const cleaned = trimmed
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return cleaned || fallback;
}

function normalizeTargetDir(
  rawPath: string | undefined,
  defaultPath: string,
  dasherizedName: string,
  flat: boolean,
): string {
  const basePath = rawPath?.trim().replace(/^\/+/, '').replace(/\/+$/, '') || defaultPath;
  return flat ? basePath : `${basePath}/${dasherizedName}`;
}

function evaluateInterpolation(expression: string, context: TemplateContext): string {
  const trimmed = expression.trim();
  const helperMatch = HELPER_CALL_REGEXP.exec(trimmed);
  if (helperMatch) {
    const [, helperName, ident] = helperMatch;
    const rawValue = context[ident];
    const stringValue = rawValue === null || rawValue === undefined ? '' : String(rawValue);
    return helperName === 'dasherize' ? dasherize(stringValue) : classify(stringValue);
  }

  if (IDENTIFIER_REGEXP.test(trimmed)) {
    const rawValue = context[trimmed];
    return rawValue === null || rawValue === undefined ? '' : String(rawValue);
  }

  throw new Error(`Unsupported schematic template interpolation: "${trimmed}"`);
}

interface BranchFrame {
  readonly parentActive: boolean;
  active: boolean;
  hasElse: boolean;
}

/**
 * Deterministic, browser-safe evaluator for the EJS template subset used by
 * `libs/schematics/src/` templates (`<%= ... %>`, `<% if (x) { %>`,
 * `<% } else { %>`, `<% } %>`, `<%# ... %>`) without `eval` or `new Function`.
 */
export function renderSchematicTemplate(template: string, context: TemplateContext): string {
  const branchStack: BranchFrame[] = [];
  const isEmitting = (): boolean => branchStack.every((frame) => frame.active);

  let output = '';
  let lastIndex = 0;

  EJS_TAG_REGEXP.lastIndex = 0;
  let match = EJS_TAG_REGEXP.exec(template);

  while (match !== null) {
    if (match.index > lastIndex && isEmitting()) {
      output += template.slice(lastIndex, match.index);
    }

    const prefix = match[1];
    const body = match[2];

    if (prefix === '#') {
      // Template comment — intentionally ignored.
    } else if (prefix === '=') {
      if (isEmitting()) {
        output += evaluateInterpolation(body, context);
      }
    } else if (prefix === '') {
      const directive = body.trim();
      const ifMatch = IF_OPEN_REGEXP.exec(directive);
      if (ifMatch) {
        const [, negated, ident] = ifMatch;
        const parentActive = isEmitting();
        const condition = Boolean(context[ident]);
        const active = parentActive && (negated === '!' ? !condition : condition);
        branchStack.push({ parentActive, active, hasElse: false });
      } else if (ELSE_BRANCH_REGEXP.test(directive)) {
        const frame = branchStack[branchStack.length - 1];
        if (!frame || frame.hasElse) {
          throw new Error('Unexpected "<% } else { %>" in schematic template.');
        }
        frame.hasElse = true;
        frame.active = frame.parentActive && !frame.active;
      } else if (directive === '}') {
        if (branchStack.length === 0) {
          throw new Error('Unexpected "<% } %>" in schematic template.');
        }
        branchStack.pop();
      } else {
        throw new Error(`Unsupported schematic template directive: "${directive}"`);
      }
    } else {
      throw new Error(`Unsupported schematic template tag prefix: "<%${prefix}"`);
    }

    lastIndex = EJS_TAG_REGEXP.lastIndex;
    match = EJS_TAG_REGEXP.exec(template);
  }

  if (branchStack.length > 0) {
    throw new Error('Unclosed conditional block in schematic template.');
  }

  if (lastIndex < template.length) {
    output += template.slice(lastIndex);
  }

  return output;
}

export function formatPackageJsonDependencyPreview(packageName: string, version: string): string {
  return JSON.stringify(
    {
      dependencies: {
        [packageName]: version,
      },
    },
    null,
    2,
  );
}

export function renderNgAddPreview(
  options: NgAddPreviewOptions = {},
): readonly GeneratedFilePreview[] {
  if (options.skipBrowserWebApis) {
    return [];
  }

  const browserWebApisVersion = SCHEMATICS_PREVIEW_BUNDLE.managedVersions[BROWSER_WEB_APIS_PKG];

  return [
    {
      path: 'src/app/app.config.ts',
      language: 'typescript',
      content: `import { ApplicationConfig } from '@angular/core';
import { provideBrowserWebApis } from '${BROWSER_WEB_APIS_PKG}';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserWebApis(),
  ],
};`,
    },
    {
      path: 'package.json (dependency)',
      language: 'json',
      content: formatPackageJsonDependencyPreview(BROWSER_WEB_APIS_PKG, browserWebApisVersion),
    },
  ];
}

export function renderApiServicePreview(
  options: ApiServicePreviewOptions,
): readonly GeneratedFilePreview[] {
  const dasherizedName = normalizeSchematicName(options.name, 'location-tracker');
  const presetKey: BrowserApiPreset =
    options.api ?? SCHEMATICS_PREVIEW_BUNDLE.defaults.apiService.api;
  const preset = SCHEMATICS_PREVIEW_BUNDLE.apiPresets[presetKey];
  const dir = normalizeTargetDir(
    options.path,
    'src/app/services',
    dasherizedName,
    options.flat ?? SCHEMATICS_PREVIEW_BUNDLE.defaults.apiService.flat,
  );
  const skipTests = options.skipTests ?? SCHEMATICS_PREVIEW_BUNDLE.defaults.apiService.skipTests;

  const context: TemplateContext = {
    name: dasherizedName,
    api: presetKey,
    injectFn: preset.injectFn,
    importPath: preset.importPath,
    refPropName: preset.refPropName,
    description: preset.description,
  };

  const files: GeneratedFilePreview[] = [
    {
      path: `${dir}/${dasherizedName}.service.ts`,
      language: 'typescript',
      content: renderSchematicTemplate(
        SCHEMATICS_PREVIEW_BUNDLE.templates.apiService.service,
        context,
      ),
    },
  ];

  if (!skipTests) {
    files.push({
      path: `${dir}/${dasherizedName}.service.spec.ts`,
      language: 'typescript',
      content: renderSchematicTemplate(
        SCHEMATICS_PREVIEW_BUNDLE.templates.apiService.spec,
        context,
      ),
    });
  }

  if (preset.injectFn) {
    files.push({
      path: 'package.json (dependency)',
      language: 'json',
      content: formatPackageJsonDependencyPreview(
        BROWSER_WEB_APIS_PKG,
        SCHEMATICS_PREVIEW_BUNDLE.managedVersions[BROWSER_WEB_APIS_PKG],
      ),
    });
  }

  return files;
}

export function renderSignalStorePreview(
  options: SignalStorePreviewOptions,
): readonly GeneratedFilePreview[] {
  const dasherizedName = normalizeSchematicName(options.name, 'tasks');
  const classifiedName = classify(dasherizedName);
  const trimmedEntity = options.entity?.trim();
  const entityName = trimmedEntity ? classify(trimmedEntity) : `${classifiedName}Item`;
  const dir = normalizeTargetDir(
    options.path,
    'src/app/stores',
    dasherizedName,
    options.flat ?? SCHEMATICS_PREVIEW_BUNDLE.defaults.signalStore.flat,
  );
  const skipTests = options.skipTests ?? SCHEMATICS_PREVIEW_BUNDLE.defaults.signalStore.skipTests;

  const context: TemplateContext = {
    name: dasherizedName,
    entityName,
  };

  const files: GeneratedFilePreview[] = [
    {
      path: `${dir}/${dasherizedName}.store.ts`,
      language: 'typescript',
      content: renderSchematicTemplate(
        SCHEMATICS_PREVIEW_BUNDLE.templates.signalStore.store,
        context,
      ),
    },
  ];

  if (!skipTests) {
    files.push({
      path: `${dir}/${dasherizedName}.store.spec.ts`,
      language: 'typescript',
      content: renderSchematicTemplate(
        SCHEMATICS_PREVIEW_BUNDLE.templates.signalStore.spec,
        context,
      ),
    });
  }

  files.push({
    path: 'package.json (dependency)',
    language: 'json',
    content: formatPackageJsonDependencyPreview(
      CORE_PKG,
      SCHEMATICS_PREVIEW_BUNDLE.managedVersions[CORE_PKG],
    ),
  });

  return files;
}
