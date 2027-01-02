// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { Tree } from '@angular-devkit/schematics';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import ts from 'typescript';

describe('@angular-helpers/ai ai-form schematic', () => {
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
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-form-tsc-'));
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
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
        types: [],
        paths: {
          '@angular-helpers/ai': [path.resolve(process.cwd(), 'libs/ai/src/index.ts')],
          '@angular-helpers/ai/forms': [path.resolve(process.cwd(), 'libs/ai/forms/src/index.ts')],
          '@angular-helpers/ai/testing': [
            path.resolve(process.cwd(), 'libs/ai/testing/src/index.ts'),
          ],
          '@angular/core': [
            path.resolve(process.cwd(), 'node_modules/@angular/core/types/core.d.ts'),
          ],
          '@angular/core/testing': [
            path.resolve(process.cwd(), 'node_modules/@angular/core/types/testing.d.ts'),
          ],
          '@angular/forms': [
            path.resolve(process.cwd(), 'node_modules/@angular/forms/types/forms.d.ts'),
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

  it('generates a Reactive Forms AI helper and TestBed spec that compile cleanly', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = await runner.runSchematic(
      'ai-form',
      { name: 'issue-draft' },
      createWorkspaceTree(),
    );

    const helperPath = '/src/app/ai/forms/issue-draft/issue-draft.ai-form.ts';
    const specPath = '/src/app/ai/forms/issue-draft/issue-draft.ai-form.spec.ts';
    expect(tree.files).toContain(helperPath);
    expect(tree.files).toContain(specPath);

    const helperContent = tree.readContent(helperPath);
    expect(helperContent).toContain("from '@angular-helpers/ai/forms';");
    expect(helperContent).toContain('injectAiFormAutofill');
    expect(helperContent).toContain('injectAiFieldCompletion');
    expect(helperContent).toContain('createAiAsyncValidator');
    expect(helperContent).toContain('export const ISSUE_DRAFT_FORM_SCHEMA');
    expect(helperContent).toContain('export function injectIssueDraftAiForm(');

    const specContent = tree.readContent(specPath);
    expect(specContent).toContain('provideAiTesting');
    expect(specContent).toContain('AiTestingController');

    const diagnostics = typeCheckFiles({
      'issue-draft.ai-form.ts': helperContent,
      'issue-draft.ai-form.spec.ts': specContent,
    });
    expect(diagnostics).toEqual([]);
  }, 15_000);

  it('generates a Signal Forms AI helper via the form alias that compiles cleanly', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = await runner.runSchematic(
      'form',
      {
        name: 'release-notes',
        formKind: 'signal',
        flat: true,
        path: 'src/app/features/forms',
      },
      createWorkspaceTree(),
    );

    const helperPath = '/src/app/features/forms/release-notes.ai-form.ts';
    const specPath = '/src/app/features/forms/release-notes.ai-form.spec.ts';
    expect(tree.files).toContain(helperPath);
    expect(tree.files).toContain(specPath);

    const helperContent = tree.readContent(helperPath);
    expect(helperContent).toContain('createAiSignalFormValidator');
    expect(helperContent).toContain('injectAiFormAutofill');
    expect(helperContent).toContain('injectAiFieldCompletion');
    expect(helperContent).not.toContain('@angular/forms/signals');

    const diagnostics = typeCheckFiles({
      'release-notes.ai-form.ts': helperContent,
      'release-notes.ai-form.spec.ts': tree.readContent(specPath),
    });
    expect(diagnostics).toEqual([]);
  }, 15_000);

  it('supports skipTests, rejects invalid names, and refuses to overwrite existing files', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);

    await expect(
      runner.runSchematic('ai-form', { name: '123-form' }, createWorkspaceTree()),
    ).rejects.toThrow(/Invalid AI form name/);

    const first = await runner.runSchematic(
      'ai-form',
      { name: 'feedback', skipTests: true },
      createWorkspaceTree(),
    );
    expect(first.files).toContain('/src/app/ai/forms/feedback/feedback.ai-form.ts');
    expect(first.files).not.toContain('/src/app/ai/forms/feedback/feedback.ai-form.spec.ts');

    await expect(runner.runSchematic('ai-form', { name: 'feedback' }, first)).rejects.toThrow(
      /already exists/,
    );
  });
});
