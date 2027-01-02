// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { Tree } from '@angular-devkit/schematics';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import * as path from 'node:path';

describe('@angular-helpers/ai 22.0.0-next.3 migration schematic', () => {
  const migrationsPath = path.resolve(process.cwd(), 'dist/ai/schematics/migrations.json');

  function createLegacyWorkspace(angularVersion = '^20.0.0'): Tree {
    const tree = Tree.empty();
    tree.create(
      'package.json',
      JSON.stringify(
        {
          name: 'legacy-ai-app',
          dependencies: {
            '@angular/core': angularVersion,
            '@angular-helpers/ai': '^0.1.0',
          },
        },
        null,
        2,
      ) + '\n',
    );
    tree.create(
      'src/app/app.config.ts',
      `import { ApplicationConfig } from '@angular/core';
import { provideAi, withBuiltInPrompt, withToolRegistry } from '@angular-helpers/ai';

export const appConfig: ApplicationConfig = {
  providers: [provideAi(withBuiltInPrompt(), withToolRegistry())],
};
`,
    );
    return tree;
  }

  it('runs cleanly and idempotently on a 0.1.0 fixture workspace and logs upgrade guidance', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', migrationsPath);
    const tree = createLegacyWorkspace('^21.0.0');
    const logs: string[] = [];
    runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

    const firstRun = await runner.runSchematic('migration-v22-0-0-next-3', {}, tree);
    const configAfterFirst = firstRun.readContent('src/app/app.config.ts');

    expect(logs.some((line) => line.startsWith('warn:'))).toBe(false);
    const combined = logs.join('\n');
    expect(combined).toContain('inspected 1 provideAi() call(s)');
    expect(combined).toContain('withSsrSupport()');
    expect(combined).toContain('@angular-helpers/ai/rag');
    expect(combined).toContain('createIndexedDbChatPersistenceAdapter()');
    expect(combined).toContain('ai-rag | ai-agent | ai-form');

    const secondRun = await runner.runSchematic('migration-v22-0-0-next-3', {}, firstRun);
    expect(secondRun.readContent('src/app/app.config.ts')).toBe(configAfterFirst);
  });

  it('warns when @angular-helpers/ai/webmcp is imported on Angular < 22 and stays clean on Angular 22', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', migrationsPath);

    const tree21 = createLegacyWorkspace('^21.0.0');
    tree21.overwrite(
      'src/app/app.config.ts',
      `import { ApplicationConfig } from '@angular/core';
import { provideAi, withToolRegistry } from '@angular-helpers/ai';
import { withWebMcpBridge } from '@angular-helpers/ai/webmcp';

export const appConfig: ApplicationConfig = {
  providers: [provideAi(withToolRegistry(), withWebMcpBridge())],
};
`,
    );

    const logs21: string[] = [];
    runner.logger.subscribe((entry) => logs21.push(`${entry.level}:${entry.message}`));
    await runner.runSchematic('migration-v22-0-0-next-3', {}, tree21);

    expect(
      logs21.some(
        (line) =>
          line.startsWith('warn:') &&
          line.includes('@angular-helpers/ai/webmcp') &&
          line.includes('Angular 22+'),
      ),
    ).toBe(true);

    const runner22 = new SchematicTestRunner('@angular-helpers/ai', migrationsPath);
    const tree22 = createLegacyWorkspace('^22.0.0');
    tree22.overwrite(
      'src/app/app.config.ts',
      `import { ApplicationConfig } from '@angular/core';
import { provideAi, withToolRegistry } from '@angular-helpers/ai';
import { withWebMcpBridge } from '@angular-helpers/ai/webmcp';

export const appConfig: ApplicationConfig = {
  providers: [provideAi(withToolRegistry(), withWebMcpBridge())],
};
`,
    );

    const logs22: string[] = [];
    runner22.logger.subscribe((entry) => logs22.push(`${entry.level}:${entry.message}`));
    await runner22.runSchematic('migration-v22-0-0-next-3', {}, tree22);

    expect(logs22.some((line) => line.startsWith('warn:'))).toBe(false);
    expect(logs22.join('\n')).toContain('Angular 22 WebMCP');
  });

  it('flags insecure x-user-id ADK handlers with a warning and idempotent TODO comment', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', migrationsPath);
    const tree = createLegacyWorkspace('^22.0.0');
    tree.create(
      'src/server/adk.handler.ts',
      `import { createAdkExpressHandler } from '@angular-helpers/ai/adk';

export function makeHandler(runner: unknown) {
  return createAdkExpressHandler({
    runner: runner as never,
    resolveUserId: (req) => req.headers.get('x-user-id') ?? undefined,
  });
}
`,
    );

    const logs: string[] = [];
    runner.logger.subscribe((entry) => logs.push(`${entry.level}:${entry.message}`));

    const firstRun = await runner.runSchematic('migration-v22-0-0-next-3', {}, tree);
    const handlerAfterFirst = firstRun.readContent('src/server/adk.handler.ts');

    expect(
      logs.some(
        (line) =>
          line.startsWith('warn:') &&
          line.includes('x-user-id') &&
          line.includes('src/server/adk.handler.ts'),
      ),
    ).toBe(true);
    expect(handlerAfterFirst).toContain('TODO(@angular-helpers/ai)');

    const secondRun = await runner.runSchematic('migration-v22-0-0-next-3', {}, firstRun);
    expect(secondRun.readContent('src/server/adk.handler.ts')).toBe(handlerAfterFirst);
  });

  it('relocates misplaced secondary entry-point imports from root @angular-helpers/ai idempotently', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/ai', migrationsPath);
    const tree = createLegacyWorkspace('^22.0.0');
    tree.overwrite(
      'src/app/app.config.ts',
      `import { ApplicationConfig } from '@angular/core';
import { provideAi, withBuiltInPrompt, withTaskPromptFallback, withWebMcpBridge } from '@angular-helpers/ai';

export const appConfig: ApplicationConfig = {
  providers: [provideAi(withBuiltInPrompt(), withTaskPromptFallback(), withWebMcpBridge())],
};
`,
    );

    const firstRun = await runner.runSchematic('migration-v22-0-0-next-3', {}, tree);
    const configAfterFirst = firstRun.readContent('src/app/app.config.ts');

    expect(configAfterFirst).toContain(
      "import { provideAi, withBuiltInPrompt } from '@angular-helpers/ai';",
    );
    expect(configAfterFirst).toContain(
      "import { withTaskPromptFallback } from '@angular-helpers/ai/tasks';",
    );
    expect(configAfterFirst).toContain(
      "import { withWebMcpBridge } from '@angular-helpers/ai/webmcp';",
    );

    const secondRun = await runner.runSchematic('migration-v22-0-0-next-3', {}, firstRun);
    expect(secondRun.readContent('src/app/app.config.ts')).toBe(configAfterFirst);
  });
});
