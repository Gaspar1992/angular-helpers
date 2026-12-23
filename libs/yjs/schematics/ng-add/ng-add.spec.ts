// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import { execSync } from 'node:child_process';
import * as path from 'node:path';

describe('yjs ng-add schematic', () => {
  const collectionPath = path.resolve(process.cwd(), 'dist/yjs/schematics/collection.json');

  beforeAll(() => {
    execSync('pnpm --filter @angular-helpers/yjs run build:schematics', {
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
          },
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
      const runner = new SchematicTestRunner('@angular-helpers/yjs', collectionPath);
      const tree = createWorkspaceTree(angularVersion);
      const logs: string[] = [];
      runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

      await runner.runSchematic('ng-add', { skipInstall: true }, tree);

      expect(logs.some((line) => line.startsWith('warn:'))).toBe(false);
    },
  );

  it('warns on incompatible Angular 19 workspaces', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/yjs', collectionPath);
    const tree = createWorkspaceTree('^19.0.0');
    const logs: string[] = [];
    runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

    await runner.runSchematic('ng-add', { skipInstall: true }, tree);

    expect(logs.some((line) => line.startsWith('warn:') && line.includes('@angular/core'))).toBe(
      true,
    );
  });

  it('adds required yjs ^13.6.0 peer dependency by default', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/yjs', collectionPath);
    const tree = createWorkspaceTree();

    const resultTree = await runner.runSchematic('ng-add', {}, tree);

    const pkg = JSON.parse(resultTree.readContent('package.json'));
    expect(pkg.dependencies['yjs']).toBe('^13.6.0');
    expect(pkg.dependencies['y-websocket']).toBeUndefined();
    expect(pkg.dependencies['y-indexeddb']).toBeUndefined();
    expect(pkg.dependencies['y-protocols']).toBeUndefined();
    expect(runner.tasks.some((t) => t.name === 'node-package')).toBe(true);
  });

  it('adds selected optional peers (y-websocket, y-indexeddb, y-protocols)', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/yjs', collectionPath);
    const tree = createWorkspaceTree();

    const resultTree = await runner.runSchematic(
      'ng-add',
      { optionalPeers: ['y-websocket', 'y-indexeddb', 'y-protocols'] },
      tree,
    );

    const pkg = JSON.parse(resultTree.readContent('package.json'));
    expect(pkg.dependencies['yjs']).toBe('^13.6.0');
    expect(pkg.dependencies['y-websocket']).toBe('^2.0.0 || ^3.0.0');
    expect(pkg.dependencies['y-indexeddb']).toBe('^9.0.0');
    expect(pkg.dependencies['y-protocols']).toBe('^1.0.5');
  });

  it('is idempotent when run a second time', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/yjs', collectionPath);
    const tree = createWorkspaceTree();

    const firstRun = await runner.runSchematic('ng-add', { optionalPeers: ['y-websocket'] }, tree);
    const pkgAfterFirst = firstRun.readContent('package.json');

    const secondRun = await runner.runSchematic(
      'ng-add',
      { optionalPeers: ['y-websocket'] },
      firstRun,
    );
    expect(secondRun.readContent('package.json')).toBe(pkgAfterFirst);
  });

  it('handles missing app.config.ts and angular.json gracefully', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/yjs', collectionPath);
    const tree = createWorkspaceTree();

    const resultTree = await runner.runSchematic('ng-add', { skipInstall: true }, tree);
    expect(resultTree.exists('src/app/app.config.ts')).toBe(false);
    expect(runner.tasks).toHaveLength(0);
  });
});
