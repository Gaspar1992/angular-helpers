import { PACKAGES, SERVICE_COUNT, type PackageInfo } from '../../core/config/packages.data';

export interface DemoSection {
  path: string;
  title: string;
  description: string;
  icon: string;
  packageName: string;
  npmPackage: string;
  docsLink: string;
}

export interface DemoPackageContext {
  readonly docsLink: string;
  readonly npmPackage: string;
  readonly packageTitle: string;
  readonly isPackageDemo: boolean;
}

export interface DemoRouteMetadata {
  readonly path: string;
  readonly title: string;
  readonly description: string;
  readonly image: string;
  readonly keywords: string;
}

const PACKAGES_BY_NAME: ReadonlyMap<string, PackageInfo> = new Map(
  PACKAGES.map((pkg) => [pkg.name, pkg]),
);

function requirePackage(name: string): PackageInfo {
  const pkg = PACKAGES_BY_NAME.get(name);
  if (!pkg) {
    throw new Error(`Unknown package in PACKAGES catalog: ${name}`);
  }
  return pkg;
}

const BROWSER_WEB_APIS_PKG = requirePackage('browser-web-apis');
const SECURITY_PKG = requirePackage('security');
const WORKER_HTTP_PKG = requirePackage('worker-http');
const OPENLAYERS_PKG = requirePackage('openlayers');
const STORAGE_PKG = requirePackage('storage');
const YJS_PKG = requirePackage('yjs');

const BROWSER_WEB_APIS_NAMED_SERVICES = 4;

export const DEFAULT_DEMO_OG_IMAGE = '/og-card.png';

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
    description: `Geolocation, Camera, WebSocket, Clipboard, and ${SERVICE_COUNT - BROWSER_WEB_APIS_NAMED_SERVICES} more typed Angular services.`,
    icon: '🌐',
    packageName: BROWSER_WEB_APIS_PKG.npmPackage,
    npmPackage: BROWSER_WEB_APIS_PKG.npmPackage,
    docsLink: BROWSER_WEB_APIS_PKG.docsLink,
  },
  {
    path: '/demo/security',
    title: 'Security',
    description:
      'ReDoS-safe regex, WebCrypto, SecureStorage, InputSanitizer, and PasswordStrength.',
    icon: '🛡️',
    packageName: SECURITY_PKG.npmPackage,
    npmPackage: SECURITY_PKG.npmPackage,
    docsLink: SECURITY_PKG.docsLink,
  },
  {
    path: '/demo/security-utilities',
    title: 'Security Utilities',
    description:
      'Reactive Forms validators, JWT inspection, HIBP, CSRF, rate limiter, and sensitive clipboard.',
    icon: '🧰',
    packageName: SECURITY_PKG.npmPackage,
    npmPackage: SECURITY_PKG.npmPackage,
    docsLink: SECURITY_PKG.docsLink,
  },
  {
    path: '/demo/security-signal-forms',
    title: 'Security — Signal Forms',
    description:
      'Angular v21 Signal Forms validators with sync strongPassword and async hibpPassword rules.',
    icon: '🧪',
    packageName: '@angular-helpers/security/signal-forms',
    npmPackage: SECURITY_PKG.npmPackage,
    docsLink: SECURITY_PKG.docsLink,
  },
  {
    path: '/demo/worker-http',
    title: 'Worker HTTP',
    description:
      'Off-main-thread HTTP with typed RPC bridge, interceptors, and pluggable serialization.',
    icon: '🚀',
    packageName: WORKER_HTTP_PKG.npmPackage,
    npmPackage: WORKER_HTTP_PKG.npmPackage,
    docsLink: WORKER_HTTP_PKG.docsLink,
  },
  {
    path: '/demo/worker-http-benchmark',
    title: 'Worker HTTP — Benchmarks',
    description:
      'Reproducible benchmarks comparing main-thread vs worker transports across 4 workloads.',
    icon: '📊',
    packageName: WORKER_HTTP_PKG.npmPackage,
    npmPackage: WORKER_HTTP_PKG.npmPackage,
    docsLink: WORKER_HTTP_PKG.docsLink,
  },
  {
    path: '/demo/openlayers',
    title: 'OpenLayers',
    description:
      'Interactive maps with OpenLayers: tile layers, controls, and reactive vector layers.',
    icon: '🗺️',
    packageName: OPENLAYERS_PKG.npmPackage,
    npmPackage: OPENLAYERS_PKG.npmPackage,
    docsLink: OPENLAYERS_PKG.docsLink,
  },
  {
    path: '/demo/storage',
    title: 'Storage & Entity Management',
    description:
      'High-performance reactive local storage with signal bindings, entity state selectors, and automated transaction queuing.',
    icon: '💾',
    packageName: STORAGE_PKG.npmPackage,
    npmPackage: STORAGE_PKG.npmPackage,
    docsLink: STORAGE_PKG.docsLink,
  },
  {
    path: '/demo/yjs',
    title: 'Yjs CRDT & Collaboration',
    description:
      'Real-time collaborative CRDT state with Angular Signals, UndoManager, and presence awareness.',
    icon: '🔄',
    packageName: YJS_PKG.npmPackage,
    npmPackage: YJS_PKG.npmPackage,
    docsLink: YJS_PKG.docsLink,
  },
];

const SECTIONS_BY_PATH_LENGTH = [...PUBLIC_DEMO_SECTIONS].sort(
  (a, b) => b.path.length - a.path.length,
);

const DEFAULT_DEMO_PACKAGE_CONTEXT: DemoPackageContext = {
  docsLink: '/docs',
  npmPackage: BROWSER_WEB_APIS_PKG.npmPackage,
  packageTitle: 'Angular Helpers',
  isPackageDemo: false,
};

function normalizeDemoPath(url: string): string {
  const clean = url.split(/[?#]/)[0] ?? '/';
  return clean.length > 1 ? clean.replace(/\/+$/, '') : clean;
}

export function getDemoPackageContext(url: string): DemoPackageContext {
  const normalized = normalizeDemoPath(url);
  const matched = SECTIONS_BY_PATH_LENGTH.find(
    (section) => normalized === section.path || normalized.startsWith(`${section.path}/`),
  );
  if (!matched) {
    return DEFAULT_DEMO_PACKAGE_CONTEXT;
  }
  return {
    docsLink: matched.docsLink,
    npmPackage: matched.npmPackage,
    packageTitle: matched.title,
    isPackageDemo: true,
  };
}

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
