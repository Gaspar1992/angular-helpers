export type DocsDemoSection =
  | 'core'
  | 'browser-web-apis'
  | 'security'
  | 'worker-http'
  | 'openlayers'
  | 'storage'
  | 'yjs'
  | 'testing'
  | 'schematics'
  | 'ai';

export interface DocsDemoRouteMeta {
  readonly demoRoute: string;
  readonly demoTab?: string;
  readonly anchorId: string;
}

const BROWSER_WEB_API_DEMO_TABS: Partial<Readonly<Record<string, string>>> = {
  'page-visibility': 'observers',
  'network-information': 'observers',
  'resize-observer': 'observers',
  'intersection-observer': 'observers',
  camera: 'media',
  'media-devices': 'media',
  'media-recorder': 'media',
  'speech-synthesis': 'media',
  'screen-wake-lock': 'system',
  'screen-orientation': 'system',
  fullscreen: 'system',
  vibration: 'system',
  'eye-dropper': 'system',
  'idle-detector': 'system',
  clipboard: 'storage',
  'file-system-access': 'storage',
  'broadcast-channel': 'realtime',
  'server-sent-events': 'realtime',
  'web-transport': 'realtime',
  geolocation: 'location',
  notification: 'location',
};

const WORKER_HTTP_DEMO_ANCHORS: Partial<Readonly<Record<string, string>>> = {
  transport: 'transport',
  interceptors: 'worker-http-hmac',
  serializer: 'serializer',
  backend: 'backend',
  crypto: 'worker-http-aes',
  'streams-polyfill': 'streams-polyfill',
  'esbuild-plugin': 'worker-http-hash',
  realtime: 'worker-http-cancellation',
  'worker-http-resource': 'worker-http-vs-httpclient',
};

const SECURITY_DEMO_META: Partial<Readonly<Record<string, DocsDemoRouteMeta>>> = {
  'regex-security': { demoRoute: '/demo/security', anchorId: 'regex-security' },
  'regex-security-builder': { demoRoute: '/demo/security', anchorId: 'regex-security' },
  'web-crypto': { demoRoute: '/demo/security', anchorId: 'web-crypto' },
  'secure-storage': { demoRoute: '/demo/security', anchorId: 'secure-storage' },
  'input-sanitizer': { demoRoute: '/demo/security', anchorId: 'input-sanitizer' },
  'password-strength': { demoRoute: '/demo/security', anchorId: 'password-strength' },
  'rate-limiter': { demoRoute: '/demo/security', anchorId: 'rate-limiter' },
  jwt: { demoRoute: '/demo/security-utilities', anchorId: 'jwt' },
  hibp: { demoRoute: '/demo/security-utilities', anchorId: 'hibp' },
  csrf: { demoRoute: '/demo/security-utilities', anchorId: 'csrf' },
  'sensitive-clipboard': {
    demoRoute: '/demo/security-utilities',
    anchorId: 'sensitive-clipboard',
  },
  'security-validators': {
    demoRoute: '/demo/security-utilities',
    anchorId: 'security-validators',
  },
  'signal-forms-validators': {
    demoRoute: '/demo/security-signal-forms',
    anchorId: 'signal-forms-validators',
  },
};

const STORAGE_DEMO_META: Partial<Readonly<Record<string, DocsDemoRouteMeta>>> = {
  'inject-storage-signal': {
    demoRoute: '/demo/storage',
    demoTab: 'sync',
    anchorId: 'storage-sync',
  },
  'inject-entity-store': {
    demoRoute: '/demo/storage',
    demoTab: 'entities',
    anchorId: 'storage-entities',
  },
  'local-transport': {
    demoRoute: '/demo/storage',
    demoTab: 'toon',
    anchorId: 'storage-toon',
  },
  'offline-sync': {
    demoRoute: '/demo/storage',
    demoTab: 'sync',
    anchorId: 'storage-sync',
  },
  'worker-transport': {
    demoRoute: '/demo/storage',
    demoTab: 'crypto',
    anchorId: 'storage-crypto',
  },
  'storage-transport': {
    demoRoute: '/demo/storage',
    demoTab: 'benchmark',
    anchorId: 'storage-benchmark',
  },
  'storage-resource': {
    demoRoute: '/demo/storage',
    demoTab: 'entities',
    anchorId: 'storage-entities',
  },
  'inject-storage-resource': {
    demoRoute: '/demo/storage',
    demoTab: 'entities',
    anchorId: 'storage-entities',
  },
};

const YJS_DEMO_ANCHORS: Partial<Readonly<Record<string, string>>> = {
  'yjs-signal': 'yjs-collaborative-doc',
  'inject-yjs-undo-manager': 'yjs-collaborative-doc',
  'yjs-text-directive': 'yjs-collaborative-doc',
  'yjs-provider': 'yjs-collaborative-doc',
  'inject-yjs-indexeddb': 'yjs-indexeddb',
  'inject-yjs-awareness': 'yjs-awareness',
  'inject-yjs-websocket': 'yjs-awareness',
};

const CORE_DEMO_ANCHORS: Partial<Readonly<Record<string, string>>> = {
  'inject-platform': 'core-platform-detection',
  'inject-error-boundary-reporter': 'core-platform-detection',
  'assert-injector': 'core-platform-detection',
  'create-injection-token': 'core-platform-detection',
  'is-transferable': 'core-worker-pool',
  'worker-pool': 'core-worker-pool',
  'component-resource': 'core-component-resource',
};

const TESTING_DEMO_ANCHORS: Partial<Readonly<Record<string, string>>> = {
  'signal-testing': 'testing-signal-assertions',
  render: 'testing-vitest-snippet',
};

const SCHEMATICS_DEMO_TABS = new Set(['ng-add', 'api-service', 'signal-store']);

const AI_DEMO_META: Partial<Readonly<Record<string, DocsDemoRouteMeta>>> = {
  'inject-chat': { demoRoute: '/demo/ai', demoTab: 'chat', anchorId: 'ai-streaming-chat' },
  'inject-structured-object': {
    demoRoute: '/demo/ai',
    demoTab: 'chat',
    anchorId: 'ai-structured-object',
  },
  'inject-language-model': {
    demoRoute: '/demo/ai',
    demoTab: 'chat',
    anchorId: 'ai-language-model',
  },
  'provide-ai': { demoRoute: '/demo/ai', demoTab: 'chat', anchorId: 'ai-language-model' },
  'with-built-in-prompt': {
    demoRoute: '/demo/ai',
    demoTab: 'chat',
    anchorId: 'ai-language-model',
  },
  'with-fallback-provider': {
    demoRoute: '/demo/ai',
    demoTab: 'chat',
    anchorId: 'ai-language-model',
  },
  'create-built-in-prompt-provider': {
    demoRoute: '/demo/ai',
    demoTab: 'chat',
    anchorId: 'ai-language-model',
  },
  'normalize-ai-availability': {
    demoRoute: '/demo/ai',
    demoTab: 'chat',
    anchorId: 'ai-language-model',
  },
  'inject-web-mcp-support': {
    demoRoute: '/demo/ai',
    demoTab: 'chat',
    anchorId: 'ai-language-model',
  },
  'inject-ai-agent': { demoRoute: '/demo/ai', demoTab: 'agent', anchorId: 'ai-agent' },
  'inject-summarizer': { demoRoute: '/demo/ai', demoTab: 'tasks', anchorId: 'ai-tasks-suite' },
  'inject-translator': { demoRoute: '/demo/ai', demoTab: 'tasks', anchorId: 'ai-tasks-suite' },
  'inject-language-detector': {
    demoRoute: '/demo/ai',
    demoTab: 'tasks',
    anchorId: 'ai-tasks-suite',
  },
  'inject-writer': { demoRoute: '/demo/ai', demoTab: 'tasks', anchorId: 'ai-tasks-suite' },
  'inject-rewriter': { demoRoute: '/demo/ai', demoTab: 'tasks', anchorId: 'ai-tasks-suite' },
  'ai-resource': {
    demoRoute: '/demo/ai',
    demoTab: 'resources',
    anchorId: 'ai-resources-routing',
  },
  'ai-forms': {
    demoRoute: '/demo/ai',
    demoTab: 'forms',
    anchorId: 'ai-forms-autofill',
  },
};

export function resolveDemoRouteMeta(
  section: DocsDemoSection,
  serviceId: string,
): DocsDemoRouteMeta | null {
  switch (section) {
    case 'browser-web-apis': {
      const demoTab = BROWSER_WEB_API_DEMO_TABS[serviceId];
      return demoTab ? { demoRoute: '/demo/browser-apis', demoTab, anchorId: serviceId } : null;
    }
    case 'worker-http': {
      const anchorId = WORKER_HTTP_DEMO_ANCHORS[serviceId];
      return anchorId ? { demoRoute: '/demo/worker-http', anchorId } : null;
    }
    case 'security':
      return SECURITY_DEMO_META[serviceId] ?? null;
    case 'storage':
      return STORAGE_DEMO_META[serviceId] ?? null;
    case 'openlayers':
      return { demoRoute: '/demo/openlayers', anchorId: 'openlayers-interactive-map' };
    case 'yjs': {
      const anchorId = YJS_DEMO_ANCHORS[serviceId];
      return anchorId ? { demoRoute: '/demo/yjs', anchorId } : null;
    }
    case 'core':
      return {
        demoRoute: '/demo/core',
        anchorId: CORE_DEMO_ANCHORS[serviceId] ?? 'core-signal-operators',
      };
    case 'testing':
      return {
        demoRoute: '/demo/testing',
        anchorId: TESTING_DEMO_ANCHORS[serviceId] ?? 'testing-browser-api-mocks',
      };
    case 'schematics':
      return {
        demoRoute: '/demo/schematics',
        ...(SCHEMATICS_DEMO_TABS.has(serviceId) ? { demoTab: serviceId } : {}),
        anchorId: SCHEMATICS_DEMO_TABS.has(serviceId)
          ? `schematics-${serviceId}`
          : 'schematics-ng-add',
      };
    case 'ai':
      return AI_DEMO_META[serviceId] ?? null;
  }
}
