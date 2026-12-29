#!/usr/bin/env node
/* oxlint-disable no-console */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseDocsRoutes } from './generate-feeds.mjs';
import { PUBLISHED_PACKAGES, PUBLISHED_PACKAGE_SET } from './lib/published-packages.mjs';

const ROOT_DIR = process.cwd();
const PUBLIC_DIR = path.resolve(ROOT_DIR, 'apps/web/public');
const BASE_URL = 'https://gaspar1992.github.io/angular-helpers';
const DOCS_NAV_REL_PATH = 'apps/web/src/app/docs/config/docs-nav.data.ts';

const PACKAGE_METADATA = {
  core: {
    title: 'Core',
    summary:
      'Essential reactive signal primitives (debouncedSignal, throttledSignal, timerSignal, previousSignal, signalMethod, mutationSignal, historySignal, selectSignal, Pausable/createPausable), DI utilities (assertInjector, createInjectionToken), lightweight @angular-helpers/core/state (signalState, patchState, withStorageSync), @angular-helpers/core/router, @angular-helpers/core/rxjs-interop, SSR-safe platform detection, ErrorBoundary reporting, and reusable Web Worker pools.',
  },
  'browser-web-apis': {
    title: 'Browser Web APIs',
    summary:
      'Reactive Angular 22 Signals wrapping standard browser APIs (ResizeObserver, IntersectionObserver, MutationObserver, Geolocation, Clipboard, BroadcastChannel, injectActiveElement, injectClickOutside, injectElementBounding, injectEventListener, injectWindowSize, injectMediaQuery, injectMousePosition, injectWindowScroll, injectDocumentTitle, injectPermissionState, etc.) with native Signal<ElementRef | Element> support, Pausable controls, and /a11y LiveAnnouncerService.',
  },
  storage: {
    title: 'Storage',
    summary:
      'Reactive storage persistence integrating with Angular 22 resource() API (storageResource, persistedResource, injectStorageResource), supporting IndexedDB, LocalStorage, Cache API, SSR transferState hydration, AES-GCM encryption, TOON compression, and dedicated /entity-store, /offline-sync, /transports, and /worker entry points.',
  },
  security: {
    title: 'Security',
    summary:
      'ReDoS prevention offloading regular expression testing to reusable Web Worker pools with timeouts, WebCrypto API helpers (AES-GCM, HMAC signing), encrypted storage, and reactive /forms and /signal-forms security validators.',
  },
  'worker-http': {
    title: 'Worker HTTP',
    summary:
      'Off-main-thread HTTP execution via Web Workers and SharedWorkers with workerHttpResource, zero-copy Transferable ArrayBuffers, offline sync queue, client-side caching, cryptographic request signing, TOON serialization, and realtime WebSocket/SSE clients.',
  },
  openlayers: {
    title: 'OpenLayers',
    summary:
      'Zoneless reactive Angular components, directives, and signal bindings for OpenLayers interactive maps across modular entry points (/core, /layers, /webgl, /controls, /interactions, /overlays, /testing).',
  },
  testing: {
    title: 'Testing',
    summary:
      'Deterministic headless browser mocks (setupHeadlessBrowserMocks, ResizeObserver, IntersectionObserver, BroadcastChannel, WebCrypto, Canvas2D) and Angular Zoneless/Signal testing utilities (render, flushEffects).',
  },
  yjs: {
    title: 'Yjs',
    summary:
      'Real-time collaborative state management binding Yjs CRDTs directly to Angular Signals with dedicated /awareness, /indexeddb, and /websocket entry points.',
  },
  ai: {
    title: 'AI',
    summary:
      'Unified browser-native AI utilities for Angular 20–22: Chrome Prompt API (window.LanguageModel), pluggable fallback providers, shared DI tool registry (AiToolRegistry, defineAiTool), and Angular 22 WebMCP tool bridging (@angular-helpers/ai/webmcp).',
  },
  schematics: {
    title: 'Schematics',
    summary:
      'Angular CLI schematics for ng-add onboarding, typed Browser Web API wrapper services, zoneless Angular 20-22 signal stores, and automated ng-update migrations.',
  },
};

function getDocumentedOverviewRoutes(rootDir) {
  const docsNavPath = path.resolve(rootDir, DOCS_NAV_REL_PATH);
  if (!fs.existsSync(docsNavPath)) {
    return new Set();
  }
  const source = fs.readFileSync(docsNavPath, 'utf8');
  const { overviewRoutes } = parseDocsRoutes(source);
  return new Set(overviewRoutes);
}

export function discoverWorkspacePackages(rootDir = ROOT_DIR) {
  const libsDir = path.resolve(rootDir, 'libs');
  if (!fs.existsSync(libsDir)) {
    return [];
  }

  const documentedOverviewRoutes = getDocumentedOverviewRoutes(rootDir);

  const pkgDirs = fs
    .readdirSync(libsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  const discovered = [];

  for (const id of pkgDirs) {
    if (!PUBLISHED_PACKAGE_SET.has(id)) {
      continue;
    }

    if (!documentedOverviewRoutes.has(`/docs/${id}`)) {
      continue;
    }

    const pkgJsonPath = path.join(libsDir, id, 'package.json');
    if (!fs.existsSync(pkgJsonPath)) {
      continue;
    }

    const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
    if (pkgJson.private === true || typeof pkgJson.name !== 'string') {
      continue;
    }

    const secondaryEntryPoints = [];
    const subEntries = fs
      .readdirSync(path.join(libsDir, id), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();

    for (const sub of subEntries) {
      const ngPkgPath = path.join(libsDir, id, sub, 'ng-package.json');
      if (!fs.existsSync(ngPkgPath)) {
        continue;
      }

      const ngPkg = JSON.parse(fs.readFileSync(ngPkgPath, 'utf8'));
      const entryFileRel = ngPkg?.lib?.entryFile ?? 'src/index.ts';
      const entryFileAbs = path.resolve(path.join(libsDir, id, sub), entryFileRel);

      secondaryEntryPoints.push({
        subpath: sub,
        importPath: `${pkgJson.name}/${sub}`,
        entryFile: path.relative(rootDir, entryFileAbs).replace(/\\/g, '/'),
      });
    }

    const existing = PACKAGES.find((p) => p.id === id);
    const meta = PACKAGE_METADATA[id];

    discovered.push({
      id,
      name: pkgJson.name,
      version: pkgJson.version ?? '0.0.0',
      title: meta?.title ?? existing?.title ?? id,
      summary: meta?.summary ?? pkgJson.description ?? existing?.summary ?? '',
      docsUrl: `${BASE_URL}/docs/${id}`,
      readmePath: `libs/${id}/README.md`,
      canonicalCode: existing?.canonicalCode ?? '',
      secondaryEntryPoints,
    });
  }

  // Preserve canonical ordering from PUBLISHED_PACKAGES
  const orderIndex = new Map(PUBLISHED_PACKAGES.map((pkgId, idx) => [pkgId, idx]));
  discovered.sort((a, b) => {
    const ai = orderIndex.has(a.id) ? orderIndex.get(a.id) : Number.MAX_SAFE_INTEGER;
    const bi = orderIndex.has(b.id) ? orderIndex.get(b.id) : Number.MAX_SAFE_INTEGER;
    return ai !== bi ? ai - bi : a.id.localeCompare(b.id);
  });

  return discovered;
}

const PACKAGES = [
  {
    id: 'core',
    name: '@angular-helpers/core',
    title: 'Core',
    summary:
      'Essential reactive signal primitives (debouncedSignal, throttledSignal, timerSignal, previousSignal, signalMethod, mutationSignal, historySignal, selectSignal), DI utilities (assertInjector, createInjectionToken), lightweight @angular-helpers/core/state (signalState, patchState, withStorageSync), SSR-safe platform detection, ErrorBoundary reporting, and reusable Web Worker pools.',
    docsUrl: 'https://gaspar1992.github.io/angular-helpers/docs/core',
    readmePath: 'libs/core/README.md',
    canonicalCode: `import { Component, signal } from '@angular/core';
import {
  debouncedSignal,
  timerSignal,
  mutationSignal,
  injectPlatform,
  injectErrorBoundaryReporter,
  injectWorkerPool,
} from '@angular-helpers/core';
import { signalState, patchState, withStorageSync } from '@angular-helpers/core/state';

@Component({
  selector: 'app-search-box',
  template: \`
    <input (input)="onInput($event)" placeholder="Search..." />
    <p>Debounced query: {{ debouncedQuery() }}</p>
    <p>Persisted filter: {{ filters.query() }}</p>
    <p>Timer count: {{ timer() }}</p>
  \`,
})
export class SearchBoxComponent {
  private readonly platform = injectPlatform();
  // Propagates errors to the nearest ERROR_BOUNDARY provider, falling back to ErrorHandler
  private readonly reportError = injectErrorBoundaryReporter();
  // WorkerPool with round-robin dispatch, terminated automatically via DestroyRef
  private readonly pool = injectWorkerPool(new URL('./search.worker', import.meta.url));

  readonly query = signal('');
  readonly debouncedQuery = debouncedSignal(this.query, 300);
  readonly timer = timerSignal(1000);
  readonly filters = signalState({ query: '', page: 1 });
  readonly sync = withStorageSync(this.filters, { key: 'search-filters' });
  readonly saveSearch = mutationSignal(async (term: string) => ({ term }));

  onInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.query.set(value);
    patchState(this.filters, { query: value, page: 1 });
  }

  async index(payload: ArrayBuffer): Promise<void> {
    try {
      await this.pool.execute('index', payload, { timeoutMs: 5000, transfer: [payload] });
    } catch (error) {
      this.reportError(error);
    }
  }
}`,
  },
  {
    id: 'browser-web-apis',
    name: '@angular-helpers/browser-web-apis',
    title: 'Browser Web APIs',
    summary:
      'Reactive Angular 22 Signals wrapping standard browser APIs (ResizeObserver, IntersectionObserver, MutationObserver, Geolocation, Clipboard, BroadcastChannel, etc.) with native Signal<ElementRef | Element> support and debouncing/throttling.',
    docsUrl: 'https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis',
    readmePath: 'libs/browser-web-apis/README.md',
    canonicalCode: `import { Component, viewChild, ElementRef } from '@angular/core';
import { injectResizeObserver, injectIntersectionObserver, injectClipboard } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-responsive-box',
  template: \`
    <div #box class="box">
      <p>Width: {{ resize().contentRect?.width }}px</p>
      <p>In View: {{ intersection().isIntersecting }}</p>
      <button (click)="copyText()">Copy Box Stats</button>
    </div>
  \`,
})
export class ResponsiveBoxComponent {
  readonly boxRef = viewChild<ElementRef<HTMLDivElement>>('box');
  readonly resize = injectResizeObserver(this.boxRef, { debounceMs: 100 });
  readonly intersection = injectIntersectionObserver(this.boxRef, { threshold: 0.5 });
  private readonly clipboard = injectClipboard();

  async copyText(): Promise<void> {
    await this.clipboard.writeText(\`Box width: \${this.resize().contentRect?.width}px\`);
  }
}`,
  },
  {
    id: 'storage',
    name: '@angular-helpers/storage',
    title: 'Storage',
    summary:
      'Reactive storage persistence integrating with Angular 22 resource() API (storageResource, persistedResource, injectStorageResource), supporting IndexedDB, LocalStorage, MemoryStorageDriver, SSR transferState hydration, optimistic updates with linkedSignal, and multi-tab synchronization.',
    docsUrl: 'https://gaspar1992.github.io/angular-helpers/docs/storage',
    readmePath: 'libs/storage/README.md',
    canonicalCode: `import { Component } from '@angular/core';
import { storageResource } from '@angular-helpers/storage';

interface UserSettings {
  theme: 'dark' | 'light';
  fontSize: number;
}

@Component({
  selector: 'app-user-preferences',
  template: \`
    @if (settings.isLoading()) {
      <p>Loading preferences...</p>
    } @else {
      <p>Active Theme: {{ settings.value()?.theme }}</p>
      <button (click)="toggleTheme()">Toggle Theme</button>
    }
  \`,
})
export class UserPreferencesComponent {
  readonly settings = storageResource<UserSettings>({
    key: 'user-settings-key',
    defaultValue: { theme: 'dark', fontSize: 14 },
    storageType: 'indexeddb',
    strategy: 'stale-while-revalidate',
    transferState: true,
    loader: async ({ abortSignal }) => {
      const response = await fetch('/api/settings', { signal: abortSignal });
      return response.json() as Promise<UserSettings>;
    },
  });

  toggleTheme(): void {
    const current = this.settings.value();
    if (!current) return;
    void this.settings.update((prev) => ({
      ...prev,
      theme: prev?.theme === 'dark' ? 'light' : 'dark',
    }));
  }
}`,
  },
  {
    id: 'security',
    name: '@angular-helpers/security',
    title: 'Security',
    summary:
      'ReDoS prevention offloading regular expression testing to reusable Web Worker pools with timeouts, WebCrypto API helpers (AES encryption, HMAC signing), and reactive security validators.',
    docsUrl: 'https://gaspar1992.github.io/angular-helpers/docs/security',
    readmePath: 'libs/security/README.md',
    canonicalCode: `import { Component, inject, signal } from '@angular/core';
import { RegexSecurityService, WebCryptoService } from '@angular-helpers/security';

@Component({
  selector: 'app-safe-validator',
  template: \`
    <button (click)="validateInput()">Validate Safely</button>
    <p>Validation result: {{ result() }}</p>
  \`,
})
export class SafeValidatorComponent {
  private readonly regexSec = inject(RegexSecurityService);
  private readonly crypto = inject(WebCryptoService);
  readonly result = signal<string>('');

  async validateInput(): Promise<void> {
    const check = await this.regexSec.testRegex('^(a+)+$', 'aaaaaaaaaaaaaaaaaaaaa!', { timeout: 2000 });
    if (check.timeout) {
      this.result.set('ReDoS attempt blocked by worker timeout');
    } else {
      this.result.set(check.match ? 'Valid match' : 'No match');
    }
  }
}`,
  },
  {
    id: 'worker-http',
    name: '@angular-helpers/worker-http',
    title: 'Worker HTTP',
    summary:
      'Off-main-thread HTTP execution via Web Workers and SharedWorkers with workerHttpResource, zero-copy Transferable ArrayBuffers, offline sync queue, client-side caching, and cryptographic request signing.',
    docsUrl: 'https://gaspar1992.github.io/angular-helpers/docs/worker-http',
    readmePath: 'libs/worker-http/README.md',
    canonicalCode: `import { ApplicationConfig } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import {
  provideWorkerHttpClient,
  withWorkerConfigs,
  withWorkerRoutes,
  workerHttpResource,
} from '@angular-helpers/worker-http/backend';

export const appConfig: ApplicationConfig = {
  providers: [
    provideHttpClient(),
    provideWorkerHttpClient(
      withWorkerConfigs([
        {
          id: 'api-worker',
          workerUrl: new URL('../workers/http-api.worker.js', import.meta.url),
          transferDetection: 'auto', // Zero-copy ArrayBuffer / TypedArray IPC
        },
      ]),
      withWorkerRoutes([{ pattern: /\\/api\\/.*/, worker: 'api-worker' }]),
    ),
  ],
};

// Reactive resource routed through the worker HTTP backend:
// readonly users = workerHttpResource<User[]>('/api/users', { worker: 'api-worker', timeout: 5000 });`,
  },
  {
    id: 'openlayers',
    name: '@angular-helpers/openlayers',
    title: 'OpenLayers',
    summary:
      'Zoneless reactive Angular components, directives, and signal bindings for OpenLayers interactive maps, layers, controls, and vector overlays.',
    docsUrl: 'https://gaspar1992.github.io/angular-helpers/docs/openlayers',
    readmePath: 'libs/openlayers/README.md',
    canonicalCode: `import { Component } from '@angular/core';
import { OlMapComponent } from '@angular-helpers/openlayers/core';
import { OlTileLayerComponent } from '@angular-helpers/openlayers/layers';

@Component({
  selector: 'app-interactive-map',
  imports: [OlMapComponent, OlTileLayerComponent],
  template: \`
    <ol-map [center]="[0, 0]" [zoom]="4" class="map-container block w-full h-[500px]">
      <ol-tile-layer source="osm" />
    </ol-map>
  \`,
})
export class InteractiveMapComponent {}`,
  },
  {
    id: 'testing',
    name: '@angular-helpers/testing',
    title: 'Testing',
    summary:
      'Deterministic headless browser mocks (setupHeadlessBrowserMocks, ResizeObserver, IntersectionObserver, BroadcastChannel, WebCrypto, Canvas2D) and Angular Zoneless/Signal testing utilities.',
    docsUrl: 'https://gaspar1992.github.io/angular-helpers/docs/testing',
    readmePath: 'libs/testing/README.md',
    canonicalCode: `import { describe, it, expect } from 'vitest';
import { setupHeadlessBrowserMocks } from '@angular-helpers/testing';

describe('MyComponent', () => {
  // Installs safe ResizeObserver, IntersectionObserver, WebCrypto, BroadcastChannel mocks
  setupHeadlessBrowserMocks();

  it('renders and responds to observers deterministically', () => {
    expect(globalThis.ResizeObserver).toBeDefined();
    expect(globalThis.crypto.subtle).toBeDefined();
  });
});`,
  },
  {
    id: 'yjs',
    name: '@angular-helpers/yjs',
    title: 'Yjs',
    summary:
      'Real-time collaborative state management binding Yjs CRDTs directly to Angular Signals with automatic synchronization.',
    docsUrl: 'https://gaspar1992.github.io/angular-helpers/docs/yjs',
    readmePath: 'libs/yjs/README.md',
    canonicalCode: `import { Component, inject } from '@angular/core';
import { YjsDocService, yjsSignal } from '@angular-helpers/yjs';

@Component({
  selector: 'app-collaborative-editor',
  template: \`
    <input [value]="title()" (input)="title.set($any($event.target).value)" />
    <p>Title: {{ title() }}</p>
  \`,
})
export class CollaborativeEditorComponent {
  private readonly yjsDoc = inject(YjsDocService);
  readonly title = yjsSignal<string>(this.yjsDoc.getMap('settings'), {
    key: 'title',
    initialValue: 'Default Title',
  });
}`,
  },
  {
    id: 'schematics',
    name: '@angular-helpers/schematics',
    title: 'Schematics',
    summary:
      'Angular CLI schematics for ng-add onboarding, typed Browser Web API wrapper services, and zoneless Angular 22 signal stores.',
    docsUrl: 'https://gaspar1992.github.io/angular-helpers/docs/schematics',
    readmePath: 'libs/schematics/README.md',
    canonicalCode: `// Install and wire @angular-helpers/browser-web-apis:
// ng add @angular-helpers/schematics
// ng generate @angular-helpers/schematics:api-service user-location --api=geolocation
// ng generate @angular-helpers/schematics:signal-store todos --entity=Todo`,
  },
];

export function generateLlmsTxt(rootDir = ROOT_DIR) {
  const packages = discoverWorkspacePackages(rootDir);
  const allSecondary = packages.flatMap((pkg) => pkg.secondaryEntryPoints);

  let content = `# @angular-helpers

> Open Source Angular 20-22+ libraries for Signals, Zoneless reactivity, Web Browser APIs, SSR-safety, Cryptography, Reactive Storage, OpenLayers GIS, Yjs CRDT, Web Workers, and Angular CLI Schematics.

@angular-helpers is a modular suite of ${packages.length} lightweight, high-performance libraries with ${allSecondary.length} secondary entry points built specifically for modern Angular (v20-v22+ LTS). Every package is designed around Angular Signals, functional dependency injection (\`inject()\`), \`DestroyRef\` lifecycle teardown, strict SSR graceful degradation, and zero unnecessary RxJS dependencies.

## Packages (${packages.length} Primary Packages, ${allSecondary.length} Secondary Entry Points)

`;

  for (const pkg of packages) {
    content += `- [${pkg.title} (\`${pkg.name}\`)](${pkg.docsUrl}): ${pkg.summary}\n`;
    if (pkg.secondaryEntryPoints.length > 0) {
      const subList = pkg.secondaryEntryPoints.map((ep) => `\`${ep.importPath}\``).join(', ');
      content += `  - Secondary entry points: ${subList}\n`;
    }
  }

  content += `
## Interactive Demos, Blog & Feeds

- [Interactive Demos](${BASE_URL}/demo): Live interactive playgrounds for Browser Web APIs, Security, Storage, Worker HTTP, OpenLayers, Yjs, Core, Testing, and Schematics.
- [Engineering Blog](${BASE_URL}/blog): Release notes, architecture deep-dives, migration guides, and Angular 20-22 LTS spotlights.
- [RSS Feed](${BASE_URL}/rss.xml): Subscribe to new @angular-helpers articles and release announcements.

## Technical Specifications & Documentation

- [Full API Specification & Canonical Code](${BASE_URL}/llms-full.txt): Comprehensive API signatures, all ${allSecondary.length} secondary entry points, TypeScript interfaces, and canonical Angular 22 examples for all ${packages.length} packages.
- [GitHub Repository](https://github.com/Gaspar1992/angular-helpers): Source code, issues, and contributions.
- [Online Documentation](${BASE_URL}): Live interactive documentation and API reference.
`;

  return content;
}

export function generateLlmsFullTxt(rootDir = ROOT_DIR) {
  const packages = discoverWorkspacePackages(rootDir);
  const allSecondary = packages.flatMap((pkg) => pkg.secondaryEntryPoints);

  let content = `# @angular-helpers — Full Technical Reference for AI Agents

> Complete API reference, all ${packages.length} primary packages, all ${allSecondary.length} secondary entry points, function signatures, TypeScript types, and canonical usage examples for @angular-helpers in Angular 20-22+.

## Site & Discovery Links

- Documentation Home: ${BASE_URL}
- Interactive Demos: ${BASE_URL}/demo
- Engineering Blog: ${BASE_URL}/blog
- RSS Feed: ${BASE_URL}/rss.xml
- Compact Index: ${BASE_URL}/llms.txt

---

## Architectural Rules for Code Generation (Angular 20-22+)
When generating code with @angular-helpers, adhere to the following standards:
1. **Zoneless & Signal-First**: Local and derived state must use Angular Signals (\`signal\`, \`computed\`, \`linkedSignal\`, \`resource\`). Avoid RxJS except for Angular HTTP interceptor pipelines or external stream bridging (via \`@angular-helpers/core/rxjs-interop\`).
2. **Functional Dependency Injection**: Use \`inject(Service)\` rather than constructor-based injection.
3. **Standalone Components**: All components are standalone by default in Angular v20+. Do NOT specify \`standalone: true\` in component decorators.
4. **Lifecycle Teardown**: Use \`DestroyRef.onDestroy()\` instead of \`ngOnDestroy()\` when managing cleanups.
5. **SSR Safety**: All browser web APIs must safely degrade in Server-Side Rendering (Node.js) environments using \`PLATFORM_ID\` / \`injectPlatform()\`.
6. **Zero Any**: Strict TypeScript typing with explicit return types on public API exports.
7. **Secondary Entry Points**: Always import specialized features (e.g., \`@angular-helpers/openlayers/webgl\`, \`@angular-helpers/core/router\`, \`@angular-helpers/core/rxjs-interop\`, \`@angular-helpers/core/state\`) from their dedicated secondary entry point for optimal tree-shaking.

---

## Complete Secondary Entry Point Index (${allSecondary.length} Entry Points)

`;

  for (const pkg of packages) {
    if (pkg.secondaryEntryPoints.length === 0) continue;
    for (const ep of pkg.secondaryEntryPoints) {
      content += `- \`${ep.importPath}\` (source: \`${ep.entryFile}\`)\n`;
    }
  }

  content += '\n---\n\n';

  for (const pkg of packages) {
    content += `## ${pkg.name} (\`${pkg.id}\` · v${pkg.version})\n\n`;
    content += `**Documentation:** ${pkg.docsUrl}\n\n`;
    content += `**Summary:** ${pkg.summary}\n\n`;

    if (pkg.secondaryEntryPoints.length > 0) {
      content += `### Secondary Entry Points\n\n`;
      for (const ep of pkg.secondaryEntryPoints) {
        content += `- \`${ep.importPath}\` (\`${ep.entryFile}\`)\n`;
      }
      content += '\n';
    }

    // Include README excerpt if available
    const readmeFile = path.resolve(rootDir, pkg.readmePath);
    if (fs.existsSync(readmeFile)) {
      const readmeRaw = fs.readFileSync(readmeFile, 'utf8');
      // Extract brief API overview from README if present
      const featuresMatch = readmeRaw.match(/## Features([\s\S]*?)(## |$)/);
      if (featuresMatch) {
        content += `### Key Features\n${featuresMatch[1].trim()}\n\n`;
      }
    }

    if (pkg.canonicalCode) {
      content += `### Canonical Usage Example (Angular 22)\n\n\`\`\`typescript\n${pkg.canonicalCode}\n\`\`\`\n\n`;
    }
    content += `---\n\n`;
  }

  return content;
}

function writeFileIfChanged(filePath, content) {
  const existing = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null;
  if (existing === content) {
    return false;
  }
  fs.writeFileSync(filePath, content, 'utf8');
  return true;
}

function main() {
  if (!fs.existsSync(PUBLIC_DIR)) {
    fs.mkdirSync(PUBLIC_DIR, { recursive: true });
  }

  const llmsTxtPath = path.resolve(PUBLIC_DIR, 'llms.txt');
  const llmsFullTxtPath = path.resolve(PUBLIC_DIR, 'llms-full.txt');

  console.log('📝 Generating llms.txt and llms-full.txt...');

  const llmsTxtContent = generateLlmsTxt();
  if (writeFileIfChanged(llmsTxtPath, llmsTxtContent)) {
    console.log(`✅ Generated ${llmsTxtPath} (${Buffer.byteLength(llmsTxtContent)} bytes)`);
  } else {
    console.log(`✅ ${llmsTxtPath} is already up to date`);
  }

  const llmsFullTxtContent = generateLlmsFullTxt();
  if (writeFileIfChanged(llmsFullTxtPath, llmsFullTxtContent)) {
    console.log(`✅ Generated ${llmsFullTxtPath} (${Buffer.byteLength(llmsFullTxtContent)} bytes)`);
  } else {
    console.log(`✅ ${llmsFullTxtPath} is already up to date`);
  }
}

const isDirectExecution =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  main();
}
