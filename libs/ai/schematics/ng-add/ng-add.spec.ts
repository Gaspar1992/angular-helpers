import { HostTree } from '@angular-devkit/schematics';
import { SchematicTestRunner, UnitTestTree } from '@angular-devkit/schematics/testing';
import * as path from 'node:path';
import { lastValueFrom } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { ngAdd } from './index';

describe('@angular-helpers/ai ng-add schematic', () => {
  let runner: SchematicTestRunner;
  let tree: UnitTestTree;

  beforeEach(() => {
    runner = new SchematicTestRunner('schematics', path.join(__dirname, '../collection.json'));
    tree = new UnitTestTree(new HostTree());
    tree.create(
      '/package.json',
      JSON.stringify(
        {
          name: 'test-app',
          dependencies: {
            '@angular/core': '^22.0.0',
          },
        },
        null,
        2,
      ),
    );
  });

  it('completes cleanly with skipInstall and valid Angular peer', async () => {
    const result = await lastValueFrom(runner.callRule(ngAdd({ skipInstall: true }), tree));
    expect(result).toBeDefined();
    expect(runner.tasks).toHaveLength(0);
  });

  it('runs cleanly when skipInstall is false', async () => {
    const result = await lastValueFrom(runner.callRule(ngAdd({ skipInstall: false }), tree));
    expect(result).toBeDefined();
  });
});
