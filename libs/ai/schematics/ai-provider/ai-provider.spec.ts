// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import ts from 'typescript';

describe('@angular-helpers/ai ai-provider schematic', () => {
  const collectionPath = path.resolve(process.cwd(), 'dist/ai/schematics/collection.json');

  function createWorkspaceTree(): Tree {
    const tree = Tree.empty();
    tree.create(
      'angular.json',
      JSON.stringify({ projects: { app: { sourceRoot: 'src' } } }, null, 2) + '\n',
    );
    return tree;
  }

  it('generates a custom streaming AiWireDriver adapter and unit test in default directory', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = await runner.runSchematic(
      'ai-provider',
      { name: 'openai-proxy' },
      createWorkspaceTree(),
    );

    const providerPath = '/src/app/ai/providers/openai-proxy/openai-proxy.provider.ts';
    const specPath = '/src/app/ai/providers/openai-proxy/openai-proxy.provider.spec.ts';
    expect(tree.files).toContain(providerPath);
    expect(tree.files).toContain(specPath);

    const content = tree.readContent(providerPath);
    expect(content).toContain("from '@angular-helpers/ai/providers';");
    expect(content).toContain('defineAiProviderDriver');
    expect(content).toContain('createAiProvider');
    expect(content).toContain('export interface OpenaiProxyAiProviderOptions');
    expect(content).toContain('export const openaiProxyWireDriver = defineAiProviderDriver<');
    expect(content).toContain('export function createOpenaiProxyAiProvider(');
    expect(content).toContain("streamFormat: 'sse'");
    expect(content).toContain('supportsToolCalling: true');
    expect(content).toContain("supportedModalities: ['text', 'image', 'audio']");
    expect(content).toContain('AiWireContentPart');
    expect(content).toContain('resolveAiSampling');
    expect(content).toContain('finishReason');
    expect(content).toContain('parseWireUsage');
    expect(content).not.toContain('yield await this.prompt');
    expect(content).not.toContain('apiKey');

    const specContent = tree.readContent(specPath);
    expect(specContent).toContain('createOpenaiProxyAiProvider');
    expect(specContent).toContain('openaiProxyWireDriver');
    expect(specContent).toContain('normalizedMessages');
    expect(specContent).toContain("finishReason: 'stop'");
    expect(specContent).toContain("expect(provider.kind).toBe('fallback');");
    expect(specContent).toContain("expect(await provider.availability()).toBe('available');");
    expect(specContent).toContain('session.promptStreaming(');
    expect(specContent).not.toContain('yield await this.prompt');
  });

  it('compiles generated custom provider cleanly with strict TypeScript', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = await runner.runSchematic(
      'ai-provider',
      { name: 'multimodal-gateway', preset: 'custom' },
      createWorkspaceTree(),
    );

    const providerContent = tree.readContent(
      '/src/app/ai/providers/multimodal-gateway/multimodal-gateway.provider.ts',
    );
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-provider-tsc-'));
    try {
      const providerFile = path.join(tempDir, 'multimodal-gateway.provider.ts');
      fs.writeFileSync(providerFile, providerContent, 'utf8');

      const program = ts.createProgram([providerFile], {
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
        types: [],
        paths: {
          '@angular-helpers/ai': [path.resolve(process.cwd(), 'libs/ai/src/index.ts')],
          '@angular-helpers/ai/providers': [
            path.resolve(process.cwd(), 'libs/ai/providers/src/index.ts'),
          ],
        },
      });

      const sourceFile = program.getSourceFile(providerFile);
      expect(sourceFile).toBeDefined();
      const diagnostics = ts
        .getPreEmitDiagnostics(program, sourceFile)
        .map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
      expect(diagnostics).toEqual([]);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  }, 15_000);

  it.each([
    ['http-proxy', 'createHttpProxyProvider', "url: '/api/ai/my-backend'"],
    ['openai', 'createOpenAiCompatibleProvider', "baseUrl: '/api/ai/my-backend'"],
    ['openai-responses', 'createOpenAiResponsesProvider', "baseUrl: '/api/ai/my-backend'"],
    ['gemini', 'createGeminiProvider', "baseUrl: '/api/ai/my-backend'"],
    ['anthropic', 'createAnthropicProvider', "baseUrl: '/api/ai/my-backend'"],
    ['ollama', 'createOllamaProvider', "baseUrl: 'http://localhost:11434'"],
    ['vercel-ai', 'createVercelAiProvider', "url: '/api/ai/my-backend'"],
    ['adk-proxy', 'createAdkProxyProvider', "url: '/api/ai/my-backend'"],
  ] as const)(
    'generates a %s preset provider without hardcoded API keys',
    async (preset, factorySymbol, expectedEndpoint) => {
      const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
      const tree = await runner.runSchematic(
        'ai-provider',
        { name: 'my-backend', preset },
        createWorkspaceTree(),
      );

      const providerPath = '/src/app/ai/providers/my-backend/my-backend.provider.ts';
      const specPath = '/src/app/ai/providers/my-backend/my-backend.provider.spec.ts';
      const content = tree.readContent(providerPath);
      expect(content).toContain("from '@angular-helpers/ai/providers';");
      expect(content).toContain(factorySymbol);
      expect(content).toContain(expectedEndpoint);
      expect(content).not.toContain('apiKey');
      expect(content).not.toContain('yield await this.prompt');

      const specContent = tree.readContent(specPath);
      expect(specContent).toContain('session.promptStreaming(');
      expect(specContent).toContain(`using the ${preset} wire driver`);
    },
  );

  it('supports flat, custom path, and skipTests options', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = await runner.runSchematic(
      'ai-provider',
      { name: 'gemini', path: 'src/app/custom-ai', flat: true, skipTests: true },
      createWorkspaceTree(),
    );

    const providerPath = '/src/app/custom-ai/gemini.provider.ts';
    expect(tree.files).toContain(providerPath);
    expect(tree.files).not.toContain('/src/app/custom-ai/gemini.provider.spec.ts');
  });

  it('throws on invalid provider names', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    await expect(
      runner.runSchematic('ai-provider', { name: '9bad' }, createWorkspaceTree()),
    ).rejects.toThrow(/Invalid AI provider name/);
  });

  it('throws if the target provider file already exists', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = createWorkspaceTree();
    const first = await runner.runSchematic('ai-provider', { name: 'gemini' }, tree);

    await expect(runner.runSchematic('ai-provider', { name: 'gemini' }, first)).rejects.toThrow(
      /already exists/,
    );
  });
});
