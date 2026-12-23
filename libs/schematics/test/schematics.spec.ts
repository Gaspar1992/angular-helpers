// @vitest-environment node
import { SchematicTestRunner, UnitTestTree } from '@angular-devkit/schematics/testing';
import { HostTree } from '@angular-devkit/schematics';
import * as path from 'node:path';
import { describe, it, expect } from 'vitest';

const collectionPath = path.join(__dirname, '../../../tools/generators/collection.json');

describe('create-package schematic', () => {
  it('should generate all template files and update tsconfig.json mappings', async () => {
    const runner = new SchematicTestRunner('schematics', collectionPath);

    const tree = new UnitTestTree(new HostTree());

    const tsconfigContent = JSON.stringify(
      {
        compilerOptions: {
          paths: {
            '@angular-helpers/*': ['./libs/*/src/index.ts'],
          },
        },
      },
      null,
      2,
    );
    tree.create('tsconfig.json', tsconfigContent);

    // Run the schematic
    const resultTree = await runner.runSchematic('create-package', { name: 'my-test-lib' }, tree);

    // Assert files are created
    expect(resultTree.files).toContain('/libs/my-test-lib/package.json');
    expect(resultTree.files).toContain('/libs/my-test-lib/ng-package.json');
    expect(resultTree.files).toContain('/libs/my-test-lib/project.json');
    expect(resultTree.files).toContain('/libs/my-test-lib/tsconfig.json');
    expect(resultTree.files).toContain('/libs/my-test-lib/README.md');
    expect(resultTree.files).not.toContain('/libs/my-test-lib/vitest.config.ts');
    expect(resultTree.files).toContain('/libs/my-test-lib/src/index.ts');
    expect(resultTree.files).toContain('/libs/my-test-lib/src/public-api.ts');
    expect(resultTree.files).not.toContain('/libs/my-test-lib/src/test-setup.ts');
    expect(resultTree.files).toContain('/libs/my-test-lib/src/services/index.ts');
    expect(resultTree.files).toContain('/libs/my-test-lib/src/interfaces/index.ts');
    expect(resultTree.files).toContain('/libs/my-test-lib/src/utils/index.ts');
    expect(resultTree.files).toContain('/libs/my-test-lib/src/guards/index.ts');

    // Assert tsconfig.json has been updated
    const updatedTsconfig = JSON.parse(resultTree.readContent('tsconfig.json'));
    expect(updatedTsconfig.compilerOptions.paths['@angular-helpers/my-test-lib']).toEqual([
      './libs/my-test-lib/src/index.ts',
    ]);

    // Assert package.json has peerDependencies, exports, catalog dependencies, and Nx build scripts
    const packageJson = JSON.parse(resultTree.readContent('/libs/my-test-lib/package.json'));
    expect(packageJson.peerDependencies['@angular/core']).toBe('^22.0.0');
    expect(packageJson.dependencies['tslib']).toBe('catalog:');
    expect(packageJson.exports).toEqual({ '.': './src/public-api.ts' });
    expect(packageJson.scripts['build']).toBe('nx run @angular-helpers/my-test-lib:build');
    expect(packageJson.scripts['build:prod']).toBe(
      'nx run @angular-helpers/my-test-lib:build:prod',
    );
    expect(packageJson.scripts['clean']).toBe('node ../../scripts/clean.js');

    // Assert project.json uses @angular/build:library
    const projectJson = JSON.parse(resultTree.readContent('/libs/my-test-lib/project.json'));
    expect(projectJson.targets.compile.executor).toBe('@angular/build:library');
    expect(projectJson.targets.compile.options.tsConfig).toBe('tsconfig.build.json');
    expect(projectJson.targets.compile.options.outputPath).toBe('dist/my-test-lib');
    expect(projectJson.targets.build.dependsOn).toContain('compile');
    expect(projectJson.targets['build:prod'].dependsOn).toContain('build');

    // Assert ng-package.json has no deprecated ng-packagr schema reference
    const ngPackageJson = JSON.parse(resultTree.readContent('/libs/my-test-lib/ng-package.json'));
    expect(ngPackageJson.$schema).toBeUndefined();
  });

  it('should validate package name', async () => {
    const runner = new SchematicTestRunner('schematics', collectionPath);
    const tree = new UnitTestTree(new HostTree());

    await expect(
      runner.runSchematic('create-package', { name: 'Invalid_Name' }, tree),
    ).rejects.toThrow();
  });
});
