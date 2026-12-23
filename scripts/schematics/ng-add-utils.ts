import type { SchematicContext, Tree } from '@angular-devkit/schematics';
import { NodePackageInstallTask } from '@angular-devkit/schematics/tasks';

export type DependencyType = 'dependencies' | 'devDependencies';

export interface PackageDependency {
  name: string;
  version: string;
  type: DependencyType;
}

export interface AddProviderOptions {
  project?: string;
  importPath: string;
  importSymbols: string[];
  providerExpression: string;
  alreadyConfiguredToken: string;
}

export interface AddProviderResult {
  updated: boolean;
  alreadyConfigured: boolean;
  configPath: string | null;
}

export interface AddStyleOptions {
  project?: string;
  stylePath: string;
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
      options?: {
        styles?: Array<string | { input?: string }>;
        plugins?: Array<{ path?: string; options?: Record<string, unknown> }>;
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
 * Returns null if the file does not exist or cannot be parsed.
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
 * Ensures a dev-only package is declared in devDependencies rather than dependencies.
 * Moves the entry from dependencies to devDependencies if needed, or adds it to devDependencies.
 * Returns true if package.json was modified.
 */
export function ensureDevDependency(
  tree: Tree,
  packageName: string,
  defaultVersion: string,
): boolean {
  const pkg = readJson<Record<string, unknown>>(tree, 'package.json');
  if (!pkg) {
    return false;
  }

  const deps = pkg['dependencies'] as Record<string, string> | undefined;
  const devDeps = (pkg['devDependencies'] as Record<string, string> | undefined) ?? {};

  let versionToUse = defaultVersion;
  let modified = false;

  if (deps && deps[packageName] !== undefined) {
    versionToUse = deps[packageName];
    delete deps[packageName];
    modified = true;
  }

  if (devDeps[packageName] === undefined) {
    const updatedDevDeps: Record<string, string> = { ...devDeps, [packageName]: versionToUse };
    const sortedDevDeps: Record<string, string> = {};
    for (const key of Object.keys(updatedDevDeps).sort()) {
      sortedDevDeps[key] = updatedDevDeps[key];
    }
    pkg['devDependencies'] = sortedDevDeps;
    modified = true;
  }

  if (modified) {
    writeJson(tree, 'package.json', pkg);
  }

  return modified;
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

  // Find the last import statement (handles single-line, multi-line, and side-effect imports)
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
 * Idempotently adds a stylesheet entry to a project's build styles in angular.json.
 */
export function addStyleToAngularJson(
  tree: Tree,
  context: SchematicContext,
  options: AddStyleOptions,
): boolean {
  const angularJson = readJson<AngularJson>(tree, 'angular.json');
  if (!angularJson?.projects) {
    context.logger.warn(
      `Could not find angular.json. Manually add "${options.stylePath}" to your build styles.`,
    );
    return false;
  }

  const projectName = options.project ?? getDefaultProject(tree);
  if (!projectName || !angularJson.projects[projectName]) {
    context.logger.warn(
      `Could not locate project in angular.json. Manually add "${options.stylePath}" to your build styles.`,
    );
    return false;
  }

  const project = angularJson.projects[projectName];
  const buildTarget = project.architect?.build;
  if (!buildTarget) {
    context.logger.warn(
      `Project "${projectName}" has no build target in angular.json. Manually add "${options.stylePath}" to your styles.`,
    );
    return false;
  }

  buildTarget.options = buildTarget.options ?? {};
  const styles = buildTarget.options.styles ?? [];
  const alreadyPresent = styles.some((entry) =>
    typeof entry === 'string' ? entry === options.stylePath : entry?.input === options.stylePath,
  );

  if (alreadyPresent) {
    context.logger.info(`Style "${options.stylePath}" is already registered in angular.json.`);
    return false;
  }

  buildTarget.options.styles = [...styles, options.stylePath];
  writeJson(tree, 'angular.json', angularJson);
  context.logger.info(`Added "${options.stylePath}" to angular.json styles.`);
  return true;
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
