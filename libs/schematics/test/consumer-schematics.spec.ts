// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { API_PRESETS } from '../src/api-service/index.js';

const repoRoot = path.join(__dirname, '../../..');
const distDir = path.join(repoRoot, 'dist/schematics');
const collectionPath = path.join(distDir, 'collection.json');
const browserWebApisPkg = JSON.parse(
  fs.readFileSync(path.join(repoRoot, 'libs/browser-web-apis/package.json'), 'utf8'),
) as { version: string; exports: Record<string, unknown> };
const workspaceBrowserWebApisVersion = `^${browserWebApisPkg.version}`;
const workspaceCoreVersion = `^${JSON.parse(fs.readFileSync(path.join(repoRoot, 'libs/core/package.json'), 'utf8')).version}`;

function createAngularWorkspaceTree(options?: {
  includeAppConfig?: boolean;
  sourceRoot?: string;
  projectName?: string;
  angularVersion?: string;
  includePackageJson?: boolean;
}): Tree {
  const includeAppConfig = options?.includeAppConfig ?? true;
  const sourceRoot = options?.sourceRoot ?? 'src';
  const projectName = options?.projectName ?? 'app';
  const angularVersion = options?.angularVersion ?? '^22.0.0';
  const includePackageJson = options?.includePackageJson ?? true;

  const tree = Tree.empty();
  if (includePackageJson) {
    tree.create(
      'package.json',
      JSON.stringify(
        {
          name: 'consumer-app',
          dependencies: {
            '@angular/core': angularVersion,
            '@angular/common': angularVersion,
          },
        },
        null,
        2,
      ) + '\n',
    );
  }
  tree.create(
    'angular.json',
    JSON.stringify(
      {
        version: 1,
        projects: {
          [projectName]: {
            root: '',
            sourceRoot,
            projectType: 'application',
            architect: {
              build: {
                builder: '@angular/build:application',
                options: {
                  browser: `${sourceRoot}/main.ts`,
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
  if (includeAppConfig) {
    tree.create(
      `${sourceRoot}/main.ts`,
      `import { bootstrapApplication } from '@angular/platform-browser';\nimport { appConfig } from './app/app.config';\nimport { App } from './app/app';\n\nbootstrapApplication(App, appConfig);\n`,
    );
    tree.create(
      `${sourceRoot}/app/app.config.ts`,
      `import { ApplicationConfig } from '@angular/core';\nimport { provideRouter } from '@angular/router';\n\nexport const appConfig: ApplicationConfig = {\n  providers: [\n    provideRouter([]),\n  ],\n};\n`,
    );
  }
  return tree;
}

describe('@angular-helpers/schematics published artifact', () => {
  it('exposes only consumer schematics in dist/schematics/collection.json', () => {
    const collection = JSON.parse(fs.readFileSync(collectionPath, 'utf8'));
    expect(Object.keys(collection.schematics).sort()).toEqual([
      'api-service',
      'ng-add',
      'signal-store',
    ]);
    expect(collection.schematics['create-package']).toBeUndefined();
    expect(fs.existsSync(path.join(distDir, 'create-package'))).toBe(false);
  });

  it('ships public package.json and README.md without private flag or catalog protocols', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(distDir, 'package.json'), 'utf8'));
    expect(pkg.private).toBeUndefined();
    expect(pkg.publishConfig).toEqual({ access: 'public' });
    expect(pkg.schematics).toBe('./collection.json');
    expect(pkg['ng-add']).toEqual({ save: 'devDependencies' });
    expect(pkg.devDependencies).toBeUndefined();
    expect(pkg.peerDependencies).toEqual({
      '@angular-devkit/core': '^20.0.0 || ^21.0.0 || ^22.0.0',
      '@angular-devkit/schematics': '^20.0.0 || ^21.0.0 || ^22.0.0',
      '@schematics/angular': '^20.0.0 || ^21.0.0 || ^22.0.0',
      typescript: '^5.8.0 || ^6.0.0',
    });
    expect(JSON.stringify(pkg)).not.toContain('catalog:');
    expect(fs.existsSync(path.join(distDir, 'README.md'))).toBe(true);
  });

  it('describes api-service and signal-store as Angular 20-22 generators without single-version Angular 22 text', () => {
    const collection = JSON.parse(fs.readFileSync(collectionPath, 'utf8'));
    expect(collection.schematics['api-service'].description).toMatch(/Angular 20[-–]22/);
    expect(collection.schematics['signal-store'].description).toMatch(/Angular 20[-–]22/);

    for (const def of Object.values(collection.schematics) as Array<{ description?: string }>) {
      expect(def.description ?? '').not.toMatch(/\bAngular\s+22\b/i);
    }
  });

  it('generates dist/schematics/utils/versions.json matching workspace package versions', () => {
    const manifestPath = path.join(distDir, 'utils', 'versions.json');
    expect(fs.existsSync(manifestPath)).toBe(true);

    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    expect(manifest).toEqual({
      '@angular-helpers/browser-web-apis': workspaceBrowserWebApisVersion,
      '@angular-helpers/core': workspaceCoreVersion,
    });
  });
});

describe('ng-add schematic', () => {
  it.each(['^20.0.0', '^21.0.0', '^22.0.0'])(
    'emits zero warnings on Angular %s workspaces',
    async (angularVersion) => {
      const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
      const tree = createAngularWorkspaceTree({ angularVersion });
      const logs: string[] = [];
      runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

      await runner.runSchematic('ng-add', { skipInstall: true }, tree);

      expect(logs.some((line) => line.startsWith('warn:'))).toBe(false);
    },
  );

  it('warns on incompatible Angular 19 workspaces', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
    const tree = createAngularWorkspaceTree({ angularVersion: '^19.0.0' });
    const logs: string[] = [];
    runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

    await runner.runSchematic('ng-add', { skipInstall: true }, tree);

    expect(logs.some((line) => line.startsWith('warn:') && line.includes('@angular/core'))).toBe(
      true,
    );
    expect(logs.some((line) => line.startsWith('warn:') && line.includes('@angular/common'))).toBe(
      true,
    );
  });
  it('installs @angular-helpers/browser-web-apis and wires provideBrowserWebApis() into app.config.ts', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
    const tree = createAngularWorkspaceTree();

    const result = await runner.runSchematic('ng-add', {}, tree);

    const pkg = JSON.parse(result.readContent('package.json'));
    expect(pkg.dependencies['@angular-helpers/browser-web-apis']).toBe(
      workspaceBrowserWebApisVersion,
    );

    const appConfig = result.readContent('src/app/app.config.ts');
    expect(appConfig).toContain(
      "import { provideBrowserWebApis } from '@angular-helpers/browser-web-apis';",
    );
    expect(appConfig).toContain('provideBrowserWebApis()');
    expect(appConfig).toContain('provideRouter([])');
    expect(runner.tasks.some((t) => t.name === 'node-package')).toBe(true);
  });

  it('is idempotent when run multiple times', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
    const tree = createAngularWorkspaceTree();

    const firstRun = await runner.runSchematic('ng-add', {}, tree);
    const configAfterFirst = firstRun.readContent('src/app/app.config.ts');
    const pkgAfterFirst = firstRun.readContent('package.json');

    const secondRun = await runner.runSchematic('ng-add', {}, firstRun);
    expect(secondRun.readContent('src/app/app.config.ts')).toBe(configAfterFirst);
    expect(secondRun.readContent('package.json')).toBe(pkgAfterFirst);

    const occurrences = secondRun
      .readContent('src/app/app.config.ts')
      .match(/provideBrowserWebApis\(\)/g);
    expect(occurrences).toHaveLength(1);
  });

  it('supports custom project sourceRoot and skipInstall option', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
    const tree = createAngularWorkspaceTree({
      projectName: 'admin',
      sourceRoot: 'projects/admin/src',
    });

    const result = await runner.runSchematic(
      'ng-add',
      { project: 'admin', skipInstall: true },
      tree,
    );

    expect(result.readContent('projects/admin/src/app/app.config.ts')).toContain(
      'provideBrowserWebApis()',
    );
    expect(runner.tasks).toHaveLength(0);
  });

  it('handles missing app.config.ts gracefully without throwing', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
    const tree = createAngularWorkspaceTree({ includeAppConfig: false });
    const logs: string[] = [];
    runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

    const result = await runner.runSchematic('ng-add', { skipInstall: true }, tree);
    expect(result.exists('src/app/app.config.ts')).toBe(false);
    expect(logs.some((line) => line.startsWith('warn:'))).toBe(true);
    const pkg = JSON.parse(result.readContent('package.json'));
    expect(pkg.dependencies['@angular-helpers/browser-web-apis']).toBe(
      workspaceBrowserWebApisVersion,
    );
  });

  it('skips browser-web-apis installation and app.config.ts edits when skipBrowserWebApis is true', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
    const tree = createAngularWorkspaceTree();
    const initialPkg = tree.readText('package.json');
    const initialAppConfig = tree.readText('src/app/app.config.ts');
    const logs: string[] = [];
    runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

    const result = await runner.runSchematic('ng-add', { skipBrowserWebApis: true }, tree);

    expect(result.readContent('package.json')).toBe(initialPkg);
    expect(result.readContent('src/app/app.config.ts')).toBe(initialAppConfig);
    expect(runner.tasks).toHaveLength(0);
    expect(logs.some((line) => line.includes('api-service'))).toBe(true);
    expect(logs.some((line) => line.includes('signal-store'))).toBe(true);
  });

  it('wires custom standalone config file and variable name idempotently without warnings', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
    const tree = createAngularWorkspaceTree({ includeAppConfig: false });
    tree.create(
      'src/main.ts',
      `import { bootstrapApplication } from '@angular/platform-browser';\nimport { customAppConfig } from './app/custom.config';\nimport { App } from './app/app';\n\nbootstrapApplication(App, customAppConfig);\n`,
    );
    tree.create(
      'src/app/custom.config.ts',
      `import { ApplicationConfig } from '@angular/core';\n\nexport const customAppConfig: ApplicationConfig = {\n  providers: [],\n};\n`,
    );
    const logs: string[] = [];
    runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

    const firstRun = await runner.runSchematic('ng-add', { skipInstall: true }, tree);
    expect(logs.some((line) => line.startsWith('warn:'))).toBe(false);
    const configAfterFirst = firstRun.readContent('src/app/custom.config.ts');
    expect(configAfterFirst).toContain(
      "import { provideBrowserWebApis } from '@angular-helpers/browser-web-apis';",
    );
    expect(configAfterFirst).toContain('provideBrowserWebApis()');

    const secondRun = await runner.runSchematic('ng-add', { skipInstall: true }, firstRun);
    expect(secondRun.readContent('src/app/custom.config.ts')).toBe(configAfterFirst);
  });

  it('wires inline main.ts standalone config idempotently without warnings', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
    const tree = createAngularWorkspaceTree({ includeAppConfig: false });
    tree.create(
      'src/main.ts',
      `import { bootstrapApplication } from '@angular/platform-browser';\nimport { App } from './app/app';\n\nbootstrapApplication(App, {\n  providers: [],\n});\n`,
    );
    const logs: string[] = [];
    runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

    const firstRun = await runner.runSchematic('ng-add', { skipInstall: true }, tree);
    expect(logs.some((line) => line.startsWith('warn:'))).toBe(false);
    const mainAfterFirst = firstRun.readContent('src/main.ts');
    expect(mainAfterFirst).toContain(
      "import { provideBrowserWebApis } from '@angular-helpers/browser-web-apis';",
    );
    expect(mainAfterFirst).toContain('provideBrowserWebApis()');

    const secondRun = await runner.runSchematic('ng-add', { skipInstall: true }, firstRun);
    expect(secondRun.readContent('src/main.ts')).toBe(mainAfterFirst);
  });

  it('wires mergeApplicationConfig in main.ts idempotently without warnings', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
    const tree = createAngularWorkspaceTree({ includeAppConfig: false });
    tree.create(
      'src/main.ts',
      `import { mergeApplicationConfig } from '@angular/core';\nimport { bootstrapApplication } from '@angular/platform-browser';\nimport { appConfig } from './app/app.config';\nimport { App } from './app/app';\n\nbootstrapApplication(App, mergeApplicationConfig(appConfig, { providers: [] }));\n`,
    );
    tree.create(
      'src/app/app.config.ts',
      `import { ApplicationConfig } from '@angular/core';\n\nexport const appConfig: ApplicationConfig = {\n  providers: [],\n};\n`,
    );
    const logs: string[] = [];
    runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

    const firstRun = await runner.runSchematic('ng-add', { skipInstall: true }, tree);
    expect(logs.some((line) => line.startsWith('warn:'))).toBe(false);
    const mainAfterFirst = firstRun.readContent('src/main.ts');
    expect(mainAfterFirst).toContain(
      "import { provideBrowserWebApis } from '@angular-helpers/browser-web-apis';",
    );
    expect(mainAfterFirst).toContain('provideBrowserWebApis()');

    const secondRun = await runner.runSchematic('ng-add', { skipInstall: true }, firstRun);
    expect(secondRun.readContent('src/main.ts')).toBe(mainAfterFirst);
  });

  it('wires NgModule AppModule providers idempotently without warnings', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
    const tree = Tree.empty();
    tree.create(
      'package.json',
      JSON.stringify(
        {
          name: 'ngmodule-app',
          dependencies: {
            '@angular/core': '^22.0.0',
            '@angular/common': '^22.0.0',
          },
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
                build: {
                  builder: '@angular-devkit/build-angular:browser',
                  options: {
                    main: 'src/main.ts',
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
      'src/main.ts',
      `import { platformBrowserDynamic } from '@angular/platform-browser-dynamic';\nimport { AppModule } from './app/app.module';\n\nplatformBrowserDynamic().bootstrapModule(AppModule);\n`,
    );
    tree.create(
      'src/app/app.module.ts',
      `import { NgModule } from '@angular/core';\nimport { BrowserModule } from '@angular/platform-browser';\n\n@NgModule({\n  imports: [BrowserModule],\n  providers: [],\n})\nexport class AppModule {}\n`,
    );
    const logs: string[] = [];
    runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

    const firstRun = await runner.runSchematic('ng-add', { skipInstall: true }, tree);
    expect(logs.some((line) => line.startsWith('warn:'))).toBe(false);
    const moduleAfterFirst = firstRun.readContent('src/app/app.module.ts');
    expect(moduleAfterFirst).toContain(
      "import { provideBrowserWebApis } from '@angular-helpers/browser-web-apis';",
    );
    expect(moduleAfterFirst).toContain('provideBrowserWebApis()');

    const secondRun = await runner.runSchematic('ng-add', { skipInstall: true }, firstRun);
    expect(secondRun.readContent('src/app/app.module.ts')).toBe(moduleAfterFirst);
  });
});

describe('api-service schematic', () => {
  it('generates a custom standalone Angular 22 API service and spec file', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
    const tree = createAngularWorkspaceTree();

    const result = await runner.runSchematic('api-service', { name: 'device-info' }, tree);

    const servicePath = '/src/app/services/device-info/device-info.service.ts';
    const specPath = '/src/app/services/device-info/device-info.service.spec.ts';

    expect(result.files).toContain(servicePath);
    expect(result.files).toContain(specPath);

    const serviceContent = result.readContent(servicePath);
    expect(serviceContent).toContain("providedIn: 'root'");
    expect(serviceContent).toContain('export class DeviceInfoService');
    expect(serviceContent).toContain('inject(PLATFORM_ID)');
    expect(serviceContent).toContain('inject(DestroyRef)');
    expect(serviceContent).toContain('isSupported = computed(');

    const specContent = result.readContent(specPath);
    expect(specContent).toContain("describe('DeviceInfoService'");
    expect(specContent).toContain('TestBed.inject(DeviceInfoService)');

    const pkg = JSON.parse(result.readContent('package.json'));
    expect(pkg.dependencies['@angular-helpers/browser-web-apis']).toBeUndefined();
  });

  it('generates a typed @angular-helpers/browser-web-apis wrapper when --api preset is specified', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
    const tree = createAngularWorkspaceTree();

    const result = await runner.runSchematic(
      'api-service',
      { name: 'user-location', api: 'geolocation' },
      tree,
    );

    const servicePath = '/src/app/services/user-location/user-location.service.ts';
    const serviceContent = result.readContent(servicePath);
    expect(serviceContent).toContain(
      "import { injectGeolocation } from '@angular-helpers/browser-web-apis/sensors';",
    );
    expect(serviceContent).toContain('readonly geolocation = injectGeolocation();');

    const pkg = JSON.parse(result.readContent('package.json'));
    expect(pkg.dependencies['@angular-helpers/browser-web-apis']).toBe(
      workspaceBrowserWebApisVersion,
    );
  });

  it('maps every non-custom API_PRESETS entry to an exported @angular-helpers/browser-web-apis secondary entry point', () => {
    const exportedSubpaths = Object.keys(browserWebApisPkg.exports);
    expect(API_PRESETS.custom.injectFn).toBeNull();
    expect(API_PRESETS.custom.importPath).toBeNull();

    for (const [presetName, preset] of Object.entries(API_PRESETS)) {
      if (presetName === 'custom') {
        continue;
      }
      expect(preset.injectFn).toBeTruthy();
      expect(preset.importPath).toMatch(/^@angular-helpers\/browser-web-apis\/.+$/);
      const subpath = `./${preset.importPath!.slice('@angular-helpers/browser-web-apis/'.length)}`;
      expect(exportedSubpaths).toContain(subpath);
    }
  });

  it.each([
    ['geolocation', 'injectGeolocation', '@angular-helpers/browser-web-apis/sensors'],
    ['battery', 'injectBattery', '@angular-helpers/browser-web-apis/sensors'],
    ['wake-lock', 'injectWakeLock', '@angular-helpers/browser-web-apis/sensors'],
    ['clipboard', 'injectClipboard', '@angular-helpers/browser-web-apis/clipboard'],
    ['notifications', 'injectNotifications', '@angular-helpers/browser-web-apis/clipboard'],
    ['fullscreen', 'injectFullscreen', '@angular-helpers/browser-web-apis/clipboard'],
    ['web-share', 'injectWebShare', '@angular-helpers/browser-web-apis/clipboard'],
  ] as const)(
    'adds @angular-helpers/browser-web-apis dependency and imports %s from %s',
    async (preset, injectFn, expectedImportPath) => {
      const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
      const tree = createAngularWorkspaceTree();

      const result = await runner.runSchematic(
        'api-service',
        { name: `my-${preset}`, api: preset },
        tree,
      );

      const servicePath = `/src/app/services/my-${preset}/my-${preset}.service.ts`;
      const serviceContent = result.readContent(servicePath);
      expect(serviceContent).toContain(`import { ${injectFn} } from '${expectedImportPath}';`);
      expect(serviceContent).not.toContain("from '@angular-helpers/browser-web-apis';");

      const pkg = JSON.parse(result.readContent('package.json'));
      expect(pkg.dependencies['@angular-helpers/browser-web-apis']).toBe(
        workspaceBrowserWebApisVersion,
      );
    },
  );

  it('leaves package.json unchanged for explicit --api=custom preset', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
    const tree = createAngularWorkspaceTree();
    const initialPkg = tree.readText('package.json');

    const result = await runner.runSchematic(
      'api-service',
      { name: 'custom-api', api: 'custom' },
      tree,
    );

    expect(result.readContent('package.json')).toBe(initialPkg);
  });

  it('does not overwrite existing @angular-helpers/browser-web-apis in dependencies or devDependencies', async () => {
    for (const section of ['dependencies', 'devDependencies'] as const) {
      const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
      const tree = createAngularWorkspaceTree();
      const pkg = JSON.parse(tree.readText('package.json'));
      pkg[section] = {
        ...pkg[section],
        '@angular-helpers/browser-web-apis': '^22.0.0',
      };
      tree.overwrite('package.json', JSON.stringify(pkg, null, 2) + '\n');

      const result = await runner.runSchematic(
        'api-service',
        { name: 'user-location', api: 'geolocation' },
        tree,
      );

      const updatedPkg = JSON.parse(result.readContent('package.json'));
      expect(updatedPkg[section]['@angular-helpers/browser-web-apis']).toBe('^22.0.0');
      if (section === 'devDependencies') {
        expect(updatedPkg.dependencies['@angular-helpers/browser-web-apis']).toBeUndefined();
      }
    }
  });

  it('logs clear guidance when package.json is missing for a non-custom preset', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
    const tree = createAngularWorkspaceTree({ includePackageJson: false });
    const logs: string[] = [];
    runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

    const result = await runner.runSchematic(
      'api-service',
      { name: 'user-location', api: 'geolocation' },
      tree,
    );

    expect(result.files).toContain('/src/app/services/user-location/user-location.service.ts');
    expect(logs.some((line) => line.includes('@angular-helpers/browser-web-apis'))).toBe(true);
  });

  it('respects --flat, --path, and --skipTests options', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
    const tree = createAngularWorkspaceTree();

    const result = await runner.runSchematic(
      'api-service',
      { name: 'clip', api: 'clipboard', path: 'src/app/core', flat: true, skipTests: true },
      tree,
    );

    expect(result.files).toContain('/src/app/core/clip.service.ts');
    expect(result.files).not.toContain('/src/app/core/clip.service.spec.ts');
  });

  it('rejects invalid service names and existing file collisions', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
    const tree = createAngularWorkspaceTree();

    await expect(runner.runSchematic('api-service', { name: '123-bad' }, tree)).rejects.toThrow(
      'Invalid service name',
    );

    tree.create('src/app/services/existing/existing.service.ts', '// existing');
    await expect(runner.runSchematic('api-service', { name: 'existing' }, tree)).rejects.toThrow(
      'already exists',
    );
  });
});

describe('signal-store schematic', () => {
  it('generates a zoneless signal store backed by @angular-helpers/core/state and adds core dependency', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
    const tree = createAngularWorkspaceTree();
    const logs: string[] = [];
    runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

    const result = await runner.runSchematic('signal-store', { name: 'todos' }, tree);

    const storePath = '/src/app/stores/todos/todos.store.ts';
    const specPath = '/src/app/stores/todos/todos.store.spec.ts';

    expect(result.files).toContain(storePath);
    expect(result.files).toContain(specPath);

    const pkg = JSON.parse(result.readContent('package.json'));
    expect(pkg.dependencies['@angular-helpers/core']).toBe(workspaceCoreVersion);
    expect(logs.some((line) => line.includes('@angular-helpers/core'))).toBe(true);

    const storeContent = result.readContent(storePath);
    expect(storeContent).toContain("from '@angular-helpers/core/state';");
    expect(storeContent).toContain('initialCallState');
    expect(storeContent).toContain('selectIsPending');
    expect(storeContent).toContain('selectIsFulfilled');
    expect(storeContent).toContain('selectCallStateError');
    expect(storeContent).toContain('selectHasError');
    expect(storeContent).toContain('setPending');
    expect(storeContent).toContain('setFulfilled');
    expect(storeContent).toContain('setError');
    expect(storeContent).toContain('resetCallState');
    expect(storeContent).toContain('export interface TodosItem');
    expect(storeContent).toContain('export interface TodosState extends CallStateSlice');
    expect(storeContent).toContain("providedIn: 'root'");
    expect(storeContent).toContain('export class TodosStore');
    expect(storeContent).toContain('signalState<TodosState>(initialState)');
    expect(storeContent).toContain('patchState(this._state');
    expect(storeContent).toContain('readonly count = computed(');
    expect(storeContent).toContain('readonly selectedItem = computed<TodosItem | null>(');
    expect(storeContent).not.toContain('Angular 22');
    expect(storeContent).not.toContain('.mutate(');

    const specContent = result.readContent(specPath);
    expect(specContent).toContain("describe('TodosStore'");
    expect(specContent).toContain('TestBed.inject(TodosStore)');
    expect(specContent).toContain('expect(store.state()).toEqual(');
  });

  it('logs clear guidance when package.json is missing', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
    const tree = createAngularWorkspaceTree({ includePackageJson: false });
    const logs: string[] = [];
    runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

    const result = await runner.runSchematic('signal-store', { name: 'todos' }, tree);

    expect(result.files).toContain('/src/app/stores/todos/todos.store.ts');
    expect(logs.some((line) => line.includes('@angular-helpers/core'))).toBe(true);
  });

  it('supports custom --entity, --flat, --path, and --skipTests options', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
    const tree = createAngularWorkspaceTree();

    const result = await runner.runSchematic(
      'signal-store',
      {
        name: 'shopping-cart',
        entity: 'CartLine',
        path: 'src/app/state',
        flat: true,
        skipTests: true,
      },
      tree,
    );

    const storePath = '/src/app/state/shopping-cart.store.ts';
    expect(result.files).toContain(storePath);
    expect(result.files).not.toContain('/src/app/state/shopping-cart.store.spec.ts');
    expect(result.readContent(storePath)).toContain('export interface CartLine');
  });

  it('rejects invalid store names and existing file collisions', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
    const tree = createAngularWorkspaceTree();

    await expect(runner.runSchematic('signal-store', { name: '!bad' }, tree)).rejects.toThrow(
      'Invalid store name',
    );

    tree.create('src/app/stores/cart/cart.store.ts', '// existing');
    await expect(runner.runSchematic('signal-store', { name: 'cart' }, tree)).rejects.toThrow(
      'already exists',
    );
  });
});
