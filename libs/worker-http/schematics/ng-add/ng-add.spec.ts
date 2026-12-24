// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import { execSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as ts from 'typescript';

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
    angularJson: Record<string, unknown> | null = {
      projects: {
        app: {
          architect: {
            build: { options: {} },
            test: { options: {} },
          },
        },
      },
    },
  ): Tree {
    const tree = Tree.empty();
    const dependencies: Record<string, string> = {};
    if (angularVersion !== null) {
      dependencies['@angular/core'] = angularVersion;
      dependencies['@angular/common'] = angularVersion;
    }
    tree.create('package.json', JSON.stringify({ name: 'test-app', dependencies }, null, 2) + '\n');
    if (angularJson !== null) {
      tree.create('angular.json', JSON.stringify(angularJson, null, 2) + '\n');
    }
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

  it('creates tsconfig.worker.json, registers webWorkerTsConfig on build and test, and scaffolds a valid worker', async () => {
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

    const angularJson = JSON.parse(resultTree.readContent('angular.json'));
    expect(angularJson.projects.app.architect.build.options.webWorkerTsConfig).toBe(
      'tsconfig.worker.json',
    );
    expect(angularJson.projects.app.architect.test.options.webWorkerTsConfig).toBe(
      'tsconfig.worker.json',
    );
    expect(angularJson.projects.app.architect.build.options.plugins).toBeUndefined();

    const appConfig = resultTree.readContent('src/app/app.config.ts');
    expect(appConfig).toContain("new URL('./custom/my.worker', import.meta.url)");
    expect(appConfig).toContain('withWorkerRoutes');
    expect(appConfig).toContain("worker: 'http'");
    expect(appConfig).toContain('provideRouter([])');

    const workerFile = resultTree.readContent('src/app/custom/my.worker.ts');
    expect(workerFile).toContain('/// <reference lib="webworker" />');
    expect(workerFile).toContain('@angular-helpers/worker-http/interceptors');
    expect(workerFile).toContain('createWorkerPipeline([])');
    expect(workerFile).not.toContain('@angular-helpers/worker-http/backend');
    expect(workerFile).not.toContain('createWorkerMessageLoop');
  });

  it('preserves existing webWorkerTsConfig values in angular.json', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/worker-http', collectionPath);
    const tree = createWorkspaceTree(true, '^22.0.0', {
      projects: {
        app: {
          architect: {
            build: { options: { webWorkerTsConfig: 'custom.worker.json' } },
            test: { options: { webWorkerTsConfig: 'custom.test.worker.json' } },
          },
        },
      },
    });

    const resultTree = await runner.runSchematic('ng-add', {}, tree);
    const angularJson = JSON.parse(resultTree.readContent('angular.json'));
    expect(angularJson.projects.app.architect.build.options.webWorkerTsConfig).toBe(
      'custom.worker.json',
    );
    expect(angularJson.projects.app.architect.test.options.webWorkerTsConfig).toBe(
      'custom.test.worker.json',
    );
  });

  it('skips angular.json updates cleanly when angular.json or architect.test is absent', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/worker-http', collectionPath);

    const noAngularJsonTree = createWorkspaceTree(true, '^22.0.0', null);
    const resultWithoutAngularJson = await runner.runSchematic('ng-add', {}, noAngularJsonTree);
    expect(resultWithoutAngularJson.exists('angular.json')).toBe(false);
    expect(resultWithoutAngularJson.exists('tsconfig.worker.json')).toBe(true);

    const noTestTargetTree = createWorkspaceTree(true, '^22.0.0', {
      projects: {
        app: {
          architect: {
            build: { options: {} },
          },
        },
      },
    });
    const resultWithoutTest = await runner.runSchematic('ng-add', {}, noTestTargetTree);
    const angularJson = JSON.parse(resultWithoutTest.readContent('angular.json'));
    expect(angularJson.projects.app.architect.build.options.webWorkerTsConfig).toBe(
      'tsconfig.worker.json',
    );
    expect(angularJson.projects.app.architect.test).toBeUndefined();
  });

  it('is idempotent when run a second time', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/worker-http', collectionPath);
    const tree = createWorkspaceTree();

    const firstRun = await runner.runSchematic('ng-add', { installEsbuildPlugin: true }, tree);
    const configAfterFirst = firstRun.readContent('src/app/app.config.ts');
    const pkgAfterFirst = firstRun.readContent('package.json');
    const angularAfterFirst = firstRun.readContent('angular.json');
    const workerAfterFirst = firstRun.readContent('src/app/workers/http-api.worker.ts');

    const angularJson = JSON.parse(angularAfterFirst);
    expect(angularJson.projects.app.architect.build.options.webWorkerTsConfig).toBe(
      'tsconfig.worker.json',
    );
    expect(angularJson.projects.app.architect.test.options.webWorkerTsConfig).toBe(
      'tsconfig.worker.json',
    );
    expect(angularJson.projects.app.architect.build.options.plugins).toHaveLength(1);

    const secondRun = await runner.runSchematic('ng-add', { installEsbuildPlugin: true }, firstRun);
    expect(secondRun.readContent('src/app/app.config.ts')).toBe(configAfterFirst);
    expect(secondRun.readContent('package.json')).toBe(pkgAfterFirst);
    expect(secondRun.readContent('angular.json')).toBe(angularAfterFirst);
    expect(secondRun.readContent('src/app/workers/http-api.worker.ts')).toBe(workerAfterFirst);
  });

  it('scaffolds a worker file that compiles cleanly with TypeScript', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/worker-http', collectionPath);
    const tree = createWorkspaceTree();

    const resultTree = await runner.runSchematic('ng-add', {}, tree);
    const workerContent = resultTree.readContent('src/app/workers/http-api.worker.ts');

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'worker-http-ng-add-tsc-'));
    try {
      const workerFilePath = path.join(tempDir, 'http-api.worker.ts');
      fs.writeFileSync(workerFilePath, workerContent, 'utf8');

      const program = ts.createProgram([workerFilePath], {
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        target: ts.ScriptTarget.ES2024,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        lib: ['lib.es2024.d.ts', 'lib.webworker.d.ts'],
        types: [],
        paths: {
          '@angular-helpers/worker-http/interceptors': [
            path.resolve(process.cwd(), 'libs/worker-http/interceptors/src/index.ts'),
          ],
          '@angular-helpers/worker-http/transport': [
            path.resolve(process.cwd(), 'libs/worker-http/transport/src/index.ts'),
          ],
          '@angular-helpers/worker-http/serializer': [
            path.resolve(process.cwd(), 'libs/worker-http/serializer/src/index.ts'),
          ],
          '@angular-helpers/worker-http/crypto': [
            path.resolve(process.cwd(), 'libs/worker-http/crypto/src/index.ts'),
          ],
        },
      });

      const sourceFile = program.getSourceFile(workerFilePath);
      expect(sourceFile).toBeDefined();
      const diagnostics = ts.getPreEmitDiagnostics(program, sourceFile);
      const formatted = diagnostics.map((d) =>
        ts.flattenDiagnosticMessageText(d.messageText, '\n'),
      );
      expect(formatted).toEqual([]);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('handles missing app.config.ts gracefully without throwing', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/worker-http', collectionPath);
    const tree = createWorkspaceTree(false);

    const resultTree = await runner.runSchematic('ng-add', {}, tree);
    expect(resultTree.exists('src/app/app.config.ts')).toBe(false);
    expect(resultTree.exists('src/app/workers/http-api.worker.ts')).toBe(true);
  });
});
