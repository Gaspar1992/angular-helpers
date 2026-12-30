// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import { execSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as ts from 'typescript';

describe('worker-http ng-add schematic', () => {
  const collectionPath = path.resolve(process.cwd(), 'dist/worker-http/schematics/collection.json');

  beforeAll(() => {
    execSync('pnpm --filter @angular-helpers/worker-http run build:schematics', {
      stdio: 'inherit',
    });
  });

  function createWorkspaceTree(
    includeAppConfig = true,
    angularVersion: string | null = '^22.0.0',
    angularJson: Record<string, unknown> | null = {
      projects: {
        app: {
          architect: {
            build: { builder: '@angular/build:application', options: {} },
            test: { options: {} },
          },
        },
      },
    },
  ): Tree {
    const tree = Tree.empty();
    const dependencies: Record<string, string> = {};
    if (angularVersion !== null) {
      dependencies['@angular/core'] = angularVersion;
      dependencies['@angular/common'] = angularVersion;
    }
    tree.create('package.json', JSON.stringify({ name: 'test-app', dependencies }, null, 2) + '\n');
    if (angularJson !== null) {
      tree.create('angular.json', JSON.stringify(angularJson, null, 2) + '\n');
    }
    tree.create('tsconfig.json', JSON.stringify({ compilerOptions: { lib: ['es2024', 'dom'] } }));
    if (includeAppConfig) {
      tree.create(
        'src/app/app.config.ts',
        `import { ApplicationConfig } from '@angular/core';\nexport const appConfig: ApplicationConfig = {\n  providers: [\n    provideRouter([])\n  ]\n};\n`,
      );
    }
    return tree;
  }

  it.each(['^20.0.0', '^21.0.0', '^22.0.0'])(
    'emits zero warnings on Angular %s workspaces',
    async (angularVersion) => {
      const runner = new SchematicTestRunner('@angular-helpers/worker-http', collectionPath);
      const tree = createWorkspaceTree(true, angularVersion);
      const logs: string[] = [];
      runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

      await runner.runSchematic('ng-add', {}, tree);

      expect(logs.some((line) => line.startsWith('warn:'))).toBe(false);
    },
  );

  it('emits zero warnings when optional Angular peers are omitted', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/worker-http', collectionPath);
    const tree = createWorkspaceTree(true, null);
    const logs: string[] = [];
    runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

    await runner.runSchematic('ng-add', {}, tree);

    expect(logs.some((line) => line.startsWith('warn:'))).toBe(false);
  });

  it('warns on incompatible Angular 19 workspaces', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/worker-http', collectionPath);
    const tree = createWorkspaceTree(true, '^19.0.0');
    const logs: string[] = [];
    runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

    await runner.runSchematic('ng-add', {}, tree);

    expect(logs.some((line) => line.startsWith('warn:') && line.includes('@angular/core'))).toBe(
      true,
    );
    expect(logs.some((line) => line.startsWith('warn:') && line.includes('@angular/common'))).toBe(
      true,
    );
  });

  it('creates tsconfig.worker.json, registers webWorkerTsConfig on build and test, and scaffolds a valid worker', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/worker-http', collectionPath);
    const tree = createWorkspaceTree();

    const resultTree = await runner.runSchematic(
      'ng-add',
      { workerPath: 'src/app/custom/my.worker.ts' },
      tree,
    );

    expect(resultTree.exists('tsconfig.worker.json')).toBe(true);
    const rootTs = JSON.parse(resultTree.readContent('tsconfig.json'));
    expect(rootTs.compilerOptions.lib).not.toContain('webworker');

    const angularJson = JSON.parse(resultTree.readContent('angular.json'));
    expect(angularJson.projects.app.architect.build.options.webWorkerTsConfig).toBe(
      'tsconfig.worker.json',
    );
    expect(angularJson.projects.app.architect.test.options.webWorkerTsConfig).toBe(
      'tsconfig.worker.json',
    );
    expect(angularJson.projects.app.architect.build.options.plugins).toBeUndefined();

    const appConfig = resultTree.readContent('src/app/app.config.ts');
    expect(appConfig).toContain("new URL('./custom/my.worker', import.meta.url)");
    expect(appConfig).toContain('withWorkerRoutes');
    expect(appConfig).toContain("worker: 'http'");
    expect(appConfig).toContain('provideRouter([])');

    const workerFile = resultTree.readContent('src/app/custom/my.worker.ts');
    expect(workerFile).toContain('/// <reference lib="webworker" />');
    expect(workerFile).toContain('@angular-helpers/worker-http/interceptors');
    expect(workerFile).toContain('createConfigurableWorkerPipeline()');
    expect(workerFile).not.toContain('createWorkerPipeline([])');
    expect(workerFile).not.toContain('@angular-helpers/worker-http/backend');
    expect(workerFile).not.toContain('createWorkerMessageLoop');
  });

  it('skips scheduling package installation when skipInstall is true', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/worker-http', collectionPath);
    const tree = createWorkspaceTree();

    await runner.runSchematic('ng-add', { skipInstall: true }, tree);
    expect(runner.tasks.some((task) => task.name === 'node-package')).toBe(false);

    const defaultRunner = new SchematicTestRunner('@angular-helpers/worker-http', collectionPath);
    await defaultRunner.runSchematic('ng-add', {}, createWorkspaceTree());
    expect(defaultRunner.tasks.some((task) => task.name === 'node-package')).toBe(true);
  });

  it('scaffolds createConfigurableWorkerPipeline() in the inline fallback when template file is missing', async () => {
    const distSchematicsDir = path.dirname(collectionPath);
    const tempDir = fs.mkdtempSync(
      path.join(path.dirname(distSchematicsDir), '.schematics-fallback-test-'),
    );
    try {
      fs.cpSync(distSchematicsDir, tempDir, { recursive: true });
      fs.rmSync(path.join(tempDir, 'ng-add', 'files'), { recursive: true, force: true });

      const fallbackRunner = new SchematicTestRunner(
        '@angular-helpers/worker-http',
        path.join(tempDir, 'collection.json'),
      );
      const resultTree = await fallbackRunner.runSchematic(
        'ng-add',
        { skipInstall: true },
        createWorkspaceTree(),
      );

      const workerFile = resultTree.readContent('src/app/workers/http-api.worker.ts');
      expect(workerFile).toContain('createConfigurableWorkerPipeline()');
      expect(workerFile).not.toContain('createWorkerPipeline([])');
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('preserves existing webWorkerTsConfig values in angular.json', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/worker-http', collectionPath);
    const tree = createWorkspaceTree(true, '^22.0.0', {
      projects: {
        app: {
          architect: {
            build: { options: { webWorkerTsConfig: 'custom.worker.json' } },
            test: { options: { webWorkerTsConfig: 'custom.test.worker.json' } },
          },
        },
      },
    });

    const resultTree = await runner.runSchematic('ng-add', {}, tree);
    const angularJson = JSON.parse(resultTree.readContent('angular.json'));
    expect(angularJson.projects.app.architect.build.options.webWorkerTsConfig).toBe(
      'custom.worker.json',
    );
    expect(angularJson.projects.app.architect.test.options.webWorkerTsConfig).toBe(
      'custom.test.worker.json',
    );
  });

  it('skips angular.json updates cleanly when angular.json or architect.test is absent', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/worker-http', collectionPath);

    const noAngularJsonTree = createWorkspaceTree(true, '^22.0.0', null);
    const resultWithoutAngularJson = await runner.runSchematic('ng-add', {}, noAngularJsonTree);
    expect(resultWithoutAngularJson.exists('angular.json')).toBe(false);
    expect(resultWithoutAngularJson.exists('tsconfig.worker.json')).toBe(true);

    const noTestTargetTree = createWorkspaceTree(true, '^22.0.0', {
      projects: {
        app: {
          architect: {
            build: { options: {} },
          },
        },
      },
    });
    const resultWithoutTest = await runner.runSchematic('ng-add', {}, noTestTargetTree);
    const angularJson = JSON.parse(resultWithoutTest.readContent('angular.json'));
    expect(angularJson.projects.app.architect.build.options.webWorkerTsConfig).toBe(
      'tsconfig.worker.json',
    );
    expect(angularJson.projects.app.architect.test).toBeUndefined();
  });

  it('skips options.plugins and logs a warning for standard Angular builders when installEsbuildPlugin is true', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/worker-http', collectionPath);
    const tree = createWorkspaceTree();
    const logs: string[] = [];
    runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

    const resultTree = await runner.runSchematic('ng-add', { installEsbuildPlugin: true }, tree);
    const angularJson = JSON.parse(resultTree.readContent('angular.json'));

    expect(angularJson.projects.app.architect.build.options.webWorkerTsConfig).toBe(
      'tsconfig.worker.json',
    );
    expect(angularJson.projects.app.architect.build.options.plugins).toBeUndefined();
    expect(
      logs.some(
        (line) =>
          line.startsWith('warn:') &&
          line.includes('@angular/build:application') &&
          line.includes('@angular-builders/custom-esbuild:application'),
      ),
    ).toBe(true);
  });

  it.each([
    ['missing builder', { options: {} }, 'unspecified builder'],
    ['unknown builder', { builder: '@custom/unknown:build', options: {} }, '@custom/unknown:build'],
  ] as const)(
    'skips options.plugins and warns cleanly when %s is configured with installEsbuildPlugin',
    async (_label, buildTarget, expectedWarningFragment) => {
      const runner = new SchematicTestRunner('@angular-helpers/worker-http', collectionPath);
      const tree = createWorkspaceTree(true, '^22.0.0', {
        projects: {
          app: {
            architect: {
              build: buildTarget,
              test: { options: {} },
            },
          },
        },
      });
      const logs: string[] = [];
      runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

      const resultTree = await runner.runSchematic('ng-add', { installEsbuildPlugin: true }, tree);
      const angularJson = JSON.parse(resultTree.readContent('angular.json'));

      expect(angularJson.projects.app.architect.build.options.webWorkerTsConfig).toBe(
        'tsconfig.worker.json',
      );
      expect(angularJson.projects.app.architect.build.options.plugins).toBeUndefined();
      expect(
        logs.some((line) => line.startsWith('warn:') && line.includes(expectedWarningFragment)),
      ).toBe(true);
    },
  );

  it.each([
    '@angular-builders/custom-esbuild:application',
    '@angular-builders/custom-esbuild:browser',
  ])(
    'registers esbuild plugin in angular.json for supported custom builder %s',
    async (builder) => {
      const runner = new SchematicTestRunner('@angular-helpers/worker-http', collectionPath);
      const tree = createWorkspaceTree(true, '^22.0.0', {
        projects: {
          app: {
            architect: {
              build: { builder, options: {} },
              test: { options: {} },
            },
          },
        },
      });
      const logs: string[] = [];
      runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

      const resultTree = await runner.runSchematic('ng-add', { installEsbuildPlugin: true }, tree);
      const angularJson = JSON.parse(resultTree.readContent('angular.json'));

      expect(angularJson.projects.app.architect.build.options.plugins).toEqual([
        {
          path: '@angular-helpers/worker-http/esbuild-plugin',
          options: { autoDiscover: true },
        },
      ]);
      expect(logs.some((line) => line.startsWith('warn:'))).toBe(false);
    },
  );

  it('is idempotent when run a second time', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/worker-http', collectionPath);
    const tree = createWorkspaceTree(true, '^22.0.0', {
      projects: {
        app: {
          architect: {
            build: { builder: '@angular-builders/custom-esbuild:application', options: {} },
            test: { options: {} },
          },
        },
      },
    });

    const firstRun = await runner.runSchematic('ng-add', { installEsbuildPlugin: true }, tree);
    const configAfterFirst = firstRun.readContent('src/app/app.config.ts');
    const pkgAfterFirst = firstRun.readContent('package.json');
    const angularAfterFirst = firstRun.readContent('angular.json');
    const workerAfterFirst = firstRun.readContent('src/app/workers/http-api.worker.ts');

    const angularJson = JSON.parse(angularAfterFirst);
    expect(angularJson.projects.app.architect.build.options.webWorkerTsConfig).toBe(
      'tsconfig.worker.json',
    );
    expect(angularJson.projects.app.architect.test.options.webWorkerTsConfig).toBe(
      'tsconfig.worker.json',
    );
    expect(angularJson.projects.app.architect.build.options.plugins).toHaveLength(1);

    const secondRun = await runner.runSchematic('ng-add', { installEsbuildPlugin: true }, firstRun);
    expect(secondRun.readContent('src/app/app.config.ts')).toBe(configAfterFirst);
    expect(secondRun.readContent('package.json')).toBe(pkgAfterFirst);
    expect(secondRun.readContent('angular.json')).toBe(angularAfterFirst);
    expect(secondRun.readContent('src/app/workers/http-api.worker.ts')).toBe(workerAfterFirst);
  });

  it('scaffolds a worker file that compiles cleanly with TypeScript', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/worker-http', collectionPath);
    const tree = createWorkspaceTree();

    const resultTree = await runner.runSchematic('ng-add', {}, tree);
    const workerContent = resultTree.readContent('src/app/workers/http-api.worker.ts');

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'worker-http-ng-add-tsc-'));
    try {
      const workerFilePath = path.join(tempDir, 'http-api.worker.ts');
      fs.writeFileSync(workerFilePath, workerContent, 'utf8');

      const program = ts.createProgram([workerFilePath], {
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        target: ts.ScriptTarget.ES2024,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        lib: ['lib.es2024.d.ts', 'lib.webworker.d.ts'],
        types: [],
        paths: {
          '@angular-helpers/worker-http/interceptors': [
            path.resolve(process.cwd(), 'libs/worker-http/interceptors/src/index.ts'),
          ],
          '@angular-helpers/worker-http/transport': [
            path.resolve(process.cwd(), 'libs/worker-http/transport/src/index.ts'),
          ],
          '@angular-helpers/worker-http/serializer': [
            path.resolve(process.cwd(), 'libs/worker-http/serializer/src/index.ts'),
          ],
          '@angular-helpers/worker-http/crypto': [
            path.resolve(process.cwd(), 'libs/worker-http/crypto/src/index.ts'),
          ],
        },
      });

      const sourceFile = program.getSourceFile(workerFilePath);
      expect(sourceFile).toBeDefined();
      const diagnostics = ts.getPreEmitDiagnostics(program, sourceFile);
      const formatted = diagnostics.map((d) =>
        ts.flattenDiagnosticMessageText(d.messageText, '\n'),
      );
      expect(formatted).toEqual([]);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('handles missing app.config.ts gracefully without throwing', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/worker-http', collectionPath);
    const tree = createWorkspaceTree(false);
    const logs: string[] = [];
    runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

    const resultTree = await runner.runSchematic('ng-add', {}, tree);
    expect(resultTree.exists('src/app/app.config.ts')).toBe(false);
    expect(resultTree.exists('src/app/workers/http-api.worker.ts')).toBe(true);
    expect(logs.some((line) => line.startsWith('warn:'))).toBe(true);
  });

  function createFullWorkspaceTree(
    topology: 'app-config' | 'custom-config' | 'inline-main' | 'merge-config' | 'ngmodule',
  ): Tree {
    const tree = Tree.empty();
    tree.create(
      'package.json',
      JSON.stringify(
        {
          name: 'test-app',
          dependencies: { '@angular/core': '^22.0.0', '@angular/common': '^22.0.0' },
        },
        null,
        2,
      ) + '\n',
    );
    tree.create('tsconfig.json', JSON.stringify({ compilerOptions: { lib: ['es2024', 'dom'] } }));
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
                build:
                  topology === 'ngmodule'
                    ? {
                        builder: '@angular-devkit/build-angular:browser',
                        options: { main: 'src/main.ts' },
                      }
                    : {
                        builder: '@angular/build:application',
                        options: { browser: 'src/main.ts' },
                      },
              },
            },
          },
        },
        null,
        2,
      ) + '\n',
    );

    if (topology === 'app-config') {
      tree.create(
        'src/main.ts',
        `import { bootstrapApplication } from '@angular/platform-browser';\nimport { appConfig } from './app/app.config';\nimport { App } from './app/app';\nbootstrapApplication(App, appConfig);\n`,
      );
      tree.create(
        'src/app/app.config.ts',
        `import { ApplicationConfig } from '@angular/core';\nexport const appConfig: ApplicationConfig = { providers: [] };\n`,
      );
    } else if (topology === 'custom-config') {
      tree.create(
        'src/main.ts',
        `import { bootstrapApplication } from '@angular/platform-browser';\nimport { nestedConfig } from './app/config/nested.config';\nimport { App } from './app/app';\nbootstrapApplication(App, nestedConfig);\n`,
      );
      tree.create(
        'src/app/config/nested.config.ts',
        `import { ApplicationConfig } from '@angular/core';\nexport const nestedConfig: ApplicationConfig = { providers: [] };\n`,
      );
    } else if (topology === 'inline-main') {
      tree.create(
        'src/main.ts',
        `import { bootstrapApplication } from '@angular/platform-browser';\nimport { App } from './app/app';\nbootstrapApplication(App, { providers: [] });\n`,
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
        `import { NgModule } from '@angular/core';\n@NgModule({ providers: [] })\nexport class AppModule {}\n`,
      );
    }
    return tree;
  }

  it.each([
    ['app-config', 'src/app/app.config.ts', './workers/http-api.worker'],
    ['custom-config', 'src/app/config/nested.config.ts', '../workers/http-api.worker'],
    ['inline-main', 'src/main.ts', './app/workers/http-api.worker'],
    ['merge-config', 'src/main.ts', './app/workers/http-api.worker'],
    ['ngmodule', 'src/app/app.module.ts', './workers/http-api.worker'],
  ] as const)(
    'wires provideWorkerHttpClient with valid relative workerUrl for %s topology idempotently',
    async (topology, expectedFile, expectedWorkerSpec) => {
      const runner = new SchematicTestRunner('@angular-helpers/worker-http', collectionPath);
      const tree = createFullWorkspaceTree(topology);
      const logs: string[] = [];
      runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

      const firstRun = await runner.runSchematic('ng-add', {}, tree);
      expect(logs.some((line) => line.startsWith('warn:'))).toBe(false);
      const afterFirst = firstRun.readContent(expectedFile);
      expect(afterFirst).toContain(
        "import { provideWorkerHttpClient, withWorkerConfigs, withWorkerRoutes } from '@angular-helpers/worker-http/backend';",
      );
      expect(afterFirst).toContain(`new URL('${expectedWorkerSpec}', import.meta.url)`);

      const secondRun = await runner.runSchematic('ng-add', {}, firstRun);
      expect(secondRun.readContent(expectedFile)).toBe(afterFirst);
    },
  );

  it.each([
    ['projects/admin', 'projects/admin/src', 'tsconfig.json', '../../tsconfig.json'],
    ['apps/admin', 'apps/admin/src', 'tsconfig.base.json', '../../tsconfig.base.json'],
  ] as const)(
    'creates project-scoped worker and tsconfig.worker.json for multi-project workspace at %s',
    async (projectRoot, sourceRoot, rootTsConfigName, expectedExtends) => {
      const runner = new SchematicTestRunner('@angular-helpers/worker-http', collectionPath);
      const tree = Tree.empty();
      tree.create(
        'package.json',
        JSON.stringify({
          name: 'multi-project-workspace',
          dependencies: { '@angular/core': '^22.0.0', '@angular/common': '^22.0.0' },
        }),
      );
      tree.create(
        rootTsConfigName,
        JSON.stringify({ compilerOptions: { lib: ['es2024', 'dom'] } }),
      );
      tree.create(
        'angular.json',
        JSON.stringify({
          version: 1,
          projects: {
            shell: {
              root: '',
              sourceRoot: 'src',
              projectType: 'application',
              architect: {
                build: {
                  builder: '@angular/build:application',
                  options: { browser: 'src/main.ts' },
                },
              },
            },
            admin: {
              root: projectRoot,
              sourceRoot,
              projectType: 'application',
              architect: {
                build: {
                  builder: '@nx/angular:application',
                  options: { browser: `${sourceRoot}/main.ts` },
                },
                test: {
                  builder: '@angular/build:karma',
                  options: {},
                },
              },
            },
          },
        }),
      );
      tree.create(
        `${sourceRoot}/main.ts`,
        `import { bootstrapApplication } from '@angular/platform-browser';\nimport { appConfig } from './app/app.config';\nimport { App } from './app/app';\nbootstrapApplication(App, appConfig);\n`,
      );
      tree.create(
        `${sourceRoot}/app/app.config.ts`,
        `import { ApplicationConfig } from '@angular/core';\nexport const appConfig: ApplicationConfig = { providers: [] };\n`,
      );

      const logs: string[] = [];
      runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

      const firstRun = await runner.runSchematic('ng-add', { project: 'admin' }, tree);

      expect(logs.some((line) => line.startsWith('warn:'))).toBe(false);
      expect(firstRun.exists(`${sourceRoot}/app/workers/http-api.worker.ts`)).toBe(true);
      expect(firstRun.exists('src/app/workers/http-api.worker.ts')).toBe(false);

      const workerTsConfigPath = `${projectRoot}/tsconfig.worker.json`;
      expect(firstRun.exists(workerTsConfigPath)).toBe(true);
      expect(firstRun.exists('tsconfig.worker.json')).toBe(false);

      const workerTsConfig = JSON.parse(firstRun.readContent(workerTsConfigPath));
      expect(workerTsConfig.extends).toBe(expectedExtends);
      expect(workerTsConfig.include).toEqual(['src/**/*.worker.ts']);
      expect(workerTsConfig.compilerOptions.lib).toContain('webworker');

      const rootTsConfig = JSON.parse(firstRun.readContent(rootTsConfigName));
      expect(rootTsConfig.compilerOptions.lib).not.toContain('webworker');

      const angularJson = JSON.parse(firstRun.readContent('angular.json'));
      expect(angularJson.projects.admin.architect.build.options.webWorkerTsConfig).toBe(
        workerTsConfigPath,
      );
      expect(angularJson.projects.admin.architect.test.options.webWorkerTsConfig).toBe(
        workerTsConfigPath,
      );

      const appConfig = firstRun.readContent(`${sourceRoot}/app/app.config.ts`);
      expect(appConfig).toContain("new URL('./workers/http-api.worker', import.meta.url)");
      expect(appConfig).toContain('provideWorkerHttpClient');

      // Idempotency
      const secondRun = await runner.runSchematic('ng-add', { project: 'admin' }, firstRun);
      expect(secondRun.readContent(`${sourceRoot}/app/app.config.ts`)).toBe(appConfig);
      expect(secondRun.readContent(workerTsConfigPath)).toBe(
        firstRun.readContent(workerTsConfigPath),
      );
      expect(secondRun.readContent('angular.json')).toBe(firstRun.readContent('angular.json'));
    },
  );

  it('includes explicit custom workerPath in project-scoped tsconfig.worker.json', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/worker-http', collectionPath);
    const tree = Tree.empty();
    tree.create(
      'package.json',
      JSON.stringify({
        name: 'multi-project-workspace',
        dependencies: { '@angular/core': '^22.0.0', '@angular/common': '^22.0.0' },
      }),
    );
    tree.create('tsconfig.json', JSON.stringify({ compilerOptions: { lib: ['es2024', 'dom'] } }));
    tree.create(
      'angular.json',
      JSON.stringify({
        version: 1,
        projects: {
          admin: {
            root: 'projects/admin',
            sourceRoot: 'projects/admin/src',
            projectType: 'application',
            architect: {
              build: {
                builder: '@angular-builders/custom-esbuild:application',
                options: { browser: 'projects/admin/src/main.ts' },
              },
            },
          },
        },
      }),
    );
    tree.create(
      'projects/admin/src/main.ts',
      `import { bootstrapApplication } from '@angular/platform-browser';\nimport { appConfig } from './app/app.config';\nimport { App } from './app/app';\nbootstrapApplication(App, appConfig);\n`,
    );
    tree.create(
      'projects/admin/src/app/app.config.ts',
      `import { ApplicationConfig } from '@angular/core';\nexport const appConfig: ApplicationConfig = { providers: [] };\n`,
    );

    const resultTree = await runner.runSchematic(
      'ng-add',
      {
        project: 'admin',
        workerPath: 'projects/admin/src/custom/api.worker.ts',
      },
      tree,
    );

    expect(resultTree.exists('projects/admin/src/custom/api.worker.ts')).toBe(true);
    const workerTsConfig = JSON.parse(
      resultTree.readContent('projects/admin/tsconfig.worker.json'),
    );
    expect(workerTsConfig.extends).toBe('../../tsconfig.json');
    expect(workerTsConfig.include).toEqual(['src/**/*.worker.ts', 'src/custom/api.worker.ts']);

    const appConfig = resultTree.readContent('projects/admin/src/app/app.config.ts');
    expect(appConfig).toContain("new URL('../custom/api.worker', import.meta.url)");
  });

  it.each(['@nx/jest:jest', '@nx/vite:test', '@angular/build:unit-test'])(
    'does not write webWorkerTsConfig into architect.test.options for non-Karma builder %s and logs info',
    async (testBuilder) => {
      const runner = new SchematicTestRunner('@angular-helpers/worker-http', collectionPath);
      const tree = createWorkspaceTree(true, '^22.0.0', {
        version: 1,
        projects: {
          app: {
            root: '',
            sourceRoot: 'src',
            projectType: 'application',
            architect: {
              build: {
                builder: '@nx/angular:application',
                options: { browser: 'src/main.ts' },
              },
              test: {
                builder: testBuilder,
                options: {},
              },
            },
          },
        },
      });
      tree.create(
        'src/main.ts',
        `import { bootstrapApplication } from '@angular/platform-browser';\nimport { appConfig } from './app/app.config';\nimport { App } from './app/app';\nbootstrapApplication(App, appConfig);\n`,
      );

      const logs: string[] = [];
      runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

      const resultTree = await runner.runSchematic('ng-add', {}, tree);
      const angularJson = JSON.parse(resultTree.readContent('angular.json'));

      expect(angularJson.projects.app.architect.build.options.webWorkerTsConfig).toBe(
        'tsconfig.worker.json',
      );
      expect(angularJson.projects.app.architect.test.options.webWorkerTsConfig).toBeUndefined();
      expect(logs.some((line) => line.startsWith('info:') && line.includes(testBuilder))).toBe(
        true,
      );
      expect(logs.some((line) => line.startsWith('warn:'))).toBe(false);
    },
  );

  it.each(['@nx/angular:application', '@angular-builders/custom-esbuild:application'])(
    'wires provideWorkerHttpClient cleanly via AST on %s without warnings',
    async (builder) => {
      const runner = new SchematicTestRunner('@angular-helpers/worker-http', collectionPath);
      const tree = Tree.empty();
      tree.create(
        'package.json',
        JSON.stringify({
          name: 'custom-builder-app',
          dependencies: { '@angular/core': '^22.0.0', '@angular/common': '^22.0.0' },
        }),
      );
      tree.create('tsconfig.json', JSON.stringify({ compilerOptions: { lib: ['es2024', 'dom'] } }));
      tree.create(
        'angular.json',
        JSON.stringify({
          version: 1,
          projects: {
            app: {
              root: '',
              sourceRoot: 'src',
              projectType: 'application',
              architect: {
                build: {
                  builder,
                  options: { browser: 'src/main.ts' },
                },
              },
            },
          },
        }),
      );
      tree.create(
        'src/main.ts',
        `import { bootstrapApplication } from '@angular/platform-browser';\nimport { nestedConfig } from './app/config/nested.config';\nimport { App } from './app/app';\nbootstrapApplication(App, nestedConfig);\n`,
      );
      tree.create(
        'src/app/config/nested.config.ts',
        `import { ApplicationConfig } from '@angular/core';\nexport const nestedConfig: ApplicationConfig = { providers: [] };\n`,
      );

      const logs: string[] = [];
      runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

      const firstRun = await runner.runSchematic('ng-add', {}, tree);
      expect(logs.some((line) => line.startsWith('warn:'))).toBe(false);

      const nestedConfig = firstRun.readContent('src/app/config/nested.config.ts');
      expect(nestedConfig).toContain(
        "import { provideWorkerHttpClient, withWorkerConfigs, withWorkerRoutes } from '@angular-helpers/worker-http/backend';",
      );
      expect(nestedConfig).toContain("new URL('../workers/http-api.worker', import.meta.url)");

      const secondRun = await runner.runSchematic('ng-add', {}, firstRun);
      expect(secondRun.readContent('src/app/config/nested.config.ts')).toBe(nestedConfig);
    },
  );
});
