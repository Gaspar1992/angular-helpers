// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import { execSync } from 'node:child_process';
import * as path from 'node:path';

describe('openlayers ng-add schematic', () => {
  const collectionPath = path.resolve(process.cwd(), 'dist/openlayers/schematics/collection.json');

  beforeAll(() => {
    execSync('pnpm --filter @angular-helpers/openlayers run build:schematics', {
      stdio: 'inherit',
    });
  });

  function createWorkspaceTree(includeAngularJson = true, angularVersion = '^22.0.0'): Tree {
    const tree = Tree.empty();
    tree.create(
      'package.json',
      JSON.stringify(
        {
          name: 'test-app',
          dependencies: {
            '@angular/core': angularVersion,
          },
        },
        null,
        2,
      ) + '\n',
    );
    if (includeAngularJson) {
      tree.create(
        'angular.json',
        JSON.stringify(
          {
            projects: {
              app: {
                sourceRoot: 'src',
                architect: {
                  build: {
                    options: {
                      styles: ['src/styles.css'],
                    },
                  },
                },
              },
            },
          },
          null,
          2,
        ) + '\n',
      );
      tree.create(
        'src/app/app.config.ts',
        `import { ApplicationConfig } from '@angular/core';\nimport { provideRouter } from '@angular/router';\n\nexport const appConfig: ApplicationConfig = {\n  providers: [\n    provideRouter([]),\n  ],\n};\n`,
      );
    }
    return tree;
  }

  it.each(['^20.0.0', '^21.0.0', '^22.0.0'])(
    'emits zero warnings on Angular %s workspaces',
    async (angularVersion) => {
      const runner = new SchematicTestRunner('@angular-helpers/openlayers', collectionPath);
      const tree = createWorkspaceTree(true, angularVersion);
      const logs: string[] = [];
      runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

      await runner.runSchematic('ng-add', { skipInstall: true }, tree);

      expect(logs.some((line) => line.startsWith('warn:'))).toBe(false);
    },
  );

  it('warns on incompatible Angular 19 workspaces', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/openlayers', collectionPath);
    const tree = createWorkspaceTree(true, '^19.0.0');
    const logs: string[] = [];
    runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

    await runner.runSchematic('ng-add', { skipInstall: true }, tree);

    expect(logs.some((line) => line.startsWith('warn:') && line.includes('@angular/core'))).toBe(
      true,
    );
  });

  it('installs ol ^10.0.0 peer, registers ol.css, and wires provideOpenLayers() by default', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/openlayers', collectionPath);
    const tree = createWorkspaceTree();

    const resultTree = await runner.runSchematic('ng-add', {}, tree);

    const pkg = JSON.parse(resultTree.readContent('package.json'));
    expect(pkg.dependencies['ol']).toBe('^10.0.0');

    const angularJson = JSON.parse(resultTree.readContent('angular.json'));
    expect(angularJson.projects.app.architect.build.options.styles).toContain(
      'node_modules/ol/ol.css',
    );

    const appConfig = resultTree.readContent('src/app/app.config.ts');
    expect(appConfig).toContain(
      "import { provideOpenLayers } from '@angular-helpers/openlayers/core';",
    );
    expect(appConfig).toContain('provideOpenLayers()');
    expect(appConfig).toContain('provideRouter([])');
    expect(runner.tasks.some((t) => t.name === 'node-package')).toBe(true);
  });

  it('skips adding styles when addStyles is false', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/openlayers', collectionPath);
    const tree = createWorkspaceTree();

    const resultTree = await runner.runSchematic('ng-add', { addStyles: false }, tree);

    const angularJson = JSON.parse(resultTree.readContent('angular.json'));
    expect(angularJson.projects.app.architect.build.options.styles).not.toContain(
      'node_modules/ol/ol.css',
    );
  });

  it('is idempotent when run a second time', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/openlayers', collectionPath);
    const tree = createWorkspaceTree();

    const firstRun = await runner.runSchematic('ng-add', {}, tree);
    const pkgAfterFirst = firstRun.readContent('package.json');
    const angularAfterFirst = firstRun.readContent('angular.json');
    const appConfigAfterFirst = firstRun.readContent('src/app/app.config.ts');

    const secondRun = await runner.runSchematic('ng-add', {}, firstRun);
    expect(secondRun.readContent('package.json')).toBe(pkgAfterFirst);
    expect(secondRun.readContent('angular.json')).toBe(angularAfterFirst);
    expect(secondRun.readContent('src/app/app.config.ts')).toBe(appConfigAfterFirst);
  });

  it('handles missing angular.json and app.config.ts gracefully', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/openlayers', collectionPath);
    const tree = createWorkspaceTree(false);

    const resultTree = await runner.runSchematic('ng-add', { skipInstall: true }, tree);
    const pkg = JSON.parse(resultTree.readContent('package.json'));
    expect(pkg.dependencies['ol']).toBe('^10.0.0');
    expect(resultTree.exists('src/app/app.config.ts')).toBe(false);
    expect(runner.tasks).toHaveLength(0);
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
          dependencies: { '@angular/core': '^22.0.0' },
        },
        null,
        2,
      ) + '\n',
    );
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
                        options: { main: 'src/main.ts', styles: ['src/styles.css'] },
                      }
                    : {
                        builder: '@angular/build:application',
                        options: { browser: 'src/main.ts', styles: ['src/styles.css'] },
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
        `import { bootstrapApplication } from '@angular/platform-browser';\nimport { myConfig } from './app/my.config';\nimport { App } from './app/app';\nbootstrapApplication(App, myConfig);\n`,
      );
      tree.create(
        'src/app/my.config.ts',
        `import { ApplicationConfig } from '@angular/core';\nexport const myConfig: ApplicationConfig = { providers: [] };\n`,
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
    ['app-config', 'src/app/app.config.ts'],
    ['custom-config', 'src/app/my.config.ts'],
    ['inline-main', 'src/main.ts'],
    ['merge-config', 'src/main.ts'],
    ['ngmodule', 'src/app/app.module.ts'],
  ] as const)(
    'wires provideOpenLayers() idempotently for %s topology without warnings',
    async (topology, expectedFile) => {
      const runner = new SchematicTestRunner('@angular-helpers/openlayers', collectionPath);
      const tree = createFullWorkspaceTree(topology);
      const logs: string[] = [];
      runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

      const firstRun = await runner.runSchematic('ng-add', { skipInstall: true }, tree);
      expect(logs.some((line) => line.startsWith('warn:'))).toBe(false);
      const afterFirst = firstRun.readContent(expectedFile);
      expect(afterFirst).toContain(
        "import { provideOpenLayers } from '@angular-helpers/openlayers/core';",
      );
      expect(afterFirst).toContain('provideOpenLayers()');

      const secondRun = await runner.runSchematic('ng-add', { skipInstall: true }, firstRun);
      expect(secondRun.readContent(expectedFile)).toBe(afterFirst);
    },
  );
});
