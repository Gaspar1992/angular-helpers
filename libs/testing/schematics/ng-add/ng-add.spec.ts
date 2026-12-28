// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import { execSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

const testingPkgVersion = `^${JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'libs/testing/package.json'), 'utf8')).version}`;

describe('testing ng-add schematic', () => {
  const collectionPath = path.resolve(process.cwd(), 'dist/testing/schematics/collection.json');

  beforeAll(() => {
    execSync('pnpm --filter @angular-helpers/testing run build:schematics', {
      stdio: 'inherit',
    });
  });

  function createWorkspaceTree(options?: {
    inDependencies?: boolean;
    vitestVersion?: string;
    angularVersion?: string;
  }): Tree {
    const tree = Tree.empty();
    const dependencies: Record<string, string> = {
      '@angular/core': options?.angularVersion ?? '^22.0.0',
    };
    if (options?.inDependencies) {
      dependencies['@angular-helpers/testing'] = testingPkgVersion;
    }
    const devDependencies: Record<string, string> = {};
    if (options?.vitestVersion) {
      devDependencies['vitest'] = options.vitestVersion;
    }
    tree.create(
      'package.json',
      JSON.stringify(
        {
          name: 'test-app',
          dependencies,
          devDependencies,
        },
        null,
        2,
      ) + '\n',
    );
    return tree;
  }

  it.each(['^20.0.0', '^21.0.0', '^22.0.0'])(
    'emits zero warnings on Angular %s workspaces',
    async (angularVersion) => {
      const runner = new SchematicTestRunner('@angular-helpers/testing', collectionPath);
      const tree = createWorkspaceTree({ angularVersion, vitestVersion: '^4.0.0' });
      const logs: string[] = [];
      runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

      await runner.runSchematic('ng-add', { skipInstall: true }, tree);

      expect(logs.some((line) => line.startsWith('warn:'))).toBe(false);
    },
  );

  it('warns on incompatible Angular 19 workspaces', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/testing', collectionPath);
    const tree = createWorkspaceTree({ angularVersion: '^19.0.0', vitestVersion: '^4.0.0' });
    const logs: string[] = [];
    runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

    await runner.runSchematic('ng-add', { skipInstall: true }, tree);

    expect(logs.some((line) => line.startsWith('warn:') && line.includes('@angular/core'))).toBe(
      true,
    );
  });

  it('adds @angular-helpers/testing to devDependencies and verifies Vitest compatibility', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/testing', collectionPath);
    const tree = createWorkspaceTree({ vitestVersion: '^4.0.0' });
    const logs: string[] = [];
    runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

    const resultTree = await runner.runSchematic('ng-add', {}, tree);

    const pkg = JSON.parse(resultTree.readContent('package.json'));
    expect(pkg.devDependencies['@angular-helpers/testing']).toBe(testingPkgVersion);
    expect(pkg.dependencies['@angular-helpers/testing']).toBeUndefined();
    expect(logs.some((line) => line.includes('Detected compatible Vitest runner'))).toBe(true);
    expect(runner.tasks.some((t) => t.name === 'node-package')).toBe(true);
  });

  it('moves @angular-helpers/testing from dependencies to devDependencies', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/testing', collectionPath);
    const tree = createWorkspaceTree({ inDependencies: true, vitestVersion: '^3.2.0' });

    const resultTree = await runner.runSchematic('ng-add', {}, tree);

    const pkg = JSON.parse(resultTree.readContent('package.json'));
    expect(pkg.dependencies['@angular-helpers/testing']).toBeUndefined();
    expect(pkg.devDependencies['@angular-helpers/testing']).toBe(testingPkgVersion);
  });

  it('warns when Vitest is incompatible and handles missing app.config.ts gracefully', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/testing', collectionPath);
    const tree = createWorkspaceTree({ vitestVersion: '^1.6.0' });
    const logs: string[] = [];
    runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

    const resultTree = await runner.runSchematic('ng-add', { skipInstall: true }, tree);

    expect(logs.some((line) => line.startsWith('warn:') && line.includes('vitest'))).toBe(true);
    expect(resultTree.exists('src/app/app.config.ts')).toBe(false);
    expect(runner.tasks).toHaveLength(0);
  });

  it('is idempotent when run a second time', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/testing', collectionPath);
    const tree = createWorkspaceTree({ vitestVersion: '^4.0.0' });

    const firstRun = await runner.runSchematic('ng-add', {}, tree);
    const pkgAfterFirst = firstRun.readContent('package.json');

    const secondRun = await runner.runSchematic('ng-add', {}, firstRun);
    expect(secondRun.readContent('package.json')).toBe(pkgAfterFirst);
  });
});
