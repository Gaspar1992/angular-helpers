// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { Tree, type SchematicContext } from '@angular-devkit/schematics';
import {
  addRootProviderRule,
  getProjectRoot,
  getProjectSourceRoot,
} from '../src/utils/workspace.js';

type Topology = 'app-config' | 'custom-config' | 'inline-main' | 'merge-config' | 'ngmodule';

function createMockContext(logs: string[]): SchematicContext {
  return {
    logger: {
      info: (msg: string) => logs.push(`info:${msg}`),
      warn: (msg: string) => logs.push(`warn:${msg}`),
      error: (msg: string) => logs.push(`error:${msg}`),
      debug: (msg: string) => logs.push(`debug:${msg}`),
    },
  } as unknown as SchematicContext;
}

async function runRule(
  rule: ReturnType<typeof addRootProviderRule>,
  tree: Tree,
  context: SchematicContext,
): Promise<Tree> {
  const next = await rule(tree, context);
  if (typeof next === 'function') {
    const result = await next(tree, context);
    if (result && typeof (result as Tree).read === 'function') {
      return result as Tree;
    }
  }
  return tree;
}

function createBuilderWorkspace(
  builder: string,
  topology: Topology,
  buildOptions: Record<string, unknown> = { browser: 'src/main.ts' },
): Tree {
  const tree = Tree.empty();
  tree.create(
    'angular.json',
    JSON.stringify(
      {
        version: 1,
        projects: {
          app: {
            root: '',
            sourceRoot: 'src',
            projectType: 'application',
            architect: {
              build: {
                builder,
                options: buildOptions,
              },
            },
          },
        },
      },
      null,
      2,
    ),
  );

  if (topology === 'app-config') {
    tree.create(
      'src/main.ts',
      `import { bootstrapApplication } from '@angular/platform-browser';\nimport { appConfig } from './app/app.config';\nimport { App } from './app/app';\nbootstrapApplication(App, appConfig);\n`,
    );
    tree.create(
      'src/app/app.config.ts',
      `import { ApplicationConfig } from '@angular/core';\nimport { provideRouter } from '@angular/router';\nexport const appConfig: ApplicationConfig = {\n  providers: [provideRouter([])],\n};\n`,
    );
  } else if (topology === 'custom-config') {
    tree.create(
      'src/main.ts',
      `import { bootstrapApplication } from '@angular/platform-browser';\nimport { customConfig } from './app/config/custom.config';\nimport { App } from './app/app';\nbootstrapApplication(App, customConfig);\n`,
    );
    tree.create(
      'src/app/config/custom.config.ts',
      `import { ApplicationConfig } from '@angular/core';\nexport const customConfig: ApplicationConfig = {\n  providers: [],\n};\n`,
    );
  } else if (topology === 'inline-main') {
    tree.create(
      'src/main.ts',
      `import { bootstrapApplication } from '@angular/platform-browser';\nimport { App } from './app/app';\nbootstrapApplication(App, {\n  providers: [],\n});\n`,
    );
  } else if (topology === 'merge-config') {
    tree.create(
      'src/main.ts',
      `import { mergeApplicationConfig } from '@angular/core';\nimport { bootstrapApplication } from '@angular/platform-browser';\nimport { appConfig } from './app/app.config';\nimport { App } from './app/app';\nbootstrapApplication(App, mergeApplicationConfig(appConfig, { providers: [] }));\n`,
    );
    tree.create(
      'src/app/app.config.ts',
      `import { ApplicationConfig } from '@angular/core';\nexport const appConfig: ApplicationConfig = { providers: [] };\n`,
    );
  } else {
    tree.create(
      'src/main.ts',
      `import { platformBrowserDynamic } from '@angular/platform-browser-dynamic';\nimport { AppModule } from './app/app.module';\nplatformBrowserDynamic().bootstrapModule(AppModule);\n`,
    );
    tree.create(
      'src/app/app.module.ts',
      `import { NgModule } from '@angular/core';\nimport { BrowserModule } from '@angular/platform-browser';\n@NgModule({\n  imports: [BrowserModule],\n  providers: [],\n})\nexport class AppModule {}\n`,
    );
  }

  return tree;
}

describe('workspace schematic utilities', () => {
  describe('getProjectRoot and getProjectSourceRoot', () => {
    it('resolves project root and sourceRoot across single-project and multi-project workspaces', () => {
      const tree = Tree.empty();
      tree.create(
        'angular.json',
        JSON.stringify({
          defaultProject: 'root-app',
          projects: {
            'root-app': {
              root: '',
              sourceRoot: 'src',
            },
            admin: {
              root: 'projects/admin/',
              sourceRoot: 'projects/admin/src/',
            },
            nxApp: {
              root: 'apps/portal',
            },
          },
        }),
      );

      expect(getProjectRoot(tree)).toBe('');
      expect(getProjectSourceRoot(tree)).toBe('src');

      expect(getProjectRoot(tree, 'admin')).toBe('projects/admin');
      expect(getProjectSourceRoot(tree, 'admin')).toBe('projects/admin/src');

      expect(getProjectRoot(tree, 'nxApp')).toBe('apps/portal');
      expect(getProjectSourceRoot(tree, 'nxApp')).toBe('apps/portal/src');
    });

    it('defaults to empty root and src sourceRoot when angular.json is missing', () => {
      const tree = Tree.empty();
      expect(getProjectRoot(tree)).toBe('');
      expect(getProjectSourceRoot(tree)).toBe('src');
    });
  });

  describe('addRootProviderRule capability-based builder detection', () => {
    const customBuilders = [
      '@nx/angular:application',
      '@angular-builders/custom-esbuild:application',
    ] as const;

    const topologies: Array<[Topology, string]> = [
      ['app-config', 'src/app/app.config.ts'],
      ['custom-config', 'src/app/config/custom.config.ts'],
      ['inline-main', 'src/main.ts'],
      ['merge-config', 'src/main.ts'],
      ['ngmodule', 'src/app/app.module.ts'],
    ];

    for (const builder of customBuilders) {
      it.each(topologies)(
        `injects root provider cleanly on ${builder} for %s topology idempotently`,
        async (topology, expectedFile) => {
          const tree = createBuilderWorkspace(builder, topology, { browser: 'src/main.ts' });
          const logs: string[] = [];
          const context = createMockContext(logs);

          const rule = addRootProviderRule({
            importPath: '@angular-helpers/browser-web-apis',
            importSymbols: ['provideBrowserWebApis'],
            providerExpression: 'provideBrowserWebApis()',
            alreadyConfiguredToken: 'provideBrowserWebApis',
          });

          await runRule(rule, tree, context);

          expect(logs.some((line) => line.startsWith('warn:'))).toBe(false);
          const afterFirst = tree.readText(expectedFile);
          expect(afterFirst).toContain(
            "import { provideBrowserWebApis } from '@angular-helpers/browser-web-apis';",
          );
          expect(afterFirst).toContain('provideBrowserWebApis()');

          await runRule(rule, tree, context);
          expect(tree.readText(expectedFile)).toBe(afterFirst);
        },
      );
    }

    it('falls back to ${sourceRoot}/main.ts when neither options.browser nor options.main is set for :application builders', async () => {
      const tree = createBuilderWorkspace('@nx/angular:application', 'custom-config', {});
      const logs: string[] = [];
      const context = createMockContext(logs);

      const rule = addRootProviderRule({
        importPath: '@angular-helpers/storage',
        importSymbols: ['provideStorage'],
        providerExpression: 'provideStorage()',
        alreadyConfiguredToken: 'provideStorage',
      });

      await runRule(rule, tree, context);

      expect(logs.some((line) => line.startsWith('warn:'))).toBe(false);
      const updated = tree.readText('src/app/config/custom.config.ts');
      expect(updated).toContain("import { provideStorage } from '@angular-helpers/storage';");
      expect(updated).toContain('provideStorage()');
    });

    it('resolves aliased named config imports when editing standalone config files', async () => {
      const tree = createBuilderWorkspace('@nx/angular:application', 'app-config', {
        browser: 'src/main.ts',
      });
      tree.overwrite(
        'src/main.ts',
        `import { bootstrapApplication } from '@angular/platform-browser';\nimport { appConfig as customConfig } from './app/app.config';\nimport { App } from './app/app';\nbootstrapApplication(App, customConfig);\n`,
      );
      const logs: string[] = [];
      const context = createMockContext(logs);

      const rule = addRootProviderRule({
        importPath: '@angular-helpers/storage',
        importSymbols: ['provideStorage'],
        providerExpression: 'provideStorage()',
        alreadyConfiguredToken: 'provideStorage',
      });

      await runRule(rule, tree, context);

      expect(logs.some((line) => line.startsWith('warn:'))).toBe(false);
      const updated = tree.readText('src/app/app.config.ts');
      expect(updated).toContain("import { provideStorage } from '@angular-helpers/storage';");
      expect(updated).toContain('provideStorage()');
    });

    it('resolves same-file standalone config variables in main.ts', async () => {
      const tree = createBuilderWorkspace('@nx/angular:application', 'inline-main', {
        browser: 'src/main.ts',
      });
      tree.overwrite(
        'src/main.ts',
        `import { ApplicationConfig } from '@angular/core';\nimport { bootstrapApplication } from '@angular/platform-browser';\nimport { App } from './app/app';\nconst localConfig: ApplicationConfig = {\n  providers: [],\n};\nbootstrapApplication(App, localConfig);\n`,
      );
      const logs: string[] = [];
      const context = createMockContext(logs);

      const rule = addRootProviderRule({
        importPath: '@angular-helpers/storage',
        importSymbols: ['provideStorage'],
        providerExpression: 'provideStorage()',
        alreadyConfiguredToken: 'provideStorage',
      });

      await runRule(rule, tree, context);

      expect(logs.some((line) => line.startsWith('warn:'))).toBe(false);
      const updated = tree.readText('src/main.ts');
      expect(updated).toContain("import { provideStorage } from '@angular-helpers/storage';");
      expect(updated).toContain('providers: [provideStorage()]');
    });

    it('resolves function-based additionalImports paths on custom builders and fallback configs', async () => {
      const customBuilderTree = createBuilderWorkspace('@nx/angular:application', 'custom-config', {
        browser: 'src/main.ts',
      });
      const customLogs: string[] = [];
      const customContext = createMockContext(customLogs);

      const rule = addRootProviderRule({
        importPath: '@angular-helpers/worker-http',
        importSymbols: ['provideWorkerHttpClient'],
        additionalImports: [
          {
            importPath: (targetFilePath) =>
              targetFilePath.includes('/config/')
                ? '../workers/api.worker'
                : './workers/api.worker',
            importSymbols: ['createApiWorker'],
          },
          {
            importPath: '@angular/common/http',
            importSymbols: ['withFetch'],
          },
        ],
        providerExpression: 'provideWorkerHttpClient(createApiWorker(), withFetch())',
        alreadyConfiguredToken: 'provideWorkerHttpClient',
      });

      await runRule(rule, customBuilderTree, customContext);

      expect(customLogs.some((line) => line.startsWith('warn:'))).toBe(false);
      const updatedCustom = customBuilderTree.readText('src/app/config/custom.config.ts');
      expect(updatedCustom).toContain("import { createApiWorker } from '../workers/api.worker';");
      expect(updatedCustom).toContain("import { withFetch } from '@angular/common/http';");
      expect(updatedCustom).toContain('provideWorkerHttpClient(createApiWorker(), withFetch())');

      const fallbackTree = Tree.empty();
      fallbackTree.create(
        'src/app/app.config.ts',
        `import { ApplicationConfig } from '@angular/core';\nexport const appConfig: ApplicationConfig = {\n  providers: [],\n};\n`,
      );
      const fallbackLogs: string[] = [];
      const fallbackContext = createMockContext(fallbackLogs);

      await runRule(rule, fallbackTree, fallbackContext);

      expect(fallbackLogs.some((line) => line.startsWith('warn:'))).toBe(false);
      const updatedFallback = fallbackTree.readText('src/app/app.config.ts');
      expect(updatedFallback).toContain("import { createApiWorker } from './workers/api.worker';");
      expect(updatedFallback).toContain("import { withFetch } from '@angular/common/http';");
      expect(updatedFallback).toContain('provideWorkerHttpClient(createApiWorker(), withFetch())');
    });
  });
});
