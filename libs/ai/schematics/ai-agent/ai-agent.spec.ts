// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { Tree } from '@angular-devkit/schematics';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import ts from 'typescript';

describe('@angular-helpers/ai ai-agent schematic', () => {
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
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-agent-tsc-'));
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

  it('generates a typed AI agent service with tool wiring and TestBed spec that compile cleanly', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = await runner.runSchematic(
      'ai-agent',
      { name: 'support-desk', maxSteps: 6, systemPrompt: 'Help resolve support tickets.' },
      createWorkspaceTree(),
    );

    const servicePath = '/src/app/ai/agents/support-desk/support-desk.agent.service.ts';
    const specPath = '/src/app/ai/agents/support-desk/support-desk.agent.service.spec.ts';
    expect(tree.files).toContain(servicePath);
    expect(tree.files).toContain(specPath);

    const serviceContent = tree.readContent(servicePath);
    expect(serviceContent).toContain("from '@angular-helpers/ai';");
    expect(serviceContent).toContain('export const supportDeskLookupTool = defineAiTool({');
    expect(serviceContent).toContain("name: 'support_desk_lookup'");
    expect(serviceContent).toContain('export class SupportDeskAgentService');
    expect(serviceContent).toContain('injectAiAgent({');
    expect(serviceContent).toContain("systemPrompt: 'Help resolve support tickets.'");
    expect(serviceContent).toContain('maxSteps: 6');
    expect(serviceContent).toContain('tools: [supportDeskLookupTool]');

    const specContent = tree.readContent(specPath);
    expect(specContent).toContain('AiTestingController');
    expect(specContent).toContain('provideAiTesting');
    expect(specContent).toContain('promptToolTurnStreaming');

    const diagnostics = typeCheckFiles({
      'support-desk.agent.service.ts': serviceContent,
      'support-desk.agent.service.spec.ts': specContent,
    });
    expect(diagnostics).toEqual([]);
  }, 15_000);

  it('supports the agent alias and includeTool: false', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = await runner.runSchematic(
      'agent',
      { name: 'triage', includeTool: false, flat: true, path: 'src/app/features/agents' },
      createWorkspaceTree(),
    );

    const servicePath = '/src/app/features/agents/triage.agent.service.ts';
    const specPath = '/src/app/features/agents/triage.agent.service.spec.ts';
    expect(tree.files).toContain(servicePath);
    expect(tree.files).toContain(specPath);

    const serviceContent = tree.readContent(servicePath);
    expect(serviceContent).not.toContain('defineAiTool');
    expect(serviceContent).not.toContain('tools:');

    const diagnostics = typeCheckFiles({
      'triage.agent.service.ts': serviceContent,
      'triage.agent.service.spec.ts': tree.readContent(specPath),
    });
    expect(diagnostics).toEqual([]);
  }, 15_000);

  it('supports skipTests, rejects invalid names, and refuses to overwrite existing files', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);

    await expect(
      runner.runSchematic('ai-agent', { name: '99-bad' }, createWorkspaceTree()),
    ).rejects.toThrow(/Invalid AI agent name/);

    const first = await runner.runSchematic(
      'ai-agent',
      { name: 'concierge', skipTests: true },
      createWorkspaceTree(),
    );
    expect(first.files).toContain('/src/app/ai/agents/concierge/concierge.agent.service.ts');
    expect(first.files).not.toContain(
      '/src/app/ai/agents/concierge/concierge.agent.service.spec.ts',
    );

    await expect(runner.runSchematic('ai-agent', { name: 'concierge' }, first)).rejects.toThrow(
      /already exists/,
    );
  });
});
