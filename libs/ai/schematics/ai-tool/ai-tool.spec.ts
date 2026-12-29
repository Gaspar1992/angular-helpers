// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import { execSync } from 'node:child_process';
import * as path from 'node:path';

describe('@angular-helpers/ai ai-tool schematic', () => {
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

  it('generates a typed defineAiTool module and unit test in default directory', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = await runner.runSchematic(
      'ai-tool',
      { name: 'search-docs', description: 'Search project documentation.' },
      createWorkspaceTree(),
    );

    const toolPath = '/src/app/ai/tools/search-docs/search-docs.tool.ts';
    const specPath = '/src/app/ai/tools/search-docs/search-docs.tool.spec.ts';
    expect(tree.files).toContain(toolPath);
    expect(tree.files).toContain(specPath);

    const content = tree.readContent(toolPath);
    expect(content).toContain("import { defineAiTool } from '@angular-helpers/ai';");
    expect(content).toContain('export const searchDocsTool = defineAiTool({');
    expect(content).toContain("name: 'search_docs'");
    expect(content).toContain("description: 'Search project documentation.'");
    expect(content).toContain('export interface SearchDocsToolResult');

    const specContent = tree.readContent(specPath);
    expect(specContent).toContain("import { searchDocsTool } from './search-docs.tool';");
    expect(specContent).toContain("expect(searchDocsTool.name).toBe('search_docs');");
  });

  it('supports flat, custom path, and skipTests options', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = await runner.runSchematic(
      'ai-tool',
      { name: 'checkStock', path: 'src/app/features/ai', flat: true, skipTests: true },
      createWorkspaceTree(),
    );

    const toolPath = '/src/app/features/ai/check-stock.tool.ts';
    expect(tree.files).toContain(toolPath);
    expect(tree.files).not.toContain('/src/app/features/ai/check-stock.tool.spec.ts');
  });

  it('throws on invalid tool names', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    await expect(
      runner.runSchematic('ai-tool', { name: '123-invalid' }, createWorkspaceTree()),
    ).rejects.toThrow(/Invalid AI tool name/);
  });

  it('throws if the target tool file already exists', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = createWorkspaceTree();
    const first = await runner.runSchematic('ai-tool', { name: 'search-docs' }, tree);

    await expect(runner.runSchematic('ai-tool', { name: 'search-docs' }, first)).rejects.toThrow(
      /already exists/,
    );
  });
});
