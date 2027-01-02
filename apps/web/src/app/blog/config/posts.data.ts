import type { BlogPost } from '../models/blog-post.model';

export const BLOG_POSTS: readonly BlogPost[] = [
  {
    slug: 'core-state-signal-state-and-storage-sync',
    title:
      'Deeply Reactive Signal State & Persistence Without Boilerplate: @angular-helpers/core/state',
    publishedAt: '2027-01-02',
    alternateSlug: 'core-state-signal-state-and-storage-sync-es',
    readingTimeMinutes: 4,
    tags: ['core', 'angular', 'state', 'signals', 'zoneless', 'ssr'],
    spotlightImage: 'core-state',
    excerpt:
      'Build lightweight, deeply reactive signal stores in Angular 20-22 with signalState(), patchState(), withStorageSync(), withAsyncStorageSync(), and composable entity updaters from @angular-helpers/core/state.',
  },
  {
    slug: 'core-state-signal-state-and-storage-sync-es',
    title:
      'Estado reactivo profundo con Signals y persistencia sin código repetitivo: @angular-helpers/core/state',
    publishedAt: '2027-01-02',
    lang: 'es',
    alternateSlug: 'core-state-signal-state-and-storage-sync',
    readingTimeMinutes: 4,
    tags: ['core', 'angular', 'state', 'signals', 'zoneless', 'ssr'],
    spotlightImage: 'core-state',
    excerpt:
      'Construye stores ligeros y profundamente reactivos con Signals en Angular 20-22 usando signalState(), patchState(), withStorageSync(), withAsyncStorageSync() y actualizadores de entidades componibles de @angular-helpers/core/state.',
  },
  {
    slug: 'ai-rag-reasoning-ssr-and-indexeddb-threads',
    title:
      'RAG & Embeddings, Reasoning Traces, SSR Hydration, and IndexedDB Threads in @angular-helpers/ai',
    publishedAt: '2027-01-01',
    alternateSlug: 'ai-rag-reasoning-ssr-and-indexeddb-threads-es',
    channel: 'next',
    readingTimeMinutes: 5,
    tags: ['ai', 'angular', 'rag', 'embeddings', 'ssr', 'indexeddb', 'signals'],
    excerpt:
      'Adopt tree-shakeable RAG retrieval with @angular-helpers/ai/rag, streaming reasoning deltas and citations, SSR TransferState hydration via withSsrSupport(), IndexedDB multi-thread persistence with injectChatThreads(), and the ai-adk-handler schematic in @angular-helpers/ai@22.0.0-next.3.',
  },
  {
    slug: 'ai-rag-reasoning-ssr-and-indexeddb-threads-es',
    title:
      'RAG y embeddings, trazas de razonamiento, hidratación SSR e hilos en IndexedDB en @angular-helpers/ai',
    publishedAt: '2027-01-01',
    lang: 'es',
    alternateSlug: 'ai-rag-reasoning-ssr-and-indexeddb-threads',
    channel: 'next',
    readingTimeMinutes: 5,
    tags: ['ai', 'angular', 'rag', 'embeddings', 'ssr', 'indexeddb', 'signals'],
    excerpt:
      'Adopta recuperación RAG con tree-shaking en @angular-helpers/ai/rag, trazas de razonamiento y citas en streaming, hidratación SSR con TransferState mediante withSsrSupport(), persistencia multi-hilo en IndexedDB con injectChatThreads() y el generador ai-adk-handler en @angular-helpers/ai@22.0.0-next.3.',
  },
  {
    slug: 'ai-forms-adk-persistence-middleware-and-telemetry',
    title:
      'AI Forms, Google ADK SSR, Chat Persistence, Middleware, and Telemetry in @angular-helpers/ai',
    publishedAt: '2026-12-31',
    alternateSlug: 'ai-forms-adk-persistence-middleware-and-telemetry-es',
    channel: 'next',
    readingTimeMinutes: 5,
    tags: ['ai', 'angular', 'forms', 'adk', 'telemetry', 'middleware', 'signals'],
    excerpt:
      'Ship dirty-protected AI forms with @angular-helpers/ai/forms, server-only Google ADK agents via @angular-helpers/ai/adk, persisted chat threads with editMessage(), OpenTelemetry GenAI middleware, and OpenAI Responses / Vercel AI SDK drivers in @angular-helpers/ai@22.0.0-next.2.',
  },
  {
    slug: 'ai-forms-adk-persistence-middleware-and-telemetry-es',
    title:
      'Formularios con IA, Google ADK SSR, persistencia de chat, middleware y telemetría en @angular-helpers/ai',
    publishedAt: '2026-12-31',
    lang: 'es',
    alternateSlug: 'ai-forms-adk-persistence-middleware-and-telemetry',
    channel: 'next',
    readingTimeMinutes: 5,
    tags: ['ai', 'angular', 'forms', 'adk', 'telemetry', 'middleware', 'signals'],
    excerpt:
      'Implementa formularios con IA protegidos contra sobrescritura en @angular-helpers/ai/forms, agentes Google ADK en SSR con @angular-helpers/ai/adk, hilos persistentes con editMessage(), telemetría OpenTelemetry GenAI y drivers OpenAI Responses / Vercel AI SDK en @angular-helpers/ai@22.0.0-next.2.',
  },
  {
    slug: 'security-tree-shakable-providers-and-signal-primitives',
    title: 'Tree-Shakable Client Security and Signal Primitives with @angular-helpers/security',
    publishedAt: '2026-12-30',
    alternateSlug: 'security-tree-shakable-providers-and-signal-primitives-es',
    readingTimeMinutes: 3,
    tags: ['security', 'angular', 'signals', 'webcrypto', 'rate-limiter', 'zoneless'],
    spotlightImage: 'security',
    excerpt:
      'Configure tree-shakable client-side security in Angular 20-22 with provideSecurity(with*()), zero-config signal primitives (injectRateLimiter, injectSessionIdle, injectJwt, injectPasswordStrength, injectHibp), and modular secondary entry points.',
  },
  {
    slug: 'security-tree-shakable-providers-and-signal-primitives-es',
    title:
      'Seguridad en cliente con tree-shaking y primitivas de Signals con @angular-helpers/security',
    publishedAt: '2026-12-30',
    lang: 'es',
    alternateSlug: 'security-tree-shakable-providers-and-signal-primitives',
    readingTimeMinutes: 3,
    tags: ['security', 'angular', 'signals', 'webcrypto', 'rate-limiter', 'zoneless'],
    spotlightImage: 'security',
    excerpt:
      'Configura seguridad en cliente con tree-shaking en Angular 20-22 usando provideSecurity(with*()), primitivas de Signals sin configuración previa (injectRateLimiter, injectSessionIdle, injectJwt, injectPasswordStrength, injectHibp) y puntos de entrada secundarios.',
  },
  {
    slug: 'storage-reactive-l1-l2-entity-store-and-worker-persistence',
    title:
      'Tiered L1/L2 Signal Storage, EntityStore, and Worker Persistence with @angular-helpers/storage',
    publishedAt: '2026-12-30',
    alternateSlug: 'storage-reactive-l1-l2-entity-store-and-worker-persistence-es',
    readingTimeMinutes: 3,
    tags: ['storage', 'angular', 'signals', 'indexeddb', 'cache-api', 'web-workers'],
    spotlightImage: 'storage',
    excerpt:
      'Build tiered L1/L2 reactive storage in Angular 20-22 with provideStorage(with*()), injectStorageSignal(), injectStorageResource(), O(1) EntityStore signals, and off-main-thread worker persistence.',
  },
  {
    slug: 'storage-reactive-l1-l2-entity-store-and-worker-persistence-es',
    title:
      'Almacenamiento reactivo L1/L2 con Signals, EntityStore y Web Workers en @angular-helpers/storage',
    publishedAt: '2026-12-30',
    lang: 'es',
    alternateSlug: 'storage-reactive-l1-l2-entity-store-and-worker-persistence',
    readingTimeMinutes: 3,
    tags: ['storage', 'angular', 'signals', 'indexeddb', 'cache-api', 'web-workers'],
    spotlightImage: 'storage',
    excerpt:
      'Implementa almacenamiento reactivo L1/L2 en Angular 20-22 con provideStorage(with*()), injectStorageSignal(), injectStorageResource(), EntityStore con señales O(1) y persistencia fuera del hilo principal.',
  },
  {
    slug: 'worker-http-off-main-thread-httpclient-and-worker-resource',
    title: 'Off-Main-Thread HttpClient and workerHttpResource with @angular-helpers/worker-http',
    publishedAt: '2026-12-30',
    alternateSlug: 'worker-http-off-main-thread-httpclient-and-worker-resource-es',
    readingTimeMinutes: 3,
    tags: ['worker-http', 'angular', 'web-workers', 'http', 'signals', 'performance'],
    spotlightImage: 'worker-http',
    excerpt:
      'Move Angular 20-22 HttpClient requests, JSON parsing, retries, caching, and WebCrypto HMAC signing off the main thread using provideWorkerHttpClient(), createWorkerPipeline(), and workerHttpResource().',
  },
  {
    slug: 'worker-http-off-main-thread-httpclient-and-worker-resource-es',
    title:
      'HttpClient fuera del hilo principal y workerHttpResource con @angular-helpers/worker-http',
    publishedAt: '2026-12-30',
    lang: 'es',
    alternateSlug: 'worker-http-off-main-thread-httpclient-and-worker-resource',
    readingTimeMinutes: 3,
    tags: ['worker-http', 'angular', 'web-workers', 'http', 'signals', 'performance'],
    spotlightImage: 'worker-http',
    excerpt:
      'Mueve peticiones HttpClient de Angular 20-22, parseo JSON, reintentos, caché y firma HMAC con WebCrypto fuera del hilo principal usando provideWorkerHttpClient(), createWorkerPipeline() y workerHttpResource().',
  },
  {
    slug: 'openlayers-webgl-vector-layer-entry-point-es',
    title: 'Mapas OpenLayers acelerados por GPU con @angular-helpers/openlayers/webgl',
    publishedAt: '2026-12-30',
    lang: 'es',
    alternateSlug: 'openlayers-webgl-vector-layer-entry-point',
    readingTimeMinutes: 3,
    tags: ['openlayers', 'webgl', 'angular', 'gis', 'performance', 'signals'],
    spotlightImage: 'openlayers-webgl',
    excerpt:
      'Renderiza más de 10.000 geometrías vectoriales a 60 FPS usando OlWebGLVectorLayerComponent desde el punto de entrada dedicado @angular-helpers/openlayers/webgl, con división de bundle limpia mediante @defer.',
  },
  {
    slug: 'yjs-collaborative-signals-and-multi-doc-di-es',
    title:
      'Aplicaciones colaborativas en Angular con @angular-helpers/yjs: Signals e inyección multi-documento',
    publishedAt: '2026-12-30',
    lang: 'es',
    alternateSlug: 'yjs-collaborative-signals-and-multi-doc-di',
    readingTimeMinutes: 2,
    tags: ['yjs', 'crdt', 'angular', 'signals', 'collaboration', 'offline-first'],
    spotlightImage: 'yjs',
    excerpt:
      'Descubre cómo @angular-helpers/yjs conecta tipos compartidos CRDT de Yjs directamente a Angular Signals, gestiona salas multi-documento con YjsDocService y provideYjsDoc(), y enlaza sincronización WebSocket y persistencia IndexedDB.',
  },
  {
    slug: 'testing-zoneless-angular-components-with-render-es',
    title: 'Pruebas de componentes Angular 22 zoneless con @angular-helpers/testing',
    publishedAt: '2026-12-30',
    lang: 'es',
    alternateSlug: 'testing-zoneless-angular-components-with-render',
    readingTimeMinutes: 2,
    tags: ['testing', 'angular', 'zoneless', 'signals', 'vitest', 'a11y'],
    spotlightImage: 'testing',
    excerpt:
      'Escribe pruebas legibles y centradas en accesibilidad para componentes standalone de Angular 22 zoneless usando render(), ComponentOutputs<T> fuertemente tipado, consultas semánticas (getByRole, getByText, getByLabelText) y rerender().',
  },
  {
    slug: 'angular-20-22-lts-and-ng-update-migrations-es',
    title: 'Compatibilidad con Angular 20-22 LTS y migraciones automáticas con ng-update',
    publishedAt: '2026-12-30',
    lang: 'es',
    alternateSlug: 'angular-20-22-lts-and-ng-update-migrations',
    readingTimeMinutes: 3,
    tags: ['schematics', 'angular', 'lts', 'migration', 'ng-update', 'cli'],
    spotlightImage: 'schematics-lts-migrations',
    excerpt:
      'Cada paquete de @angular-helpers/* soporta Angular 20, 21 y 22 LTS con matrices de compatibilidad verificadas en CI y manifiestos de migración ng-update mediante @angular-helpers/schematics.',
  },
  {
    slug: 'ai-browser-native-prompt-api-and-webmcp',
    title:
      'Browser-Native AI, Streaming Chat, Agents, Tasks, and WebMCP in Angular: @angular-helpers/ai',
    publishedAt: '2026-12-29',
    alternateSlug: 'ai-browser-native-prompt-api-and-webmcp-es',
    channel: 'experimental',
    readingTimeMinutes: 4,
    tags: ['ai', 'angular', 'signals', 'prompt-api', 'webmcp', 'ssr', 'zoneless'],
    excerpt:
      'Adopt on-device Chrome Prompt API with seamless Angular HttpClient cloud fallback, signal-first streaming chat, typed JSON extraction into Reactive Forms, Angular 22 WebMCP tool exposure, and deterministic mock testing with @angular-helpers/ai.',
  },
  {
    slug: 'ai-browser-native-prompt-api-and-webmcp-es',
    title:
      'IA nativa en el navegador, chat en streaming, agentes, tareas y WebMCP en Angular: @angular-helpers/ai',
    publishedAt: '2026-12-29',
    lang: 'es',
    alternateSlug: 'ai-browser-native-prompt-api-and-webmcp',
    channel: 'experimental',
    readingTimeMinutes: 4,
    tags: ['ai', 'angular', 'signals', 'prompt-api', 'webmcp', 'ssr', 'zoneless'],
    excerpt:
      'Integra la Prompt API nativa de Chrome con fallback automático vía HttpClient de Angular, chat en streaming con Signals, extracción JSON tipada hacia Reactive Forms, WebMCP en Angular 22 y pruebas deterministas con @angular-helpers/ai.',
  },
  {
    slug: 'core-forms-reactive-signal-bridges',
    title: 'Reactive Forms to Angular Signals Without Boilerplate: @angular-helpers/core/forms',
    publishedAt: '2026-12-25',
    alternateSlug: 'core-forms-reactive-signal-bridges-es',
    readingTimeMinutes: 3,
    tags: ['core', 'angular', 'forms', 'reactive-forms', 'signals', 'zoneless'],
    spotlightImage: 'core-forms',
    excerpt:
      'Bridge FormControl, FormGroup, FormArray, and AbstractControl to readonly Angular Signals with controlValueSignal(), controlStatusSignal(), controlStateSignal(), and controlEventsSignal() from @angular-helpers/core/forms.',
  },
  {
    slug: 'core-forms-reactive-signal-bridges-es',
    title: 'Reactive Forms con Angular Signals sin código repetitivo: @angular-helpers/core/forms',
    publishedAt: '2026-12-25',
    lang: 'es',
    alternateSlug: 'core-forms-reactive-signal-bridges',
    readingTimeMinutes: 3,
    tags: ['core', 'angular', 'forms', 'reactive-forms', 'signals', 'zoneless'],
    spotlightImage: 'core-forms',
    excerpt:
      'Conecta FormControl, FormGroup, FormArray y AbstractControl a Angular Signals de solo lectura con controlValueSignal(), controlStatusSignal(), controlStateSignal() y controlEventsSignal() de @angular-helpers/core/forms.',
  },
  {
    slug: 'core-router-signal-primitives-es',
    title: 'Enrutamiento en Angular orientado a Signals con @angular-helpers/core/router',
    publishedAt: '2026-12-25',
    lang: 'es',
    alternateSlug: 'core-router-signal-primitives',
    readingTimeMinutes: 3,
    tags: ['core', 'angular', 'router', 'signals', 'ssr', 'zoneless'],
    spotlightImage: 'core-router',
    excerpt:
      'Reemplaza las suscripciones a ActivatedRoute por primitivas reactivas, síncronas y seguras para SSR de @angular-helpers/core/router: injectParams(), injectQueryParams(), injectRouteData(), injectFragment() e injectNavigationEnd().',
  },
  {
    slug: 'browser-web-apis-primitivas-signals-es',
    title:
      'APIs del navegador orientadas a Signals en Angular con @angular-helpers/browser-web-apis',
    publishedAt: '2026-12-24',
    lang: 'es',
    alternateSlug: 'signal-primitives-for-browser-apis',
    readingTimeMinutes: 3,
    tags: ['browser-web-apis', 'angular', 'signals', 'clipboard', 'geolocation'],
    excerpt:
      'Usa primitivas inject* seguras para SSR y zoneless en @angular-helpers/browser-web-apis para portapapeles, geolocalización, batería y Wake Lock con limpieza automática vía DestroyRef.',
  },
  {
    slug: 'core-rxjs-interop-rx-method-y-mutation-signal-es',
    title: 'Integrando Signals y RxJS con claridad usando @angular-helpers/core/rxjs-interop',
    publishedAt: '2026-12-24',
    lang: 'es',
    alternateSlug: 'core-rxjs-interop-rx-method-and-mutation-signal',
    readingTimeMinutes: 3,
    tags: ['core', 'angular', 'rxjs', 'signals', 'zoneless'],
    spotlightImage: 'core-rxjs-interop',
    excerpt:
      'Usa rxMethod() y rxMutationSignal() de @angular-helpers/core/rxjs-interop para combinar Angular Signals con switchMap, debounceTime y cancelación automática de peticiones.',
  },
  {
    slug: 'core-router-signal-primitives',
    title: 'Signal-First Angular Routing with @angular-helpers/core/router',
    publishedAt: '2026-12-24',
    alternateSlug: 'core-router-signal-primitives-es',
    readingTimeMinutes: 3,
    tags: ['core', 'angular', 'router', 'signals', 'ssr', 'zoneless'],
    spotlightImage: 'core-router',
    excerpt:
      'Replace ActivatedRoute subscriptions with synchronous, SSR-safe signal primitives from @angular-helpers/core/router: injectParams(), injectQueryParams(), injectRouteData(), injectFragment(), and injectNavigationEnd().',
  },
  {
    slug: 'core-rxjs-interop-rx-method-and-mutation-signal',
    title: 'Bridging Signals and RxJS Cleanly with @angular-helpers/core/rxjs-interop',
    publishedAt: '2026-12-24',
    alternateSlug: 'core-rxjs-interop-rx-method-y-mutation-signal-es',
    readingTimeMinutes: 3,
    tags: ['core', 'angular', 'rxjs', 'signals', 'zoneless', 'ssr'],
    spotlightImage: 'core-rxjs-interop',
    excerpt:
      'Use rxMethod() and rxMutationSignal() from @angular-helpers/core/rxjs-interop to combine Angular Signals with RxJS switchMap, debounceTime, and automatic cancellation.',
  },
  {
    slug: 'openlayers-webgl-vector-layer-entry-point',
    title: 'GPU-Accelerated OpenLayers Maps with @angular-helpers/openlayers/webgl',
    publishedAt: '2026-12-24',
    alternateSlug: 'openlayers-webgl-vector-layer-entry-point-es',
    readingTimeMinutes: 3,
    tags: ['openlayers', 'webgl', 'angular', 'gis', 'performance', 'signals'],
    spotlightImage: 'openlayers-webgl',
    excerpt:
      'Render 10,000+ vector features at 60 FPS using OlWebGLVectorLayerComponent from the dedicated @angular-helpers/openlayers/webgl entry point, with clean @defer bundle splitting.',
  },
  {
    slug: 'angular-20-22-lts-and-ng-update-migrations',
    title: 'Angular 20-22 LTS Compatibility and Automated ng-update Migrations',
    publishedAt: '2026-12-24',
    alternateSlug: 'angular-20-22-lts-and-ng-update-migrations-es',
    readingTimeMinutes: 3,
    tags: ['schematics', 'angular', 'lts', 'migration', 'ng-update', 'cli'],
    spotlightImage: 'schematics-lts-migrations',
    excerpt:
      'Every @angular-helpers/* package now supports Angular 20, 21, and 22 LTS with CI-verified compatibility matrices and ng-update migration manifests via @angular-helpers/schematics.',
  },
  {
    slug: 'angular-helpers-22-4-to-22-12-tree-shaking-di-and-breaking-cleanup',
    title: 'Angular Helpers 22.4 to 22.12: Tree-Shaking, DI Primitives, and Breaking API Cleanup',
    publishedAt: '2026-12-22',
    readingTimeMinutes: 4,
    tags: [
      'release',
      'angular',
      'browser-web-apis',
      'storage',
      'security',
      'worker-http',
      'core',
      'migration',
    ],
    excerpt:
      'Everything in the December 2026 release wave across 8 updated packages in the 9-package @angular-helpers/* suite (while @angular-helpers/schematics stays at 1.0.0): why we stay on the 22.x line aligned with Angular 22, migration guides for security/storage/browser-web-apis, performance wins, and the rebuilt docs and demo experience.',
  },
  {
    slug: 'core-signal-primitives-previous-signal-and-worker-pool',
    title: 'Signal Primitives, SSR Platform Guards, and Worker Pools in @angular-helpers/core',
    publishedAt: '2026-12-21',
    readingTimeMinutes: 3,
    tags: ['core', 'angular', 'signals', 'previousSignal', 'debouncedSignal', 'web-workers', 'ssr'],
    excerpt:
      'A practical tour of @angular-helpers/core: track previous signal emissions with previousSignal() without effect(), debounce user input with debouncedSignal(), guard SSR code with injectPlatform(), and offload heavy computation using injectWorkerPool().',
  },
  {
    slug: 'yjs-collaborative-signals-and-multi-doc-di',
    title: 'Collaborative Angular Apps with @angular-helpers/yjs: Signals and Multi-Doc DI',
    publishedAt: '2026-12-19',
    alternateSlug: 'yjs-collaborative-signals-and-multi-doc-di-es',
    readingTimeMinutes: 2,
    tags: ['yjs', 'crdt', 'angular', 'signals', 'collaboration', 'offline-first'],
    excerpt:
      'Learn how @angular-helpers/yjs bridges Yjs CRDT shared types directly to Angular Signals, manages multi-document rooms with YjsDocService and provideYjsDoc(), and wires WebSocket sync and IndexedDB persistence.',
  },
  {
    slug: 'testing-zoneless-angular-components-with-render',
    title: 'Zoneless Angular 22 Component Testing with @angular-helpers/testing',
    publishedAt: '2026-12-16',
    alternateSlug: 'testing-zoneless-angular-components-with-render-es',
    readingTimeMinutes: 2,
    tags: ['testing', 'angular', 'zoneless', 'signals', 'vitest', 'a11y'],
    excerpt:
      'Write readable, accessibility-first tests for zoneless Angular 22 standalone components using render(), strongly typed ComponentOutputs<T>, semantic queries (getByRole, getByText, getByLabelText), and rerender().',
  },
  {
    slug: 'angular-helpers-22-7-to-22-11-architecture-and-dx',
    title:
      'Angular Helpers 22.7 to 22.11: Tree-Shakable Security, Hardened Storage, and Open/Closed DI',
    publishedAt: '2026-12-12',
    readingTimeMinutes: 4,
    tags: [
      'release',
      'security',
      'storage',
      'worker-http',
      'openlayers',
      'browser-web-apis',
      'angular',
    ],
    excerpt:
      'A deep dive into the November and December 2026 releases across @angular-helpers/*: provideSecurity(with*()), injectSessionIdle(), injectRateLimiter(), createStorageWorkerHandler, StorageLogger, EntityStore.entitySignal(id), OfflineQueueStore, OL_LAYER_FACTORIES, and new browser-web-apis signal primitives.',
  },
  {
    slug: 'worker-http-performance-boost',
    title: 'Boosting Angular Web Worker HTTP Performance: Zero-Copy and Smart Routing',
    publishedAt: '2026-06-30',
    readingTimeMinutes: 4,
    tags: ['worker-http', 'performance', 'angular', 'web-workers', 'zero-copy', 'transferables'],
    excerpt:
      'We introduced two major performance improvements to @angular-helpers/worker-http: opt-in payload-size routing to bypass the worker for small requests, and transparent zero-copy transferables for large payloads (> 100 KB) to eliminate structured clone overhead.',
  },
  {
    slug: 'browser-observer-signals-and-core-operators',
    title: "Unlocking Angular's Reactivity: Browser Observer Signals & Core Operators",
    publishedAt: '2026-06-26',
    readingTimeMinutes: 4,
    tags: ['angular', 'signals', 'reactivity', 'browser-web-apis', 'core', 'performance', 'a11y'],
    excerpt:
      "We've added 8 new browser observer signal helpers to @angular-helpers/browser-web-apis (including media queries, window scroll, mouse position, and permissions) and 3 general-purpose signal operators to @angular-helpers/core. Here is how they simplify responsive design, UX timing, and SSR-safe reactivity.",
  },
  {
    slug: 'angular-v22-injection-context-assertions-and-hybrid-workers',
    title: 'Angular v22: Injection Context Assertions and Hybrid Workers',
    publishedAt: '2026-06-24',
    readingTimeMinutes: 2,
    tags: ['angular', 'v22', 'injection-context', 'web-workers', 'vitals', 'animations', 'ux'],
    excerpt:
      'We have rolled out major updates focusing on Angular v22 injection context robustness, hybrid worker orchestration, and polished UX animations. Here is a deep dive into what is new.',
  },
  {
    slug: 'angular-22-modernization-rxresource-and-cleanup',
    title: 'Angular 22 Modernization: rxResource and Cleanup',
    publishedAt: '2026-06-05',
    readingTimeMinutes: 2,
    tags: ['angular', 'v22', 'rxResource', 'openlayers', 'browser-web-apis', 'storage', 'release'],
    excerpt:
      'We have fully modernized the monorepo for Angular 22! This exciting release includes a massive cleanup of redundant standalone: true flags, migrates openlayers to use viewChild.required(), and deeply integrates rxResource. We added new rxResource injections for battery and network in browser-web-apis, and wrapped the async storage transport in rxResource inside the storage package. A huge leap forward for reactivity and performance!',
  },
  {
    slug: 'angular-v22-upgrade-and-roadmap',
    title: 'Angular v22 Upgrade and Roadmap',
    publishedAt: '2026-06-05',
    readingTimeMinutes: 1,
    tags: ['angular', 'v22', 'signals', 'rxResource', 'signal-forms', 'modernization', 'roadmap'],
    excerpt:
      'Angular v22 ships stable signals, rxResource, and Signal Forms. We upgraded the entire monorepo, removed 40+ redundant OnPush declarations, implemented injectGeolocationResource with rxResource(), applied injectAsync for lazy service loading, and refactored storage demos to Signal Forms. Here is what changed and what comes next for every package.',
  },
  {
    slug: 'docs-v21-13-0-guides-patterns-mini-ide',
    title: 'docs v21.13.0: Guides & Patterns section with interactive Mini-IDE visualizer',
    publishedAt: '2026-05-25',
    readingTimeMinutes: 3,
    tags: ['docs', 'dx', 'ide', 'signals', 'web-workers', 'architecture'],
    excerpt:
      'Introducing the brand new Guides & Patterns section in the Angular Helpers documentation website. Learn how we designed an interactive, glassmorphic Mini-IDE visualizer to present real-world multi-file architectural patterns with pure, decoupled Angular structure.',
  },
  {
    slug: 'storage-performance-overhaul-zero-copy-worker',
    title:
      'Elevating Angular Storage: Zero-Copy, Off-Main-Thread Serialization, and Unergonomic APIs',
    publishedAt: '2026-05-20',
    readingTimeMinutes: 3,
    tags: ['storage', 'performance', 'web-workers', 'signals', 'architecture'],
    excerpt:
      'A deep dive into the massive performance overhaul of @angular-helpers/storage. Learn how we eliminated UI jank using off-main-thread serialization, implemented zero-copy data movement with Transferable Objects, and refactored our APIs for maximum ergonomics.',
  },
  {
    slug: 'storage-v21-12-0-reactive-l1-l2-indexeddb-cacheapi',
    title: 'storage v21.12.0: L1/L2 reactive storage with Cache API, IndexedDB, and Entity Store',
    publishedAt: '2026-05-17',
    readingTimeMinutes: 4,
    tags: ['storage', 'angular', 'signals', 'indexeddb', 'cache-api', 'toon', 'performance'],
    excerpt:
      'Introducing @angular-helpers/storage v21.12.0, a high-performance reactive storage system for Angular. It bridges a fast synchronous L1 memory Signal Cache with async L2 storage backends (Cache API, IndexedDB, Local/SessionStorage) with dynamic TOON compression, AES-GCM encryption, and surgical key-level reactive Entity management.',
  },
  {
    slug: 'openlayers-v0-5-0',
    title:
      'openlayers v0.5.0: Proj4 projections, Geodesic precision, and WebGL Mapbox Vector Tiles',
    publishedAt: '2026-05-16',
    readingTimeMinutes: 2,
    tags: ['openlayers', 'release', 'webgl', 'proj4', 'geodesic'],
    excerpt:
      'Custom coordinate systems via withProjections() and proj4, zero-distortion geodesic geometry helpers, and GPU-accelerated Mapbox Vector Tiles (MVT) with WebGL.',
  },
  {
    slug: 'openlayers-overlays',
    title:
      'openlayers v0.3.0: Overlays — Popups, Tooltips, and Dynamic Angular Components on the Map',
    publishedAt: '2026-04-27',
    readingTimeMinutes: 6,
    tags: [
      'openlayers',
      'angular',
      'maps',
      'overlays',
      'popups',
      'tooltips',
      'createcomponent',
      'signals',
    ],
    excerpt:
      'The overlays entry point grows up. v0.3.0 ships <ol-popup> with content projection, [olTooltip] for hover labels, and a real OlPopupService that supports three content modes — string, HTMLElement, and dynamic Angular components via createComponent + hostElement.',
  },
  {
    slug: 'openlayers-interactions-srp',
    title:
      'openlayers v0.2.0: SRP-refactored interactions, Circle draw, and a native-style toolbar',
    publishedAt: '2026-04-27',
    readingTimeMinutes: 4,
    tags: ['openlayers', 'angular', 'maps', 'interactions', 'srp', 'signals'],
    excerpt:
      'The interactions entry point gets a clean Single-Responsibility split into Select / Draw / Modify services, a dedicated InteractionStateService for signal-based state, public types for every config and event, Circle drawing, and a demo toolbar restyled to match the native OpenLayers control aesthetic.',
  },
  {
    slug: 'worker-http-toon-serializer',
    title:
      'worker-http v21.2.0: TOON serializer — 30–60% smaller postMessage payloads for uniform arrays',
    publishedAt: '2026-04-26',
    readingTimeMinutes: 5,
    tags: ['worker-http', 'toon', 'serialization', 'performance', 'angular', 'postMessage'],
    excerpt:
      'Most API responses are uniform arrays of objects, and most of those bytes are repeated keys. We added TOON (Token-Oriented Object Notation) as a first-class serializer for the worker↔main boundary. The auto-serializer now picks it automatically when it makes sense — and falls back to structured-clone or seroval when it does not.',
  },
  {
    slug: 'worker-http-cancellation',
    title: 'worker-http v21.1: per-request cancellation with AbortSignal and typed timeouts',
    publishedAt: '2026-04-26',
    readingTimeMinutes: 4,
    tags: ['worker-http', 'cancellation', 'abort-signal', 'angular', 'web-workers'],
    excerpt:
      'v0.7.0 made cancellation work end-to-end internally. v21.1 exposes it: bring your own AbortSignal, override the timeout per request, and branch on a typed WorkerHttpAbortError vs WorkerHttpTimeoutError. No more relying on RxJS unsubscribe to cancel a worker fetch.',
  },
  {
    slug: 'worker-http-v1-0',
    title: 'worker-http v1.0.0: The Journey from Proof-of-Concept to Production',
    publishedAt: '2026-04-25',
    readingTimeMinutes: 7,
    tags: ['worker-http', 'v1.0', 'web-workers', 'angular', 'esbuild', 'schematics', 'safari'],
    excerpt:
      'Five phases, three new entry points, one schematic, and a lot of lessons learned. The complete story of how @angular-helpers/worker-http went from a promising experiment to a production-ready toolkit for off-main-thread HTTP.',
  },
  {
    slug: 'openlayers-phase2',
    title: 'OpenLayers for Angular — Phase 2 Complete',
    publishedAt: '2026-04-24',
    readingTimeMinutes: 4,
    tags: ['openlayers', 'angular', 'maps', 'gis', 'standalone-components'],
    excerpt:
      'A modern Angular wrapper for OpenLayers with standalone components, signals-based reactivity, and modular secondary entry points. Now with interactive controls and full demo.',
  },
  {
    slug: 'worker-http-hardening',
    title:
      'worker-http v0.7.0: hardening — cancellation that actually cancels, real timeouts, and a latent AES bug',
    publishedAt: '2026-04-21',
    readingTimeMinutes: 5,
    tags: ['worker-http', 'bugfix', 'web-workers', 'webcrypto', 'angular'],
    excerpt:
      'A full audit of @angular-helpers/worker-http turned up three bugs hiding in plain sight — cancellation that did not cancel, a requestTimeout option that did nothing, and an AES-CBC/CTR path that threw on every call. Here is what we found, why it happened, and the plumbing fix that makes the package honest.',
  },
  {
    slug: 'security-utilities-expansion',
    title: 'security v21.3: JWT, HIBP, rate limiter, and a two-paradigm forms bridge',
    publishedAt: '2026-04-21',
    readingTimeMinutes: 6,
    tags: [
      'security',
      'angular',
      'signal-forms',
      'reactive-forms',
      'jwt',
      'hibp',
      'csrf',
      'rate-limiter',
    ],
    excerpt:
      'Seven new utilities land in @angular-helpers/security, including a Reactive Forms bridge, a Signal Forms bridge with async HIBP validation, client-side JWT inspection, CSRF helpers, and a verified-auto-clear sensitive clipboard.',
  },
  {
    slug: 'browser-web-apis-v21-11-signal-injection',
    title: 'browser-web-apis v21.11: Signal-based Injection & Composition-First API',
    publishedAt: '2026-04-19',
    readingTimeMinutes: 4,
    tags: ['browser-web-apis', 'signals', 'inject', 'angular', 'v21.11'],
    excerpt:
      'Four new signal-based inject functions bring reactive Battery, Clipboard, Geolocation, and Screen Wake Lock APIs to your components. Plus the new composition-first provider API replaces the legacy flag-bag configuration.',
  },
  {
    slug: 'log-levels-and-experimental-policy',
    title:
      'browser-web-apis v21.11: log levels, experimental policy, and composition-first providers',
    publishedAt: '2026-04-19',
    readingTimeMinutes: 1,
    tags: ['browser-web-apis', 'logging', 'dx', 'angular'],
    excerpt:
      'Global log level control, one-time warnings for experimental APIs, and a composition-first provideBrowserWebApis({ services: [...] }) that replaces the flag-bag config.',
  },
  {
    slug: 'three-new-web-apis-locks-storage-compression',
    title: 'browser-web-apis v21.10: Web Locks, Storage Manager, Compression Streams',
    publishedAt: '2026-04-18',
    readingTimeMinutes: 2,
    tags: ['browser-web-apis', 'web-locks', 'storage', 'compression', 'angular'],
    excerpt:
      'Three new services land: WebLocksService coordinates exclusive access across tabs and workers, StorageManagerService exposes quota estimates and persistence requests, and CompressionService wraps CompressionStream/DecompressionStream for gzip/deflate.',
  },
  {
    slug: 'signal-primitives-for-browser-apis',
    title:
      'browser-web-apis v21.9: signal primitives for clipboard, geolocation, battery, and wake-lock',
    publishedAt: '2026-04-18',
    alternateSlug: 'browser-web-apis-primitivas-signals-es',
    readingTimeMinutes: 2,
    tags: ['browser-web-apis', 'signals', 'angular'],
    excerpt:
      'Four new inject* primitives complete the signal-first surface for ambient browser state — drop them into a component and read state via signals, with cleanup wired to DestroyRef.',
  },
  {
    slug: 'web-worker-request-response',
    title: 'browser-web-apis v21.8: WebWorker request/response with timeout, signals for status',
    publishedAt: '2026-04-18',
    readingTimeMinutes: 2,
    tags: ['browser-web-apis', 'web-worker', 'signals', 'angular'],
    excerpt:
      'WebWorkerService now ships request/response with id correlation and timeout, exposes status as a signal, and fixes a lifecycle leak where every worker creation registered an additional onDestroy callback.',
  },
  {
    slug: 'web-storage-safari-private-and-unified-api',
    title: 'browser-web-apis v21.7: WebStorage that survives Safari private mode + a unified API',
    publishedAt: '2026-04-18',
    readingTimeMinutes: 2,
    tags: ['browser-web-apis', 'web-storage', 'safari', 'bugfix', 'angular'],
    excerpt:
      'Two changes: every storage access is now wrapped in try/catch (Safari private mode and sandboxed iframes degrade gracefully instead of crashing), and the public API is unified into local and session namespaces sharing one method surface.',
  },
  {
    slug: 'websocket-stateful-client',
    title:
      'browser-web-apis v21.6: stateful WebSocket client with signals, request/response, and a real reconnect',
    publishedAt: '2026-04-18',
    readingTimeMinutes: 3,
    tags: ['browser-web-apis', 'websocket', 'signals', 'bugfix', 'angular'],
    excerpt:
      'We rebuilt the WebSocket service around a stateful client class. State is a signal, reconnect uses exponential backoff with jitter, request/response is built-in via id correlation, and the old reconnect dead-loop bug is gone.',
  },
  {
    slug: 'browser-web-apis-robustness-improvements',
    title:
      'browser-web-apis: robustness deep-dive — spec compliance, leak prevention, and unified architecture',
    publishedAt: '2026-04-13',
    readingTimeMinutes: 6,
    tags: ['browser-web-apis', 'bugfix', 'mdn', 'architecture', 'angular'],
    excerpt:
      'A deep look at what breaks silently in a Browser API wrapper library — from permission pre-checks that block native prompts to WebSocket connections that outlive their host component — and how we fixed it.',
  },
  {
    slug: 'browser-web-apis-v21-5-improvements',
    title: 'browser-web-apis v21.5: real tree-shaking, bug fixes, and signal consistency',
    publishedAt: '2026-04-13',
    readingTimeMinutes: 4,
    tags: ['browser-web-apis', 'tree-shaking', 'angular', 'architecture', 'signals'],
    excerpt:
      'We fixed a double permission check bug, made filter signals truly readonly, unified logging across all services, and restructured providers so each provideX() only pulls in what it needs.',
  },
  {
    slug: 'worker-http-backend-phase3',
    title: 'worker-http v0.3.0: Angular HttpBackend integration — HTTP off the main thread',
    publishedAt: '2026-04-13',
    readingTimeMinutes: 5,
    tags: ['worker-http', 'performance', 'angular', 'web-workers', 'architecture'],
    excerpt:
      "How we replaced Angular's HttpBackend to route HTTP requests through Web Workers — zero API change for the developer, zero cost for the main thread.",
  },
  {
    slug: 'web-redesign-and-library-vision',
    title: 'Redesigning the web & our vision as a library ecosystem',
    publishedAt: '2026-04-12',
    readingTimeMinutes: 5,
    tags: ['meta', 'design', 'architecture', 'angular'],
    excerpt:
      'Why we rebuilt the Angular Helpers website from scratch, the decisions behind the new design system (Tailwind v4 + DaisyUI v5), and the principles that guide every package we ship.',
  },
];
