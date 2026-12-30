import { noop, type Rule, type SchematicContext, type Tree } from '@angular-devkit/schematics';
import { NodePackageInstallTask } from '@angular-devkit/schematics/tasks';
import {
  addRootProvider,
  AngularBuilder,
  readWorkspace,
  type ProjectDefinition,
  type WorkspaceDefinition,
} from '@schematics/angular/utility';
import * as path from 'node:path';
import * as ts from 'typescript';

export type DependencyType = 'dependencies' | 'devDependencies';

export interface PackageDependency {
  name: string;
  version: string;
  type: DependencyType;
}

export interface AdditionalImportSpec {
  importPath: string;
  importSymbols: string[];
}

export interface AdditionalImportRuleSpec {
  importPath: string | ((targetFilePath: string) => string);
  importSymbols: string[];
}

export interface AddProviderOptions {
  project?: string;
  importPath: string;
  importSymbols: string[];
  additionalImports?: AdditionalImportSpec[];
  providerExpression: string;
  alreadyConfiguredToken: string;
}

export interface AddRootProviderRuleOptions {
  project?: string;
  importPath: string;
  importSymbols: string[];
  additionalImports?: AdditionalImportRuleSpec[];
  providerExpression: string | ((targetFilePath: string) => string);
  alreadyConfiguredToken: string;
}

export interface AddProviderResult {
  updated: boolean;
  alreadyConfigured: boolean;
  configPath: string | null;
}

export const SUPPORTED_ANGULAR_MAJORS = [20, 21, 22];
export const SUPPORTED_ANGULAR_RANGE = '^20.0.0 || ^21.0.0 || ^22.0.0';

export interface CheckPeerOptions {
  packageName: string;
  expectedMajors: number[];
  rangeLabel: string;
  required?: boolean;
}

export interface CheckAngularPeerOptions {
  packageName?: '@angular/core' | '@angular/common';
  required?: boolean;
}

export interface AngularJsonProject {
  root?: string;
  sourceRoot?: string;
  architect?: {
    build?: {
      builder?: string;
      options?: {
        styles?: Array<string | { input?: string }>;
        plugins?: Array<{ path?: string; options?: Record<string, unknown> }>;
        webWorkerTsConfig?: string;
      };
    };
    test?: {
      builder?: string;
      options?: {
        webWorkerTsConfig?: string;
      };
    };
  };
}

export interface AngularJson {
  defaultProject?: string;
  projects?: Record<string, AngularJsonProject>;
}

/**
 * Safely reads and parses a JSON file from the schematic Tree.
 */
export function readJson<T = Record<string, unknown>>(tree: Tree, filePath: string): T | null {
  if (!tree.exists(filePath)) {
    return null;
  }
  const buffer = tree.read(filePath);
  if (!buffer) {
    return null;
  }
  try {
    return JSON.parse(buffer.toString('utf8')) as T;
  } catch {
    return null;
  }
}

/**
 * Writes a formatted JSON object back to the schematic Tree with a trailing newline.
 */
export function writeJson(tree: Tree, filePath: string, data: unknown): void {
  const serialized = JSON.stringify(data, null, 2) + '\n';
  if (tree.exists(filePath)) {
    tree.overwrite(filePath, serialized);
  } else {
    tree.create(filePath, serialized);
  }
}

/**
 * Resolves the default Angular project name from angular.json, if present.
 */
export function getDefaultProject(tree: Tree): string | undefined {
  const angularJson = readJson<AngularJson>(tree, 'angular.json');
  if (!angularJson?.projects) {
    return undefined;
  }
  const projectNames = Object.keys(angularJson.projects);
  if (projectNames.length === 0) {
    return undefined;
  }
  if (angularJson.defaultProject && angularJson.projects[angularJson.defaultProject]) {
    return angularJson.defaultProject;
  }
  return projectNames[0];
}

/**
 * Resolves the root directory for a given Angular project (defaults to '').
 */
export function getProjectRoot(tree: Tree, project?: string): string {
  const resolvedProject = project ?? getDefaultProject(tree);
  if (resolvedProject) {
    const angularJson = readJson<AngularJson>(tree, 'angular.json');
    const root = angularJson?.projects?.[resolvedProject]?.root;
    if (typeof root === 'string' && root.trim().length > 0) {
      const normalized = root
        .trim()
        .replace(/^\.\/?/, '')
        .replace(/\/+$/, '');
      return normalized;
    }
  }
  return '';
}

/**
 * Resolves the sourceRoot for a given Angular project (defaults to 'src').
 */
export function getProjectSourceRoot(tree: Tree, project?: string): string {
  const resolvedProject = project ?? getDefaultProject(tree);
  if (resolvedProject) {
    const angularJson = readJson<AngularJson>(tree, 'angular.json');
    const sourceRoot = angularJson?.projects?.[resolvedProject]?.sourceRoot;
    if (sourceRoot) {
      return sourceRoot.replace(/\/+$/, '');
    }
    const projectRoot = getProjectRoot(tree, resolvedProject);
    if (projectRoot) {
      return path.posix.join(projectRoot, 'src');
    }
  }
  return 'src';
}

/**
 * Idempotently adds a dependency to package.json if it is not already declared in
 * dependencies or devDependencies. Returns true if package.json was modified.
 */
export function addPackageJsonDependency(tree: Tree, dep: PackageDependency): boolean {
  const pkg = readJson<Record<string, unknown>>(tree, 'package.json');
  if (!pkg) {
    return false;
  }

  const deps = (pkg['dependencies'] as Record<string, string> | undefined) ?? {};
  const devDeps = (pkg['devDependencies'] as Record<string, string> | undefined) ?? {};

  if (deps[dep.name] !== undefined || devDeps[dep.name] !== undefined) {
    return false;
  }

  const targetSection = dep.type === 'devDependencies' ? { ...devDeps } : { ...deps };
  targetSection[dep.name] = dep.version;

  const sortedSection: Record<string, string> = {};
  for (const key of Object.keys(targetSection).sort()) {
    sortedSection[key] = targetSection[key];
  }

  pkg[dep.type] = sortedSection;
  writeJson(tree, 'package.json', pkg);
  return true;
}

/**
 * Checks whether an Angular peer dependency (@angular/core or @angular/common)
 * matches the supported Angular LTS & active range (20 to 22).
 */
export function checkAngularPeerDependency(
  tree: Tree,
  context: SchematicContext,
  options: CheckAngularPeerOptions = {},
): { found: boolean; compatible: boolean; declaredVersion: string | null } {
  return checkPeerDependencyRange(tree, context, {
    packageName: options.packageName ?? '@angular/core',
    expectedMajors: SUPPORTED_ANGULAR_MAJORS,
    rangeLabel: SUPPORTED_ANGULAR_RANGE,
    required: options.required ?? true,
  });
}

/**
 * Checks whether a peer dependency is present in package.json and matches one of the
 * expected major versions. Logs a clear warning when missing or incompatible.
 */
export function checkPeerDependencyRange(
  tree: Tree,
  context: SchematicContext,
  options: CheckPeerOptions,
): { found: boolean; compatible: boolean; declaredVersion: string | null } {
  const pkg = readJson<Record<string, unknown>>(tree, 'package.json');
  if (!pkg) {
    context.logger.warn(
      `Could not read package.json to verify peer dependency "${options.packageName}" (${options.rangeLabel}).`,
    );
    return { found: false, compatible: false, declaredVersion: null };
  }

  const deps = (pkg['dependencies'] as Record<string, string> | undefined) ?? {};
  const devDeps = (pkg['devDependencies'] as Record<string, string> | undefined) ?? {};
  const declaredVersion = deps[options.packageName] ?? devDeps[options.packageName] ?? null;

  if (!declaredVersion) {
    const level = options.required ? 'warn' : 'info';
    context.logger[level](
      `Peer dependency "${options.packageName}" (${options.rangeLabel}) was not found in package.json.`,
    );
    return { found: false, compatible: false, declaredVersion: null };
  }

  const compatible = isVersionSpecCompatible(declaredVersion, options.expectedMajors);
  if (!compatible) {
    context.logger.warn(
      `Peer dependency "${options.packageName}" is "${declaredVersion}", expected ${options.rangeLabel}.`,
    );
  }

  return { found: true, compatible, declaredVersion };
}

function isVersionSpecCompatible(versionSpec: string, expectedMajors: number[]): boolean {
  const trimmed = versionSpec.trim();
  if (
    trimmed === '*' ||
    trimmed === 'latest' ||
    trimmed === 'next' ||
    trimmed.startsWith('catalog:') ||
    trimmed.startsWith('workspace:')
  ) {
    return true;
  }

  const majorMatches = [...trimmed.matchAll(/(?:^|[\s|^~>=<])(\d+)(?:\.\d+)?/g)].map((m) =>
    Number.parseInt(m[1], 10),
  );

  if (majorMatches.length === 0) {
    return true;
  }

  return majorMatches.some((major) => expectedMajors.includes(major));
}

/**
 * Finds the application's app.config.ts candidate paths based on angular.json and conventions.
 */
export function findAppConfigPath(tree: Tree, project?: string): string | null {
  const resolvedProject = project ?? getDefaultProject(tree);
  const candidates: string[] = [];

  if (resolvedProject) {
    const angularJson = readJson<AngularJson>(tree, 'angular.json');
    const sourceRoot = angularJson?.projects?.[resolvedProject]?.sourceRoot;
    if (sourceRoot) {
      candidates.push(`${sourceRoot.replace(/\/$/, '')}/app/app.config.ts`);
    }
    candidates.push(`projects/${resolvedProject}/src/app/app.config.ts`);
  }

  candidates.push('src/app/app.config.ts');

  for (const candidate of candidates) {
    if (tree.exists(candidate)) {
      return candidate;
    }
  }

  return null;
}

/**
 * Idempotently adds an import statement and provider call to app.config.ts.
 *
 * @deprecated Prefer {@link addRootProviderRule} which delegates to `@schematics/angular/utility`
 * `addRootProvider` for standalone `app.config.ts`, inline `main.ts`, `mergeApplicationConfig`,
 * and `NgModule` apps.
 */
export function addProviderToAppConfig(
  tree: Tree,
  context: SchematicContext,
  options: AddProviderOptions,
): AddProviderResult {
  const configPath = findAppConfigPath(tree, options.project);

  if (!configPath) {
    context.logger.warn(
      `Could not find app.config.ts. Manually add ${options.providerExpression} from '${options.importPath}' to your ApplicationConfig providers.`,
    );
    return { updated: false, alreadyConfigured: false, configPath: null };
  }

  let content = tree.read(configPath)?.toString('utf8') ?? '';

  if (content.includes(options.alreadyConfiguredToken)) {
    context.logger.info(
      `Skipping ${configPath} - ${options.alreadyConfiguredToken} already configured.`,
    );
    return { updated: false, alreadyConfigured: true, configPath };
  }

  content = addNamedImport(content, options.importPath, options.importSymbols);
  for (const extraImport of options.additionalImports ?? []) {
    content = addNamedImport(content, extraImport.importPath, extraImport.importSymbols);
  }
  content = insertProviderExpression(content, options.providerExpression);

  tree.overwrite(configPath, content);
  context.logger.info(`Updated ${configPath} with ${options.alreadyConfiguredToken}.`);
  return { updated: true, alreadyConfigured: false, configPath };
}

/**
 * Adds or merges named imports for a module specifier, supporting both single-line and multi-line imports.
 */
export function addNamedImport(content: string, importPath: string, symbols: string[]): string {
  const uniqueSymbols = [...new Set(symbols)];
  if (uniqueSymbols.length === 0) {
    return content;
  }

  const escapedPath = importPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const existingImportRegex = new RegExp(
    `import\\s*\\{([\\s\\S]*?)\\}\\s*from\\s*['"]${escapedPath}['"];?`,
  );
  const existingMatch = content.match(existingImportRegex);

  if (existingMatch && existingMatch.index !== undefined) {
    const existingSymbols = existingMatch[1]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const missingSymbols = uniqueSymbols.filter((s) => !existingSymbols.includes(s));
    if (missingSymbols.length === 0) {
      return content;
    }
    const mergedSymbols = [...existingSymbols, ...missingSymbols];
    const replacement = `import { ${mergedSymbols.join(', ')} } from '${importPath}';`;
    return (
      content.slice(0, existingMatch.index) +
      replacement +
      content.slice(existingMatch.index + existingMatch[0].length)
    );
  }

  const importStatement = `import { ${uniqueSymbols.join(', ')} } from '${importPath}';`;

  const importRegex = /^import\s+(?:[\s\S]*?from\s+)?['"][^'"]+['"];?/gm;
  let lastMatch: RegExpExecArray | null = null;
  let match: RegExpExecArray | null;
  while ((match = importRegex.exec(content)) !== null) {
    lastMatch = match;
  }

  if (lastMatch) {
    const insertIndex = lastMatch.index + lastMatch[0].length;
    return content.slice(0, insertIndex) + '\n' + importStatement + content.slice(insertIndex);
  }

  return importStatement + '\n' + content;
}

/**
 * Inserts a provider expression into the `providers: [...]` array of an ApplicationConfig.
 */
export function insertProviderExpression(content: string, providerExpression: string): string {
  const providersKeyMatch = content.match(/providers\s*:\s*\[/);
  if (providersKeyMatch && providersKeyMatch.index !== undefined) {
    const openBracketIdx = providersKeyMatch.index + providersKeyMatch[0].length - 1;
    let depth = 0;
    let closeBracketIdx = -1;

    for (let i = openBracketIdx; i < content.length; i++) {
      if (content[i] === '[') {
        depth++;
      } else if (content[i] === ']') {
        depth--;
        if (depth === 0) {
          closeBracketIdx = i;
          break;
        }
      }
    }

    if (closeBracketIdx !== -1) {
      const inner = content.slice(openBracketIdx + 1, closeBracketIdx);
      const trimmed = inner.trim();
      const separator = trimmed.length === 0 ? '' : trimmed.endsWith(',') ? '\n    ' : ',\n    ';
      const updatedInner =
        trimmed.length === 0
          ? `\n    ${providerExpression},\n  `
          : `${inner.trimEnd()}${separator}${providerExpression},\n  `;
      return content.slice(0, openBracketIdx + 1) + updatedInner + content.slice(closeBracketIdx);
    }
  }

  const appConfigMatch = content.match(/export\s+const\s+appConfig[^=]*=\s*\{/);
  if (appConfigMatch && appConfigMatch.index !== undefined) {
    const insertIndex = content.indexOf('{', appConfigMatch.index) + 1;
    return (
      content.slice(0, insertIndex) +
      `\n  providers: [${providerExpression}],` +
      content.slice(insertIndex)
    );
  }

  return content;
}

/**
 * Resolves the target project name from an Angular workspace definition.
 */
function resolveWorkspaceProjectName(
  workspace: WorkspaceDefinition,
  requestedProject?: string,
): string | null {
  if (requestedProject) {
    return workspace.projects.has(requestedProject) ? requestedProject : null;
  }

  const defaultProject = workspace.extensions['defaultProject'];
  if (typeof defaultProject === 'string' && workspace.projects.has(defaultProject)) {
    return defaultProject;
  }

  for (const [name, project] of workspace.projects.entries()) {
    if (project.extensions['projectType'] === 'application') {
      return name;
    }
  }

  const first = workspace.projects.keys().next();
  return first.done ? null : first.value;
}

/**
 * Resolves the project's main entry file path using capability-based detection:
 * checks `options.browser` first, then `options.main`, and falls back to
 * `${sourceRoot}/main.ts` for any `:application` builder.
 */
function resolveMainFilePathFromProject(project: ProjectDefinition): string | null {
  const buildTarget = project.targets.get('build');
  if (!buildTarget) {
    return null;
  }

  const options = buildTarget.options;
  const browser = options?.['browser'];
  if (typeof browser === 'string' && browser.trim().length > 0) {
    return browser;
  }

  const main = options?.['main'];
  if (typeof main === 'string' && main.trim().length > 0) {
    return main;
  }

  if (buildTarget.builder.endsWith(':application')) {
    const sourceRoot = project.sourceRoot ?? path.posix.join(project.root, 'src');
    return path.posix.join(sourceRoot, 'main.ts');
  }

  return null;
}

/**
 * Returns true when `@schematics/angular/utility`'s internal `getMainFilePath`
 * resolves the exact same entry file path as `resolveMainFilePathFromProject`.
 */
function angularGetMainFilePathMatches(
  project: ProjectDefinition,
  resolvedMainFilePath: string,
): boolean {
  const buildTarget = project.targets.get('build');
  if (!buildTarget) {
    return false;
  }

  const options = buildTarget.options;
  if (
    buildTarget.builder === AngularBuilder.Application ||
    buildTarget.builder === AngularBuilder.BuildApplication
  ) {
    const sourceRoot = project.sourceRoot ?? path.posix.join(project.root, 'src');
    const browser = options?.['browser'];
    const angularMain =
      typeof browser === 'string' && browser.trim().length > 0
        ? browser
        : path.posix.join(sourceRoot, 'main.ts');
    return angularMain === resolvedMainFilePath;
  }

  const main = options?.['main'];
  return typeof main === 'string' && main === resolvedMainFilePath;
}

function findImportLocalName(
  sourceFile: ts.SourceFile,
  symbolName: string,
  moduleName: string,
): string | null {
  for (const stmt of sourceFile.statements) {
    if (
      !ts.isImportDeclaration(stmt) ||
      !ts.isStringLiteral(stmt.moduleSpecifier) ||
      stmt.moduleSpecifier.text !== moduleName ||
      !stmt.importClause?.namedBindings ||
      !ts.isNamedImports(stmt.importClause.namedBindings)
    ) {
      continue;
    }
    for (const element of stmt.importClause.namedBindings.elements) {
      if ((element.propertyName ?? element.name).text === symbolName) {
        return element.name.text;
      }
    }
  }
  return null;
}

function findBootstrapApplicationCall(sourceFile: ts.SourceFile): ts.CallExpression | null {
  const localName = findImportLocalName(
    sourceFile,
    'bootstrapApplication',
    '@angular/platform-browser',
  );
  if (!localName) {
    return null;
  }

  let result: ts.CallExpression | null = null;
  const walk = (node: ts.Node): void => {
    if (result) {
      return;
    }
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === localName
    ) {
      result = node;
      return;
    }
    node.forEachChild(walk);
  };
  sourceFile.forEachChild(walk);
  return result;
}

function findBootstrapModuleCall(sourceFile: ts.SourceFile): ts.CallExpression | null {
  let result: ts.CallExpression | null = null;
  const walk = (node: ts.Node): void => {
    if (result) {
      return;
    }
    if (
      ts.isCallExpression(node) &&
      ((ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === 'bootstrapModule') ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'bootstrapModule'))
    ) {
      result = node;
      return;
    }
    node.forEachChild(walk);
  };
  sourceFile.forEachChild(walk);
  return result;
}

function findObjectLiteralVariable(
  sourceFile: ts.SourceFile,
  variableName: string,
): ts.ObjectLiteralExpression | null {
  for (const stmt of sourceFile.statements) {
    if (!ts.isVariableStatement(stmt)) {
      continue;
    }
    for (const decl of stmt.declarationList.declarations) {
      if (
        ts.isIdentifier(decl.name) &&
        decl.name.text === variableName &&
        decl.initializer &&
        ts.isObjectLiteralExpression(decl.initializer)
      ) {
        return decl.initializer;
      }
    }
  }
  return null;
}

function hasObjectLiteralVariable(sourceFile: ts.SourceFile, variableName: string): boolean {
  return findObjectLiteralVariable(sourceFile, variableName) !== null;
}

function findAppConfigFileFromIdentifier(
  identifier: ts.Identifier,
  tree: Tree,
  mainFilePath: string,
): string | null {
  const sourceFile = identifier.getSourceFile();
  for (const stmt of sourceFile.statements) {
    if (
      !ts.isImportDeclaration(stmt) ||
      !stmt.importClause?.namedBindings ||
      !ts.isNamedImports(stmt.importClause.namedBindings) ||
      !ts.isStringLiteralLike(stmt.moduleSpecifier) ||
      !stmt.moduleSpecifier.text.startsWith('.')
    ) {
      continue;
    }
    for (const specifier of stmt.importClause.namedBindings.elements) {
      if (specifier.name.text !== identifier.text) {
        continue;
      }
      const importedPath = path.posix.join(
        path.posix.dirname(mainFilePath),
        `${stmt.moduleSpecifier.text}.ts`,
      );
      const importedContent = tree.read(importedPath)?.toString('utf8');
      if (!importedContent) {
        continue;
      }
      const importedSource = ts.createSourceFile(
        importedPath,
        importedContent,
        ts.ScriptTarget.Latest,
        true,
      );
      const targetVarName = (specifier.propertyName ?? specifier.name).text;
      if (hasObjectLiteralVariable(importedSource, targetVarName)) {
        return importedPath;
      }
    }
  }

  return hasObjectLiteralVariable(sourceFile, identifier.text) ? mainFilePath : null;
}

function isMergeAppConfigCall(node: ts.Node, sourceFile: ts.SourceFile): boolean {
  if (!ts.isCallExpression(node)) {
    return false;
  }
  const localName = findImportLocalName(sourceFile, 'mergeApplicationConfig', '@angular/core');
  return (
    Boolean(localName) && ts.isIdentifier(node.expression) && node.expression.text === localName
  );
}

/**
 * Resolves the TypeScript file that `@schematics/angular`'s `addRootProvider` will edit
 * for a given `main.ts` entry point (standalone `app.config.ts`, custom config, inline
 * `main.ts`, `mergeApplicationConfig`, or `AppModule`).
 */
function resolveProviderTargetPath(tree: Tree, mainFilePath: string): string | null {
  const mainContent = tree.read(mainFilePath)?.toString('utf8');
  if (!mainContent) {
    return null;
  }

  const sourceFile = ts.createSourceFile(mainFilePath, mainContent, ts.ScriptTarget.Latest, true);

  const bootstrapAppCall = findBootstrapApplicationCall(sourceFile);
  if (bootstrapAppCall) {
    if (bootstrapAppCall.arguments.length === 0) {
      return null;
    }
    if (bootstrapAppCall.arguments.length === 1) {
      return mainFilePath;
    }
    const configArg = bootstrapAppCall.arguments[1];
    if (ts.isObjectLiteralExpression(configArg)) {
      return mainFilePath;
    }
    if (ts.isIdentifier(configArg)) {
      return findAppConfigFileFromIdentifier(configArg, tree, mainFilePath);
    }
    if (isMergeAppConfigCall(configArg, sourceFile)) {
      return mainFilePath;
    }
    return null;
  }

  const bootstrapModuleCall = findBootstrapModuleCall(sourceFile);
  if (bootstrapModuleCall && bootstrapModuleCall.arguments.length > 0) {
    const moduleArg = bootstrapModuleCall.arguments[0];
    const moduleName = ts.isIdentifier(moduleArg)
      ? moduleArg.text
      : moduleArg.getText(sourceFile).trim();

    for (const stmt of sourceFile.statements) {
      if (
        !ts.isImportDeclaration(stmt) ||
        !stmt.importClause?.namedBindings ||
        !ts.isNamedImports(stmt.importClause.namedBindings) ||
        !ts.isStringLiteralLike(stmt.moduleSpecifier)
      ) {
        continue;
      }
      const matches = stmt.importClause.namedBindings.elements.some(
        (el) => el.name.text === moduleName,
      );
      if (matches) {
        const modulePath = path.posix.join(
          path.posix.dirname(mainFilePath),
          `${stmt.moduleSpecifier.text}.ts`,
        );
        return tree.exists(modulePath) ? modulePath : null;
      }
    }
  }

  return null;
}

function resolveProviderExpression(
  providerExpression: string | ((targetFilePath: string) => string),
  targetFilePath: string,
): string {
  return typeof providerExpression === 'function'
    ? providerExpression(targetFilePath)
    : providerExpression;
}

function insertExpressionIntoObjectLiteralProviders(
  content: string,
  objectLiteral: ts.ObjectLiteralExpression,
  expression: string,
): string {
  let providersArray: ts.ArrayLiteralExpression | null = null;
  for (const prop of objectLiteral.properties) {
    if (
      ts.isPropertyAssignment(prop) &&
      ts.isIdentifier(prop.name) &&
      prop.name.text === 'providers' &&
      ts.isArrayLiteralExpression(prop.initializer)
    ) {
      providersArray = prop.initializer;
      break;
    }
  }

  if (providersArray) {
    if (providersArray.elements.length === 0) {
      const insertPos = providersArray.getStart() + 1;
      return content.slice(0, insertPos) + expression + content.slice(insertPos);
    }
    const lastElement = providersArray.elements[providersArray.elements.length - 1];
    const insertPos = lastElement.getEnd();
    return content.slice(0, insertPos) + ', ' + expression + content.slice(insertPos);
  }

  const propText = `  providers: [${expression}]`;
  if (objectLiteral.properties.length === 0) {
    const insertPos = objectLiteral.getEnd() - 1;
    return content.slice(0, insertPos) + '\n' + propText + '\n' + content.slice(insertPos);
  }

  const hasTrailingComma = objectLiteral.properties.hasTrailingComma;
  const lastProp = objectLiteral.properties[objectLiteral.properties.length - 1];
  const insertPos = lastProp.getEnd() + (hasTrailingComma ? 1 : 0);
  const toInsert = (hasTrailingComma ? '' : ',') + '\n' + propText;
  return content.slice(0, insertPos) + toInsert + content.slice(insertPos);
}

function findNgModuleMetadataObject(
  sourceFile: ts.SourceFile,
  preferredClassName?: string,
): ts.ObjectLiteralExpression | null {
  const ngModuleLocalName =
    findImportLocalName(sourceFile, 'NgModule', '@angular/core') ?? 'NgModule';
  let fallbackMetadata: ts.ObjectLiteralExpression | null = null;

  for (const stmt of sourceFile.statements) {
    if (!ts.isClassDeclaration(stmt)) {
      continue;
    }
    const decorators = ts.getDecorators(stmt);
    if (!decorators) {
      continue;
    }
    for (const decorator of decorators) {
      if (
        ts.isCallExpression(decorator.expression) &&
        ts.isIdentifier(decorator.expression.expression) &&
        decorator.expression.expression.text === ngModuleLocalName &&
        decorator.expression.arguments.length > 0 &&
        ts.isObjectLiteralExpression(decorator.expression.arguments[0])
      ) {
        if (preferredClassName && stmt.name?.text === preferredClassName) {
          return decorator.expression.arguments[0];
        }
        if (!fallbackMetadata) {
          fallbackMetadata = decorator.expression.arguments[0];
        }
      }
    }
  }

  return fallbackMetadata;
}

function findStandaloneConfigNode(
  bootstrapCall: ts.CallExpression,
  tree: Tree,
  mainFilePath: string,
): { filePath: string; content: string; node: ts.ObjectLiteralExpression } | null {
  if (bootstrapCall.arguments.length <= 1) {
    return null;
  }

  const configArg = bootstrapCall.arguments[1];
  const mainSourceFile = bootstrapCall.getSourceFile();

  if (ts.isObjectLiteralExpression(configArg)) {
    return { filePath: mainFilePath, content: mainSourceFile.getFullText(), node: configArg };
  }

  if (ts.isIdentifier(configArg)) {
    for (const stmt of mainSourceFile.statements) {
      if (
        !ts.isImportDeclaration(stmt) ||
        !stmt.importClause?.namedBindings ||
        !ts.isNamedImports(stmt.importClause.namedBindings) ||
        !ts.isStringLiteralLike(stmt.moduleSpecifier) ||
        !stmt.moduleSpecifier.text.startsWith('.')
      ) {
        continue;
      }
      for (const specifier of stmt.importClause.namedBindings.elements) {
        if (specifier.name.text !== configArg.text) {
          continue;
        }
        const importedPath = path.posix.join(
          path.posix.dirname(mainFilePath),
          `${stmt.moduleSpecifier.text}.ts`,
        );
        const importedContent = tree.read(importedPath)?.toString('utf8');
        if (!importedContent) {
          continue;
        }
        const importedSource = ts.createSourceFile(
          importedPath,
          importedContent,
          ts.ScriptTarget.Latest,
          true,
        );
        const targetVarName = (specifier.propertyName ?? specifier.name).text;
        const variableNode = findObjectLiteralVariable(importedSource, targetVarName);
        if (variableNode) {
          return { filePath: importedPath, content: importedContent, node: variableNode };
        }
      }
    }

    const sameFileNode = findObjectLiteralVariable(mainSourceFile, configArg.text);
    if (sameFileNode) {
      return { filePath: mainFilePath, content: mainSourceFile.getFullText(), node: sameFileNode };
    }
  }

  return null;
}

/**
 * Performs a safe TypeScript AST provider edit directly on `mainFilePath` / `targetFilePath`
 * for custom builders (such as `@nx/angular:application` or `@angular-builders/custom-esbuild:application`)
 * rejected by `@schematics/angular/utility`'s internal `getMainFilePath`.
 */
function applyAstProviderEdit(
  tree: Tree,
  mainFilePath: string,
  targetFilePath: string,
  providerExpression: string,
  importSpecs: AdditionalImportSpec[],
): boolean {
  const mainContent = tree.read(mainFilePath)?.toString('utf8');
  if (!mainContent) {
    return false;
  }

  const mainSourceFile = ts.createSourceFile(
    mainFilePath,
    mainContent,
    ts.ScriptTarget.Latest,
    true,
  );
  let updatedContent: string | null = null;
  let fileToWrite = targetFilePath;

  const bootstrapAppCall = findBootstrapApplicationCall(mainSourceFile);
  if (bootstrapAppCall) {
    const appConfig = findStandaloneConfigNode(bootstrapAppCall, tree, mainFilePath);
    if (appConfig) {
      fileToWrite = appConfig.filePath;
      updatedContent = insertExpressionIntoObjectLiteralProviders(
        appConfig.content,
        appConfig.node,
        providerExpression,
      );
    } else if (bootstrapAppCall.arguments.length === 1) {
      const insertPos = bootstrapAppCall.arguments[0].getEnd();
      const newAppConfig = `, {\n  providers: [${providerExpression}]\n}`;
      fileToWrite = mainFilePath;
      updatedContent =
        mainContent.slice(0, insertPos) + newAppConfig + mainContent.slice(insertPos);
    } else if (
      bootstrapAppCall.arguments.length > 1 &&
      isMergeAppConfigCall(bootstrapAppCall.arguments[1], mainSourceFile)
    ) {
      const mergeCall = bootstrapAppCall.arguments[1] as ts.CallExpression;
      const insertPos =
        mergeCall.arguments.length > 0
          ? mergeCall.arguments[mergeCall.arguments.length - 1].getEnd()
          : mergeCall.getEnd() - 1;
      const prefix = mergeCall.arguments.length > 0 ? ', ' : '';
      const newAppConfig = `${prefix}{\n  providers: [${providerExpression}]\n}`;
      fileToWrite = mainFilePath;
      updatedContent =
        mainContent.slice(0, insertPos) + newAppConfig + mainContent.slice(insertPos);
    }
  } else {
    const bootstrapModuleCall = findBootstrapModuleCall(mainSourceFile);
    if (bootstrapModuleCall && bootstrapModuleCall.arguments.length > 0) {
      const moduleArg = bootstrapModuleCall.arguments[0];
      const moduleName = ts.isIdentifier(moduleArg)
        ? moduleArg.text
        : moduleArg.getText(mainSourceFile).trim();
      const targetContent = tree.read(targetFilePath)?.toString('utf8');
      if (targetContent) {
        const targetSource = ts.createSourceFile(
          targetFilePath,
          targetContent,
          ts.ScriptTarget.Latest,
          true,
        );
        const metadataObject = findNgModuleMetadataObject(targetSource, moduleName);
        if (metadataObject) {
          fileToWrite = targetFilePath;
          updatedContent = insertExpressionIntoObjectLiteralProviders(
            targetContent,
            metadataObject,
            providerExpression,
          );
        }
      }
    }
  }

  if (updatedContent === null) {
    return false;
  }

  for (const spec of importSpecs) {
    updatedContent = addNamedImport(updatedContent, spec.importPath, spec.importSymbols);
  }

  tree.overwrite(fileToWrite, updatedContent);
  return true;
}

/**
 * Returns a schematic `Rule` that idempotently wires a root provider across standalone
 * (`app.config.ts`, custom config files, inline `main.ts`, `mergeApplicationConfig`) and
 * `NgModule` (`AppModule`) Angular applications via `@schematics/angular/utility`
 * `addRootProvider` (or safe TypeScript AST edits for custom builders).
 *
 * Falls back to `app.config.ts` detection or a clear manual-setup warning when `angular.json`
 * lacks a valid build entry point.
 */
export function addRootProviderRule(options: AddRootProviderRuleOptions): Rule {
  return async (tree: Tree, context: SchematicContext): Promise<Rule> => {
    let projectName: string | null = null;
    let project: ProjectDefinition | null = null;
    let mainFilePath: string | null = null;

    try {
      const workspace = await readWorkspace(tree);
      projectName = resolveWorkspaceProjectName(workspace, options.project);
      if (projectName) {
        project = workspace.projects.get(projectName) ?? null;
        if (project) {
          mainFilePath = resolveMainFilePathFromProject(project);
        }
      }
    } catch {
      // Minimal workspace without full angular.json schema; handled by fallback below.
    }

    if (projectName && project && mainFilePath && tree.exists(mainFilePath)) {
      const targetFilePath = resolveProviderTargetPath(tree, mainFilePath);
      if (targetFilePath && tree.exists(targetFilePath)) {
        const targetContent = tree.read(targetFilePath)?.toString('utf8') ?? '';
        if (targetContent.includes(options.alreadyConfiguredToken)) {
          context.logger.info(
            `Skipping ${targetFilePath} - ${options.alreadyConfiguredToken} already configured.`,
          );
          return noop();
        }

        const resolvedExpression = resolveProviderExpression(
          options.providerExpression,
          targetFilePath,
        );
        const resolvedImportSpecs: AdditionalImportSpec[] = [
          { importPath: options.importPath, importSymbols: options.importSymbols },
          ...(options.additionalImports ?? []).map((spec) => ({
            importPath:
              typeof spec.importPath === 'function'
                ? spec.importPath(targetFilePath)
                : spec.importPath,
            importSymbols: spec.importSymbols,
          })),
        ];

        if (angularGetMainFilePathMatches(project, mainFilePath)) {
          const symbolToImportPath = new Map<string, string>();
          for (const spec of resolvedImportSpecs) {
            for (const symbol of spec.importSymbols) {
              if (!symbolToImportPath.has(symbol)) {
                symbolToImportPath.set(symbol, spec.importPath);
              }
            }
          }
          const uniqueSymbols = [...symbolToImportPath.keys()];
          const symbolsByLengthDesc = [...uniqueSymbols].sort((a, b) => b.length - a.length);

          context.logger.info(`Updated ${targetFilePath} with ${options.alreadyConfiguredToken}.`);
          return addRootProvider(projectName, ({ code, external }) => {
            const placeholders = new Map<string, string>();
            for (const [symbol, importPath] of symbolToImportPath.entries()) {
              placeholders.set(symbol, external(symbol, importPath));
            }

            let expressionWithPlaceholders = resolvedExpression;
            for (const symbol of symbolsByLengthDesc) {
              const escaped = symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
              const placeholder = placeholders.get(symbol) ?? symbol;
              expressionWithPlaceholders = expressionWithPlaceholders.replace(
                new RegExp(`\\b${escaped}\\b`, 'g'),
                () => placeholder,
              );
            }

            return code`${expressionWithPlaceholders}`;
          });
        }

        if (
          applyAstProviderEdit(
            tree,
            mainFilePath,
            targetFilePath,
            resolvedExpression,
            resolvedImportSpecs,
          )
        ) {
          context.logger.info(`Updated ${targetFilePath} with ${options.alreadyConfiguredToken}.`);
          return noop();
        }
      }
    }

    const fallbackConfigPath = findAppConfigPath(tree, options.project);
    const resolvedTargetPath = fallbackConfigPath ?? 'src/app/app.config.ts';
    const resolvedExpression = resolveProviderExpression(
      options.providerExpression,
      resolvedTargetPath,
    );
    const resolvedAdditionalImports: AdditionalImportSpec[] = (options.additionalImports ?? []).map(
      (spec) => ({
        importPath:
          typeof spec.importPath === 'function'
            ? spec.importPath(resolvedTargetPath)
            : spec.importPath,
        importSymbols: spec.importSymbols,
      }),
    );
    addProviderToAppConfig(tree, context, {
      project: options.project,
      importPath: options.importPath,
      importSymbols: options.importSymbols,
      additionalImports: resolvedAdditionalImports,
      providerExpression: resolvedExpression,
      alreadyConfiguredToken: options.alreadyConfiguredToken,
    });
    return noop();
  };
}

/**
 * Schedules a NodePackageInstallTask unless skipInstall is true.
 */
export function schedulePackageInstall(
  context: SchematicContext,
  skipInstall?: boolean,
  packageName?: string,
): void {
  if (skipInstall) {
    return;
  }
  context.addTask(
    packageName ? new NodePackageInstallTask({ packageName }) : new NodePackageInstallTask(),
  );
}
