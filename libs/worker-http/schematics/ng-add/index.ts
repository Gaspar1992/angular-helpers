import { chain, type Rule, type SchematicContext, type Tree } from '@angular-devkit/schematics';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  addRootProviderRule,
  checkAngularPeerDependency,
  getDefaultProject,
  getProjectRoot,
  getProjectSourceRoot,
  readJson,
  schedulePackageInstall,
  writeJson,
  type AngularJson,
} from '../../../../scripts/schematics/ng-add-utils';
import type { Schema } from './schema';

const PACKAGE_NAME = '@angular-helpers/worker-http';
const WORKER_TSCONFIG_FILENAME = 'tsconfig.worker.json';
const SUPPORTED_ESBUILD_PLUGIN_BUILDERS = new Set([
  '@angular-builders/custom-esbuild:application',
  '@angular-builders/custom-esbuild:browser',
]);

function toRelativePosixPath(fromDir: string, toPath: string): string {
  const rel = path.posix.relative(fromDir, toPath);
  return rel.startsWith('.') ? rel : `./${rel}`;
}

function supportsTestWebWorkerTsConfig(testBuilder?: string): boolean {
  if (!testBuilder) {
    return true;
  }
  return testBuilder.endsWith(':karma');
}

function computeRelativeWorkerSpec(workerPath: string, targetFilePath: string): string {
  const normalizedWorker = workerPath.replace(/^\/+/, '').replace(/\.ts$/, '');
  const normalizedTargetDir = path.posix.dirname(targetFilePath.replace(/^\/+/, ''));
  const rel = path.posix.relative(normalizedTargetDir, normalizedWorker);
  return rel.startsWith('.') ? rel : `./${rel}`;
}

function buildWorkerProviderExpression(workerPath: string, targetFilePath: string): string {
  const relativeWorkerSpec = computeRelativeWorkerSpec(workerPath, targetFilePath);
  return `provideWorkerHttpClient(
    withWorkerConfigs([
      {
        id: 'http',
        workerUrl: new URL('${relativeWorkerSpec}', import.meta.url),
        maxInstances: 2,
      },
    ]),
    withWorkerRoutes([
      {
        pattern: /^\\/api\\//,
        worker: 'http',
      },
    ]),
  )`;
}

/**
 * ng-add schematic for @angular-helpers/worker-http
 *
 * Performs the following setup:
 * 1. Verifies optional @angular/core and @angular/common (Angular 20-22) peer compatibility
 * 2. Copies http-api.worker.ts template to workerPath (resolved from the target project's sourceRoot)
 * 3. Creates project-scoped tsconfig.worker.json without polluting root tsconfig.json and registers webWorkerTsConfig in angular.json
 * 4. Adds provideWorkerHttpClient() to the application root
 * 5. Optionally configures esbuild plugin in angular.json for supported custom esbuild builders
 * 6. Schedules package installation
 */
export function ngAdd(options: Schema = {}): Rule {
  return (tree: Tree, context: SchematicContext): Rule => {
    const projectName = options.project ?? getDefaultProject(tree);
    const sourceRoot = getProjectSourceRoot(tree, projectName);
    const projectRoot = getProjectRoot(tree, projectName);
    const explicitWorkerPath = options.workerPath?.trim()
      ? options.workerPath.trim().replace(/^\/+/, '')
      : undefined;
    const workerPath =
      explicitWorkerPath ?? path.posix.join(sourceRoot, 'app/workers/http-api.worker.ts');
    const workerTsConfigPath = projectRoot
      ? path.posix.join(projectRoot, WORKER_TSCONFIG_FILENAME)
      : WORKER_TSCONFIG_FILENAME;

    checkAngularPeerDependency(tree, context, { packageName: '@angular/core', required: false });
    checkAngularPeerDependency(tree, context, {
      packageName: '@angular/common',
      required: false,
    });

    copyWorkerTemplate(tree, workerPath);
    updateTsConfig(tree, workerTsConfigPath, sourceRoot, explicitWorkerPath);

    return chain([
      addRootProviderRule({
        project: options.project,
        importPath: '@angular-helpers/worker-http/backend',
        importSymbols: ['provideWorkerHttpClient', 'withWorkerConfigs', 'withWorkerRoutes'],
        providerExpression: (targetFilePath) =>
          buildWorkerProviderExpression(workerPath, targetFilePath),
        alreadyConfiguredToken: 'provideWorkerHttpClient',
      }),
      (updatedTree: Tree, updatedContext: SchematicContext) => {
        if (projectName) {
          updateAngularJson(
            updatedTree,
            updatedContext,
            projectName,
            workerTsConfigPath,
            Boolean(options.installEsbuildPlugin),
          );
        }

        schedulePackageInstall(updatedContext, options.skipInstall, PACKAGE_NAME);

        updatedContext.logger.info(`✓ ${PACKAGE_NAME} setup complete!`);
        updatedContext.logger.info('  Worker created at: ' + workerPath);
        updatedContext.logger.info('  Next steps:');
        updatedContext.logger.info('  1. Import WorkerHttpClient in your components');
        updatedContext.logger.info(
          '  2. Use provideWorkerHttpClient() with interceptors if needed',
        );
        updatedContext.logger.info('  3. Build and test with ng serve');

        return updatedTree;
      },
    ]);
  };
}

function copyWorkerTemplate(tree: Tree, workerPath: string): void {
  if (tree.exists(workerPath)) {
    return;
  }

  const templatePath = path.join(__dirname, 'files', 'http-api.worker.ts.template');
  if (fs.existsSync(templatePath)) {
    const templateContent = fs.readFileSync(templatePath, 'utf8');
    tree.create(workerPath, templateContent);
    return;
  }

  const workerContent = `/// <reference lib="webworker" />

import { createConfigurableWorkerPipeline } from '@angular-helpers/worker-http/interceptors';

/**
 * HTTP API Worker
 *
 * This worker handles HTTP requests off the main thread,
 * with configurable interceptors, serialization, and crypto.
 *
 * Interceptors configured via \`withWorkerInterceptors([...])\` in
 * \`provideWorkerHttpClient()\` are automatically wired during startup.
 * Register custom factories with \`registerInterceptor(name, factory)\`
 * before calling \`createConfigurableWorkerPipeline()\`.
 */
createConfigurableWorkerPipeline();
`;

  tree.create(workerPath, workerContent);
}

function updateTsConfig(
  tree: Tree,
  workerTsConfigPath: string,
  sourceRoot: string,
  explicitWorkerPath?: string,
): void {
  if (tree.exists(workerTsConfigPath)) {
    return;
  }

  const tsConfigDir = path.posix.dirname(workerTsConfigPath);
  const workspaceTsConfig = tree.exists('tsconfig.json')
    ? 'tsconfig.json'
    : tree.exists('tsconfig.base.json')
      ? 'tsconfig.base.json'
      : undefined;
  const extendsTarget = workspaceTsConfig
    ? toRelativePosixPath(tsConfigDir, workspaceTsConfig)
    : undefined;

  const relativeSourceRoot = path.posix.relative(tsConfigDir, sourceRoot);
  const workerGlob = relativeSourceRoot
    ? path.posix.join(relativeSourceRoot, '**/*.worker.ts')
    : '**/*.worker.ts';
  const include = [workerGlob];

  if (explicitWorkerPath) {
    const relativeWorkerPath = path.posix.relative(tsConfigDir, explicitWorkerPath);
    if (relativeWorkerPath && !include.includes(relativeWorkerPath)) {
      include.push(relativeWorkerPath);
    }
  }

  const workerTsConfig: Record<string, unknown> = {
    ...(extendsTarget ? { extends: extendsTarget } : {}),
    compilerOptions: {
      lib: ['es2024', 'webworker'],
      types: [],
    },
    include,
  };

  writeJson(tree, workerTsConfigPath, workerTsConfig);
}

function updateAngularJson(
  tree: Tree,
  context: SchematicContext,
  projectName: string,
  workerTsConfigPath: string,
  installEsbuildPlugin: boolean,
): void {
  const angularJson = readJson<AngularJson>(tree, 'angular.json');
  const architect = angularJson?.projects?.[projectName]?.architect;
  if (!angularJson || !architect) {
    return;
  }

  let modified = false;

  if (architect.build) {
    const buildOptions = (architect.build.options ??= {});
    if (!buildOptions.webWorkerTsConfig) {
      buildOptions.webWorkerTsConfig = workerTsConfigPath;
      modified = true;
    }

    if (installEsbuildPlugin) {
      const builder = architect.build.builder;
      if (builder && SUPPORTED_ESBUILD_PLUGIN_BUILDERS.has(builder)) {
        const plugins = buildOptions.plugins ?? [];
        const pluginConfig = {
          path: '@angular-helpers/worker-http/esbuild-plugin',
          options: {
            autoDiscover: true,
          },
        };

        if (!plugins.some((p) => p.path === pluginConfig.path)) {
          buildOptions.plugins = [...plugins, pluginConfig];
          modified = true;
        }
      } else {
        const builderLabel = builder ? `"${builder}"` : 'an unspecified builder';
        context.logger.warn(
          `Skipping esbuild plugin registration in angular.json: project "${projectName}" uses ${builderLabel}, which does not support architect.build.options.plugins. ` +
            `Switch to a supported custom esbuild builder (${[...SUPPORTED_ESBUILD_PLUGIN_BUILDERS].join(' or ')}) or configure workerHttpPlugin manually in your custom esbuild config.`,
        );
      }
    }
  }

  if (architect.test) {
    if (!architect.test.options?.webWorkerTsConfig) {
      if (supportsTestWebWorkerTsConfig(architect.test.builder)) {
        const testOptions = (architect.test.options ??= {});
        testOptions.webWorkerTsConfig = workerTsConfigPath;
        modified = true;
      } else {
        context.logger.info(
          `Skipping architect.test.options.webWorkerTsConfig for project "${projectName}": test builder "${architect.test.builder}" does not support webWorkerTsConfig.`,
        );
      }
    }
  }

  if (modified) {
    writeJson(tree, 'angular.json', angularJson);
  }
}
