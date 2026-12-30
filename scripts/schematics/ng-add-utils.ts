import type { SchematicContext, Tree } from '@angular-devkit/schematics';
import {
  getDefaultProject,
  readJson,
  writeJson,
  type AngularJson,
} from '../../libs/schematics/src/utils/workspace.js';

/** @public */
export {
  SUPPORTED_ANGULAR_MAJORS,
  SUPPORTED_ANGULAR_RANGE,
  addNamedImport,
  addPackageJsonDependency,
  addProviderToAppConfig,
  addRootProviderRule,
  checkAngularPeerDependency,
  checkPeerDependencyRange,
  findAppConfigPath,
  getDefaultProject,
  getProjectRoot,
  getProjectSourceRoot,
  insertProviderExpression,
  readJson,
  schedulePackageInstall,
  writeJson,
  type AdditionalImportRuleSpec,
  type AdditionalImportSpec,
  type AddProviderOptions,
  type AddProviderResult,
  type AddRootProviderRuleOptions,
  type AngularJson,
  type AngularJsonProject,
  type CheckAngularPeerOptions,
  type CheckPeerOptions,
  type DependencyType,
  type PackageDependency,
} from '../../libs/schematics/src/utils/workspace.js';

export interface AddStyleOptions {
  project?: string;
  stylePath: string;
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
