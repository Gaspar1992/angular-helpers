import { chain, type Rule, type SchematicContext, type Tree } from '@angular-devkit/schematics';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  addRootProviderRule,
  checkAngularPeerDependency,
  getDefaultProject,
  readJson,
  schedulePackageInstall,
  writeJson,
  type AngularJson,
} from '../../../../scripts/schematics/ng-add-utils';
import type { Schema } from './schema';

const PACKAGE_NAME = '@angular-helpers/worker-http';
const WORKER_TSCONFIG_PATH = 'tsconfig.worker.json';
const SUPPORTED_ESBUILD_PLUGIN_BUILDERS = new Set([
  '@angular-builders/custom-esbuild:application',
  '@angular-builders/custom-esbuild:browser',
]);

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
 * 2. Copies http-api.worker.ts template to workerPath
 * 3. Creates tsconfig.worker.json without polluting root tsconfig.json and registers webWorkerTsConfig in angular.json
 * 4. Adds provideWorkerHttpClient() to the application root
 * 5. Optionally configures esbuild plugin in angular.json for supported custom esbuild builders
 * 6. Schedules package installation
 */
export function ngAdd(options: Schema = {}): Rule {
  const workerPath = options.workerPath ?? 'src/app/workers/http-api.worker.ts';

  return chain([
    (tree: Tree, context: SchematicContext) => {
      checkAngularPeerDependency(tree, context, { packageName: '@angular/core', required: false });
      checkAngularPeerDependency(tree, context, {
        packageName: '@angular/common',
        required: false,
      });

      copyWorkerTemplate(tree, workerPath);
      updateTsConfig(tree);
      return tree;
    },
    addRootProviderRule({
      project: options.project,
      importPath: '@angular-helpers/worker-http/backend',
      importSymbols: ['provideWorkerHttpClient', 'withWorkerConfigs', 'withWorkerRoutes'],
      providerExpression: (targetFilePath) =>
        buildWorkerProviderExpression(workerPath, targetFilePath),
      alreadyConfiguredToken: 'provideWorkerHttpClient',
    }),
    (tree: Tree, context: SchematicContext) => {
      const project = options.project ?? getDefaultProject(tree);
      if (project) {
        updateAngularJson(tree, context, project, Boolean(options.installEsbuildPlugin));
      }

      schedulePackageInstall(context, options.skipInstall, PACKAGE_NAME);

      context.logger.info(`✓ ${PACKAGE_NAME} setup complete!`);
      context.logger.info('  Worker created at: ' + workerPath);
      context.logger.info('  Next steps:');
      context.logger.info('  1. Import WorkerHttpClient in your components');
      context.logger.info('  2. Use provideWorkerHttpClient() with interceptors if needed');
      context.logger.info('  3. Build and test with ng serve');

      return tree;
    },
  ]);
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

function updateTsConfig(tree: Tree): void {
  if (tree.exists(WORKER_TSCONFIG_PATH)) {
    return;
  }

  const extendsTarget = tree.exists('tsconfig.json') ? './tsconfig.json' : undefined;
  const workerTsConfig: Record<string, unknown> = {
    ...(extendsTarget ? { extends: extendsTarget } : {}),
    compilerOptions: {
      lib: ['es2024', 'webworker'],
      types: [],
    },
    include: ['src/**/*.worker.ts'],
  };

  writeJson(tree, WORKER_TSCONFIG_PATH, workerTsConfig);
}

function updateAngularJson(
  tree: Tree,
  context: SchematicContext,
  projectName: string,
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
      buildOptions.webWorkerTsConfig = WORKER_TSCONFIG_PATH;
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
    const testOptions = (architect.test.options ??= {});
    if (!testOptions.webWorkerTsConfig) {
      testOptions.webWorkerTsConfig = WORKER_TSCONFIG_PATH;
      modified = true;
    }
  }

  if (modified) {
    writeJson(tree, 'angular.json', angularJson);
  }
}
