// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import { execSync } from 'node:child_process';
import * as path from 'node:path';

describe('@angular-helpers/ai ai-provider schematic', () => {
  const collectionPath = path.resolve(process.cwd(), 'dist/ai/schematics/collection.json');

  beforeAll(() => {
    execSync('pnpm --filter @angular-helpers/ai run build:schematics', {
      stdio: 'inherit',
    });
  });

  function createWorkspaceTree(): Tree {
    const tree = Tree.empty();
    tree.create(
      'angular.json',
      JSON.stringify({ projects: { app: { sourceRoot: 'src' } } }, null, 2) + '\n',
    );
    return tree;
  }

  it('generates a custom AiProvider adapter and unit test in default directory', async () => {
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
    expect(content).toContain("from '@angular-helpers/ai';");
    expect(content).toContain('export interface OpenaiProxyAiProviderOptions');
    expect(content).toContain('export function createOpenaiProxyAiProvider(');
    expect(content).toContain("kind: 'fallback'");
    expect(content).toContain('promptInputToText(input)');

    const specContent = tree.readContent(specPath);
    expect(specContent).toContain(
      "import { createOpenaiProxyAiProvider } from './openai-proxy.provider';",
    );
    expect(specContent).toContain("expect(provider.kind).toBe('fallback');");
    expect(specContent).not.toContain('.resolves');
    expect(specContent).toContain("expect(await provider.availability()).toBe('available');");
  });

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
