#!/usr/bin/env node
/* oxlint-disable no-console */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import hljs from 'highlight.js';
import { chromium } from '@playwright/test';

const OUTPUT_DIR = path.resolve(process.cwd(), 'apps/web/public/assets/social/spotlights');

export const CARDS = [
  {
    slug: 'core',
    filename: 'core-signals.ts',
    code: [
      `import {`,
      `  previousSignal,`,
      `  debouncedSignal,`,
      `  injectWorkerPool,`,
      `} from '@angular-helpers/core';`,
      ``,
      `const prev = previousSignal(count);`,
      `const query = debouncedSignal(search, 300);`,
      `const pool = injectWorkerPool(new URL('./calc.worker', import.meta.url));`,
    ].join('\n'),
  },
  {
    slug: 'core-forms',
    filename: 'core-forms.ts',
    code: [
      `import { FormControl, FormGroup, Validators } from '@angular/forms';`,
      `import {`,
      `  controlValueSignal,`,
      `  controlStatusSignal,`,
      `  controlStateSignal,`,
      `  controlEventsSignal,`,
      `} from '@angular-helpers/core/forms';`,
      ``,
      `const form = new FormGroup({`,
      `  name: new FormControl('', Validators.required),`,
      `});`,
      `const value = controlValueSignal(form, { raw: true });`,
      `const status = controlStatusSignal(form);`,
      `const state = controlStateSignal(form);`,
      `const event = controlEventsSignal(form);`,
    ].join('\n'),
  },
  {
    slug: 'browser-web-apis',
    filename: 'browser-apis.ts',
    code: [
      `import { inject } from '@angular/core';`,
      `import { injectGeolocation } from '@angular-helpers/browser-web-apis';`,
      `import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';`,
      ``,
      `const geo = injectGeolocation();`,
      `const announcer = inject(LiveAnnouncerService);`,
    ].join('\n'),
  },
  {
    slug: 'storage',
    filename: 'storage-providers.ts',
    code: [
      `import {`,
      `  provideStorage,`,
      `  withWebStorage,`,
      `  withIndexedDB,`,
      `  withCrypto,`,
      `} from '@angular-helpers/storage';`,
      ``,
      `export const appConfig = {`,
      `  providers: [provideStorage(withWebStorage(), withIndexedDB(), withCrypto())],`,
      `};`,
    ].join('\n'),
  },
  {
    slug: 'security',
    filename: 'security-providers.ts',
    code: [
      `import {`,
      `  provideSecurity,`,
      `  withWebCrypto,`,
      `  withRateLimiter,`,
      `  withSessionIdle,`,
      `} from '@angular-helpers/security';`,
      ``,
      `export const appConfig = {`,
      `  providers: [`,
      `    provideSecurity(withWebCrypto(), withRateLimiter(), withSessionIdle()),`,
      `  ],`,
      `};`,
    ].join('\n'),
  },
  {
    slug: 'worker-http',
    filename: 'worker-http.ts',
    code: [
      `import {`,
      `  provideWorkerHttpClient,`,
      `  withWorkerConfigs,`,
      `  withWorkerRoutes,`,
      `} from '@angular-helpers/worker-http/backend';`,
      ``,
      `export const appConfig = {`,
      `  providers: [`,
      `    provideWorkerHttpClient(`,
      `      withWorkerConfigs([`,
      `        { id: 'api', workerUrl: new URL('./api.worker', import.meta.url) },`,
      `      ]),`,
      `      withWorkerRoutes([{ pattern: /^\\/api\\//, worker: 'api' }]),`,
      `    ),`,
      `  ],`,
      `};`,
    ].join('\n'),
  },
  {
    slug: 'openlayers',
    filename: 'openlayers-layers.ts',
    code: [
      `import { provideLayerFactories } from '@angular-helpers/openlayers/layers';`,
      ``,
      `export const mapProviders = [`,
      `  provideLayerFactories({`,
      `    custom: createCustomLayer,`,
      `  }),`,
      `];`,
    ].join('\n'),
  },
  {
    slug: 'testing',
    filename: 'zoneless-testing.ts',
    code: [
      `import { render } from '@angular-helpers/testing';`,
      ``,
      `it('renders an accessible button', async () => {`,
      `  const view = await render(MyComponent);`,
      `  expect(view.getByRole('button')).toBeTruthy();`,
      `});`,
    ].join('\n'),
  },
  {
    slug: 'yjs',
    filename: 'yjs-signals.ts',
    code: [
      `import { provideYjsDoc, yjsSignal } from '@angular-helpers/yjs';`,
      ``,
      `export const docProviders = [provideYjsDoc('shared-notes')];`,
      ``,
      `const notes = yjsSignal(yMap, { key: 'notes' });`,
    ].join('\n'),
  },
  {
    slug: 'core-state',
    filename: 'core-state.ts',
    code: [
      `import {`,
      `  signalState,`,
      `  patchState,`,
      `  withStorageSync,`,
      `  type DeepSignal,`,
      `} from '@angular-helpers/core/state';`,
      ``,
      `const state = signalState({ theme: 'dark', pagination: { page: 1 } });`,
      `const pagination: DeepSignal<{ page: number }> = state.pagination;`,
      ``,
      `withStorageSync(state, { key: 'app-prefs' });`,
      `patchState(state, { pagination: { page: pagination.page() + 1 } });`,
    ].join('\n'),
  },
  {
    slug: 'security-signal-forms',
    filename: 'security-signal-forms.ts',
    code: [
      `import { signal } from '@angular/core';`,
      `import { form, required } from '@angular/forms/signals';`,
      `import {`,
      `  strongPassword,`,
      `  hibpPassword,`,
      `  safeHtml,`,
      `} from '@angular-helpers/security/signal-forms';`,
      ``,
      `const model = signal({ password: '', bio: '' });`,
      `const signupForm = form(model, (p) => {`,
      `  required(p.password);`,
      `  strongPassword(p.password, { minScore: 3 });`,
      `  hibpPassword(p.password, { debounceMs: 300 });`,
      `  safeHtml(p.bio);`,
      `});`,
    ].join('\n'),
  },
  {
    slug: 'worker-http-realtime',
    filename: 'worker-http-realtime.ts',
    code: [
      `import {`,
      `  WorkerWebSocketClient,`,
      `  WorkerSseClient,`,
      `  attachRealtimeWorker,`,
      `} from '@angular-helpers/worker-http/realtime';`,
      ``,
      `// realtime.worker.ts`,
      `attachRealtimeWorker();`,
      ``,
      `// app.component.ts`,
      `const worker = new Worker(new URL('./realtime.worker', import.meta.url));`,
      `const ws = new WorkerWebSocketClient(worker, { url: 'wss://api.app.dev/ws' });`,
      `const sse = new WorkerSseClient(worker, { url: 'https://api.app.dev/sse' });`,
    ].join('\n'),
  },
  {
    slug: 'schematics',
    filename: 'schematics-cli.sh',
    language: 'bash',
    code: [
      `# One-command onboarding into app.config.ts`,
      `ng add @angular-helpers/schematics`,
      ``,
      `# Generate an SSR-safe Browser Web API wrapper service`,
      `ng g @angular-helpers/schematics:api user-location --api=geolocation`,
      ``,
      `# Generate a zoneless Angular 22 signal store`,
      `ng g @angular-helpers/schematics:signal-store todos --entity=Todo`,
    ].join('\n'),
  },
  {
    slug: 'core-router',
    filename: 'core-router.ts',
    code: [
      `import {`,
      `  injectParams,`,
      `  injectQueryParams,`,
      `  injectFragment,`,
      `} from '@angular-helpers/core/router';`,
      ``,
      `const id = injectParams('id', { transform: Number, defaultValue: 0 });`,
      `const page = injectQueryParams('page', { transform: Number, defaultValue: 1 });`,
      `const section = injectFragment({ defaultValue: 'overview' });`,
    ].join('\n'),
  },
  {
    slug: 'core-rxjs-interop',
    filename: 'core-rxjs-interop.ts',
    code: [
      `import { inject } from '@angular/core';`,
      `import { HttpClient } from '@angular/common/http';`,
      `import { debounceTime, pipe, switchMap } from 'rxjs';`,
      `import { rxMethod, rxMutationSignal } from '@angular-helpers/core/rxjs-interop';`,
      ``,
      `const http = inject(HttpClient);`,
      `const searchItems = rxMethod<string>(`,
      `  pipe(debounceTime(250), switchMap((q) => http.get<string[]>(\`/api?q=\${q}\`))),`,
      `);`,
      `const saveItem = rxMutationSignal((name: string) =>`,
      `  http.post('/api/items', { name }),`,
      `);`,
    ].join('\n'),
  },
  {
    slug: 'openlayers-webgl',
    filename: 'openlayers-webgl.ts',
    code: [
      `import { Component, signal } from '@angular/core';`,
      `import type { Feature } from '@angular-helpers/openlayers/core';`,
      `import {`,
      `  DEFAULT_WEBGL_FLAT_STYLE,`,
      `  OlWebGLVectorLayerComponent,`,
      `} from '@angular-helpers/openlayers/webgl';`,
      ``,
      `@Component({`,
      `  imports: [OlWebGLVectorLayerComponent],`,
      `  template: \`<ol-webgl-vector-layer [features]="pts()" [flatStyle]="style" />\`,`,
      `})`,
      `export class TelemetryLayerComponent {`,
      `  readonly pts = signal<Feature[]>([]);`,
      `  readonly style = { ...DEFAULT_WEBGL_FLAT_STYLE, 'circle-radius': 6 };`,
      `}`,
    ].join('\n'),
  },
  {
    slug: 'schematics-lts-migrations',
    filename: 'schematics-lts-migrations.sh',
    language: 'bash',
    code: [
      `# Angular 20, 21 & 22 LTS automated ng-update migrations`,
      `ng update @angular-helpers/browser-web-apis`,
      `ng update @angular-helpers/storage`,
      `ng update @angular-helpers/security`,
      ``,
      `# Onboard and scaffold zoneless services across Angular 20-22`,
      `ng add @angular-helpers/schematics`,
      `ng generate @angular-helpers/schematics:signal-store todos --entity=Todo`,
    ].join('\n'),
  },
];

function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function buildHtml(card) {
  const highlighted = hljs.highlight(card.code, {
    language: card.language ?? 'typescript',
  }).value;
  const lines = highlighted.split('\n');
  const codeRows = lines
    .map(
      (lineHtml, index) => `
      <div class="code-line">
        <span class="line-no">${index + 1}</span>
        <span class="line-code">${lineHtml || ' '}</span>
      </div>`,
    )
    .join('');

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <style>
      * {
        box-sizing: border-box;
      }

      html,
      body {
        margin: 0;
        padding: 0;
        width: 1200px;
        height: 675px;
        overflow: hidden;
        background: #3a4354;
        display: flex;
        align-items: center;
        justify-content: center;
        font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      }

      .window {
        width: 1088px;
        background: #222731;
        border-radius: 16px;
        border: 1px solid rgba(255, 255, 255, 0.06);
        box-shadow: 0 28px 64px rgba(15, 20, 30, 0.45);
        overflow: hidden;
      }

      .titlebar {
        height: 56px;
        padding: 0 24px;
        display: grid;
        grid-template-columns: 1fr auto 1fr;
        align-items: center;
        background: #222731;
      }

      .dots {
        display: flex;
        align-items: center;
        gap: 11px;
      }

      .dot {
        width: 14px;
        height: 14px;
        border-radius: 999px;
      }

      .dot-red {
        background: #ff5f56;
      }

      .dot-yellow {
        background: #ffbd2e;
      }

      .dot-green {
        background: #27c93f;
      }

      .filename {
        color: #8c96a6;
        font-size: 16px;
        font-weight: 500;
        letter-spacing: 0.01em;
      }

      .code-body {
        padding: 8px 32px 34px 28px;
        font-family: 'JetBrains Mono', 'Fira Code', 'SFMono-Regular', ui-monospace, Menlo, Consolas, monospace;
        font-size: 20px;
        line-height: 1.72;
        color: #abb2bf;
      }

      .code-line {
        display: flex;
        align-items: baseline;
        white-space: pre;
      }

      .line-no {
        width: 42px;
        flex-shrink: 0;
        text-align: right;
        padding-right: 22px;
        color: #5c6677;
        user-select: none;
        font-size: 18px;
      }

      .line-code {
        min-width: 0;
        white-space: pre-wrap;
        word-break: break-word;
      }

      .hljs-keyword,
      .hljs-selector-tag,
      .hljs-literal {
        color: #c678dd;
      }

      .hljs-string,
      .hljs-attr {
        color: #98c379;
      }

      .hljs-title,
      .hljs-title.function_,
      .hljs-function .hljs-title {
        color: #61afef;
      }

      .hljs-built_in,
      .hljs-type,
      .hljs-title.class_ {
        color: #e5c07b;
      }

      .hljs-number,
      .hljs-symbol {
        color: #d19a66;
      }

      .hljs-comment {
        color: #5c6370;
        font-style: italic;
      }

      .hljs-params,
      .hljs-variable,
      .hljs-punctuation {
        color: #abb2bf;
      }
    </style>
  </head>
  <body>
    <div class="window">
      <div class="titlebar">
        <div class="dots">
          <span class="dot dot-red"></span>
          <span class="dot dot-yellow"></span>
          <span class="dot dot-green"></span>
        </div>
        <div class="filename">${escapeHtml(card.filename)}</div>
        <div></div>
      </div>
      <div class="code-body">${codeRows}</div>
    </div>
  </body>
</html>`;
}

async function launchBrowser() {
  const envExecutable = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH'];
  if (envExecutable && fs.existsSync(envExecutable)) {
    return chromium.launch({ executablePath: envExecutable, args: ['--no-sandbox'] });
  }

  try {
    return await chromium.launch();
  } catch (error) {
    const systemChromeCandidates = [
      '/usr/bin/google-chrome',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
    ];
    for (const candidate of systemChromeCandidates) {
      if (fs.existsSync(candidate)) {
        return chromium.launch({ executablePath: candidate, args: ['--no-sandbox'] });
      }
    }
    throw error;
  }
}

async function main() {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const browser = await launchBrowser();
  try {
    const context = await browser.newContext({
      viewport: { width: 1200, height: 675 },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();

    for (const card of CARDS) {
      await page.setContent(buildHtml(card), { waitUntil: 'load' });
      const outPath = path.join(OUTPUT_DIR, `${card.slug}.png`);
      await page.screenshot({ path: outPath, type: 'png' });
      console.log(`Generated ${path.relative(process.cwd(), outPath)}`);
    }
  } finally {
    await browser.close();
  }
}

const isDirectExecution =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
