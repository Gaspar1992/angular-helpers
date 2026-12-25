// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import { execSync } from 'node:child_process';
import * as path from 'node:path';

describe('testing 22.5.0 ng-update migration', () => {
  const migrationsPath = path.resolve(process.cwd(), 'dist/testing/schematics/migrations.json');

  beforeAll(() => {
    execSync('pnpm --filter @angular-helpers/testing run build:schematics', {
      stdio: 'inherit',
    });
  });

  it('relocates router mock exports to @angular-helpers/testing/router while preserving root exports', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/testing', migrationsPath);
    const tree = Tree.empty();
    tree.create(
      'src/app/user.component.spec.ts',
      `import {
  render,
  provideMockService,
  provideMockRouter,
  MockActivatedRoute,
  provideMockActivatedRoute,
} from '@angular-helpers/testing';

export const refs = [
  render,
  provideMockService,
  provideMockRouter,
  MockActivatedRoute,
  provideMockActivatedRoute,
];
`,
    );

    const resultTree = await runner.runSchematic('migration-v22-5-0', {}, tree);
    const updated = resultTree.readContent('src/app/user.component.spec.ts');

    expect(updated).toContain(
      "import { render, provideMockService } from '@angular-helpers/testing';",
    );
    expect(updated).toContain(
      "import { provideMockRouter, MockActivatedRoute, provideMockActivatedRoute } from '@angular-helpers/testing/router';",
    );
  });

  it('removes root import completely when all symbols are relocated', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/testing', migrationsPath);
    const tree = Tree.empty();
    tree.create(
      'src/app/nav.spec.ts',
      `import { provideMockRouter } from '@angular-helpers/testing';\n\nexport const p = provideMockRouter();\n`,
    );

    const resultTree = await runner.runSchematic('migration-v22-5-0', {}, tree);
    const updated = resultTree.readContent('src/app/nav.spec.ts');

    expect(updated).not.toContain("from '@angular-helpers/testing';");
    expect(updated).toContain(
      "import { provideMockRouter } from '@angular-helpers/testing/router';",
    );
  });

  it('merges relocated symbols into existing @angular-helpers/testing/router imports and preserves aliases/types', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/testing', migrationsPath);
    const tree = Tree.empty();
    tree.create(
      'src/app/route.spec.ts',
      `import { type MockActivatedRouteOptions as RouteOpts, provideMockActivatedRoute } from '@angular-helpers/testing';\nimport { provideMockRouter } from '@angular-helpers/testing/router';\n\nexport type O = RouteOpts;\nexport const fns = [provideMockRouter, provideMockActivatedRoute];\n`,
    );

    const resultTree = await runner.runSchematic('migration-v22-5-0', {}, tree);
    const updated = resultTree.readContent('src/app/route.spec.ts');

    expect(updated).not.toContain("from '@angular-helpers/testing';");
    expect(updated).toContain(
      "import { provideMockRouter, type MockActivatedRouteOptions as RouteOpts, provideMockActivatedRoute } from '@angular-helpers/testing/router';",
    );
  });

  it('skips node_modules, dist, and declaration files', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/testing', migrationsPath);
    const tree = Tree.empty();
    const original = `import { provideMockRouter } from '@angular-helpers/testing';\n`;
    tree.create('node_modules/some-pkg/index.ts', original);
    tree.create('dist/app/index.ts', original);
    tree.create('src/types.d.ts', original);

    const resultTree = await runner.runSchematic('migration-v22-5-0', {}, tree);

    expect(resultTree.readContent('node_modules/some-pkg/index.ts')).toBe(original);
    expect(resultTree.readContent('dist/app/index.ts')).toBe(original);
    expect(resultTree.readContent('src/types.d.ts')).toBe(original);
  });

  it('is idempotent when run multiple times', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/testing', migrationsPath);
    const tree = Tree.empty();
    tree.create(
      'src/app/feature.spec.ts',
      `import { render, provideMockRouter } from '@angular-helpers/testing';\n\nexport const x = [render, provideMockRouter];\n`,
    );

    const firstRun = await runner.runSchematic('migration-v22-5-0', {}, tree);
    const afterFirst = firstRun.readContent('src/app/feature.spec.ts');

    const secondRun = await runner.runSchematic('migration-v22-5-0', {}, firstRun);
    expect(secondRun.readContent('src/app/feature.spec.ts')).toBe(afterFirst);
  });
});
