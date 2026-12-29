import { PACKAGES, SERVICE_COUNT, type PackageInfo } from '../../core/config/packages.data';
import { getPackageSpotlightImage } from '../../core/config/spotlight-image.config';

export interface DemoSubSection {
  readonly path: string;
  readonly label: string;
  readonly title: string;
  readonly description: string;
  readonly icon?: string;
  readonly packageName?: string;
}

export interface DemoSection {
  path: string;
  title: string;
  description: string;
  icon: string;
  packageName: string;
  npmPackage: string;
  docsLink: string;
  subDemos?: readonly DemoSubSection[];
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
  readonly imageWidth?: string;
  readonly imageHeight?: string;
  readonly imageAlt?: string;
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
const AI_PKG = requirePackage('ai');
const CORE_PKG = requirePackage('core');
const TESTING_PKG = requirePackage('testing');
const SCHEMATICS_PKG = requirePackage('schematics');

const BROWSER_WEB_APIS_NAMED_SERVICES = 4;

export const DEFAULT_DEMO_OG_IMAGE = '/og-card.png';

export const DEMO_HOME_METADATA: DemoRouteMetadata = {
  path: '/demo',
  title: 'Interactive Demos',
  description:
    'Live interactive Angular demos for Browser Web APIs, Security, Worker HTTP, OpenLayers, Reactive Storage, Yjs CRDT, On-Device AI, Core, Testing, and Schematics.',
  image: DEFAULT_DEMO_OG_IMAGE,
  keywords:
    'Angular, demos, Browser Web APIs, Security, Storage, Worker HTTP, OpenLayers, Yjs, AI, Prompt API, Core, Testing, Schematics, Signals',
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
    subDemos: [
      {
        path: '/demo/security',
        label: 'Security Core',
        title: 'Security',
        description:
          'ReDoS-safe regex, WebCrypto, SecureStorage, InputSanitizer, and PasswordStrength.',
      },
      {
        path: '/demo/security-utilities',
        label: 'Utilities',
        title: 'Security Utilities',
        description:
          'Reactive Forms validators, JWT inspection, HIBP, CSRF, rate limiter, and sensitive clipboard.',
        icon: '🧰',
      },
      {
        path: '/demo/security-signal-forms',
        label: 'Signal Forms',
        title: 'Security — Signal Forms',
        description:
          'Angular Signal Forms validators with sync strongPassword and async hibpPassword rules.',
        icon: '🧪',
        packageName: '@angular-helpers/security/signal-forms',
      },
    ],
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
    subDemos: [
      {
        path: '/demo/worker-http',
        label: 'Worker HTTP',
        title: 'Worker HTTP',
        description:
          'Off-main-thread HTTP with typed RPC bridge, interceptors, and pluggable serialization.',
      },
      {
        path: '/demo/worker-http-benchmark',
        label: 'Benchmarks',
        title: 'Worker HTTP — Benchmarks',
        description:
          'Reproducible benchmarks comparing main-thread vs worker transports across 4 workloads.',
        icon: '📊',
      },
    ],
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
  {
    path: '/demo/ai',
    title: 'On-Device AI & Streaming Signals',
    description:
      'Signal-first streaming chat, progressive structured JSON, and W3C Prompt API detection with graceful fallback.',
    icon: '✦',
    packageName: AI_PKG.npmPackage,
    npmPackage: AI_PKG.npmPackage,
    docsLink: AI_PKG.docsLink,
  },
  {
    path: '/demo/core',
    title: 'Core Foundation',
    description:
      'Signal primitives (debouncedSignal, previousSignal), SSR-safe platform tokens, and WorkerPool concurrency.',
    icon: '⚡',
    packageName: CORE_PKG.npmPackage,
    npmPackage: CORE_PKG.npmPackage,
    docsLink: CORE_PKG.docsLink,
  },
  {
    path: '/demo/testing',
    title: 'Testing Utilities',
    description:
      'Typed browser API mocks, in-memory storage harnesses, and deterministic signal stream assertions.',
    icon: '🧪',
    packageName: TESTING_PKG.npmPackage,
    npmPackage: TESTING_PKG.npmPackage,
    docsLink: TESTING_PKG.docsLink,
  },
  {
    path: '/demo/schematics',
    title: 'Angular CLI Schematics',
    description:
      'Interactive code generator previews for ng-add, Browser API wrapper services, and zoneless signal stores.',
    icon: '🛠️',
    packageName: SCHEMATICS_PKG.npmPackage,
    npmPackage: SCHEMATICS_PKG.npmPackage,
    docsLink: SCHEMATICS_PKG.docsLink,
  },
];

interface ResolvedDemoEntry {
  readonly path: string;
  readonly title: string;
  readonly description: string;
  readonly icon: string;
  readonly packageName: string;
  readonly npmPackage: string;
  readonly docsLink: string;
}

const ALL_DEMO_ENTRIES: readonly ResolvedDemoEntry[] = (() => {
  const seen = new Set<string>();
  const resolved: ResolvedDemoEntry[] = [];

  for (const section of PUBLIC_DEMO_SECTIONS) {
    if (!seen.has(section.path)) {
      seen.add(section.path);
      resolved.push({
        path: section.path,
        title: section.title,
        description: section.description,
        icon: section.icon,
        packageName: section.packageName,
        npmPackage: section.npmPackage,
        docsLink: section.docsLink,
      });
    }

    for (const sub of section.subDemos ?? []) {
      if (seen.has(sub.path)) {
        continue;
      }
      seen.add(sub.path);
      resolved.push({
        path: sub.path,
        title: sub.title,
        description: sub.description,
        icon: sub.icon ?? section.icon,
        packageName: sub.packageName ?? section.packageName,
        npmPackage: section.npmPackage,
        docsLink: section.docsLink,
      });
    }
  }

  return resolved;
})();

const SECTIONS_BY_PATH_LENGTH = [...ALL_DEMO_ENTRIES].sort((a, b) => b.path.length - a.path.length);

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
  ...ALL_DEMO_ENTRIES.map((section): DemoRouteMetadata => {
    const title = `${section.title} — Demo`;
    const spotlight = getPackageSpotlightImage(section.npmPackage, `${title} — Angular Helpers`);
    return {
      path: section.path,
      title,
      description: section.description,
      image: spotlight?.image ?? DEFAULT_DEMO_OG_IMAGE,
      ...(spotlight
        ? {
            imageWidth: spotlight.imageWidth,
            imageHeight: spotlight.imageHeight,
            imageAlt: spotlight.imageAlt,
          }
        : {}),
      keywords: `Angular, ${section.title}, ${section.packageName}, interactive demo`,
    };
  }),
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
