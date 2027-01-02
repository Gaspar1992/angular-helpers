import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const WORKSPACE_ROOT = path.resolve(import.meta.dirname, '../../../../../..');
const DEMO_ROUTES_PATH = path.join(WORKSPACE_ROOT, 'apps/web/src/app/demo/demo.routes.ts');
const AI_ROUTES_PATH = path.join(WORKSPACE_ROOT, 'apps/web/src/app/demo/ai/ai.routes.ts');
const AI_DEMO_COMPONENT_PATH = path.join(
  WORKSPACE_ROOT,
  'apps/web/src/app/demo/ai/ai-demo.component.ts',
);
const BROWSER_STATS_PATH = path.join(WORKSPACE_ROOT, 'dist/angular-helpers/browser-stats.json');

interface BrowserStatsChunk {
  readonly bytes?: number;
  readonly inputs?: Record<string, unknown>;
  readonly imports?: readonly {
    readonly path: string;
    readonly kind: string;
  }[];
}

interface BrowserStatsFile {
  readonly outputs: Record<string, BrowserStatsChunk>;
}

function collectTransitiveStaticChunks(
  outputs: Record<string, BrowserStatsChunk>,
  entryChunk: string,
): Set<string> {
  const visited = new Set<string>();
  const queue = [entryChunk];

  while (queue.length > 0) {
    const chunk = queue.shift();
    if (!chunk || visited.has(chunk)) {
      continue;
    }
    visited.add(chunk);

    const meta = outputs[chunk];
    if (!meta?.imports) {
      continue;
    }

    for (const imp of meta.imports) {
      if (imp.kind === 'import-statement' && !visited.has(imp.path)) {
        queue.push(imp.path);
      }
    }
  }

  return visited;
}

describe('AI demo route isolation and deferred tab bundle guardrails', () => {
  it('isolates provideAiDemo behind lazy loadChildren in demo.routes.ts', () => {
    const demoRoutesSource = fs.readFileSync(DEMO_ROUTES_PATH, 'utf8');

    expect(demoRoutesSource).not.toContain('provideAiDemo');
    expect(demoRoutesSource).not.toContain('ai-demo-fallback.provider');
    expect(demoRoutesSource).not.toContain('@angular-helpers/ai');
    expect(demoRoutesSource).toMatch(
      /path:\s*'ai'[\s\S]*?loadChildren:\s*\(\)\s*=>\s*import\(['"]\.\/ai\/ai\.routes['"]\)\.then\(\(m\)\s*=>\s*m\.AI_DEMO_ROUTES\)/,
    );
  });

  it('defines AI_DEMO_ROUTES with AiDemoComponent and provideAiDemo() in ai.routes.ts', () => {
    const aiRoutesSource = fs.readFileSync(AI_ROUTES_PATH, 'utf8');

    expect(aiRoutesSource).toContain('export const AI_DEMO_ROUTES: Routes');
    expect(aiRoutesSource).toMatch(/path:\s*''/);
    expect(aiRoutesSource).toMatch(/component:\s*AiDemoComponent/);
    expect(aiRoutesSource).toMatch(/providers:\s*\[provideAiDemo\(\)\]/);
  });

  it('defers inactive AI demo tabs with accessible loading and placeholder blocks while keeping chat eager', () => {
    const componentSource = fs.readFileSync(AI_DEMO_COMPONENT_PATH, 'utf8');

    expect(componentSource).not.toContain("@defer (when activeTab() === 'chat')");

    for (const tab of ['agent', 'tasks', 'resources', 'rag'] as const) {
      const deferPattern = new RegExp(
        `@if\\s*\\(mountedTabs\\(\\)\\.has\\('${tab}'\\)\\)[\\s\\S]*?@defer\\s*\\(when\\s+activeTab\\(\\)\\s*===\\s*'${tab}'\\)[\\s\\S]*?@loading[\\s\\S]*?role="status"[\\s\\S]*?aria-live="polite"[\\s\\S]*?@placeholder[\\s\\S]*?role="status"[\\s\\S]*?aria-live="polite"`,
      );
      expect(componentSource).toMatch(deferPattern);
    }
  });

  it('verifies browser-stats.json has zero static AI imports in demo.routes.ts and dynamic chunks for inactive tabs', () => {
    if (!fs.existsSync(BROWSER_STATS_PATH)) {
      return;
    }

    const stats = JSON.parse(fs.readFileSync(BROWSER_STATS_PATH, 'utf8')) as BrowserStatsFile;
    const outputs = stats.outputs;

    const demoRoutesEntry = Object.entries(outputs).find(([, meta]) =>
      Object.keys(meta.inputs ?? {}).some((input) =>
        input.endsWith('apps/web/src/app/demo/demo.routes.ts'),
      ),
    );
    expect(demoRoutesEntry).toBeDefined();
    if (!demoRoutesEntry) {
      return;
    }

    const [demoRoutesChunk] = demoRoutesEntry;
    const demoRoutesStaticChunks = collectTransitiveStaticChunks(outputs, demoRoutesChunk);
    const forbiddenStaticInputs: string[] = [];

    for (const chunkName of demoRoutesStaticChunks) {
      const chunkInputs = Object.keys(outputs[chunkName]?.inputs ?? {});
      for (const input of chunkInputs) {
        if (
          input.includes('ai-demo-fallback.provider') ||
          input.includes('libs/ai/') ||
          input.includes('@angular-helpers/ai')
        ) {
          forbiddenStaticInputs.push(`${chunkName}: ${input}`);
        }
      }
    }
    expect(forbiddenStaticInputs).toEqual([]);

    const aiDemoEntry = Object.entries(outputs).find(([, meta]) =>
      Object.keys(meta.inputs ?? {}).some((input) =>
        input.endsWith('apps/web/src/app/demo/ai/ai-demo.component.ts'),
      ),
    );
    expect(aiDemoEntry).toBeDefined();
    if (!aiDemoEntry) {
      return;
    }

    const [aiDemoChunk, aiDemoMeta] = aiDemoEntry;
    const aiDemoStaticChunks = collectTransitiveStaticChunks(outputs, aiDemoChunk);
    const dynamicImportPaths = new Set(
      (aiDemoMeta.imports ?? [])
        .filter((imp) => imp.kind === 'dynamic-import')
        .map((imp) => imp.path),
    );

    const deferredWidgets = [
      'apps/web/src/app/demo/ai/widgets/ai-agent-widget.component.ts',
      'apps/web/src/app/demo/ai/widgets/ai-tasks-suite-widget.component.ts',
      'apps/web/src/app/demo/ai/widgets/ai-resources-routing-widget.component.ts',
      'apps/web/src/app/demo/ai/widgets/ai-rag-widget.component.ts',
    ];

    for (const widgetPath of deferredWidgets) {
      const widgetEntry = Object.entries(outputs).find(([, meta]) =>
        Object.keys(meta.inputs ?? {}).some((input) => input.endsWith(widgetPath)),
      );
      expect(widgetEntry).toBeDefined();
      if (!widgetEntry) {
        continue;
      }

      const [widgetChunk] = widgetEntry;
      expect(aiDemoStaticChunks.has(widgetChunk)).toBe(false);
      expect(dynamicImportPaths.has(widgetChunk)).toBe(true);
    }
  });
});
