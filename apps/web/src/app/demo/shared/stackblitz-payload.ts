import type { ReleaseChannel } from '../../core/config/release-channel';

export type { ReleaseChannel };

export interface DemoProviderConfig {
  readonly importFrom: string;
  readonly imports: readonly string[];
  readonly extraImports?: readonly {
    readonly importFrom: string;
    readonly imports: readonly string[];
  }[];
  readonly expression: string;
}

export interface StackBlitzDemoOptions {
  title: string;
  description?: string;
  packageName: string;
  releaseChannel?: ReleaseChannel;
  tsCode: string;
  htmlCode: string;
  extraDependencies?: Readonly<Record<string, string>>;
  providers?: readonly DemoProviderConfig[];
  extraFiles?: Readonly<Record<string, string>>;
}

export interface StackBlitzPayload {
  title: string;
  description: string;
  template: 'node';
  dependencies: Record<string, string>;
  files: Record<string, string>;
}

export const BASE_ANGULAR_DEPENDENCIES: Readonly<Record<string, string>> = {
  '@angular/common': '^22.3.3',
  '@angular/compiler': '^22.3.3',
  '@angular/core': '^22.3.3',
  '@angular/forms': '^22.3.3',
  '@angular/platform-browser': '^22.3.3',
  '@angular/router': '^22.3.3',
  rxjs: '~7.8.2',
  tslib: '^2.9.1',
};

const BASE_ANGULAR_DEV_DEPENDENCIES: Readonly<Record<string, string>> = {
  '@angular/build': '^22.3.1',
  '@angular/cli': '^22.3.1',
  '@angular/compiler-cli': '^22.3.3',
  typescript: '~6.0.3',
};

const PACKAGE_PEER_DEPENDENCIES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  '@angular-helpers/browser-web-apis': {
    '@angular-helpers/core': 'latest',
  },
  '@angular-helpers/openlayers': {
    ol: '^10.11.0',
  },
  '@angular-helpers/security': {
    '@angular-helpers/core': 'latest',
  },
  '@angular-helpers/storage': {
    '@angular-helpers/core': 'latest',
    '@toon-format/toon': '^2.3.1',
  },
  '@angular-helpers/testing': {
    '@angular-helpers/core': 'latest',
    vitest: '^4.1.12',
  },
  '@angular-helpers/worker-http': {
    '@angular-helpers/core': 'latest',
    seroval: '^1.7.6',
    '@toon-format/toon': '^2.3.1',
    'web-streams-polyfill': '^4.3.0',
  },
  '@angular-helpers/yjs': {
    yjs: '^13.6.31',
    'y-indexeddb': '^9.0.12',
    'y-protocols': '^1.0.7',
    'y-websocket': '^3.0.0',
  },
};

const ECHO_WORKER_SOURCE = `/// <reference lib="webworker" />

addEventListener('message', ({ data }) => {
  postMessage({ id: data?.id, payload: data?.payload ?? data });
});
`;

const AI_FALLBACK_PROVIDER_PATH = 'src/app/ai-demo-fallback.provider.ts';
const AI_FALLBACK_PROVIDER_IMPORT = './app/ai-demo-fallback.provider';

const AI_DEMO_FALLBACK_PROVIDER_SOURCE = `import {
  promptInputToText,
  type AiAvailability,
  type AiPromptInput,
  type AiPromptOptions,
  type AiProvider,
  type AiSession,
  type AiSessionOptions,
  type DeepPartial,
} from '@angular-helpers/ai';

const TOKEN_DELAY_MS = 28;
const STRUCTURED_DELAY_MS = 120;
const CONTEXT_WINDOW = 4096;

function createAbortError(signal?: AbortSignal): Error {
  return signal?.reason instanceof Error
    ? signal.reason
    : new Error('The simulated AI request was aborted.');
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError(signal));
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError(signal));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function estimateTokens(input: AiPromptInput): number {
  const text = typeof input === 'string' ? input : JSON.stringify(input);
  return Math.max(1, Math.ceil(text.length / 4));
}

function buildReply(input: AiPromptInput): string {
  const text = promptInputToText(input).trim();
  if (/signal/i.test(text)) {
    return [
      '• Angular signals track reactive dependencies automatically with fine-grained updates.',
      '• Combine @angular-helpers/ai with zoneless change detection for smooth token streaming.',
    ].join('\\n');
  }
  return [
    \`• Simulated response for "\${text || 'your prompt'}": @angular-helpers/ai streams tokens directly into Angular signals.\`,
    '• Native Chrome Prompt API (window.LanguageModel) is prioritized automatically whenever available.',
  ].join('\\n');
}

function buildStructured(input: AiPromptInput, schema: object): Record<string, unknown> {
  const text = promptInputToText(input).trim();
  const properties = (schema as { properties?: Record<string, unknown> }).properties ?? {};
  const keys = new Set(Object.keys(properties));

  if (keys.has('highlights')) {
    return {
      title: text.length > 0 && text.length <= 72 ? text : 'Angular Signals & Zoneless Summary',
      highlights: [
        'Fine-grained reactivity without Zone.js overhead',
        'Progressive streaming into Angular signals',
        'Automatic fallback when window.LanguageModel is unavailable',
      ],
    };
  }

  if (keys.has('sentiment') && keys.has('confidence')) {
    return {
      sentiment: /slow|bug|error|fail/i.test(text) ? 'negative' : 'positive',
      confidence: 0.92,
      summary: text ? \`Analyzed: \${text.slice(0, 64)}\` : 'Positive developer feedback.',
      keyPhrases: ['signal-first', 'streaming', 'fallback-ready'],
    };
  }

  return {
    title: text.length > 0 && text.length <= 72 ? text : 'Migrate @angular-helpers/ai demo',
    priority: 'high',
    assignee: 'Frontend Team',
    tags: ['signals', 'w3c-prompt-api', 'streaming'],
    completed: false,
  };
}

/**
 * Deterministic client-side fallback AiProvider bundled into StackBlitz demos
 * so @angular-helpers/ai playgrounds work across Chrome, Firefox, and Safari
 * without API keys or Chrome Prompt API flags.
 */
export function createDemoFallbackProvider(): AiProvider {
  return {
    kind: 'fallback',
    async availability(): Promise<AiAvailability> {
      return 'available';
    },
    async createSession(
      sessionOptions: AiSessionOptions,
      onDownloadProgress?: (percent: number) => void,
    ): Promise<AiSession> {
      if (sessionOptions.signal?.aborted) {
        throw createAbortError(sessionOptions.signal);
      }
      onDownloadProgress?.(100);

      let destroyed = false;
      let usage = 128;
      const overflowListeners = new Set<() => void>();

      const recordTokens = (delta: number) => {
        usage = Math.min(CONTEXT_WINDOW, usage + delta);
        if (usage >= CONTEXT_WINDOW) {
          overflowListeners.forEach((listener) => listener());
        }
      };

      const ensureActive = (signal?: AbortSignal) => {
        if (destroyed) {
          throw new Error('Simulated AI session has been destroyed.');
        }
        if (signal?.aborted) {
          throw createAbortError(signal);
        }
      };

      return {
        get contextUsage(): number {
          return usage;
        },
        get contextWindow(): number {
          return CONTEXT_WINDOW;
        },
        async prompt(input: AiPromptInput, options?: AiPromptOptions): Promise<string> {
          ensureActive(options?.signal);
          const reply = buildReply(input);
          await wait(TOKEN_DELAY_MS, options?.signal);
          ensureActive(options?.signal);
          recordTokens(estimateTokens(input) + estimateTokens(reply));
          return reply;
        },
        async *promptStreaming(
          input: AiPromptInput,
          options?: AiPromptOptions,
        ): AsyncIterable<string> {
          ensureActive(options?.signal);
          const reply = buildReply(input);
          const chunks = reply.match(/\\S+\\s*|\\n/g) ?? [reply];
          recordTokens(estimateTokens(input));
          for (const chunk of chunks) {
            await wait(TOKEN_DELAY_MS, options?.signal);
            ensureActive(options?.signal);
            recordTokens(estimateTokens(chunk));
            yield chunk;
          }
        },
        async promptStructured<T>(
          input: AiPromptInput,
          responseConstraint: object,
          options?: AiPromptOptions,
        ): Promise<T> {
          ensureActive(options?.signal);
          await wait(STRUCTURED_DELAY_MS, options?.signal);
          ensureActive(options?.signal);
          const result = buildStructured(input, responseConstraint);
          recordTokens(estimateTokens(input) + estimateTokens(JSON.stringify(result)));
          return result as T;
        },
        async *promptStructuredStreaming<T>(
          input: AiPromptInput,
          responseConstraint: object,
          options?: AiPromptOptions,
        ): AsyncIterable<DeepPartial<T>> {
          ensureActive(options?.signal);
          const full = buildStructured(input, responseConstraint);
          const partial: Record<string, unknown> = {};
          recordTokens(estimateTokens(input));
          for (const [key, value] of Object.entries(full)) {
            await wait(STRUCTURED_DELAY_MS, options?.signal);
            ensureActive(options?.signal);
            partial[key] = value;
            recordTokens(estimateTokens(JSON.stringify(value)));
            yield { ...partial } as DeepPartial<T>;
          }
        },
        async measureContextUsage(input: AiPromptInput): Promise<number> {
          return estimateTokens(input);
        },
        onContextOverflow(listener: () => void): () => void {
          overflowListeners.add(listener);
          return () => overflowListeners.delete(listener);
        },
        destroy(): void {
          destroyed = true;
          overflowListeners.clear();
        },
      };
    },
  };
}
`;

function resolveRootPackageName(packageName: string): string {
  const trimmed = packageName.trim();
  if (!trimmed) {
    return '';
  }
  const parts = trimmed.split('/');
  if (trimmed.startsWith('@')) {
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : trimmed;
  }
  return parts[0] ?? '';
}

export interface StackBlitzSnippetValidation {
  readonly valid: boolean;
  readonly issues: readonly string[];
}

const COMPONENT_DECORATOR_RE = /@Component\s*\(/;
const EXPORTED_CLASS_RE = /export\s+class\s+([A-Za-z0-9_]+)/;
const SELECTOR_PROPERTY_RE = /selector\s*:\s*['"`]([^'"`]+)['"`]/;
const TEMPLATE_PROPERTY_RE = /(?:^|[\s,{])template(?:Url)?\s*:\s*['"`]/;
const TEMPLATE_URL_PROPERTY_RE = /templateUrl\s*:\s*['"`][^'"`]+['"`]/;
const ANGULAR_CORE_COMPONENT_IMPORT_RE =
  /import\s*\{[^}]*\bComponent\b[^}]*\}\s*from\s*['"]@angular\/core['"]/;

export function validateRunnableComponentSnippet(code: string): StackBlitzSnippetValidation {
  const issues: string[] = [];

  if (!COMPONENT_DECORATOR_RE.test(code)) {
    issues.push('Missing @Component decorator');
  }
  if (!EXPORTED_CLASS_RE.test(code)) {
    issues.push('Missing exported component class');
  }
  if (!SELECTOR_PROPERTY_RE.test(code)) {
    issues.push('Missing selector property');
  }
  if (!TEMPLATE_PROPERTY_RE.test(code)) {
    issues.push('Missing template or templateUrl property');
  }
  if (!ANGULAR_CORE_COMPONENT_IMPORT_RE.test(code)) {
    issues.push('Missing Component import from @angular/core');
  }

  return {
    valid: issues.length === 0,
    issues,
  };
}

export function isRunnableComponentSnippet(code: string): boolean {
  return validateRunnableComponentSnippet(code).valid;
}

function extractExportedClassName(tsCode: string): string | null {
  const match = EXPORTED_CLASS_RE.exec(tsCode);
  return match ? match[1] : null;
}

function extractSelector(tsCode: string): string | null {
  const match = SELECTOR_PROPERTY_RE.exec(tsCode);
  return match ? match[1] : null;
}

function escapeSingleQuotedTs(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function normalizeComponentTs(
  tsCode: string,
  htmlCode: string,
  title: string,
  selector: string,
): string {
  let normalized = tsCode;

  if (TEMPLATE_URL_PROPERTY_RE.test(normalized)) {
    normalized = normalized.replace(
      TEMPLATE_URL_PROPERTY_RE,
      "templateUrl: './app.component.html'",
    );
  }

  const decoratorMatch = /@Component\s*\(\s*\{/.exec(normalized);
  if (!decoratorMatch) {
    return normalized;
  }

  const injectedProps: string[] = [];
  if (!SELECTOR_PROPERTY_RE.test(normalized)) {
    injectedProps.push(`selector: '${escapeSingleQuotedTs(selector)}'`);
  }
  if (!TEMPLATE_PROPERTY_RE.test(normalized)) {
    if (htmlCode.trim().length > 0) {
      injectedProps.push("templateUrl: './app.component.html'");
    } else {
      const safeTitle = escapeSingleQuotedTs(escapeHtml(title));
      injectedProps.push(`template: '<p>${safeTitle}</p>'`);
    }
  }

  if (injectedProps.length > 0) {
    const insertAt = decoratorMatch.index + decoratorMatch[0].length;
    const prefix = normalized.slice(0, insertAt);
    const suffix = normalized.slice(insertAt);
    const hasTrailingContent = !/^\s*\}/.test(suffix);
    const separator = hasTrailingContent ? ', ' : ' ';
    normalized = `${prefix} ${injectedProps.join(', ')}${separator}${suffix.trimStart()}`;
  }

  return normalized;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildStackBlitzPayload(options: StackBlitzDemoOptions): StackBlitzPayload {
  const rootPackageName = resolveRootPackageName(options.packageName);
  const rootPackageDistTag = options.releaseChannel === 'next' ? 'next' : 'latest';
  const dependencies: Record<string, string> = {
    ...BASE_ANGULAR_DEPENDENCIES,
    ...PACKAGE_PEER_DEPENDENCIES[rootPackageName],
    ...(rootPackageName ? { [rootPackageName]: rootPackageDistTag } : {}),
    ...options.extraDependencies,
  };

  const className = extractExportedClassName(options.tsCode) ?? 'AppComponent';
  const selector = extractSelector(options.tsCode) ?? 'app-root';
  const normalizedTs = normalizeComponentTs(
    options.tsCode,
    options.htmlCode,
    options.title,
    selector,
  );
  const resolvedHtml =
    TEMPLATE_URL_PROPERTY_RE.test(normalizedTs) && options.htmlCode.trim().length === 0
      ? `<p>${escapeHtml(options.title)}</p>\n`
      : options.htmlCode;

  const providerImports = new Map<string, Set<string>>();
  const providerExpressions: string[] = [];
  const seenExpressions = new Set<string>();

  const addImportSymbols = (importFrom: string, symbols: readonly string[]): void => {
    const existing = providerImports.get(importFrom) ?? new Set<string>();
    for (const symbol of symbols) {
      existing.add(symbol);
    }
    providerImports.set(importFrom, existing);
  };

  const addProvider = (provider: DemoProviderConfig): void => {
    if (seenExpressions.has(provider.expression)) {
      return;
    }
    seenExpressions.add(provider.expression);
    addImportSymbols(provider.importFrom, provider.imports);
    for (const extra of provider.extraImports ?? []) {
      addImportSymbols(extra.importFrom, extra.imports);
    }
    providerExpressions.push(provider.expression);
  };

  for (const provider of options.providers ?? []) {
    addProvider(provider);
  }

  const hasHttpProvider = providerExpressions.some(
    (expr) => expr.includes('provideHttpClient') || expr.includes('provideWorkerHttpClient'),
  );
  if (/\b(?:HttpClient|httpResource)\b/.test(options.tsCode) && !hasHttpProvider) {
    addProvider({
      importFrom: '@angular/common/http',
      imports: ['provideHttpClient'],
      expression: 'provideHttpClient()',
    });
  }

  const hasRouterProvider = providerExpressions.some((expr) => expr.includes('provideRouter'));
  if (options.tsCode.includes('@angular-helpers/core/router') && !hasRouterProvider) {
    addProvider({
      importFrom: '@angular/router',
      imports: ['provideRouter'],
      expression: 'provideRouter([])',
    });
  }

  const referencesDemoFallback = providerExpressions.some((expr) =>
    expr.includes('createDemoFallbackProvider'),
  );
  if (referencesDemoFallback) {
    addImportSymbols(AI_FALLBACK_PROVIDER_IMPORT, ['createDemoFallbackProvider']);
  }

  const importLines = Array.from(providerImports.entries()).map(
    ([modulePath, symbols]) => `import { ${Array.from(symbols).join(', ')} } from '${modulePath}';`,
  );

  const bootstrapCall =
    providerExpressions.length > 0
      ? `bootstrapApplication(${className}, {\n  providers: [${providerExpressions.join(', ')}],\n}).catch((err) => console.error(err));`
      : `bootstrapApplication(${className}).catch((err) => console.error(err));`;

  const mainTs = [
    "import { bootstrapApplication } from '@angular/platform-browser';",
    ...importLines,
    `import { ${className} } from './app/app.component';`,
    '',
    bootstrapCall,
    '',
  ].join('\n');

  const indexHtml = [
    '<!doctype html>',
    '<html lang="en">',
    '  <head>',
    '    <meta charset="utf-8" />',
    `    <title>${escapeHtml(options.title)} — Angular Helpers</title>`,
    '    <meta name="viewport" content="width=device-width, initial-scale=1" />',
    '  </head>',
    '  <body>',
    `    <${selector}></${selector}>`,
    '  </body>',
    '</html>',
    '',
  ].join('\n');

  const stylesCss = [
    ':root {',
    '  color-scheme: dark;',
    '  font-family: Inter, system-ui, -apple-system, sans-serif;',
    '}',
    'body {',
    '  margin: 0;',
    '  padding: 1.5rem;',
    '  background: rgb(6 9 14);',
    '  color: rgb(243 244 246);',
    '}',
    'button {',
    '  cursor: pointer;',
    '  padding: 0.5rem 1rem;',
    '  border-radius: 0.5rem;',
    '  border: 1px solid rgba(255, 255, 255, 0.15);',
    '  background: rgb(14 165 233);',
    '  color: rgb(6 9 14);',
    '  font-weight: 600;',
    '}',
    'pre {',
    '  background: rgb(15 20 28);',
    '  padding: 1rem;',
    '  border-radius: 0.75rem;',
    '  overflow-x: auto;',
    '}',
    '',
  ].join('\n');

  const packageJson = JSON.stringify(
    {
      name: `angular-helpers-demo-${slugify(options.title)}`,
      version: '0.0.0',
      private: true,
      scripts: {
        ng: 'ng',
        start: 'ng serve',
        build: 'ng build',
      },
      dependencies,
      devDependencies: BASE_ANGULAR_DEV_DEPENDENCIES,
    },
    null,
    2,
  );

  const tsconfigJson = JSON.stringify(
    {
      compileOnSave: false,
      compilerOptions: {
        outDir: './dist/out-tsc',
        strict: true,
        target: 'ES2022',
        module: 'ES2022',
        lib: ['ES2022', 'DOM'],
        moduleResolution: 'bundler',
        skipLibCheck: true,
        experimentalDecorators: true,
      },
    },
    null,
    2,
  );

  const angularJson = JSON.stringify(
    {
      $schema: './node_modules/@angular/cli/lib/config/schema.json',
      version: 1,
      newProjectRoot: 'projects',
      projects: {
        demo: {
          projectType: 'application',
          root: '',
          sourceRoot: 'src',
          architect: {
            build: {
              builder: '@angular/build:application',
              options: {
                outputPath: 'dist/demo',
                index: 'src/index.html',
                browser: 'src/main.ts',
                tsConfig: 'tsconfig.json',
                styles: ['src/styles.css'],
              },
            },
          },
        },
      },
    },
    null,
    2,
  );

  const files: Record<string, string> = {
    'package.json': packageJson,
    'angular.json': angularJson,
    'tsconfig.json': tsconfigJson,
    'src/index.html': indexHtml,
    'src/styles.css': stylesCss,
    'src/main.ts': mainTs,
    'src/app/app.component.ts': normalizedTs,
    'src/app/app.component.html': resolvedHtml,
    ...options.extraFiles,
  };

  if (options.tsCode.includes('./echo.worker') && !files['src/app/echo.worker.ts']) {
    files['src/app/echo.worker.ts'] = ECHO_WORKER_SOURCE;
  }

  if (
    (rootPackageName === '@angular-helpers/ai' || referencesDemoFallback) &&
    !files[AI_FALLBACK_PROVIDER_PATH]
  ) {
    files[AI_FALLBACK_PROVIDER_PATH] = AI_DEMO_FALLBACK_PROVIDER_SOURCE;
  }

  return {
    title: `${options.title} — Angular Helpers`,
    description:
      options.description ?? `Interactive Angular Helpers demo for ${options.packageName}`,
    template: 'node',
    dependencies,
    files,
  };
}
