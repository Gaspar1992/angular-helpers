import { INJECT_FN_COUNT, PACKAGES, SERVICE_COUNT } from '../core/config/packages.data';

export interface EsPackageCard {
  readonly name: string;
  readonly title: string;
  readonly npmPackage: string;
  readonly tagline: string;
  readonly description: string;
  readonly highlights: readonly string[];
  readonly installCmd: string;
  readonly docsLink: string;
  readonly demoLink: string | null;
  readonly tags: readonly string[];
  readonly isLocalized: boolean;
}

interface EsPackageLocalization {
  readonly title: string;
  readonly tagline: string;
  readonly description: string;
  readonly highlights: readonly string[];
  readonly tags: readonly string[];
}

const ES_PACKAGE_LOCALIZATIONS: Record<string, EsPackageLocalization> = {
  'browser-web-apis': {
    title: 'APIs del navegador',
    tagline: `${SERVICE_COUNT} servicios tipados de Angular para el navegador. Un solo provider.`,
    description: `${SERVICE_COUNT} servicios tipados de Angular y ${INJECT_FN_COUNT} primitivas inject() orientadas a Signals para Cámara, Geolocalización, Portapapeles, Notificaciones, WebSocket, WebLocks, observers y sensores.`,
    highlights: [
      'injectFullscreen, injectNotifications, injectWebShare, observers y sensores',
      'Geolocalización, Cámara, MediaRecorder, Clipboard y FileSystemAccess',
      'Punto de entrada dedicado /a11y (LiveAnnouncerService) y BrowserApiError',
    ],
    tags: [`${SERVICE_COUNT} servicios`, 'Signals'],
  },
  security: {
    title: 'Utilidades de seguridad',
    tagline: 'Primitivas de seguridad aisladas en Web Workers y protegidas contra ReDoS.',
    description:
      'Seguridad cliente tree-shakable con provideSecurity(with*()), WebCrypto (AES-GCM y HMAC), ejecución de regex aislada en Web Worker contra ReDoS, sanitización de entradas y límites de tasa.',
    highlights: [
      'provideSecurity(with*()): 14 helpers componibles y tree-shakable',
      'WebCrypto (AES-GCM, HMAC), almacenamiento cifrado y worker anti-ReDoS',
      'injectRateLimiter(), injectSessionIdle() y soporte /signal-forms (Angular 21–22)',
    ],
    tags: ['Anti-ReDoS', 'WebCrypto'],
  },
  'worker-http': {
    title: 'HTTP en Web Workers',
    tagline: 'HTTP fuera del hilo principal. Sin bloqueos por diseño.',
    description:
      'Ejecuta HttpClient y httpResource de Angular fuera del hilo principal sobre Web Workers con puente RPC tipado, interceptores en el worker y serialización configurable.',
    highlights: [
      'Peticiones HTTP fuera del hilo principal sin bloquear la interfaz',
      '7 interceptores integrados (reintentos, caché, firma HMAC, rate limit)',
      'Serialización configurable (structured clone, seroval, auto)',
    ],
    tags: ['Web Workers', 'Rendimiento'],
  },
  storage: {
    title: 'Almacenamiento reactivo',
    tagline: 'Primitivas de almacenamiento reactivas, seguras, comprimidas y de alto rendimiento.',
    description:
      'Almacenamiento en capas L1/L2 (WebStorage, IndexedDB, CacheAPI) con claves Signal<string>, cifrado AES-GCM opcional, compresión y gestión de entidades O(1).',
    highlights: [
      'provideStorage() componible con WebStorage, IndexedDB, CacheAPI y Worker',
      'injectStorageResource() e injectStorageSignal() con reactividad fina',
      'EntityStore O(1) con Freeze-on-Write y sincronización offline',
    ],
    tags: ['Offline-first', 'AES-GCM'],
  },
  openlayers: {
    title: 'Mapas OpenLayers',
    tagline: 'Envoltorio moderno de Angular para OpenLayers. Standalone, con Signals y modular.',
    description:
      'Componentes standalone modulares para OpenLayers (core, layers, controls, interactions y overlays) diseñados para aplicaciones zoneless sin tormentas de detección de cambios.',
    highlights: [
      'OlMapComponent con inputs reactivos [center] y [zoom]',
      'Capas Tile, Vector e Image con features dirigidas por Signals',
      'Puntos de entrada secundarios modulares para incluir solo lo necesario',
    ],
    tags: ['GIS', 'Mapas'],
  },
  yjs: {
    title: 'CRDTs con Yjs',
    tagline:
      'Enlaces bidireccionales de Angular Signals para estado colaborativo en tiempo real con Yjs CRDT.',
    description:
      'Signals reactivos bidireccionales para CRDTs de Yjs (Y.Map, Y.Array, Y.Text), YjsDocService multi-documento, historial Undo/Redo, presencia en tiempo real y sincronización WebSocket e IndexedDB.',
    highlights: [
      'yjsSignal: adaptador WritableSignal bidireccional para tipos compartidos',
      'injectYjsUndoManager() e injectYjsAwareness() para colaboración en vivo',
      'Sincronización en red con WebSocket y persistencia offline en IndexedDB',
    ],
    tags: ['CRDT', 'Colaboración'],
  },
  ai: {
    title: 'Utilidades de IA',
    tagline:
      'Prompt API nativa del navegador, proveedores en streaming, tareas W3C, Google ADK SSR, formularios con IA, harness de testing y WebMCP para Angular 22.',
    description:
      'Utilidades de IA reactivas con Signals para Angular 20–22 en siete puntos de entrada: Prompt API, enrutamiento y agentes (.), proveedores en streaming (/providers), tareas W3C (/tasks), harness TestBed (/testing), integración SSR con Google ADK (/adk), formularios con IA (/forms) y puente WebMCP para Angular 22 (/webmcp).',
    highlights: [
      'Raíz (.): injectLanguageModel, injectChat, injectStructuredObject, injectAiAgent y aiResource',
      '@angular-helpers/ai/providers: drivers sin dependencias para OpenAI, Gemini, Anthropic, Ollama y proxy BFF/ADK',
      '@angular-helpers/ai/tasks y /testing: tareas W3C con fallback y provideAiTesting() / AiTestingController',
      '@angular-helpers/ai/adk y /forms: handlers SSR de Google ADK, autocompletado y validación semántica de formularios',
      '@angular-helpers/ai/webmcp (Angular 22+): exposeSignalAsTool(), registerAiTool() y withWebMcpBridge()',
    ],
    tags: ['Prompt API', 'WebMCP', 'Signals'],
  },
  core: {
    title: 'Núcleo y primitivas',
    tagline: 'Utilidades de contexto de inyección, pools de workers y detección de plataforma SSR.',
    description:
      'Primitivas puras de Signals (debouncedSignal, previousSignal, mutationSignal, historySignal), pool de workers tipado, detección de plataforma SSR y puntos de entrada /forms, /state, /router y /rxjs-interop.',
    highlights: [
      '@angular-helpers/core/forms: puentes de Signals para Reactive Forms (controlValueSignal, controlStateSignal)',
      '@angular-helpers/core/state: estado reactivo ligero con signalState y patchState',
      '@angular-helpers/core/router: injectParams, injectQueryParams e injectRouteData',
      '@angular-helpers/core/rxjs-interop: rxMethod y rxMutationSignal opcionales',
    ],
    tags: ['Signals', 'SSR', 'Workers'],
  },
  testing: {
    title: 'Utilidades de testing',
    tagline:
      'Renderizado de componentes zoneless, consultas DOM accesibles, mocks y utilidades headless de navegador.',
    description:
      'Utilidades de testing de componentes y DOM para Angular zoneless: render(), consultas accesibles (screen, within, userEvent, waitFor), MockComponent, MockPipe, provideMockHttp, helpers de Signals y mocks headless de navegador (mockWebCrypto, createMockStorage).',
    highlights: [
      'render() zoneless con consultas accesibles (screen, within, userEvent, waitFor)',
      'MockComponent, MockPipe, provideMockService y provideMockHttp() para tests aislados',
      'Helpers de testing de Signals y mocks headless de navegador (mockWebCrypto, createMockStorage)',
    ],
    tags: ['Testing', 'Vitest', 'Zoneless'],
  },
  schematics: {
    title: 'Schematics Angular CLI',
    tagline:
      'Configuración en un comando con ng-add, servicios de Browser APIs y stores zoneless con Signals.',
    description:
      'Generadores oficiales para Angular CLI 20–22: configuración automática con ng-add, servicios tipados de Browser APIs (api-service) y stores zoneless con Signals (signal-store).',
    highlights: [
      'ng-add: instala paquetes y registra providers en app.config.ts',
      'api-service: genera servicios standalone de Browser APIs con tests',
      'signal-store: genera stores zoneless con selectores computed() y specs',
    ],
    tags: ['Angular CLI', 'Generadores'],
  },
};

export const ES_PACKAGES: readonly EsPackageCard[] = PACKAGES.map((pkg) => {
  const localized = ES_PACKAGE_LOCALIZATIONS[pkg.name];
  return {
    name: pkg.name,
    title: localized?.title ?? pkg.title ?? pkg.name,
    npmPackage: pkg.npmPackage,
    tagline: localized?.tagline ?? pkg.tagline,
    description: localized?.description ?? pkg.description,
    highlights: localized?.highlights ?? pkg.highlights,
    installCmd: pkg.installCmd,
    docsLink: pkg.docsLink,
    demoLink: pkg.demoLink,
    tags: localized?.tags ?? pkg.tags ?? [],
    isLocalized: Boolean(localized),
  };
});

export const README_ES_GITHUB_URL =
  'https://github.com/Gaspar1992/angular-helpers/blob/main/README.es.md';
