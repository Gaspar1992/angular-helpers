// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import { execSync } from 'node:child_process';
import * as path from 'node:path';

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
  ): Tree {
    const tree = Tree.empty();
    const dependencies: Record<string, string> = {};
    if (angularVersion !== null) {
      dependencies['@angular/core'] = angularVersion;
      dependencies['@angular/common'] = angularVersion;
    }
    tree.create('package.json', JSON.stringify({ name: 'test-app', dependencies }, null, 2) + '\n');
    tree.create(
      'angular.json',
      JSON.stringify({ projects: { app: { architect: { build: { options: {} } } } } }, null, 2) +
        '\n',
    );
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

  it('ng-add creates tsconfig.worker.json without polluting root tsconfig.json and handles nested providers', async () => {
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

    const appConfig = resultTree.readContent('src/app/app.config.ts');
    expect(appConfig).toContain("new URL('./custom/my.worker', import.meta.url)");
    expect(appConfig).toContain('withWorkerRoutes');
    expect(appConfig).toContain("worker: 'http'");
    expect(appConfig).toContain('provideRouter([])');

    const workerFile = resultTree.readContent('src/app/custom/my.worker.ts');
    expect(workerFile).toContain('@angular-helpers/worker-http/backend');
  });

  it('is idempotent when run a second time', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/worker-http', collectionPath);
    const tree = createWorkspaceTree();

    const firstRun = await runner.runSchematic('ng-add', { installEsbuildPlugin: true }, tree);
    const configAfterFirst = firstRun.readContent('src/app/app.config.ts');
    const pkgAfterFirst = firstRun.readContent('package.json');
    const angularAfterFirst = firstRun.readContent('angular.json');

    const secondRun = await runner.runSchematic('ng-add', { installEsbuildPlugin: true }, firstRun);
    expect(secondRun.readContent('src/app/app.config.ts')).toBe(configAfterFirst);
    expect(secondRun.readContent('package.json')).toBe(pkgAfterFirst);
    expect(secondRun.readContent('angular.json')).toBe(angularAfterFirst);
  });

  it('handles missing app.config.ts gracefully without throwing', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/worker-http', collectionPath);
    const tree = createWorkspaceTree(false);

    const resultTree = await runner.runSchematic('ng-add', {}, tree);
    expect(resultTree.exists('src/app/app.config.ts')).toBe(false);
    expect(resultTree.exists('src/app/workers/http-api.worker.ts')).toBe(true);
  });
});
