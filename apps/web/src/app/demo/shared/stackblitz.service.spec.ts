import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AnalyticsService } from '../../core/services/analytics.service';
import { AI_SNIPPETS } from '../ai/ai.snippets';
import {
  StackBlitzService,
  isRunnableComponentSnippet,
  validateRunnableComponentSnippet,
} from './stackblitz.service';

describe('StackBlitzService', () => {
  let service: StackBlitzService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(StackBlitzService);
  });

  it('builds a runnable Angular payload with package dependencies and component files', () => {
    const payload = service.buildPayload({
      title: 'Page Visibility',
      packageName: '@angular-helpers/browser-web-apis',
      tsCode: `import { Component } from '@angular/core';
import { injectPageVisibility } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-page-visibility-demo',
  templateUrl: './page-visibility.component.html',
})
export class PageVisibilityDemoComponent {
  readonly visibility = injectPageVisibility();
}`,
      htmlCode: '<p>State: {{ visibility.state() }}</p>',
    });

    expect(payload.title).toBe('Page Visibility — Angular Helpers');
    expect(payload.template).toBe('node');
    expect(payload.dependencies['@angular-helpers/browser-web-apis']).toBe('latest');
    expect(payload.dependencies['@angular-helpers/core']).toBe('latest');
    expect(payload.dependencies['@angular/core']).toBe('^22.3.3');
    expect(payload.dependencies['zone.js']).toBeUndefined();
    const pkgJson = JSON.parse(payload.files['package.json']) as {
      devDependencies: Record<string, string>;
      overrides?: Record<string, string>;
    };
    expect(Object.keys(pkgJson.devDependencies).sort()).toEqual([
      '@angular/build',
      '@angular/cli',
      '@angular/compiler-cli',
      'typescript',
    ]);
    expect(pkgJson.devDependencies['@angular/cli']).toBe('^22.3.1');
    expect(pkgJson.devDependencies['@angular/build']).toBe('^22.3.1');
    expect(pkgJson.devDependencies['@angular/compiler-cli']).toBe('^22.3.3');
    expect(pkgJson.devDependencies['typescript']).toBe('~6.0.3');
    expect(pkgJson.overrides).toEqual({
      'lru-cache@^11.0.0': '11.2.5',
    });
    const angularJson = JSON.parse(payload.files['angular.json']) as {
      projects: {
        demo: {
          architect: {
            build: {
              builder: string;
              configurations: {
                production: { outputHashing: string };
                development: {
                  optimization: boolean;
                  extractLicenses: boolean;
                  sourceMap: boolean;
                };
              };
              defaultConfiguration: string;
            };
            serve: {
              builder: string;
              options: { buildTarget: string };
              configurations: {
                production: { buildTarget: string };
                development: { buildTarget: string };
              };
              defaultConfiguration: string;
            };
          };
        };
      };
    };
    expect(angularJson.projects.demo.architect.build.builder).toBe('@angular/build:application');
    expect(angularJson.projects.demo.architect.build.defaultConfiguration).toBe('production');
    expect(angularJson.projects.demo.architect.build.configurations.development).toEqual({
      optimization: false,
      extractLicenses: false,
      sourceMap: true,
    });
    expect(angularJson.projects.demo.architect.serve).toEqual({
      builder: '@angular/build:dev-server',
      options: {
        buildTarget: 'demo:build',
      },
      configurations: {
        production: {
          buildTarget: 'demo:build:production',
        },
        development: {
          buildTarget: 'demo:build:development',
        },
      },
      defaultConfiguration: 'development',
    });
    expect(payload.files['src/app/app.component.ts']).toContain(
      "templateUrl: './app.component.html'",
    );
    expect(payload.files['src/app/app.component.html']).toBe(
      '<p>State: {{ visibility.state() }}</p>',
    );
    expect(payload.files['src/main.ts']).not.toContain("import 'zone.js'");
    expect(payload.files['src/main.ts']).toContain('PageVisibilityDemoComponent');
    expect(payload.files['src/index.html']).toContain(
      '<app-page-visibility-demo></app-page-visibility-demo>',
    );
  });

  it('automatically injects peer dependencies for each package and normalizes sub-entry points', () => {
    const baseTs = `@Component({ selector: 'app-demo', template: '' }) export class AppComponent {}`;

    const yjs = service.buildPayload({
      title: 'Yjs Collab',
      packageName: '@angular-helpers/yjs',
      tsCode: baseTs,
      htmlCode: '',
    });
    expect(yjs.dependencies['@angular-helpers/yjs']).toBe('latest');
    expect(yjs.dependencies['yjs']).toBe('^13.6.31');
    expect(yjs.dependencies['y-indexeddb']).toBe('^9.0.12');
    expect(yjs.dependencies['y-protocols']).toBe('^1.0.7');
    expect(yjs.dependencies['y-websocket']).toBe('^3.0.0');

    const ol = service.buildPayload({
      title: 'OpenLayers',
      packageName: '@angular-helpers/openlayers',
      tsCode: baseTs,
      htmlCode: '',
    });
    expect(ol.dependencies['@angular-helpers/openlayers']).toBe('latest');
    expect(ol.dependencies['ol']).toBe('^10.11.0');

    const workerHttp = service.buildPayload({
      title: 'Worker HTTP',
      packageName: '@angular-helpers/worker-http',
      tsCode: `${baseTs}\nconst w = new URL('./echo.worker', import.meta.url);\n// HttpClient`,
      htmlCode: '',
    });
    expect(workerHttp.dependencies['@angular-helpers/worker-http']).toBe('latest');
    expect(workerHttp.dependencies['@angular-helpers/core']).toBe('latest');
    expect(workerHttp.dependencies['seroval']).toBe('^1.7.6');
    expect(workerHttp.dependencies['@toon-format/toon']).toBe('^2.3.1');
    expect(workerHttp.dependencies['web-streams-polyfill']).toBe('^4.3.0');
    expect(workerHttp.files['src/app/echo.worker.ts']).toContain("addEventListener('message'");
    expect(workerHttp.files['src/main.ts']).toContain('provideHttpClient()');

    const storage = service.buildPayload({
      title: 'Storage',
      packageName: '@angular-helpers/storage',
      tsCode: baseTs,
      htmlCode: '',
    });
    expect(storage.dependencies['@angular-helpers/storage']).toBe('latest');
    expect(storage.dependencies['@angular-helpers/core']).toBe('latest');
    expect(storage.dependencies['@toon-format/toon']).toBe('^2.3.1');

    const signalForms = service.buildPayload({
      title: 'Signal Forms',
      packageName: '@angular-helpers/security/signal-forms',
      tsCode: baseTs,
      htmlCode: '',
    });
    expect(signalForms.dependencies['@angular-helpers/security']).toBe('latest');
    expect(signalForms.dependencies['@angular-helpers/core']).toBe('latest');
    expect(signalForms.dependencies['@angular-helpers/security/signal-forms']).toBeUndefined();
  });

  it('includes extra peer dependencies when provided and lets them override defaults', () => {
    const payload = service.buildPayload({
      title: 'OpenLayers Map',
      packageName: '@angular-helpers/openlayers',
      extraDependencies: { ol: '^10.0.0' },
      tsCode: `import { Component } from '@angular/core';
@Component({ selector: 'app-map-demo', templateUrl: './map.component.html' })
export class MapDemoComponent {}`,
      htmlCode: '<ol-map />',
    });

    expect(payload.dependencies['@angular-helpers/openlayers']).toBe('latest');
    expect(payload.dependencies['ol']).toBe('^10.0.0');
  });

  it('submits a hidden form to StackBlitz and removes it from the DOM', () => {
    const submitSpy = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {});

    service.openDemo({
      title: 'Clipboard',
      packageName: '@angular-helpers/browser-web-apis',
      tsCode: `import { Component } from '@angular/core';
@Component({ selector: 'app-clip', template: '<p>hi</p>' })
export class ClipDemoComponent {}`,
      htmlCode: '<p>hi</p>',
    });

    expect(submitSpy).toHaveBeenCalledTimes(1);
    expect(document.querySelector('form[action="https://stackblitz.com/run"]')).toBeNull();
    submitSpy.mockRestore();
  });

  it('is a no-op on server platforms and handles components without templateUrl/template', () => {
    const payload = service.buildPayload({
      title: 'Minimal',
      packageName: '@angular-helpers/core',
      tsCode: 'export class MinimalComponent {}',
      htmlCode: '<p>minimal</p>',
    });
    expect(payload.files['src/app/app.component.ts']).toBe('export class MinimalComponent {}');
    expect(payload.files['src/main.ts']).toContain('MinimalComponent');

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });
    const serverService = TestBed.inject(StackBlitzService);
    const submitSpy = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {});
    serverService.openDemo({
      title: 'SSR',
      packageName: '@angular-helpers/core',
      tsCode: 'export class SsrComponent {}',
      htmlCode: '',
    });
    expect(submitSpy).not.toHaveBeenCalled();
    submitSpy.mockRestore();
  });

  it('emits configured DI providers in main.ts and merges extraFiles into payload.files', () => {
    const payload = service.buildPayload({
      title: 'Security + Worker',
      packageName: '@angular-helpers/security',
      providers: [
        {
          importFrom: '@angular-helpers/security',
          imports: ['provideSecurity', 'withWebCrypto'],
          expression: 'provideSecurity(withWebCrypto())',
        },
        {
          importFrom: '@angular-helpers/security',
          imports: ['provideSecurity', 'withJwt'],
          expression: 'provideSecurity(withJwt())',
        },
      ],
      extraFiles: {
        'src/app/custom.worker.ts': "addEventListener('message', () => postMessage('ok'));",
      },
      tsCode: `import { Component } from '@angular/core';
@Component({ selector: 'app-sec', templateUrl: './app.component.html' })
export class SecDemoComponent {}`,
      htmlCode: '<p>sec</p>',
    });

    expect(payload.files['src/main.ts']).toContain(
      "import { provideSecurity, withWebCrypto, withJwt } from '@angular-helpers/security';",
    );
    expect(payload.files['src/main.ts']).toContain(
      'providers: [provideSecurity(withWebCrypto()), provideSecurity(withJwt())]',
    );
    expect(payload.files['src/app/custom.worker.ts']).toContain("postMessage('ok')");
  });

  it('tracks open_stackblitz analytics event when opening a demo in browser', () => {
    const analytics = TestBed.inject(AnalyticsService);
    const trackEventSpy = vi.spyOn(analytics, 'trackEvent');
    const submitSpy = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {});

    service.openDemo({
      title: 'Page Visibility',
      packageName: '@angular-helpers/browser-web-apis',
      tsCode: 'export class DemoComponent {}',
      htmlCode: '<p>demo</p>',
    });

    expect(submitSpy).toHaveBeenCalledTimes(1);
    expect(trackEventSpy).toHaveBeenCalledWith('open_stackblitz', {
      title: 'Page Visibility',
      package: '@angular-helpers/browser-web-apis',
    });
    submitSpy.mockRestore();
  });

  it('handles empty, unscoped, and single-segment scoped package names cleanly', () => {
    const baseTs = `@Component({ selector: 'app-demo', template: '' }) export class AppComponent {}`;

    const emptyPkg = service.buildPayload({
      title: 'Empty Package',
      packageName: '   ',
      tsCode: baseTs,
      htmlCode: '',
    });
    expect(emptyPkg.dependencies['']).toBeUndefined();
    expect(emptyPkg.dependencies['@angular/core']).toBe('^22.3.3');

    const unscoped = service.buildPayload({
      title: 'Unscoped Package',
      packageName: 'custom-pkg/subpath',
      tsCode: baseTs,
      htmlCode: '',
    });
    expect(unscoped.dependencies['custom-pkg']).toBe('latest');
    expect(unscoped.dependencies['custom-pkg/subpath']).toBeUndefined();

    const singleSegmentScope = service.buildPayload({
      title: 'Single Segment Scope',
      packageName: '@scope-only',
      tsCode: baseTs,
      htmlCode: '',
    });
    expect(singleSegmentScope.dependencies['@scope-only']).toBe('latest');
  });

  it('validates runnable component snippets and rejects incomplete or non-component code', () => {
    const validInline = [
      "import { Component } from '@angular/core';",
      "@Component({ selector: 'app-ok', template: '<p>OK</p>' })",
      'export class OkComponent {}',
    ].join('\n');
    expect(validateRunnableComponentSnippet(validInline)).toEqual({ valid: true, issues: [] });
    expect(isRunnableComponentSnippet(validInline)).toBe(true);

    const validExternal = [
      "import { Component, signal } from '@angular/core';",
      "@Component({ selector: 'app-ext', templateUrl: './ext.component.html' })",
      'export class ExtComponent { readonly count = signal(0); }',
    ].join('\n');
    expect(isRunnableComponentSnippet(validExternal)).toBe(true);

    const missingEverything = validateRunnableComponentSnippet('const x = 1;');
    expect(missingEverything.valid).toBe(false);
    expect(missingEverything.issues).toEqual([
      'Missing @Component decorator',
      'Missing exported component class',
      'Missing selector property',
      'Missing template or templateUrl property',
      'Missing Component import from @angular/core',
    ]);

    const incompleteComponent = validateRunnableComponentSnippet(
      `@Component({ providers: [BatteryService] })\nexport class BatteryComponent {}`,
    );
    expect(incompleteComponent.valid).toBe(false);
    expect(incompleteComponent.issues).toContain('Missing selector property');
    expect(incompleteComponent.issues).toContain('Missing template or templateUrl property');
    expect(incompleteComponent.issues).toContain('Missing Component import from @angular/core');
    expect(isRunnableComponentSnippet(incompleteComponent.issues.join('\n'))).toBe(false);
  });

  it('aligns missing selector with src/index.html and supplies fallback template when htmlCode is empty', () => {
    const payload = service.buildPayload({
      title: 'Battery Demo',
      packageName: '@angular-helpers/browser-web-apis',
      tsCode: `import { Component } from '@angular/core';\n@Component({ providers: [] })\nexport class BatteryDemoComponent {}`,
      htmlCode: '',
    });

    expect(payload.files['src/index.html']).toContain('<app-root></app-root>');
    expect(payload.files['src/app/app.component.ts']).toContain("selector: 'app-root'");
    expect(payload.files['src/app/app.component.ts']).toContain("template: '<p>Battery Demo</p>'");

    const externalWithEmptyHtml = service.buildPayload({
      title: 'External Template Demo',
      packageName: '@angular-helpers/core',
      tsCode: `import { Component } from '@angular/core';\n@Component({ selector: 'app-ext', templateUrl: './ext.html' })\nexport class ExtDemoComponent {}`,
      htmlCode: '',
    });
    expect(externalWithEmptyHtml.files['src/app/app.component.ts']).toContain(
      "templateUrl: './app.component.html'",
    );
    expect(externalWithEmptyHtml.files['src/app/app.component.html']).toContain(
      '<p>External Template Demo</p>',
    );
  });

  it('auto-injects router and HTTP providers and deduplicates duplicate provider expressions', () => {
    const payload = service.buildPayload({
      title: 'Router + HTTP Demo',
      packageName: '@angular-helpers/core/router',
      providers: [
        {
          importFrom: '@angular/router',
          imports: ['provideRouter'],
          expression: 'provideRouter([])',
        },
        {
          importFrom: '@angular/router',
          imports: ['provideRouter'],
          expression: 'provideRouter([])',
        },
      ],
      tsCode: `import { Component } from '@angular/core';
import { httpResource } from '@angular/common/http';
import { injectQueryParams } from '@angular-helpers/core/router';

@Component({ selector: 'app-router-demo', template: '<p>ok</p>' })
export class RouterDemoComponent {
  readonly q = injectQueryParams('q');
  readonly data = httpResource(() => '/api/items');
}`,
      htmlCode: '',
    });

    const mainTs = payload.files['src/main.ts'];
    expect(mainTs).toContain("import { provideRouter } from '@angular/router';");
    expect(mainTs).toContain("import { provideHttpClient } from '@angular/common/http';");
    expect(mainTs.match(/provideRouter\(\[\]\)/g)?.length).toBe(1);
    expect(mainTs).toContain('providers: [provideRouter([]), provideHttpClient()]');
    expect(payload.files['src/app/ai-demo-fallback.provider.ts']).toBeUndefined();
  });

  it('emits ai-demo-fallback.provider.ts and wires extraImports for @angular-helpers/ai and @angular-helpers/ai/webmcp payloads', () => {
    const webMcpPayload = service.buildPayload({
      title: 'Register AI Tool',
      packageName: '@angular-helpers/ai/webmcp',
      providers: [
        {
          importFrom: '@angular-helpers/ai',
          imports: ['provideAi', 'withBuiltInPrompt', 'withToolRegistry', 'withFallbackProvider'],
          extraImports: [
            {
              importFrom: '@angular-helpers/ai/webmcp',
              imports: ['withWebMcpBridge'],
            },
            {
              importFrom: './app/ai-demo-fallback.provider',
              imports: ['createDemoFallbackProvider'],
            },
          ],
          expression:
            'provideAi(withBuiltInPrompt(), withToolRegistry(), withFallbackProvider(createDemoFallbackProvider), withWebMcpBridge())',
        },
      ],
      tsCode: `import { Component } from '@angular/core';
@Component({ selector: 'app-ai-tool', template: '<p>ok</p>' })
export class AiToolDemoComponent {}`,
      htmlCode: '',
    });

    expect(webMcpPayload.dependencies['@angular-helpers/ai']).toBe('latest');
    expect(webMcpPayload.dependencies['@angular-helpers/ai/webmcp']).toBeUndefined();
    expect(webMcpPayload.files['src/app/ai-demo-fallback.provider.ts']).toContain(
      'export function createDemoFallbackProvider(): AiProvider',
    );
    const mainTs = webMcpPayload.files['src/main.ts'];
    expect(mainTs).toContain(
      "import { provideAi, withBuiltInPrompt, withToolRegistry, withFallbackProvider } from '@angular-helpers/ai';",
    );
    expect(mainTs).toContain("import { withWebMcpBridge } from '@angular-helpers/ai/webmcp';");
    expect(mainTs).toContain(
      "import { createDemoFallbackProvider } from './app/ai-demo-fallback.provider';",
    );
    expect(mainTs).toContain(
      'providers: [provideAi(withBuiltInPrompt(), withToolRegistry(), withFallbackProvider(createDemoFallbackProvider), withWebMcpBridge())]',
    );
  });

  it('wires provideAi with built-in prompt, tool registry, and fallback provider for all 10 /demo/ai snippets', () => {
    const snippets = Object.values(AI_SNIPPETS);
    expect(snippets).toHaveLength(10);

    for (const snippet of snippets) {
      expect(validateRunnableComponentSnippet(snippet.tsCode)).toEqual({
        valid: true,
        issues: [],
      });

      const payload = service.buildPayload({
        title: snippet.title,
        description: snippet.description,
        packageName: snippet.packageName,
        tsCode: snippet.tsCode,
        htmlCode: snippet.htmlCode,
        providers: snippet.providers,
      });

      const mainTs = payload.files['src/main.ts'];
      if (snippet.id === 'ai-rag-retrieval') {
        expect(mainTs).toContain(
          "import { createDemoFallbackProvider, createDemoEmbeddingProvider } from './app/ai-demo-fallback.provider';",
        );
        expect(mainTs).toContain(
          "import { provideAi, withBuiltInPrompt, withFallbackProvider, withSsrSupport } from '@angular-helpers/ai';",
        );
        expect(mainTs).toContain(
          "import { withEmbeddingProvider } from '@angular-helpers/ai/rag';",
        );
        expect(mainTs).toContain(
          'providers: [provideAi(withBuiltInPrompt(), withFallbackProvider(createDemoFallbackProvider), withEmbeddingProvider(createDemoEmbeddingProvider), withSsrSupport({ timeoutMs: 8000 }))]',
        );
      } else {
        expect(mainTs).toContain(
          "import { createDemoFallbackProvider } from './app/ai-demo-fallback.provider';",
        );
        if (snippet.id === 'ai-tasks-suite') {
          expect(mainTs).toContain(
            "import { provideAi, withBuiltInPrompt, withToolRegistry, withFallbackProvider } from '@angular-helpers/ai';",
          );
          expect(mainTs).toContain(
            "import { withTaskPromptFallback } from '@angular-helpers/ai/tasks';",
          );
          expect(mainTs).toContain('withTaskPromptFallback()');
        } else if (snippet.id === 'ai-persistence-chat') {
          expect(mainTs).toContain(
            "import { provideAi, withBuiltInPrompt, withToolRegistry, withFallbackProvider, withChatPersistence } from '@angular-helpers/ai';",
          );
          expect(mainTs).toContain(
            'providers: [provideAi(withBuiltInPrompt(), withToolRegistry(), withFallbackProvider(createDemoFallbackProvider), withChatPersistence())]',
          );
        } else {
          expect(mainTs).toContain(
            "import { provideAi, withBuiltInPrompt, withToolRegistry, withFallbackProvider } from '@angular-helpers/ai';",
          );
          expect(mainTs).toContain(
            'providers: [provideAi(withBuiltInPrompt(), withToolRegistry(), withFallbackProvider(createDemoFallbackProvider))]',
          );
        }
      }
      const fallbackSource = payload.files['src/app/ai-demo-fallback.provider.ts'];
      expect(fallbackSource).toContain('export function createDemoFallbackProvider(): AiProvider');
      expect(fallbackSource).toContain(
        'export function createDemoEmbeddingProvider(): AiEmbeddingProvider',
      );
      expect(fallbackSource).toContain('async promptToolTurn(');
      expect(fallbackSource).toContain("if (keys.has('type') && keys.has('toolCalls'))");
      expect(fallbackSource).toContain("if (keys.has('detections'))");
    }
  });

  it('emits a runnable StackBlitz fallback provider returning valid agent turns and language detections', async () => {
    const ts = await import('typescript');
    const { promptInputToText } = await import('@angular-helpers/ai');

    const payload = service.buildPayload({
      title: 'Agent & Tasks Parity',
      packageName: '@angular-helpers/ai',
      tsCode: AI_SNIPPETS.aiAgent.tsCode,
      htmlCode: AI_SNIPPETS.aiAgent.htmlCode,
      providers: AI_SNIPPETS.aiAgent.providers,
    });

    const rawSource = payload.files['src/app/ai-demo-fallback.provider.ts'];
    expect(rawSource).toBeTruthy();

    const transpiled = ts.transpileModule(rawSource, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;

    const moduleExports: Record<string, unknown> = {};
    const customRequire = (specifier: string) => {
      if (specifier === '@angular-helpers/ai') {
        return { promptInputToText };
      }
      throw new Error(`Unexpected import: ${specifier}`);
    };
    const evaluator = new Function('require', 'exports', transpiled) as (
      req: (id: string) => unknown,
      exp: Record<string, unknown>,
    ) => void;
    evaluator(customRequire, moduleExports);

    const createDemoFallbackProvider = moduleExports['createDemoFallbackProvider'] as () => {
      createSession: (opts: { systemPrompt?: string }) => Promise<{
        prompt: (input: string) => Promise<string>;
        promptStructured: <T>(input: string, schema: object) => Promise<T>;
        promptToolTurn: (input: {
          messages: readonly {
            id: string;
            role: 'user' | 'assistant' | 'tool';
            content: string;
            toolResult?: { toolCallId: string; name: string; output?: unknown };
            createdAt: Date;
          }[];
          tools: readonly { name: string; description: string; execute: () => unknown }[];
        }) => Promise<{
          text?: string;
          toolCalls?: readonly { id: string; name: string; args: Record<string, unknown> }[];
        }>;
        destroy: () => void;
      }>;
    };

    const provider = createDemoFallbackProvider();
    const session = await provider.createSession({});

    const turn1 = await session.promptToolTurn({
      messages: [
        {
          id: 'u1',
          role: 'user',
          content: 'Check release status for v2.4.0',
          createdAt: new Date(),
        },
      ],
      tools: [
        {
          name: 'getReleaseStatus',
          description: 'Fetches release health',
          execute: () => ({ status: 'at_risk' }),
        },
      ],
    });
    expect(turn1.toolCalls?.[0]?.name).toBe('getReleaseStatus');

    const turn2 = await session.promptToolTurn({
      messages: [
        {
          id: 'u1',
          role: 'user',
          content: 'Check release status for v2.4.0',
          createdAt: new Date(),
        },
        {
          id: 't1',
          role: 'tool',
          content: JSON.stringify({
            release: 'v2.4.0',
            status: 'at_risk',
            blockers: ['Safari timeout'],
          }),
          toolResult: { toolCallId: 'c1', name: 'getReleaseStatus' },
          createdAt: new Date(),
        },
      ],
      tools: [],
    });
    expect(turn2.text).toContain('v2.4.0');
    expect(turn2.text).toContain('at_risk');

    const agentSchema = {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['tool_call', 'final'] },
        toolCalls: { type: 'array' },
        text: { type: 'string' },
      },
      required: ['type'],
    } as const;

    const structuredTurn = await session.promptStructured<{
      type: string;
      toolCalls?: { name: string }[];
    }>(
      'Available tools: [{"name":"getReleaseStatus","description":"Check release"}]\nConversation:\nUSER: Check release status',
      agentSchema,
    );
    expect(structuredTurn.type).toBe('tool_call');
    expect(structuredTurn.toolCalls?.[0]?.name).toBe('getReleaseStatus');

    const langSchema = {
      type: 'object',
      properties: {
        detections: { type: 'array' },
      },
      required: ['detections'],
    } as const;

    const langResult = await session.promptStructured<{
      detections: { detectedLanguage: string; confidence: number }[];
    }>('Hola equipo, las señales de Angular son geniales.', langSchema);
    expect(langResult.detections[0]?.detectedLanguage).toBe('es');
    expect(langResult.detections[0]?.confidence).toBeGreaterThan(0.8);

    const validationSchema = {
      type: 'object',
      properties: {
        valid: { type: 'boolean' },
        reason: { type: 'string' },
      },
      required: ['valid'],
    } as const;

    const invalidBio = await session.promptStructured<{ valid: boolean; reason: string }>(
      'Criteria: No phone numbers.\nValue: Call me at 555-867-5309 for Angular consulting.\nRespond with JSON.',
      validationSchema,
    );
    expect(invalidBio.valid).toBe(false);
    expect(invalidBio.reason).toContain('phone');

    const validBio = await session.promptStructured<{ valid: boolean; reason: string }>(
      'Criteria: Professional bio.\nValue: Senior Angular engineer building accessible zoneless apps.\nRespond with JSON.',
      validationSchema,
    );
    expect(validBio.valid).toBe(true);
    expect(validBio.reason.length).toBeGreaterThan(0);

    const profileSchema = {
      type: 'object',
      properties: {
        name: { type: 'string' },
        bio: { type: 'string' },
      },
      required: ['name', 'bio'],
    } as const;

    const profile = await session.promptStructured<{ name: string; bio: string }>(
      'Elena Vance — Staff Angular engineer specializing in signals.',
      profileSchema,
    );
    expect(profile.name).toBe('Elena Vance');
    expect(profile.bio).toContain('Angular');

    session.destroy();
  });

  it('resolves root package dependency to next when releaseChannel is next and defaults to latest', () => {
    const baseTs = `@Component({ selector: 'app-demo', template: '' }) export class AppComponent {}`;

    const nextPayload = service.buildPayload({
      title: 'AI Agent',
      packageName: '@angular-helpers/ai/tasks',
      releaseChannel: 'next',
      tsCode: baseTs,
      htmlCode: '',
    });
    expect(nextPayload.dependencies['@angular-helpers/ai']).toBe('next');

    const latestPayload = service.buildPayload({
      title: 'Core Demo',
      packageName: '@angular-helpers/core',
      releaseChannel: 'latest',
      tsCode: baseTs,
      htmlCode: '',
    });
    expect(latestPayload.dependencies['@angular-helpers/core']).toBe('latest');

    const omittedPayload = service.buildPayload({
      title: 'Core Default',
      packageName: '@angular-helpers/core',
      tsCode: baseTs,
      htmlCode: '',
    });
    expect(omittedPayload.dependencies['@angular-helpers/core']).toBe('latest');
  });

  it('does not submit a StackBlitz form when releaseChannel is unpublished', () => {
    const submitSpy = vi
      .spyOn(HTMLFormElement.prototype, 'submit')
      .mockImplementation(() => undefined);

    service.openDemo({
      title: 'Unpublished API',
      packageName: '@angular-helpers/core',
      releaseChannel: 'unpublished',
      tsCode: `@Component({ selector: 'app-demo', template: '' }) export class AppComponent {}`,
      htmlCode: '',
    });

    expect(submitSpy).not.toHaveBeenCalled();
    submitSpy.mockRestore();
  });

  it('keeps the emitted StackBlitz fallback provider in exact parity with ai-demo-fallback.core.ts', () => {
    const canonicalPath = resolve(import.meta.dirname, '..', 'ai', 'ai-demo-fallback.core.ts');
    const canonicalSource = readFileSync(canonicalPath, 'utf8').replace(/\r\n/g, '\n');

    const payload = service.buildPayload({
      title: 'AI Parity Check',
      packageName: '@angular-helpers/ai',
      tsCode: AI_SNIPPETS.aiAgent.tsCode,
      htmlCode: AI_SNIPPETS.aiAgent.htmlCode,
      providers: AI_SNIPPETS.aiAgent.providers,
    });

    expect(payload.files['src/app/ai-demo-fallback.provider.ts']).toBe(canonicalSource);
  });
});
