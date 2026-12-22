// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import { execSync } from 'node:child_process';
import * as path from 'node:path';

describe('security ng-add schematic', () => {
  const collectionPath = path.resolve(process.cwd(), 'dist/security/schematics/collection.json');

  beforeAll(() => {
    execSync('pnpm --filter @angular-helpers/security run build:schematics', {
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

  it('wires default features (withWebCrypto, withRateLimiter) into app.config.ts', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/security', collectionPath);
    const tree = createWorkspaceTree();

    const resultTree = await runner.runSchematic('ng-add', {}, tree);

    const appConfig = resultTree.readContent('src/app/app.config.ts');
    expect(appConfig).toContain(
      "import { provideSecurity, withWebCrypto, withRateLimiter } from '@angular-helpers/security';",
    );
    expect(appConfig).toContain('provideSecurity(withWebCrypto(), withRateLimiter())');
    expect(runner.tasks.some((t) => t.name === 'node-package')).toBe(true);
  });

  it('wires custom selected features into app.config.ts', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/security', collectionPath);
    const tree = createWorkspaceTree();

    const resultTree = await runner.runSchematic(
      'ng-add',
      { features: ['regex-security', 'csrf', 'session-idle'] },
      tree,
    );

    const appConfig = resultTree.readContent('src/app/app.config.ts');
    expect(appConfig).toContain(
      "import { provideSecurity, withRegexSecurity, withCsrf, withSessionIdle } from '@angular-helpers/security';",
    );
    expect(appConfig).toContain(
      'provideSecurity(withRegexSecurity(), withCsrf(), withSessionIdle())',
    );
  });

  it('is idempotent when run a second time', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/security', collectionPath);
    const tree = createWorkspaceTree();

    const firstRun = await runner.runSchematic('ng-add', {}, tree);
    const configAfterFirst = firstRun.readContent('src/app/app.config.ts');
    const pkgAfterFirst = firstRun.readContent('package.json');

    const secondRun = await runner.runSchematic('ng-add', {}, firstRun);
    expect(secondRun.readContent('src/app/app.config.ts')).toBe(configAfterFirst);
    expect(secondRun.readContent('package.json')).toBe(pkgAfterFirst);
  });

  it('handles missing app.config.ts gracefully without throwing', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/security', collectionPath);
    const tree = createWorkspaceTree(false);

    const resultTree = await runner.runSchematic('ng-add', { skipInstall: true }, tree);
    expect(resultTree.exists('src/app/app.config.ts')).toBe(false);
    expect(runner.tasks).toHaveLength(0);
  });
});
