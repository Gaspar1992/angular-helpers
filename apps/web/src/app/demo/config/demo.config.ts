export interface DemoSection {
  path: string;
  title: string;
  description: string;
  icon: string;
  packageName: string;
}

export interface DemoRouteMetadata {
  readonly path: string;
  readonly title: string;
  readonly description: string;
  readonly image: string;
  readonly keywords: string;
}

export const DEFAULT_DEMO_OG_IMAGE = '/icon.png';

export const DEMO_HOME_METADATA: DemoRouteMetadata = {
  path: '/demo',
  title: 'Interactive Demos',
  description:
    'Live interactive Angular demos for Browser Web APIs, Security, Reactive Storage, Worker HTTP, OpenLayers, and Yjs CRDT.',
  image: DEFAULT_DEMO_OG_IMAGE,
  keywords:
    'Angular, demos, Browser Web APIs, Security, Storage, Worker HTTP, OpenLayers, Yjs, Signals',
};

export const PUBLIC_DEMO_SECTIONS: readonly DemoSection[] = [
  {
    path: '/demo/browser-apis',
    title: 'Browser Web APIs',
    description: 'Geolocation, Camera, WebSocket, Clipboard, and 33 more typed Angular services.',
    icon: '🌐',
    packageName: '@angular-helpers/browser-web-apis',
  },
  {
    path: '/demo/security',
    title: 'Security',
    description:
      'ReDoS-safe regex, WebCrypto, SecureStorage, InputSanitizer, and PasswordStrength.',
    icon: '🛡️',
    packageName: '@angular-helpers/security',
  },
  {
    path: '/demo/security-utilities',
    title: 'Security Utilities',
    description:
      'Reactive Forms validators, JWT inspection, HIBP, CSRF, rate limiter, and sensitive clipboard.',
    icon: '🧰',
    packageName: '@angular-helpers/security',
  },
  {
    path: '/demo/security-signal-forms',
    title: 'Security — Signal Forms',
    description:
      'Angular v21 Signal Forms validators with sync strongPassword and async hibpPassword rules.',
    icon: '🧪',
    packageName: '@angular-helpers/security/signal-forms',
  },
  {
    path: '/demo/worker-http',
    title: 'Worker HTTP',
    description:
      'Off-main-thread HTTP with typed RPC bridge, interceptors, and pluggable serialization.',
    icon: '🚀',
    packageName: '@angular-helpers/worker-http',
  },
  {
    path: '/demo/worker-http-benchmark',
    title: 'Worker HTTP — Benchmarks',
    description:
      'Reproducible benchmarks comparing main-thread vs worker transports across 4 workloads.',
    icon: '📊',
    packageName: '@angular-helpers/worker-http',
  },
  {
    path: '/demo/openlayers',
    title: 'OpenLayers',
    description:
      'Interactive maps with OpenLayers: tile layers, controls, and reactive vector layers.',
    icon: '🗺️',
    packageName: '@angular-helpers/openlayers',
  },
  {
    path: '/demo/storage',
    title: 'Storage & Entity Management',
    description:
      'High-performance reactive local storage with signal bindings, entity state selectors, and automated transaction queuing.',
    icon: '💾',
    packageName: '@angular-helpers/storage',
  },
  {
    path: '/demo/yjs',
    title: 'Yjs CRDT & Collaboration',
    description:
      'Real-time collaborative CRDT state with Angular Signals, UndoManager, and presence awareness.',
    icon: '🔄',
    packageName: '@angular-helpers/yjs',
  },
];

export const PUBLIC_DEMO_METADATA: readonly DemoRouteMetadata[] = [
  DEMO_HOME_METADATA,
  ...PUBLIC_DEMO_SECTIONS.map((section): DemoRouteMetadata => ({
    path: section.path,
    title: `${section.title} — Demo`,
    description: section.description,
    image: DEFAULT_DEMO_OG_IMAGE,
    keywords: `Angular, ${section.title}, ${section.packageName}, interactive demo`,
  })),
];

export const DEMO_ROUTE_METADATA: Readonly<Record<string, DemoRouteMetadata>> = Object.fromEntries(
  PUBLIC_DEMO_METADATA.map((entry) => [entry.path, entry]),
);

export function getDemoRouteMetadata(path: string): DemoRouteMetadata | null {
  return DEMO_ROUTE_METADATA[path] ?? null;
}

export function formatDemoDocumentTitle(path: string): string {
  const meta = getDemoRouteMetadata(path);
  return meta ? `${meta.title} — Angular Helpers` : 'Angular Helpers';
}
