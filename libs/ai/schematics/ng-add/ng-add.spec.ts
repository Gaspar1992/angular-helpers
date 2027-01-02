// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import * as path from 'node:path';

describe('@angular-helpers/ai ng-add schematic', () => {
  const collectionPath = path.resolve(process.cwd(), 'dist/ai/schematics/collection.json');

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

  it('scaffolds fallback-ai.provider.ts using createHttpProxyProvider() and wires withFallbackProvider() idempotently', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = createWorkspaceTree(true, '^22.0.0');

    const firstRun = await runner.runSchematic(
      'ng-add',
      { features: ['built-in-prompt', 'fallback-provider'], skipInstall: true },
      tree,
    );

    const providerPath = 'src/app/ai/fallback-ai.provider.ts';
    expect(firstRun.exists(providerPath)).toBe(true);
    const providerContent = firstRun.readContent(providerPath);
    expect(providerContent).toContain(
      "import { createHttpProxyProvider } from '@angular-helpers/ai/providers';",
    );
    expect(providerContent).toContain('export function createFallbackAiProvider(): AiProvider');
    expect(providerContent).toContain("return createHttpProxyProvider({ url: '/api/ai' });");
    expect(providerContent).not.toContain('throw new Error');
    expect(providerContent).not.toContain('yield await this.prompt');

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

    // Customize the generated provider and verify a second run does not overwrite it
    const customizedProvider = `${providerContent}\n// custom user modification\n`;
    firstRun.overwrite(providerPath, customizedProvider);

    const secondRun = await runner.runSchematic(
      'ng-add',
      { features: ['built-in-prompt', 'fallback-provider'], skipInstall: true },
      firstRun,
    );
    expect(secondRun.readContent(providerPath)).toBe(customizedProvider);
    expect(secondRun.readContent('src/app/app.config.ts')).toBe(appConfig);
  });

  it.each([
    [
      'http-proxy',
      'createHttpProxyProvider',
      "withProvider('http-proxy', () => createHttpProxyProvider({ url: '/api/ai' }))",
    ],
    [
      'openai',
      'createOpenAiCompatibleProvider',
      "withProvider('openai', () => createOpenAiCompatibleProvider({ baseUrl: '/api/ai/openai', model: 'gpt-4o-mini' }))",
    ],
    [
      'openai-responses',
      'createOpenAiResponsesProvider',
      "withProvider('openai-responses', () => createOpenAiResponsesProvider({ baseUrl: '/api/ai/openai-responses', model: 'gpt-4o-mini' }))",
    ],
    [
      'gemini',
      'createGeminiProvider',
      "withProvider('gemini', () => createGeminiProvider({ baseUrl: '/api/ai/gemini', model: 'gemini-2.5-flash' }))",
    ],
    [
      'anthropic',
      'createAnthropicProvider',
      "withProvider('anthropic', () => createAnthropicProvider({ baseUrl: '/api/ai/anthropic', model: 'claude-sonnet-4-5' }))",
    ],
    [
      'ollama',
      'createOllamaProvider',
      "withProvider('ollama', () => createOllamaProvider({ baseUrl: 'http://localhost:11434', model: 'llama3.2' }))",
    ],
    [
      'vercel-ai',
      'createVercelAiProvider',
      "withProvider('vercel-ai', () => createVercelAiProvider({ url: '/api/chat' }))",
    ],
    [
      'adk-proxy',
      'createAdkProxyProvider',
      "withProvider('adk-proxy', () => createAdkProxyProvider({ url: '/api/ai/adk' }))",
    ],
  ] as const)(
    'wires built-in %s provider preset via withProvider() without hardcoded API keys',
    async (preset, factorySymbol, expectedCall) => {
      const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
      const tree = createWorkspaceTree(true, '^22.0.0');

      const resultTree = await runner.runSchematic(
        'ng-add',
        {
          features: ['built-in-prompt', 'provider', 'tool-registry'],
          providerPreset: preset,
          skipInstall: true,
        },
        tree,
      );

      const appConfig = resultTree.readContent('src/app/app.config.ts');
      expect(appConfig).toContain(
        `import { ${factorySymbol} } from '@angular-helpers/ai/providers';`,
      );
      expect(appConfig).toContain(expectedCall);
      expect(appConfig).not.toContain('apiKey');
      expect(appConfig).not.toContain('throw new Error');
    },
  );

  it('defaults provider feature to http-proxy when providerPreset is omitted', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = createWorkspaceTree(true, '^22.0.0');

    const resultTree = await runner.runSchematic(
      'ng-add',
      { features: ['built-in-prompt', 'provider'], skipInstall: true },
      tree,
    );

    const appConfig = resultTree.readContent('src/app/app.config.ts');
    expect(appConfig).toContain(
      "import { createHttpProxyProvider } from '@angular-helpers/ai/providers';",
    );
    expect(appConfig).toContain(
      "withProvider('http-proxy', () => createHttpProxyProvider({ url: '/api/ai' }))",
    );
  });

  it('wires withRoutingPolicy() and withTaskPromptFallback() when selected', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = createWorkspaceTree(true, '^22.0.0');

    const resultTree = await runner.runSchematic(
      'ng-add',
      {
        features: [
          'built-in-prompt',
          'provider',
          'routing-policy',
          'task-prompt-fallback',
          'tool-registry',
        ],
        providerPreset: 'http-proxy',
        routingPolicy: 'ready-first',
        skipInstall: true,
      },
      tree,
    );

    const appConfig = resultTree.readContent('src/app/app.config.ts');
    expect(appConfig).toContain(
      "import { provideAi, withBuiltInPrompt, withProvider, withRoutingPolicy, withToolRegistry } from '@angular-helpers/ai';",
    );
    expect(appConfig).toContain(
      "import { createHttpProxyProvider } from '@angular-helpers/ai/providers';",
    );
    expect(appConfig).toContain(
      "import { withTaskPromptFallback } from '@angular-helpers/ai/tasks';",
    );
    expect(appConfig).toContain(
      "provideAi(withBuiltInPrompt(), withProvider('http-proxy', () => createHttpProxyProvider({ url: '/api/ai' })), withRoutingPolicy('ready-first'), withTaskPromptFallback(), withToolRegistry())",
    );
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

  it('wires all four legacy features together on Angular 22', async () => {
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
    expect(resultTree.readContent('src/app/ai/fallback-ai.provider.ts')).not.toContain(
      'throw new Error',
    );
    expect(appConfig).toContain('@angular-helpers/ai/webmcp');
    expect(appConfig).toContain('./ai/fallback-ai.provider');
    expect(appConfig).toContain(
      'provideAi(withBuiltInPrompt(), withFallbackProvider(() => createFallbackAiProvider()), withToolRegistry(), withWebMcpBridge())',
    );
  });

  it.each([
    ['chat-persistence', 'withChatPersistence', 'withChatPersistence()'],
    ['middleware', 'withMiddleware', 'withMiddleware()'],
    ['interceptors', 'withAiInterceptors', 'withAiInterceptors()'],
  ] as const)(
    'wires %s feature via %s() from @angular-helpers/ai',
    async (feature, importSymbol, expectedCall) => {
      const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
      const tree = createWorkspaceTree(true, '^22.0.0');

      const resultTree = await runner.runSchematic(
        'ng-add',
        { features: [feature], skipInstall: true },
        tree,
      );

      const appConfig = resultTree.readContent('src/app/app.config.ts');
      expect(appConfig).toContain(
        `import { provideAi, ${importSymbol} } from '@angular-helpers/ai';`,
      );
      expect(appConfig).toContain(`provideAi(${expectedCall})`);
    },
  );

  it('wires all ten provideAi() features together on Angular 22 with adk-proxy preset', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = createFullWorkspaceTree('app-config');

    const resultTree = await runner.runSchematic(
      'ng-add',
      {
        features: [
          'built-in-prompt',
          'fallback-provider',
          'provider',
          'routing-policy',
          'task-prompt-fallback',
          'tool-registry',
          'chat-persistence',
          'middleware',
          'interceptors',
          'webmcp',
        ],
        providerPreset: 'adk-proxy',
        routingPolicy: 'fallback-first',
        skipInstall: true,
      },
      tree,
    );

    const appConfig = resultTree.readContent('src/app/app.config.ts');
    expect(appConfig).toContain(
      "import { createAdkProxyProvider } from '@angular-helpers/ai/providers';",
    );
    expect(appConfig).toContain(
      "import { withTaskPromptFallback } from '@angular-helpers/ai/tasks';",
    );
    expect(appConfig).toContain("import { withWebMcpBridge } from '@angular-helpers/ai/webmcp';");
    expect(appConfig).toContain(
      "provideAi(withBuiltInPrompt(), withFallbackProvider(() => createFallbackAiProvider()), withProvider('adk-proxy', () => createAdkProxyProvider({ url: '/api/ai/adk' })), withRoutingPolicy('fallback-first'), withTaskPromptFallback(), withToolRegistry(), withChatPersistence(), withMiddleware(), withAiInterceptors(), withWebMcpBridge())",
    );
  });

  it('logs updated post-install guidance covering agents, resources, providers, routing, tasks, forms, ADK, and testing', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = createWorkspaceTree(true, '^22.0.0');
    const logs: string[] = [];
    runner.logger.subscribe((entry) => logs.push(entry.message));

    await runner.runSchematic('ng-add', { skipInstall: true }, tree);

    const combined = logs.join('\n');
    expect(combined).toContain('injectLanguageModel()');
    expect(combined).toContain('injectChat()');
    expect(combined).toContain('injectStructuredObject()');
    expect(combined).toContain('injectAiAgent()');
    expect(combined).toContain('aiResource()');
    expect(combined).toContain('withProvider()');
    expect(combined).toContain('withFallbackProvider()');
    expect(combined).toContain('withRoutingPolicy()');
    expect(combined).toContain('withTaskPromptFallback()');
    expect(combined).toContain('@angular-helpers/ai/providers');
    expect(combined).toContain('@angular-helpers/ai/tasks');
    expect(combined).toContain('@angular-helpers/ai/forms');
    expect(combined).toContain('@angular-helpers/ai/adk');
    expect(combined).toContain('ai-adk-handler');
    expect(combined).toContain('@angular-helpers/ai/testing');
    expect(combined).toContain('provideAiTesting()');
    expect(combined).toContain('provideAiTasksTesting()');
  });

  it('wires withSsrSupport() from @angular-helpers/ai when ssr-support is selected', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = createWorkspaceTree(true, '^22.0.0');

    const resultTree = await runner.runSchematic(
      'ng-add',
      { features: ['ssr-support'], skipInstall: true },
      tree,
    );

    const appConfig = resultTree.readContent('src/app/app.config.ts');
    expect(appConfig).toContain("import { provideAi, withSsrSupport } from '@angular-helpers/ai';");
    expect(appConfig).toContain('provideAi(withSsrSupport())');
  });

  it('wires createIndexedDbChatPersistenceAdapter() when chatPersistenceStorage is indexeddb', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = createWorkspaceTree(true, '^22.0.0');

    const resultTree = await runner.runSchematic(
      'ng-add',
      {
        features: ['chat-persistence'],
        chatPersistenceStorage: 'indexeddb',
        skipInstall: true,
      },
      tree,
    );

    const appConfig = resultTree.readContent('src/app/app.config.ts');
    expect(appConfig).toContain(
      "import { provideAi, withChatPersistence, createIndexedDbChatPersistenceAdapter } from '@angular-helpers/ai';",
    );
    expect(appConfig).toContain(
      'provideAi(withChatPersistence(() => createIndexedDbChatPersistenceAdapter()))',
    );
  });

  it('wires bare withChatPersistence() when chatPersistenceStorage is web-storage', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = createWorkspaceTree(true, '^22.0.0');

    const resultTree = await runner.runSchematic(
      'ng-add',
      {
        features: ['chat-persistence'],
        chatPersistenceStorage: 'web-storage',
        skipInstall: true,
      },
      tree,
    );

    const appConfig = resultTree.readContent('src/app/app.config.ts');
    expect(appConfig).toContain(
      "import { provideAi, withChatPersistence } from '@angular-helpers/ai';",
    );
    expect(appConfig).toContain('provideAi(withChatPersistence())');
    expect(appConfig).not.toContain('createIndexedDbChatPersistenceAdapter');
  });

  it.each([
    [
      'http-proxy',
      'createHttpProxyEmbeddingProvider',
      "withEmbeddingProvider(() => createHttpProxyEmbeddingProvider({ url: '/api/ai/embed' }))",
    ],
    [
      'openai',
      'createOpenAiEmbeddingProvider',
      "withEmbeddingProvider(() => createOpenAiEmbeddingProvider({ baseUrl: '/api/ai/openai', model: 'text-embedding-3-small' }))",
    ],
    [
      'gemini',
      'createGeminiEmbeddingProvider',
      "withEmbeddingProvider(() => createGeminiEmbeddingProvider({ baseUrl: '/api/ai/gemini', model: 'gemini-embedding-001' }))",
    ],
    [
      'ollama',
      'createOllamaEmbeddingProvider',
      "withEmbeddingProvider(() => createOllamaEmbeddingProvider({ baseUrl: 'http://localhost:11434', model: 'nomic-embed-text' }))",
    ],
  ] as const)(
    'wires rag feature with %s embeddingPreset without hardcoded API keys',
    async (embeddingPreset, factorySymbol, expectedCall) => {
      const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
      const tree = createWorkspaceTree(true, '^22.0.0');

      const resultTree = await runner.runSchematic(
        'ng-add',
        {
          features: ['rag'],
          embeddingPreset,
          skipInstall: true,
        },
        tree,
      );

      const appConfig = resultTree.readContent('src/app/app.config.ts');
      expect(appConfig).toContain(
        "import { withEmbeddingProvider } from '@angular-helpers/ai/rag';",
      );
      expect(appConfig).toContain(
        `import { ${factorySymbol} } from '@angular-helpers/ai/providers';`,
      );
      expect(appConfig).toContain(`provideAi(${expectedCall})`);
      expect(appConfig).not.toContain('apiKey');
    },
  );

  it('defaults rag embeddingPreset to http-proxy BFF endpoint and merges @angular-helpers/ai/providers imports with provider', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = createWorkspaceTree(true, '^22.0.0');

    const resultTree = await runner.runSchematic(
      'ng-add',
      {
        features: ['built-in-prompt', 'provider', 'ssr-support', 'rag', 'chat-persistence'],
        providerPreset: 'http-proxy',
        chatPersistenceStorage: 'indexeddb',
        skipInstall: true,
      },
      tree,
    );

    const appConfig = resultTree.readContent('src/app/app.config.ts');
    expect(appConfig).toContain(
      "import { createHttpProxyProvider, createHttpProxyEmbeddingProvider } from '@angular-helpers/ai/providers';",
    );
    expect(appConfig).toContain("import { withEmbeddingProvider } from '@angular-helpers/ai/rag';");
    expect(appConfig).toContain(
      "provideAi(withBuiltInPrompt(), withProvider('http-proxy', () => createHttpProxyProvider({ url: '/api/ai' })), withChatPersistence(() => createIndexedDbChatPersistenceAdapter()), withSsrSupport(), withEmbeddingProvider(() => createHttpProxyEmbeddingProvider({ url: '/api/ai/embed' })))",
    );
  });
});
