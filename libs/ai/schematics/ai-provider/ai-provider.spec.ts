// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import * as path from 'node:path';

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
    expect(content).not.toContain('yield await this.prompt');
    expect(content).not.toContain('apiKey');

    const specContent = tree.readContent(specPath);
    expect(specContent).toContain('createOpenaiProxyAiProvider');
    expect(specContent).toContain('openaiProxyWireDriver');
    expect(specContent).toContain("expect(provider.kind).toBe('fallback');");
    expect(specContent).toContain("expect(await provider.availability()).toBe('available');");
    expect(specContent).toContain('session.promptStreaming(');
    expect(specContent).not.toContain('yield await this.prompt');
  });

  it.each([
    ['http-proxy', 'createHttpProxyProvider', "url: '/api/ai/my-backend'"],
    ['openai', 'createOpenAiCompatibleProvider', "baseUrl: '/api/ai/my-backend'"],
    ['gemini', 'createGeminiProvider', "baseUrl: '/api/ai/my-backend'"],
    ['anthropic', 'createAnthropicProvider', "baseUrl: '/api/ai/my-backend'"],
    ['ollama', 'createOllamaProvider', "baseUrl: 'http://localhost:11434'"],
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
