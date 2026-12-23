// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import { execSync } from 'node:child_process';
import * as path from 'node:path';

describe('core ng-add schematic', () => {
  const collectionPath = path.resolve(process.cwd(), 'dist/core/schematics/collection.json');

  beforeAll(() => {
    execSync('pnpm --filter @angular-helpers/core run build:schematics', {
      stdio: 'inherit',
    });
  });

  function createWorkspaceTree(angularVersion = '^22.0.0'): Tree {
    const tree = Tree.empty();
    tree.create(
      'package.json',
      JSON.stringify(
        {
          name: 'test-app',
          dependencies: {
            '@angular/core': angularVersion,
            '@angular/common': angularVersion,
          },
        },
        null,
        2,
      ) + '\n',
    );
    return tree;
  }

  it.each(['^20.0.0', '^21.0.0', '^22.0.0'])(
    'verifies Angular %s peers with zero warnings and schedules install',
    async (angularVersion) => {
      const runner = new SchematicTestRunner('@angular-helpers/core', collectionPath);
      const tree = createWorkspaceTree(angularVersion);
      const logs: string[] = [];
      runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

      await runner.runSchematic('ng-add', {}, tree);

      expect(logs.some((line) => line.includes('Verified Angular 20-22 peer compatibility'))).toBe(
        true,
      );
      expect(logs.some((line) => line.startsWith('warn:'))).toBe(false);
      expect(runner.tasks.some((t) => t.name === 'node-package')).toBe(true);
    },
  );

  it('warns when Angular peer versions are incompatible', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/core', collectionPath);
    const tree = createWorkspaceTree('^19.0.0');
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

  it('is idempotent when run a second time and handles missing app.config.ts', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/core', collectionPath);
    const tree = createWorkspaceTree('^22.0.0');

    const firstRun = await runner.runSchematic('ng-add', {}, tree);
    const pkgAfterFirst = firstRun.readContent('package.json');

    const secondRun = await runner.runSchematic('ng-add', {}, firstRun);
    expect(secondRun.readContent('package.json')).toBe(pkgAfterFirst);
    expect(secondRun.exists('src/app/app.config.ts')).toBe(false);
  });
});
