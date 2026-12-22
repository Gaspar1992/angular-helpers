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

  function createWorkspaceTree(includeAngularJson = true): Tree {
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
    }
    return tree;
  }

  it('installs ol ^10.0.0 peer and registers ol.css in angular.json by default', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/openlayers', collectionPath);
    const tree = createWorkspaceTree();

    const resultTree = await runner.runSchematic('ng-add', {}, tree);

    const pkg = JSON.parse(resultTree.readContent('package.json'));
    expect(pkg.dependencies['ol']).toBe('^10.0.0');

    const angularJson = JSON.parse(resultTree.readContent('angular.json'));
    expect(angularJson.projects.app.architect.build.options.styles).toContain(
      'node_modules/ol/ol.css',
    );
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

    const secondRun = await runner.runSchematic('ng-add', {}, firstRun);
    expect(secondRun.readContent('package.json')).toBe(pkgAfterFirst);
    expect(secondRun.readContent('angular.json')).toBe(angularAfterFirst);
  });

  it('handles missing angular.json and app.config.ts gracefully', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/openlayers', collectionPath);
    const tree = createWorkspaceTree(false);

    const resultTree = await runner.runSchematic('ng-add', { skipInstall: true }, tree);
    const pkg = JSON.parse(resultTree.readContent('package.json'));
    expect(pkg.dependencies['ol']).toBe('^10.0.0');
    expect(runner.tasks).toHaveLength(0);
  });
});
