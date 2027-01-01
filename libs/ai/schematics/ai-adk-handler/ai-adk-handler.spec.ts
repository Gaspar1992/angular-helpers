// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import ts from 'typescript';

describe('@angular-helpers/ai ai-adk-handler schematic', () => {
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
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-adk-handler-tsc-'));
    try {
      const ambientSpecPath = path.join(tempDir, 'test-globals.d.ts');
      fs.writeFileSync(
        ambientSpecPath,
        `declare function describe(name: string, fn: () => void): void;
declare function it(name: string, fn: () => void | Promise<void>): void;
declare function expect(value: unknown): {
  toBe(expected: unknown): void;
  toContain(expected: unknown): void;
};
`,
        'utf8',
      );

      const entryPaths: string[] = [ambientSpecPath];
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
        types: ['node'],
        paths: {
          '@angular-helpers/ai': [path.resolve(process.cwd(), 'libs/ai/src/index.ts')],
          '@angular-helpers/ai/providers': [
            path.resolve(process.cwd(), 'libs/ai/providers/src/index.ts'),
          ],
          '@angular-helpers/ai/adk': [path.resolve(process.cwd(), 'libs/ai/adk/src/index.ts')],
          express: [path.resolve(process.cwd(), 'node_modules/@types/express/index.d.ts')],
        },
      });

      const diagnostics: string[] = [];
      for (const entryPath of entryPaths) {
        if (entryPath === ambientSpecPath) {
          continue;
        }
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

  it('generates an Express ADK handler, spec, and paired client proxy by default', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = await runner.runSchematic(
      'ai-adk-handler',
      { name: 'support-agent' },
      createWorkspaceTree(),
    );

    const handlerPath = '/src/server/ai/support-agent/support-agent.adk-handler.ts';
    const specPath = '/src/server/ai/support-agent/support-agent.adk-handler.spec.ts';
    const clientPath = '/src/app/ai/providers/support-agent/support-agent.adk-provider.ts';

    expect(tree.files).toContain(handlerPath);
    expect(tree.files).toContain(specPath);
    expect(tree.files).toContain(clientPath);

    const handlerContent = tree.readContent(handlerPath);
    expect(handlerContent).toContain("from '@angular-helpers/ai/adk';");
    expect(handlerContent).toContain('createAdkExpressHandler');
    expect(handlerContent).toContain(
      "export const SUPPORT_AGENT_ADK_ROUTE = '/api/ai/support-agent';",
    );
    expect(handlerContent).toContain('export function createSupportAgentAdkHandler(');

    const specContent = tree.readContent(specPath);
    expect(specContent).toContain('SUPPORT_AGENT_ADK_ROUTE');
    expect(specContent).toContain('createSupportAgentAdkHandler');

    const clientContent = tree.readContent(clientPath);
    expect(clientContent).toContain("from '@angular-helpers/ai/providers';");
    expect(clientContent).toContain('createAdkProxyProvider');
    expect(clientContent).toContain("url: '/api/ai/support-agent'");
    expect(clientContent).toContain('export function createSupportAgentAdkProvider(');
    expect(clientContent).not.toContain('@google/adk');
    expect(clientContent).not.toContain('@angular-helpers/ai/adk');
    expect(clientContent).not.toContain('apiKey');

    const diagnostics = typeCheckFiles({
      'server/support-agent.adk-handler.ts': handlerContent,
      'server/support-agent.adk-handler.spec.ts': specContent,
      'client/support-agent.adk-provider.ts': clientContent,
    });
    expect(diagnostics).toEqual([]);
  }, 15_000);

  it('generates a Web Fetch ADK handler via the adk-handler alias and compiles cleanly', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = await runner.runSchematic(
      'adk-handler',
      { name: 'travel-planner', runtime: 'web', route: 'api/adk/travel' },
      createWorkspaceTree(),
    );

    const handlerPath = '/src/server/ai/travel-planner/travel-planner.adk-handler.ts';
    const specPath = '/src/server/ai/travel-planner/travel-planner.adk-handler.spec.ts';
    const clientPath = '/src/app/ai/providers/travel-planner/travel-planner.adk-provider.ts';

    const handlerContent = tree.readContent(handlerPath);
    expect(handlerContent).toContain('createAdkWebHandler');
    expect(handlerContent).toContain('AdkWebHandler');
    expect(handlerContent).toContain("export const TRAVEL_PLANNER_ADK_ROUTE = '/api/adk/travel';");
    expect(handlerContent).not.toContain("from 'express'");

    const specContent = tree.readContent(specPath);
    expect(specContent).toContain('createAdkWebHandler()');
    expect(specContent).toContain("expect(body).toContain('data: [DONE]')");

    const clientContent = tree.readContent(clientPath);
    expect(clientContent).toContain("url: '/api/adk/travel'");

    const diagnostics = typeCheckFiles({
      'server/travel-planner.adk-handler.ts': handlerContent,
      'server/travel-planner.adk-handler.spec.ts': specContent,
      'client/travel-planner.adk-provider.ts': clientContent,
    });
    expect(diagnostics).toEqual([]);
  }, 15_000);

  it('supports includeClient=false, flat, custom path, and skipTests options', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const tree = await runner.runSchematic(
      'ai-adk-handler',
      {
        name: 'billing',
        runtime: 'web',
        includeClient: false,
        path: 'src/server/custom',
        flat: true,
        skipTests: true,
      },
      createWorkspaceTree(),
    );

    expect(tree.files).toContain('/src/server/custom/billing.adk-handler.ts');
    expect(tree.files).not.toContain('/src/server/custom/billing.adk-handler.spec.ts');
    expect(tree.files.some((file) => file.endsWith('.adk-provider.ts'))).toBe(false);
  });

  it('throws on invalid ADK handler names', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    await expect(
      runner.runSchematic('ai-adk-handler', { name: '9invalid' }, createWorkspaceTree()),
    ).rejects.toThrow(/Invalid ADK handler name/);
  });

  it('refuses to overwrite existing handler or client provider files', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', collectionPath);
    const first = await runner.runSchematic(
      'ai-adk-handler',
      { name: 'support-agent' },
      createWorkspaceTree(),
    );

    await expect(
      runner.runSchematic('ai-adk-handler', { name: 'support-agent' }, first),
    ).rejects.toThrow(/already exists/);

    const treeWithExistingClient = createWorkspaceTree();
    treeWithExistingClient.create(
      '/src/app/ai/providers/support-agent/support-agent.adk-provider.ts',
      '// existing client\n',
    );
    await expect(
      runner.runSchematic('ai-adk-handler', { name: 'support-agent' }, treeWithExistingClient),
    ).rejects.toThrow(/already exists/);
  });
});
