// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { Tree } from '@angular-devkit/schematics';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import ts from 'typescript';

describe('@angular-helpers/ai ai-rag schematic', () => {
  const collectionPath = path.resolve(process.cwd(), 'dist/ai/schematics/collection.json');

  function createWorkspaceTree(): Tree {
    const tree = Tree.empty();
    tree.create(
      'angular.json',
      JSON.stringify({ projects: { app: { sourceRoot: 'src' } } }, null, 2) + '\n',
    );
    return tree;
  }

  function typeCheckFiles(files: Record<string, string>): string[] {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-rag-tsc-'));
    try {
      const entryPaths: string[] = [];
      for (const [relativePath, content] of Object.entries(files)) {
        const fullPath = path.join(tempDir, relativePath);
        fs.mkdirSync(path.dirname(fullPath), { recursive: true });
        fs.writeFileSync(fullPath, content, 'utf8');
        entryPaths.push(fullPath);
      }

      const program = ts.createProgram(entryPaths, {
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        experimentalDecorators: true,
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
        types: [],
        paths: {
          '@angular-helpers/ai': [path.resolve(process.cwd(), 'libs/ai/src/index.ts')],
          '@angular-helpers/ai/rag': [path.resolve(process.cwd(), 'libs/ai/rag/src/index.ts')],
          '@angular-helpers/ai/testing': [
            path.resolve(process.cwd(), 'libs/ai/testing/src/index.ts'),
          ],
          '@angular/core': [
            path.resolve(process.cwd(), 'node_modules/@angular/core/types/core.d.ts'),
          ],
          '@angular/core/testing': [
            path.resolve(process.cwd(), 'node_modules/@angular/core/types/testing.d.ts'),
          ],
          vitest: [path.resolve(process.cwd(), 'node_modules/vitest/dist/index.d.ts')],
        },
      });

      const diagnostics: string[] = [];
      for (const entryPath of entryPaths) {
        const sourceFile = program.getSourceFile(entryPath);
        expect(sourceFile).toBeDefined();
        for (const diag of ts.getPreEmitDiagnostics(program, sourceFile)) {
          diagnostics.push(ts.flattenDiagnosticMessageText(diag.messageText, '\n'));
        }
      }
      return diagnostics;
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  }

  it('generates a typed RAG service and Vitest TestBed spec that compile cleanly', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = await runner.runSchematic(
      'ai-rag',
      { name: 'knowledge-base', topK: 4 },
      createWorkspaceTree(),
    );

    const servicePath = '/src/app/ai/rag/knowledge-base/knowledge-base.rag.service.ts';
    const specPath = '/src/app/ai/rag/knowledge-base/knowledge-base.rag.service.spec.ts';
    expect(tree.files).toContain(servicePath);
    expect(tree.files).toContain(specPath);

    const serviceContent = tree.readContent(servicePath);
    expect(serviceContent).toContain("from '@angular-helpers/ai/rag';");
    expect(serviceContent).toContain('export class KnowledgeBaseRagService');
    expect(serviceContent).toContain('createInMemoryVectorStore<KnowledgeBaseDocumentMetadata>()');
    expect(serviceContent).toContain('injectRagRetriever<KnowledgeBaseDocumentMetadata>');
    expect(serviceContent).toContain('topK: 4');
    expect(serviceContent).toContain('chunkText(text, options)');
    expect(serviceContent).toContain('createRagRetrievalTool<KnowledgeBaseDocumentMetadata>');
    expect(serviceContent).toContain("name: 'search_knowledge_base'");
    expect(serviceContent).not.toContain('apiKey');

    const specContent = tree.readContent(specPath);
    expect(specContent).toContain("from '@angular-helpers/ai/testing';");
    expect(specContent).toContain('createMockEmbeddingProvider');
    expect(specContent).toContain('KnowledgeBaseRagService');

    const diagnostics = typeCheckFiles({
      'knowledge-base.rag.service.ts': serviceContent,
      'knowledge-base.rag.service.spec.ts': specContent,
    });
    expect(diagnostics).toEqual([]);
  }, 15_000);

  it('supports the rag alias and includeTool: false without unused imports', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = await runner.runSchematic(
      'rag',
      { name: 'docs-search', includeTool: false, flat: true, path: 'src/app/features/rag' },
      createWorkspaceTree(),
    );

    const servicePath = '/src/app/features/rag/docs-search.rag.service.ts';
    const specPath = '/src/app/features/rag/docs-search.rag.service.spec.ts';
    expect(tree.files).toContain(servicePath);
    expect(tree.files).toContain(specPath);

    const serviceContent = tree.readContent(servicePath);
    expect(serviceContent).not.toContain('createRagRetrievalTool');
    expect(serviceContent).not.toContain('AI_EMBEDDING_PROVIDER');

    const diagnostics = typeCheckFiles({
      'docs-search.rag.service.ts': serviceContent,
      'docs-search.rag.service.spec.ts': tree.readContent(specPath),
    });
    expect(diagnostics).toEqual([]);
  }, 15_000);

  it('supports skipTests, rejects invalid names, and refuses to overwrite existing files', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);

    await expect(
      runner.runSchematic('ai-rag', { name: '123-bad' }, createWorkspaceTree()),
    ).rejects.toThrow(/Invalid RAG service name/);

    const first = await runner.runSchematic(
      'ai-rag',
      { name: 'notes', skipTests: true },
      createWorkspaceTree(),
    );
    expect(first.files).toContain('/src/app/ai/rag/notes/notes.rag.service.ts');
    expect(first.files).not.toContain('/src/app/ai/rag/notes/notes.rag.service.spec.ts');

    await expect(runner.runSchematic('ai-rag', { name: 'notes' }, first)).rejects.toThrow(
      /already exists/,
    );
  });
});
