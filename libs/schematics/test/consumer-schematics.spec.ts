// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import * as fs from 'node:fs';
import * as path from 'node:path';

const distDir = path.join(__dirname, '../../../dist/schematics');
const collectionPath = path.join(distDir, 'collection.json');

function createAngularWorkspaceTree(options?: {
  includeAppConfig?: boolean;
  sourceRoot?: string;
  projectName?: string;
}): Tree {
  const includeAppConfig = options?.includeAppConfig ?? true;
  const sourceRoot = options?.sourceRoot ?? 'src';
  const projectName = options?.projectName ?? 'app';

  const tree = Tree.empty();
  tree.create(
    'package.json',
    JSON.stringify(
      {
        name: 'consumer-app',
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
        defaultProject: projectName,
        projects: {
          [projectName]: {
            sourceRoot,
          },
        },
      },
      null,
      2,
    ) + '\n',
  );
  if (includeAppConfig) {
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
    expect(pkg.devDependencies).toBeUndefined();
    expect(JSON.stringify(pkg)).not.toContain('catalog:');
    expect(fs.existsSync(path.join(distDir, 'README.md'))).toBe(true);
  });
});

describe('ng-add schematic', () => {
  it('installs @angular-helpers/browser-web-apis and wires provideBrowserWebApis() into app.config.ts', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
    const tree = createAngularWorkspaceTree();

    const result = await runner.runSchematic('ng-add', {}, tree);

    const pkg = JSON.parse(result.readContent('package.json'));
    expect(pkg.dependencies['@angular-helpers/browser-web-apis']).toBeDefined();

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

    const result = await runner.runSchematic('ng-add', { skipInstall: true }, tree);
    expect(result.exists('src/app/app.config.ts')).toBe(false);
    const pkg = JSON.parse(result.readContent('package.json'));
    expect(pkg.dependencies['@angular-helpers/browser-web-apis']).toBeDefined();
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
      "import { injectGeolocation } from '@angular-helpers/browser-web-apis';",
    );
    expect(serviceContent).toContain('readonly geolocation = injectGeolocation();');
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
  it('generates a zoneless Angular 22 signal store and spec file', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/schematics', collectionPath);
    const tree = createAngularWorkspaceTree();

    const result = await runner.runSchematic('signal-store', { name: 'todos' }, tree);

    const storePath = '/src/app/stores/todos/todos.store.ts';
    const specPath = '/src/app/stores/todos/todos.store.spec.ts';

    expect(result.files).toContain(storePath);
    expect(result.files).toContain(specPath);

    const storeContent = result.readContent(storePath);
    expect(storeContent).toContain('export interface TodosItem');
    expect(storeContent).toContain('export interface TodosState');
    expect(storeContent).toContain("providedIn: 'root'");
    expect(storeContent).toContain('export class TodosStore');
    expect(storeContent).toContain('this._items.asReadonly()');
    expect(storeContent).toContain('readonly count = computed(');
    expect(storeContent).toContain('readonly selectedItem = computed<TodosItem | null>(');
    expect(storeContent).not.toContain('.mutate(');

    const specContent = result.readContent(specPath);
    expect(specContent).toContain("describe('TodosStore'");
    expect(specContent).toContain('TestBed.inject(TodosStore)');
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
