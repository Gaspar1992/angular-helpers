// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import { execSync } from 'node:child_process';
import * as path from 'node:path';

describe('storage ng-add schematic', () => {
  const collectionPath = path.resolve(process.cwd(), 'dist/storage/schematics/collection.json');

  beforeAll(() => {
    execSync('pnpm --filter @angular-helpers/storage run build:schematics', {
      stdio: 'inherit',
    });
  });

  function createWorkspaceTree(includeAppConfig = true): Tree {
    const tree = Tree.empty();
    tree.create(
      'package.json',
      JSON.stringify(
        {
          name: 'test-app',
          dependencies: {
            '@angular/core': '^22.0.0',
          },
        },
        null,
        2,
      ) + '\n',
    );
    tree.create(
      'angular.json',
      JSON.stringify({ projects: { app: { sourceRoot: 'src' } } }, null, 2) + '\n',
    );
    if (includeAppConfig) {
      tree.create(
        'src/app/app.config.ts',
        `import { ApplicationConfig } from '@angular/core';\n\nexport const appConfig: ApplicationConfig = {\n  providers: [],\n};\n`,
      );
    }
    return tree;
  }

  it('wires provideStorage() into app.config.ts without adding optional peer by default', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/storage', collectionPath);
    const tree = createWorkspaceTree();

    const resultTree = await runner.runSchematic('ng-add', {}, tree);

    const appConfig = resultTree.readContent('src/app/app.config.ts');
    expect(appConfig).toContain("import { provideStorage } from '@angular-helpers/storage';");
    expect(appConfig).toContain('provideStorage()');

    const pkg = JSON.parse(resultTree.readContent('package.json'));
    expect(pkg.dependencies['@toon-format/toon']).toBeUndefined();
    expect(runner.tasks.some((t) => t.name === 'node-package')).toBe(true);
  });

  it('adds optional @toon-format/toon peer when installToon is true', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/storage', collectionPath);
    const tree = createWorkspaceTree();

    const resultTree = await runner.runSchematic('ng-add', { installToon: true }, tree);

    const pkg = JSON.parse(resultTree.readContent('package.json'));
    expect(pkg.dependencies['@toon-format/toon']).toBe('^2.0.0');
  });

  it('is idempotent when run a second time', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/storage', collectionPath);
    const tree = createWorkspaceTree();

    const firstRun = await runner.runSchematic('ng-add', { installToon: true }, tree);
    const configAfterFirst = firstRun.readContent('src/app/app.config.ts');
    const pkgAfterFirst = firstRun.readContent('package.json');

    const secondRun = await runner.runSchematic('ng-add', { installToon: true }, firstRun);
    expect(secondRun.readContent('src/app/app.config.ts')).toBe(configAfterFirst);
    expect(secondRun.readContent('package.json')).toBe(pkgAfterFirst);
  });

  it('handles missing app.config.ts gracefully without throwing', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/storage', collectionPath);
    const tree = createWorkspaceTree(false);

    const resultTree = await runner.runSchematic('ng-add', { skipInstall: true }, tree);
    expect(resultTree.exists('src/app/app.config.ts')).toBe(false);
    expect(runner.tasks).toHaveLength(0);
  });
});
