// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import { execSync } from 'node:child_process';
import * as path from 'node:path';

describe('@angular-helpers/ai ng-add schematic', () => {
  const collectionPath = path.resolve(process.cwd(), 'dist/ai/schematics/collection.json');

  beforeAll(() => {
    execSync('pnpm --filter @angular-helpers/ai run build:schematics', {
      stdio: 'inherit',
    });
  });

  function createWorkspaceTree(includeAppConfig = true, angularVersion = '^22.0.0'): Tree {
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

  it.each(['^20.0.0', '^21.0.0', '^22.0.0'])(
    'emits zero warnings on Angular %s workspaces',
    async (angularVersion) => {
      const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
      const tree = createWorkspaceTree(true, angularVersion);
      const logs: string[] = [];
      runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

      await runner.runSchematic('ng-add', { skipInstall: true }, tree);

      expect(logs.some((line) => line.startsWith('warn:'))).toBe(false);
    },
  );

  it('warns on incompatible Angular 19 workspaces', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = createWorkspaceTree(true, '^19.0.0');
    const logs: string[] = [];
    runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

    await runner.runSchematic('ng-add', { skipInstall: true }, tree);

    expect(logs.some((line) => line.startsWith('warn:') && line.includes('@angular/core'))).toBe(
      true,
    );
  });

  it('wires default features (withBuiltInPrompt, withToolRegistry) into app.config.ts', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = createWorkspaceTree();

    const resultTree = await runner.runSchematic('ng-add', {}, tree);

    const appConfig = resultTree.readContent('src/app/app.config.ts');
    expect(appConfig).toContain(
      "import { provideAi, withBuiltInPrompt, withToolRegistry } from '@angular-helpers/ai';",
    );
    expect(appConfig).toContain('provideAi(withBuiltInPrompt(), withToolRegistry())');
    expect(appConfig).not.toContain('@angular-helpers/ai/webmcp');
    expect(runner.tasks.some((t) => t.name === 'node-package')).toBe(true);
  });

  it('wires custom selected feature (built-in-prompt only) into app.config.ts', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = createWorkspaceTree();

    const resultTree = await runner.runSchematic(
      'ng-add',
      { features: ['built-in-prompt'], skipInstall: true },
      tree,
    );

    const appConfig = resultTree.readContent('src/app/app.config.ts');
    expect(appConfig).toContain(
      "import { provideAi, withBuiltInPrompt } from '@angular-helpers/ai';",
    );
    expect(appConfig).toContain('provideAi(withBuiltInPrompt())');
    expect(appConfig).not.toContain('withToolRegistry');
  });

  it('wires custom selected feature (tool-registry only) into app.config.ts', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = createWorkspaceTree();

    const resultTree = await runner.runSchematic(
      'ng-add',
      { features: ['tool-registry'], skipInstall: true },
      tree,
    );

    const appConfig = resultTree.readContent('src/app/app.config.ts');
    expect(appConfig).toContain(
      "import { provideAi, withToolRegistry } from '@angular-helpers/ai';",
    );
    expect(appConfig).toContain('provideAi(withToolRegistry())');
    expect(appConfig).not.toContain('withBuiltInPrompt');
  });

  it('wires bare provideAi() when features array is empty', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = createWorkspaceTree();

    const resultTree = await runner.runSchematic(
      'ng-add',
      { features: [], skipInstall: true },
      tree,
    );

    const appConfig = resultTree.readContent('src/app/app.config.ts');
    expect(appConfig).toContain("import { provideAi } from '@angular-helpers/ai';");
    expect(appConfig).toContain('provideAi()');
  });

  it('is idempotent when run a second time', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = createWorkspaceTree();

    const firstRun = await runner.runSchematic('ng-add', {}, tree);
    const configAfterFirst = firstRun.readContent('src/app/app.config.ts');
    const pkgAfterFirst = firstRun.readContent('package.json');

    const secondRun = await runner.runSchematic('ng-add', {}, firstRun);
    expect(secondRun.readContent('src/app/app.config.ts')).toBe(configAfterFirst);
    expect(secondRun.readContent('package.json')).toBe(pkgAfterFirst);
  });

  it('handles missing app.config.ts gracefully without throwing', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = createWorkspaceTree(false);
    const logs: string[] = [];
    runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

    const resultTree = await runner.runSchematic('ng-add', { skipInstall: true }, tree);
    expect(resultTree.exists('src/app/app.config.ts')).toBe(false);
    expect(logs.some((line) => line.startsWith('warn:'))).toBe(true);
    expect(runner.tasks).toHaveLength(0);
  });

  function createFullWorkspaceTree(
    topology: 'app-config' | 'custom-config' | 'inline-main' | 'merge-config' | 'ngmodule',
  ): Tree {
    const tree = Tree.empty();
    tree.create(
      'package.json',
      JSON.stringify({ name: 'test-app', dependencies: { '@angular/core': '^22.0.0' } }, null, 2) +
        '\n',
    );
    tree.create(
      'angular.json',
      JSON.stringify(
        {
          version: 1,
          projects: {
            app: {
              root: '',
              sourceRoot: 'src',
              projectType: 'application',
              architect: {
                build:
                  topology === 'ngmodule'
                    ? {
                        builder: '@angular-devkit/build-angular:browser',
                        options: { main: 'src/main.ts' },
                      }
                    : {
                        builder: '@angular/build:application',
                        options: { browser: 'src/main.ts' },
                      },
              },
            },
          },
        },
        null,
        2,
      ) + '\n',
    );

    if (topology === 'app-config') {
      tree.create(
        'src/main.ts',
        `import { bootstrapApplication } from '@angular/platform-browser';\nimport { appConfig } from './app/app.config';\nimport { App } from './app/app';\nbootstrapApplication(App, appConfig);\n`,
      );
      tree.create(
        'src/app/app.config.ts',
        `import { ApplicationConfig } from '@angular/core';\nexport const appConfig: ApplicationConfig = { providers: [] };\n`,
      );
    } else if (topology === 'custom-config') {
      tree.create(
        'src/main.ts',
        `import { bootstrapApplication } from '@angular/platform-browser';\nimport { customConfig } from './app/custom.config';\nimport { App } from './app/app';\nbootstrapApplication(App, customConfig);\n`,
      );
      tree.create(
        'src/app/custom.config.ts',
        `import { ApplicationConfig } from '@angular/core';\nexport const customConfig: ApplicationConfig = { providers: [] };\n`,
      );
    } else if (topology === 'inline-main') {
      tree.create(
        'src/main.ts',
        `import { bootstrapApplication } from '@angular/platform-browser';\nimport { App } from './app/app';\nbootstrapApplication(App, { providers: [] });\n`,
      );
    } else if (topology === 'merge-config') {
      tree.create(
        'src/main.ts',
        `import { mergeApplicationConfig } from '@angular/core';\nimport { bootstrapApplication } from '@angular/platform-browser';\nimport { appConfig } from './app/app.config';\nimport { App } from './app/app';\nbootstrapApplication(App, mergeApplicationConfig(appConfig, { providers: [] }));\n`,
      );
      tree.create(
        'src/app/app.config.ts',
        `import { ApplicationConfig } from '@angular/core';\nexport const appConfig: ApplicationConfig = { providers: [] };\n`,
      );
    } else {
      tree.create(
        'src/main.ts',
        `import { platformBrowserDynamic } from '@angular/platform-browser-dynamic';\nimport { AppModule } from './app/app.module';\nplatformBrowserDynamic().bootstrapModule(AppModule);\n`,
      );
      tree.create(
        'src/app/app.module.ts',
        `import { NgModule } from '@angular/core';\n@NgModule({ providers: [] })\nexport class AppModule {}\n`,
      );
    }
    return tree;
  }

  it.each([
    ['app-config', 'src/app/app.config.ts'],
    ['custom-config', 'src/app/custom.config.ts'],
    ['inline-main', 'src/main.ts'],
    ['merge-config', 'src/main.ts'],
    ['ngmodule', 'src/app/app.module.ts'],
  ] as const)(
    'wires provideAi(...) idempotently for %s topology without warnings',
    async (topology, expectedFile) => {
      const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
      const tree = createFullWorkspaceTree(topology);
      const logs: string[] = [];
      runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

      const firstRun = await runner.runSchematic('ng-add', { skipInstall: true }, tree);
      expect(logs.some((line) => line.startsWith('warn:'))).toBe(false);
      const afterFirst = firstRun.readContent(expectedFile);
      expect(afterFirst).toContain(
        "import { provideAi, withBuiltInPrompt, withToolRegistry } from '@angular-helpers/ai';",
      );
      expect(afterFirst).toContain('provideAi(withBuiltInPrompt(), withToolRegistry())');

      const secondRun = await runner.runSchematic('ng-add', { skipInstall: true }, firstRun);
      expect(secondRun.readContent(expectedFile)).toBe(afterFirst);
    },
  );

  it('scaffolds fallback-ai.provider.ts and wires withFallbackProvider() idempotently', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = createWorkspaceTree(true, '^22.0.0');

    const firstRun = await runner.runSchematic(
      'ng-add',
      { features: ['built-in-prompt', 'fallback-provider'], skipInstall: true },
      tree,
    );

    const stubPath = 'src/app/ai/fallback-ai.provider.ts';
    expect(firstRun.exists(stubPath)).toBe(true);
    const stubContent = firstRun.readContent(stubPath);
    expect(stubContent).toContain('export function createFallbackAiProvider(): AiProvider');
    expect(stubContent).toContain("kind: 'fallback'");

    const appConfig = firstRun.readContent('src/app/app.config.ts');
    expect(appConfig).toContain(
      "import { provideAi, withBuiltInPrompt, withFallbackProvider } from '@angular-helpers/ai';",
    );
    expect(appConfig).toContain(
      "import { createFallbackAiProvider } from './ai/fallback-ai.provider';",
    );
    expect(appConfig).toContain(
      'provideAi(withBuiltInPrompt(), withFallbackProvider(() => createFallbackAiProvider()))',
    );

    // Customize the generated stub and verify a second run does not overwrite it
    const customizedStub = `${stubContent}\n// custom user modification\n`;
    firstRun.overwrite(stubPath, customizedStub);

    const secondRun = await runner.runSchematic(
      'ng-add',
      { features: ['built-in-prompt', 'fallback-provider'], skipInstall: true },
      firstRun,
    );
    expect(secondRun.readContent(stubPath)).toBe(customizedStub);
    expect(secondRun.readContent('src/app/app.config.ts')).toBe(appConfig);
  });

  it('wires fallback-provider relative import correctly for inline-main topology', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = createFullWorkspaceTree('inline-main');

    const resultTree = await runner.runSchematic(
      'ng-add',
      { features: ['fallback-provider'], skipInstall: true },
      tree,
    );

    expect(resultTree.exists('src/app/ai/fallback-ai.provider.ts')).toBe(true);
    const mainTs = resultTree.readContent('src/main.ts');
    expect(mainTs).toContain(
      "import { createFallbackAiProvider } from './app/ai/fallback-ai.provider';",
    );
    expect(mainTs).toContain('withFallbackProvider(() => createFallbackAiProvider())');
  });

  it.each(['^22.0.0', '22.1.0-next.0'])(
    'wires withWebMcpBridge() after withToolRegistry() on Angular %s',
    async (angularVersion) => {
      const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
      const tree = createWorkspaceTree(true, angularVersion);
      const logs: string[] = [];
      runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

      const resultTree = await runner.runSchematic(
        'ng-add',
        { features: ['webmcp', 'built-in-prompt', 'tool-registry'], skipInstall: true },
        tree,
      );

      expect(logs.some((line) => line.startsWith('warn:'))).toBe(false);
      const appConfig = resultTree.readContent('src/app/app.config.ts');
      expect(appConfig).toContain(
        "import { provideAi, withBuiltInPrompt, withToolRegistry } from '@angular-helpers/ai';",
      );
      expect(appConfig).toContain("import { withWebMcpBridge } from '@angular-helpers/ai/webmcp';");
      expect(appConfig).toContain(
        'provideAi(withBuiltInPrompt(), withToolRegistry(), withWebMcpBridge())',
      );
    },
  );

  it.each(['^20.0.0', '^21.0.0'])(
    'skips withWebMcpBridge() and logs Angular 22 guidance on Angular %s',
    async (angularVersion) => {
      const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
      const tree = createWorkspaceTree(true, angularVersion);
      const logs: string[] = [];
      runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

      const resultTree = await runner.runSchematic(
        'ng-add',
        { features: ['built-in-prompt', 'tool-registry', 'webmcp'], skipInstall: true },
        tree,
      );

      const appConfig = resultTree.readContent('src/app/app.config.ts');
      expect(appConfig).not.toContain('@angular-helpers/ai/webmcp');
      expect(appConfig).not.toContain('withWebMcpBridge');
      expect(appConfig).toContain('provideAi(withBuiltInPrompt(), withToolRegistry())');
      expect(
        logs.some((line) => line.includes('Angular 22') && line.includes('withWebMcpBridge')),
      ).toBe(true);
    },
  );

  it('wires all four features together on Angular 22', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = createFullWorkspaceTree('app-config');

    const resultTree = await runner.runSchematic(
      'ng-add',
      {
        features: ['built-in-prompt', 'tool-registry', 'fallback-provider', 'webmcp'],
        skipInstall: true,
      },
      tree,
    );

    const appConfig = resultTree.readContent('src/app/app.config.ts');
    expect(resultTree.exists('src/app/ai/fallback-ai.provider.ts')).toBe(true);
    expect(appConfig).toContain('@angular-helpers/ai/webmcp');
    expect(appConfig).toContain('./ai/fallback-ai.provider');
    expect(appConfig).toContain(
      'provideAi(withBuiltInPrompt(), withFallbackProvider(() => createFallbackAiProvider()), withToolRegistry(), withWebMcpBridge())',
    );
  });

  it('logs updated post-install guidance referencing injectLanguageModel, injectChat, injectStructuredObject, and withFallbackProvider', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = createWorkspaceTree(true, '^22.0.0');
    const logs: string[] = [];
    runner.logger.subscribe((entry) => logs.push(entry.message));

    await runner.runSchematic('ng-add', { skipInstall: true }, tree);

    const combined = logs.join('\n');
    expect(combined).toContain('injectLanguageModel()');
    expect(combined).toContain('injectChat()');
    expect(combined).toContain('injectStructuredObject()');
    expect(combined).toContain('withFallbackProvider()');
  });
});
