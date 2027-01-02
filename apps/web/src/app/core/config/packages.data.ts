import { DOCUMENTED_API_COUNTS, INJECT_FN_COUNT, SERVICE_COUNT } from './packages.generated';
import { formatInstallCommand } from './release-channel';

export interface PackageInfo {
  icon: string;
  name: string;
  title?: string;
  npmPackage: string;
  tagline: string;
  description: string;
  highlights: string[];
  highlightsLabel: string;
  installCmd: string;
  docsLink: string;
  demoLink: string | null;
  badge: string | null;
  tags?: string[];
  promise: 'lightweight' | 'robust' | 'performance';
  serviceCount?: number;
}

export const PACKAGES: readonly PackageInfo[] = [
  {
    icon: '🌐',
    name: 'browser-web-apis',
    title: 'Browser Web APIs',
    npmPackage: '@angular-helpers/browser-web-apis',
    tagline: `${SERVICE_COUNT} typed Angular services for the browser. One provider.`,
    description: `${SERVICE_COUNT} typed Angular services covering Camera, Geolocation, Storage, WebSocket, WebLocks, StorageManager, Compression, EyeDropper, IdleDetector, and ${SERVICE_COUNT - 9} more. Plus ${INJECT_FN_COUNT} signal-based inject() primitives.`,
    highlights: [
      'Geolocation · Camera · MediaDevices · MediaRecorder',
      'WebSocket · WebWorker · ServerSentEvents · BroadcastChannel',
      'Clipboard · Notifications · WebStorage · FileSystemAccess',
      `WebLocks · StorageManager · Compression · Gamepad · +${SERVICE_COUNT - 16} more`,
      'Dedicated /a11y entry point (LiveAnnouncerService) & BrowserApiError',
    ],
    highlightsLabel: 'Included services',
    installCmd: 'ng add @angular-helpers/browser-web-apis',
    docsLink: '/docs/browser-web-apis',
    demoLink: '/demo/browser-apis',
    badge: null,
    tags: [`${SERVICE_COUNT} services`, 'Signals'],
    promise: 'lightweight',
    serviceCount: DOCUMENTED_API_COUNTS['browser-web-apis'],
  },
  {
    icon: '🛡️',
    name: 'security',
    title: 'Security Utilities',
    npmPackage: '@angular-helpers/security',
    tagline: 'Worker-isolated, ReDoS-safe security primitives.',
    description:
      'ReDoS-safe regex execution in Web Workers, WebCrypto utilities (AES-GCM, HMAC), encrypted storage, input sanitization, and password strength evaluation.',
    highlights: [
      'Worker-isolated regex with timeout protection',
      'provideSecurity(with*()): 14 composable tree-shakable helpers, injectSessionIdle() & injectRateLimiter()',
      'WebCrypto: AES-GCM, HMAC-SHA256/384/512, hashing',
      'SecureStorage: encrypted localStorage/sessionStorage',
      'InputSanitizer: XSS prevention, URL validation',
      'PasswordStrength: entropy-based scoring',
    ],
    highlightsLabel: 'Security features',
    installCmd: 'ng add @angular-helpers/security',
    docsLink: '/docs/security',
    demoLink: '/demo/security',
    badge: null,
    tags: ['ReDoS Prevention', 'Crypto'],
    promise: 'robust',
    serviceCount: DOCUMENTED_API_COUNTS.security,
  },
  {
    icon: '🚀',
    name: 'worker-http',
    title: 'Worker HTTP',
    npmPackage: '@angular-helpers/worker-http',
    tagline: 'HTTP off the main thread. Non-blocking by design.',
    description:
      'Move HTTP requests off the main thread. Typed RPC bridge, worker-side interceptor pipelines (retry, cache, HMAC signing, rate limit), and pluggable serialization.',
    highlights: [
      'Off-main-thread HTTP with typed RPC bridge',
      '7 built-in interceptors (retry, cache, HMAC, etc.)',
      '3 serialization strategies (structured clone, seroval, auto)',
      'WebCrypto HMAC/AES utilities',
    ],
    highlightsLabel: 'Worker HTTP features',
    installCmd: 'ng add @angular-helpers/worker-http',
    docsLink: '/docs/worker-http',
    demoLink: '/demo/worker-http',
    badge: null,
    tags: ['Web Workers', 'Performance'],
    promise: 'performance',
    serviceCount: DOCUMENTED_API_COUNTS['worker-http'],
  },
  {
    icon: '💾',
    name: 'storage',
    title: 'Storage & Persistence',
    npmPackage: '@angular-helpers/storage',
    tagline: 'High-performance, reactive, secure, and compressed storage primitives.',
    description:
      'Dynamic multi-transport storage (WebStorage, IndexedDB, CacheAPI) with dynamic AES-GCM client-side encryption and dynamic binary compression. Surgically reactive Freeze-on-Write Entity management.',
    highlights: [
      'Composable provideStorage(withWebStorage(), withIndexedDB(), withCacheApi(), withWorker(), withCrypto(), withToon())',
      'Dedicated entry points: /entity-store, /offline-sync, and /transports',
      'injectStorageSignal: Reactive Signal backed by async L2 storage',
      'injectEntityStore: Freeze-on-Write entities with lazy versioned signals & WeakRef tracking',
      'Worker-isolated storage: offload serialization & crypto off main thread',
    ],
    highlightsLabel: 'Storage features',
    installCmd: 'ng add @angular-helpers/storage',
    docsLink: '/docs/storage',
    demoLink: '/demo/storage',
    badge: null,
    tags: ['Offline First', 'AES-GCM'],
    promise: 'performance',
    serviceCount: DOCUMENTED_API_COUNTS.storage,
  },
  {
    icon: '🗺️',
    name: 'openlayers',
    title: 'OpenLayers',
    npmPackage: '@angular-helpers/openlayers',
    tagline: 'Modern Angular wrapper for OpenLayers. Standalone, signal-first, modular.',
    description:
      'Standalone components and signal-based services for OpenLayers. Modular secondary entry points (core, layers, controls, interactions) so you only pay for what you use. Zoneless-safe by design.',
    highlights: [
      'OlMapComponent with reactive [center] / [zoom] inputs',
      'Tile, Vector, and Image layers with declarative <ol-marker>, <ol-polyline>, <ol-polygon>, and <ol-circle> features',
      'Geodesic geometry helpers: Ellipses, Sectors, Donuts',
      'Built-in controls: Zoom, Attribution, Scale, Fullscreen, Rotate, Layer Switcher',
      'Runs OL operations outside NgZone — no change detection storms',
    ],
    highlightsLabel: 'Map features',
    installCmd: 'ng add @angular-helpers/openlayers',
    docsLink: '/docs/openlayers',
    demoLink: '/demo/openlayers',
    badge: null,
    tags: ['GIS', 'Maps'],
    promise: 'lightweight',
    serviceCount: DOCUMENTED_API_COUNTS.openlayers,
  },
  {
    icon: '🔄',
    name: 'yjs',
    title: 'Yjs CRDT',
    npmPackage: '@angular-helpers/yjs',
    tagline: 'Bidirectional Angular Signal bindings for Yjs CRDT real-time collaborative state.',
    description:
      'Seamlessly connect Angular WritableSignals with Yjs shared types (Y.Map, Y.Array, Y.Text). Features UndoManager stack signals, presence awareness, WebSockets provider, and IndexedDB offline hydration.',
    highlights: [
      'yjsSignal: Bidirectional WritableSignal adapter for Y.Map, Y.Array, Y.Text',
      'injectYjsUndoManager: Undo/Redo stack signals for buttons and shortcuts',
      'injectYjsAwareness: Real-time user presence, avatars, and cursor tracking',
      'injectYjsWebsocket & injectYjsIndexeddb: Network and offline persistence',
    ],
    highlightsLabel: 'Yjs features',
    installCmd: 'ng add @angular-helpers/yjs',
    docsLink: '/docs/yjs',
    demoLink: '/demo/yjs',
    badge: 'NEW',
    tags: ['CRDT', 'Signals'],
    promise: 'performance',
    serviceCount: DOCUMENTED_API_COUNTS.yjs,
  },
  {
    icon: '✨',
    name: 'ai',
    title: 'AI Utilities',
    npmPackage: '@angular-helpers/ai',
    tagline:
      'Browser-native Prompt API, streaming providers, W3C tasks, RAG, MCP, WebGPU, Google ADK SSR, AI forms, testing harness, and Angular 22 WebMCP.',
    description:
      'Unified browser-native AI utilities for Angular 20–22 across eleven entry points: root Prompt API, routing, and agents (.), built-in streaming providers (/providers), W3C task primitives (/tasks), TestBed harness (/testing), Angular 22 WebMCP tool bridging (/webmcp), remote MCP client (/mcp), Google ADK SSR handlers (/adk), AI form helpers (/forms), RAG & embeddings (/rag), local WebGPU inference (/webgpu), and shared schema/abort utilities (/utils).',
    highlights: [
      'Root (.): injectLanguageModel(), injectChat(), injectStructuredObject(), injectAiAgent(), aiResource(), and AiToolRegistry',
      '@angular-helpers/ai/providers & /webgpu: zero-dependency OpenAI, Gemini, Anthropic, Ollama, HTTP proxy, and ADK proxy drivers plus local WebGPU inference',
      '@angular-helpers/ai/tasks & /testing: W3C Built-in AI task primitives with prompt fallback and provideAiTesting() / AiTestingController',
      '@angular-helpers/ai/adk, /forms & /rag: Node/SSR Google ADK handlers, AI form helpers, and tree-shakeable RAG & embeddings',
      '@angular-helpers/ai/webmcp, /mcp & /utils: Angular 22+ WebMCP bridging, remote MCP client, and shared schema/abort utilities',
    ],
    highlightsLabel: 'AI capabilities',
    installCmd: formatInstallCommand('@angular-helpers/ai', 'ng add'),
    docsLink: '/docs/ai',
    demoLink: '/demo/ai',
    badge: 'NEW',
    tags: ['Prompt API', 'WebMCP', 'Signals'],
    promise: 'lightweight',
    serviceCount: DOCUMENTED_API_COUNTS.ai,
  },
  {
    icon: '⚡',
    name: 'core',
    title: 'Core Foundation',
    npmPackage: '@angular-helpers/core',
    tagline: 'Injection context utilities, worker pools, and SSR platform detection.',
    description:
      'The foundational core of the Angular Helpers ecosystem. Provides type-safe worker pooling with DI lifecycle management, SSR-safe platform tokens, and injection context assertions.',
    highlights: [
      'injectWorkerPool: Multi-threaded worker pool with DI lifecycle',
      'previousSignal() & debouncedSignal(): pure signal operators without effect()',
      'signalState, patchState, withStorageSync & withAsyncStorageSync: lightweight reactive state',
      'injectPlatform: SSR-safe window, document, and navigator tokens',
      'Zero external runtime dependencies',
    ],
    highlightsLabel: 'Core primitives',
    installCmd: 'ng add @angular-helpers/core',
    docsLink: '/docs/core',
    demoLink: '/demo/core',
    badge: null,
    tags: ['Workers', 'Platform', 'Signals'],
    promise: 'lightweight',
    serviceCount: DOCUMENTED_API_COUNTS.core,
  },
  {
    icon: '🧪',
    name: 'testing',
    title: 'Testing Utilities',
    npmPackage: '@angular-helpers/testing',
    tagline:
      'Zoneless component rendering, accessible DOM queries, mocks, and headless browser helpers.',
    description:
      'Testing Library-style component and DOM testing utilities for modern Angular: zoneless render(), accessible queries (screen, within, userEvent, waitFor), MockComponent, MockPipe, provideMockHttp, signal testing helpers, and headless browser mocks (mockWebCrypto, createMockStorage).',
    highlights: [
      'Zoneless render() with typed inputs/outputs & accessible queries (screen, within, userEvent, waitFor)',
      'MockComponent, MockPipe, provideMockService, and provideMockHttp() testing harnesses',
      'Signal testing helpers & headless browser mocks (mockWebCrypto, createMockStorage)',
      'Zero test-runner friction (Vitest & Jest ready)',
    ],
    highlightsLabel: 'Testing helpers',
    installCmd: 'ng add @angular-helpers/testing',
    docsLink: '/docs/testing',
    demoLink: '/demo/testing',
    badge: null,
    tags: ['Testing', 'Vitest', 'Zoneless'],
    promise: 'robust',
    serviceCount: DOCUMENTED_API_COUNTS.testing,
  },
  {
    icon: '🛠️',
    name: 'schematics',
    title: 'Angular CLI Schematics',
    npmPackage: '@angular-helpers/schematics',
    tagline: 'One-command ng-add onboarding, Browser API services, and zoneless signal stores.',
    description:
      'Angular CLI schematics for Angular 20–22 applications. Wire @angular-helpers/browser-web-apis into app.config.ts with ng add, or scaffold typed standalone Browser Web API wrapper services and zoneless signal stores with matching unit tests.',
    highlights: [
      'ng-add: Install @angular-helpers/browser-web-apis & wire provideBrowserWebApis()',
      'api-service: Scaffold typed standalone Browser Web API wrapper services + specs',
      'signal-store: Scaffold zoneless signal stores with computed() selectors + specs',
    ],
    highlightsLabel: 'Included schematics',
    installCmd: 'ng add @angular-helpers/schematics',
    docsLink: '/docs/schematics',
    demoLink: '/demo/schematics',
    badge: null,
    tags: ['Angular CLI', 'Generators', 'Signals'],
    promise: 'robust',
    serviceCount: DOCUMENTED_API_COUNTS.schematics,
  },
];

export const TOTAL_SERVICE_COUNT = PACKAGES.reduce((sum, pkg) => sum + (pkg.serviceCount ?? 0), 0);

// Re-export for convenience
export { SERVICE_COUNT, INJECT_FN_COUNT } from './packages.generated';
