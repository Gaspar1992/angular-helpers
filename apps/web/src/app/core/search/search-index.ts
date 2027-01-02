import { PACKAGES } from '../config/packages.data';
import {
  DOCS_NAV_LIBRARIES,
  getExcludedFnRoutesForVersion,
  getExcludedNavRoutesForVersion,
} from '../../docs/config/docs-nav.data';
import type { AngularVersion } from '../../docs/models/angular-version.model';
import {
  GETTING_STARTED_GUIDE_ITEMS,
  type GuideNavItem,
} from '../../docs/config/getting-started.data';
import { BLOG_POSTS } from '../../blog/config/posts.data';
import { PUBLIC_DEMO_SECTIONS } from '../../demo/config/demo.config';
import { CORE_SERVICES } from '../../docs/data/core.data';
import { BROWSER_WEB_APIS_SERVICES } from '../../docs/data/browser-web-apis.data';
import { SECURITY_SERVICES } from '../../docs/data/security.data';
import { WORKER_HTTP_ENTRIES } from '../../docs/data/worker-http.data';
import { STORAGE_SERVICES } from '../../docs/data/storage.data';
import { OPENLAYERS_SERVICES } from '../../docs/data/openlayers.data';
import { YJS_SERVICES } from '../../docs/data/yjs.data';
import { AI_SERVICES } from '../../docs/data/ai.data';
import { TESTING_SERVICES } from '../../docs/data/testing.data';
import { SCHEMATICS_SERVICES } from '../../docs/data/schematics.data';
import { resolveDemoRouteMeta } from '../../docs/services/docs-demo-route-meta';
import type { ServiceDoc } from '../../docs/models/doc-meta.model';
import {
  resolveSearchCategory,
  resolveSearchPackageId,
  type SearchFilterCategory,
  type SearchResponse,
  type SearchResult,
  type SearchResultKind,
} from './search-utils';

export { type SearchFilterCategory, type SearchResponse, type SearchResult, type SearchResultKind };

export interface SearchIndexEntry {
  result: SearchResult;
  primarySymbol: string;
  primarySymbolLower: string;
  secondarySymbolsLower: string[];
  tagsLower: string[];
  descriptionLower: string;
  notesRaw: string[];
  notesLower: string[];
}

export interface SearchOptions {
  limit?: number;
  category?: SearchFilterCategory;
  packageId?: string;
  version?: AngularVersion;
}

export const DEFAULT_SEARCH_LIMIT = 20;

const EXCLUDED_ROUTES_BY_VERSION = new Map<AngularVersion, ReadonlySet<string>>();
const EXCLUDED_FN_ROUTES_BY_VERSION = new Map<AngularVersion, ReadonlySet<string>>();

function getExcludedRoutesForVersion(version?: AngularVersion): ReadonlySet<string> | null {
  if (!version) {
    return null;
  }
  let excluded = EXCLUDED_ROUTES_BY_VERSION.get(version);
  if (!excluded) {
    excluded = getExcludedNavRoutesForVersion(version);
    EXCLUDED_ROUTES_BY_VERSION.set(version, excluded);
  }
  return excluded.size > 0 ? excluded : null;
}

function getExcludedFnRoutes(version?: AngularVersion): ReadonlySet<string> | null {
  if (!version) {
    return null;
  }
  let excluded = EXCLUDED_FN_ROUTES_BY_VERSION.get(version);
  if (!excluded) {
    excluded = getExcludedFnRoutesForVersion(version);
    EXCLUDED_FN_ROUTES_BY_VERSION.set(version, excluded);
  }
  return excluded.size > 0 ? excluded : null;
}

interface PackageDocSource {
  packageId: string;
  docs: readonly ServiceDoc[];
}

const PACKAGE_DOC_SOURCES: readonly PackageDocSource[] = [
  { packageId: 'core', docs: CORE_SERVICES },
  { packageId: 'browser-web-apis', docs: BROWSER_WEB_APIS_SERVICES },
  { packageId: 'security', docs: SECURITY_SERVICES },
  { packageId: 'worker-http', docs: WORKER_HTTP_ENTRIES },
  { packageId: 'storage', docs: STORAGE_SERVICES },
  { packageId: 'openlayers', docs: OPENLAYERS_SERVICES },
  { packageId: 'yjs', docs: YJS_SERVICES },
  { packageId: 'ai', docs: AI_SERVICES },
  { packageId: 'testing', docs: TESTING_SERVICES },
  { packageId: 'schematics', docs: SCHEMATICS_SERVICES },
];

interface BrowserApiDemoEntry {
  id: string;
  title: string;
  description: string;
  tab: string;
  tags: string[];
}

const BROWSER_API_DEMOS: readonly BrowserApiDemoEntry[] = [
  {
    id: 'page-visibility',
    title: 'Page Visibility Demo',
    description: 'Live demo tracking document visibility state and tab focus transitions.',
    tab: 'Observers',
    tags: ['page-visibility', 'injectPageVisibility', 'browser-web-apis'],
  },
  {
    id: 'network-information',
    title: 'Network Information Demo',
    description: 'Live demo inspecting connection type, downlink speed, and online status.',
    tab: 'Observers',
    tags: ['network-information', 'injectNetworkInformation', 'browser-web-apis'],
  },
  {
    id: 'resize-observer',
    title: 'Resize Observer Demo',
    description: 'Interactive demo measuring live element dimensions with ResizeObserver.',
    tab: 'Observers',
    tags: ['resize-observer', 'injectResizeObserver', 'browser-web-apis'],
  },
  {
    id: 'intersection-observer',
    title: 'Intersection Observer Demo',
    description: 'Interactive demo tracking viewport visibility and intersection ratios.',
    tab: 'Observers',
    tags: ['intersection-observer', 'injectIntersectionObserver', 'browser-web-apis'],
  },
  {
    id: 'camera',
    title: 'Camera Demo',
    description: 'Live webcam preview and photo capture using CameraService.',
    tab: 'Media',
    tags: ['camera', 'CameraService', 'browser-web-apis'],
  },
  {
    id: 'media-devices',
    title: 'Media Devices Demo',
    description: 'Interactive enumeration of audio and video input/output devices.',
    tab: 'Media',
    tags: ['media-devices', 'MediaDevicesService', 'browser-web-apis'],
  },
  {
    id: 'media-recorder',
    title: 'Media Recorder Demo',
    description: 'Live audio and video recording stream demo with MediaRecorderService.',
    tab: 'Media',
    tags: ['media-recorder', 'MediaRecorderService', 'browser-web-apis'],
  },
  {
    id: 'speech-synthesis',
    title: 'Speech Synthesis Demo',
    description: 'Interactive text-to-speech voice synthesis playground.',
    tab: 'Media',
    tags: ['speech-synthesis', 'SpeechSynthesisService', 'browser-web-apis'],
  },
  {
    id: 'screen-wake-lock',
    title: 'Screen Wake Lock Demo',
    description: 'Live demo preventing screen sleep with ScreenWakeLockService.',
    tab: 'System',
    tags: ['screen-wake-lock', 'injectScreenWakeLock', 'browser-web-apis'],
  },
  {
    id: 'screen-orientation',
    title: 'Screen Orientation Demo',
    description: 'Live demo monitoring device screen orientation angle and lock state.',
    tab: 'System',
    tags: ['screen-orientation', 'injectScreenOrientation', 'browser-web-apis'],
  },
  {
    id: 'fullscreen',
    title: 'Fullscreen Demo',
    description: 'Interactive demo toggling element fullscreen mode.',
    tab: 'System',
    tags: ['fullscreen', 'FullscreenService', 'browser-web-apis'],
  },
  {
    id: 'vibration',
    title: 'Vibration Demo',
    description: 'Interactive haptic vibration pattern demo.',
    tab: 'System',
    tags: ['vibration', 'VibrationService', 'browser-web-apis'],
  },
  {
    id: 'eye-dropper',
    title: 'EyeDropper Demo',
    description: 'Interactive screen color picker demo using the EyeDropper API.',
    tab: 'System',
    tags: ['eye-dropper', 'EyeDropperService', 'browser-web-apis'],
  },
  {
    id: 'idle-detector',
    title: 'Idle Detector Demo',
    description: 'Live demo detecting user idle state and screen lock events.',
    tab: 'System',
    tags: ['idle-detector', 'injectIdleDetector', 'browser-web-apis'],
  },
  {
    id: 'clipboard',
    title: 'Clipboard Demo',
    description:
      'Interactive copy and paste playground using ClipboardService and injectClipboard.',
    tab: 'Storage',
    tags: ['clipboard', 'injectClipboard', 'ClipboardService', 'browser-web-apis'],
  },
  {
    id: 'file-system-access',
    title: 'File System Access Demo',
    description: 'Interactive local file open and save demo with FileSystemAccessService.',
    tab: 'Storage',
    tags: ['file-system-access', 'FileSystemAccessService', 'browser-web-apis'],
  },
  {
    id: 'broadcast-channel',
    title: 'Broadcast Channel Demo',
    description: 'Cross-tab messaging playground powered by BroadcastChannelService.',
    tab: 'Realtime',
    tags: ['broadcast-channel', 'BroadcastChannelService', 'browser-web-apis'],
  },
  {
    id: 'server-sent-events',
    title: 'Server-Sent Events Demo',
    description: 'Live event stream demo using ServerSentEventsService.',
    tab: 'Realtime',
    tags: ['server-sent-events', 'ServerSentEventsService', 'sse', 'browser-web-apis'],
  },
  {
    id: 'web-transport',
    title: 'WebTransport Demo',
    description: 'Interactive bidirectional HTTP/3 stream demo with WebTransport.',
    tab: 'Realtime',
    tags: ['web-transport', 'injectWebTransport', 'browser-web-apis'],
  },
  {
    id: 'geolocation',
    title: 'Geolocation Demo',
    description: 'Live coordinates and position watcher demo using GeolocationService.',
    tab: 'Location',
    tags: ['geolocation', 'injectGeolocation', 'GeolocationService', 'browser-web-apis'],
  },
  {
    id: 'notification',
    title: 'Notifications Demo',
    description: 'Interactive browser notification permission and dispatch demo.',
    tab: 'Location',
    tags: ['notification', 'NotificationService', 'browser-web-apis'],
  },
  {
    id: 'battery',
    title: 'Battery Status Demo',
    description: 'Live demo of charging state and battery level events.',
    tab: 'System',
    tags: ['battery', 'injectBattery', 'BatteryService', 'browser-web-apis'],
  },
];

const CAMEL_CASE_IDENTIFIER_RE = /^[a-z][a-zA-Z0-9]*$/;

function isFunctionSymbolName(name: string): boolean {
  return CAMEL_CASE_IDENTIFIER_RE.test(name.trim());
}

function normalizeSymbolName(name: string): string {
  return name.replace(/\(\)$/, '').trim().toLowerCase();
}

interface NavRouteMeta {
  readonly libraryId: string;
  readonly hasFn: boolean;
}

function buildNavRouteLookup(): ReadonlyMap<string, NavRouteMeta> {
  const lookup = new Map<string, NavRouteMeta>();
  for (const lib of DOCS_NAV_LIBRARIES) {
    for (const section of lib.sections) {
      for (const item of section.items) {
        lookup.set(item.route, {
          libraryId: lib.id,
          hasFn: Boolean(item.hasFn),
        });
      }
    }
  }
  return lookup;
}

function stripMarkdownBackticks(text: string): string {
  return text.replace(/`/g, '').trim();
}

function formatMethodDescription(
  methodName: string,
  description: string,
  signature: string,
  returns: string,
): string {
  const clean = stripMarkdownBackticks(description);
  const genericPrefix = `public method ${methodName.toLowerCase()}`;
  if (!clean || clean.toLowerCase().startsWith(genericPrefix)) {
    return returns ? `Returns ${returns} — ${signature}` : signature;
  }
  return clean;
}

function createEntry(
  result: SearchResult,
  primarySymbol: string,
  secondarySymbols: string[] = [],
  notes: string[] = [],
): SearchIndexEntry {
  const normalizedPrimary = primarySymbol.replace(/\(\)$/, '').trim();
  const normalizedSecondary = secondarySymbols
    .map((s) => s.replace(/\(\)$/, '').trim().toLowerCase())
    .filter((s) => s.length > 0 && s !== normalizedPrimary.toLowerCase());

  const cleanNotes = notes.map(stripMarkdownBackticks).filter(Boolean);

  return {
    result,
    primarySymbol: normalizedPrimary,
    primarySymbolLower: normalizedPrimary.toLowerCase(),
    secondarySymbolsLower: normalizedSecondary,
    tagsLower: (result.tags ?? []).map((t) => t.toLowerCase()),
    descriptionLower: result.description.toLowerCase(),
    notesRaw: cleanNotes,
    notesLower: cleanNotes.map((n) => n.toLowerCase()),
  };
}

const KNOWN_PACKAGE_IDS = new Set(DOCS_NAV_LIBRARIES.map((lib) => lib.id));

function normalizeDemoPackageId(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw
    .toLowerCase()
    .replace(/^@angular-helpers\//, '')
    .replace(/\/.*$/, '')
    .trim();
  if (cleaned === 'browser-apis') return 'browser-web-apis';
  if (cleaned === 'worker-http-benchmark') return 'worker-http';
  return KNOWN_PACKAGE_IDS.has(cleaned) ? cleaned : undefined;
}

const GETTING_STARTED_SECTION_METADATA: Record<
  GuideNavItem['id'],
  {
    readonly title: string;
    readonly description: string;
    readonly secondarySymbols: readonly string[];
    readonly tags: readonly string[];
  }
> = {
  installation: {
    title: 'Installation',
    description:
      'Install Angular Helpers packages with ng add schematics, pnpm, npm, yarn, or bun and wire standalone providers in app.config.ts.',
    secondarySymbols: ['installation', 'install', 'ng add', 'setup'],
    tags: [
      'installation',
      'install',
      'ng add',
      'pnpm',
      'npm',
      'yarn',
      'bun',
      'schematics',
      'getting started',
      'app.config.ts',
    ],
  },
  compatibility: {
    title: 'Compatibility & Peers',
    description: `Angular v20–v22 support matrix and required or optional peer dependencies across all ${PACKAGES.length} Angular Helpers packages.`,
    secondarySymbols: ['peer dependencies', 'compatibility', 'peers', 'version matrix'],
    tags: [
      'compatibility',
      'peer dependencies',
      'peers',
      'angular v20',
      'angular v21',
      'angular v22',
      'support matrix',
      'getting started',
    ],
  },
  'ssr-zoneless': {
    title: 'SSR & Zoneless',
    description:
      'Configure server-side rendering, hydration, injectPlatform() guards, and provideZonelessChangeDetection() without Zone.js.',
    secondarySymbols: ['zoneless', 'ssr', 'ssr-zoneless', 'ssr & zoneless setup'],
    tags: [
      'ssr',
      'zoneless',
      'hydration',
      'prerendering',
      'server-side rendering',
      'injectPlatform',
      'provideZonelessChangeDetection',
      'getting started',
    ],
  },
  migration: {
    title: 'v21 to v22 Migration',
    description:
      'Upgrade from Angular v21 to v22 with backward-compatible standalone providers, CLI schematics, and all new v22 signal and platform APIs.',
    secondarySymbols: ['migration', 'v21 to v22', 'upgrade', 'angular v22 migration'],
    tags: ['migration', 'upgrade', 'v21', 'v22', 'angular v22', 'ng update', 'getting started'],
  },
};

export function buildSearchIndex(): SearchIndexEntry[] {
  const entries: SearchIndexEntry[] = [];
  const packageUrls = new Set(PACKAGES.map((p) => p.docsLink));
  const packageIcons = new Map(PACKAGES.map((p) => [p.name, p.icon]));
  const indexedDocRoutes = new Set<string>();
  const navRouteLookup = buildNavRouteLookup();

  // 0. Core Documentation Guides (/docs/getting-started, its 4 section anchors, and /docs/api)
  entries.push(
    createEntry(
      {
        id: 'guide:getting-started',
        type: 'docs',
        kind: 'guide',
        category: 'guides',
        symbolName: 'Getting Started',
        subtitle: 'Documentation Guide',
        title: 'Getting Started',
        description:
          'Install modular Angular Helpers packages, verify Angular v20–v22 peer dependencies, and configure SSR or zoneless apps.',
        url: '/docs/getting-started',
        icon: '📘',
        tags: [
          'getting started',
          'installation',
          'setup',
          'quick start',
          'onboarding',
          'guide',
          'ng add',
          'pnpm',
          'npm',
          'schematics',
        ],
      },
      'Getting Started',
      ['getting-started', 'quick start', 'onboarding'],
    ),
  );

  for (const item of GETTING_STARTED_GUIDE_ITEMS) {
    const meta = GETTING_STARTED_SECTION_METADATA[item.id];
    const fragment = item.fragment ?? item.id;
    entries.push(
      createEntry(
        {
          id: `guide:getting-started:${item.id}`,
          type: 'docs',
          kind: 'guide',
          category: 'guides',
          symbolName: meta.title,
          subtitle: 'Getting Started · Section',
          title: meta.title,
          description: meta.description,
          url: item.route,
          fragment,
          icon: '📘',
          tags: [...meta.tags],
        },
        meta.title,
        [...meta.secondarySymbols, item.label, item.pillLabel, item.id],
      ),
    );
  }

  entries.push(
    createEntry(
      {
        id: 'guide:api-explorer',
        type: 'docs',
        kind: 'guide',
        category: 'guides',
        symbolName: 'API Explorer',
        subtitle: 'Documentation Reference',
        title: 'API Explorer',
        description: `Browse, filter, and search all services, functional inject() helpers, directives, and experimental APIs across all ${PACKAGES.length} packages.`,
        url: '/docs/api',
        icon: '🧭',
        tags: [
          'api explorer',
          'api',
          'reference',
          'catalog',
          'all apis',
          'services',
          'functions',
          'filter',
        ],
      },
      'API Explorer',
      ['api-explorer', 'api reference', 'api catalog'],
    ),
  );

  // 1. Package Overview Guides
  for (const pkg of PACKAGES) {
    entries.push(
      createEntry(
        {
          id: `pkg:${pkg.name}`,
          type: 'docs',
          kind: 'guide',
          category: 'guides',
          packageId: pkg.name,
          symbolName: pkg.npmPackage,
          subtitle: pkg.npmPackage,
          title: pkg.title ?? pkg.name,
          description: pkg.tagline,
          url: pkg.docsLink,
          icon: pkg.icon,
          tags: [pkg.name, pkg.npmPackage, ...(pkg.tags ?? []), ...pkg.highlights],
        },
        pkg.title ?? pkg.name,
        [pkg.name, pkg.npmPackage],
      ),
    );
  }

  // 2. All 9 package ServiceDoc[] metadata (stripping code examples)
  for (const { packageId, docs } of PACKAGE_DOC_SOURCES) {
    const icon = packageIcons.get(packageId) ?? '📘';

    for (const doc of docs) {
      const url = `/docs/${packageId}/${doc.id}`;
      indexedDocRoutes.add(url);

      const cleanDesc = stripMarkdownBackticks(doc.description);
      const docNotes = (doc.notes ?? []).map(stripMarkdownBackticks);
      const nameParts = doc.name
        .split('/')
        .map((part) => part.trim())
        .filter(Boolean);

      const navMeta = navRouteLookup.get(url);
      const isSchematicRoute = packageId === 'schematics' || navMeta?.libraryId === 'schematics';
      const standaloneFn =
        !isSchematicRoute &&
        nameParts.length === 1 &&
        isFunctionSymbolName(nameParts[0]) &&
        (navMeta === undefined || navMeta.hasFn || !doc.fnVersion);
      const primaryKind: SearchResultKind = standaloneFn ? 'function' : 'service';
      const primaryCategory: Exclude<SearchFilterCategory, 'all'> = standaloneFn
        ? 'functions'
        : 'services';

      const baseTags = [
        packageId,
        doc.importPath,
        ...(doc.apiName ? [doc.apiName] : []),
        ...(doc.category ? [doc.category] : []),
        ...nameParts,
      ];

      const emittedFunctionEntries = new Map<string, SearchIndexEntry>();

      const primaryEntry = createEntry(
        {
          id: `${primaryKind}:${packageId}:${doc.id}`,
          type: 'docs',
          kind: primaryKind,
          category: primaryCategory,
          packageId,
          symbolName: standaloneFn ? nameParts[0] : doc.name,
          subtitle: doc.importPath,
          title: standaloneFn ? `${nameParts[0]}()` : doc.name,
          description: cleanDesc,
          url,
          icon,
          tags: baseTags,
        },
        standaloneFn ? nameParts[0] : doc.name,
        [...nameParts, ...(doc.apiName ? [doc.apiName] : []), doc.id],
        docNotes,
      );
      entries.push(primaryEntry);

      if (standaloneFn) {
        emittedFunctionEntries.set(normalizeSymbolName(nameParts[0]), primaryEntry);
      }

      // Emit dedicated function entries for compound names like "WorkerPool / injectWorkerPool"
      if (!isSchematicRoute && nameParts.length > 1) {
        for (const part of nameParts) {
          if (isFunctionSymbolName(part) && doc.fnVersion?.name !== part) {
            const compoundFnEntry = createEntry(
              {
                id: `fn:${packageId}:${doc.id}:${part}`,
                type: 'docs',
                kind: 'function',
                category: 'functions',
                packageId,
                symbolName: part,
                subtitle: doc.importPath,
                title: `${part}()`,
                description: cleanDesc,
                url,
                icon,
                tags: [packageId, doc.importPath, doc.name, 'function', 'inject'],
              },
              part,
              [doc.name, ...(doc.apiName ? [doc.apiName] : [])],
              docNotes,
            );
            entries.push(compoundFnEntry);
            emittedFunctionEntries.set(normalizeSymbolName(part), compoundFnEntry);
          }
        }
      }

      // Dedicated fnVersion entry (skip if already emitted as the standalone primary function)
      if (doc.fnVersion && !(standaloneFn && doc.fnVersion.name === nameParts[0])) {
        const fnDesc = stripMarkdownBackticks(doc.fnVersion.description);
        const fnVersionEntry = createEntry(
          {
            id: `fn:${packageId}:${doc.id}:${doc.fnVersion.name}`,
            type: 'docs',
            kind: 'function',
            category: 'functions',
            packageId,
            symbolName: doc.fnVersion.name,
            subtitle: doc.fnVersion.importPath || doc.importPath,
            title: `${doc.fnVersion.name}()`,
            description: fnDesc,
            url,
            queryParams: { variant: 'fn' },
            icon,
            tags: [
              packageId,
              doc.fnVersion.importPath || doc.importPath,
              doc.name,
              'function',
              'inject',
            ],
          },
          doc.fnVersion.name,
          [doc.name, ...(doc.apiName ? [doc.apiName] : [])],
          docNotes,
        );
        entries.push(fnVersionEntry);
        emittedFunctionEntries.set(normalizeSymbolName(doc.fnVersion.name), fnVersionEntry);
      }

      // Methods
      for (const method of doc.methods ?? []) {
        const owningFunctionEntry = emittedFunctionEntries.get(normalizeSymbolName(method.name));
        if (owningFunctionEntry) {
          const normalizedSignature = method.signature ? normalizeSymbolName(method.signature) : '';
          if (
            normalizedSignature.length > 0 &&
            normalizedSignature !== owningFunctionEntry.primarySymbolLower &&
            !owningFunctionEntry.secondarySymbolsLower.includes(normalizedSignature)
          ) {
            owningFunctionEntry.secondarySymbolsLower.push(normalizedSignature);
          }
          continue;
        }

        const methodDesc = formatMethodDescription(
          method.name,
          method.description,
          method.signature,
          method.returns,
        );
        entries.push(
          createEntry(
            {
              id: `method:${packageId}:${doc.id}:${method.name}`,
              type: 'docs',
              kind: 'method',
              category: 'methods',
              packageId,
              symbolName: method.name,
              subtitle: `${doc.name} · ${packageId}`,
              title: `${method.name}()`,
              description: methodDesc,
              url,
              icon,
              tags: [packageId, doc.name, doc.importPath, 'method'],
            },
            method.name,
            [method.signature],
          ),
        );
      }

      // Component Inputs
      for (const inputDoc of doc.inputs ?? []) {
        const inputDesc = stripMarkdownBackticks(inputDoc.description);
        entries.push(
          createEntry(
            {
              id: `input:${packageId}:${doc.id}:${inputDoc.name}`,
              type: 'docs',
              kind: 'input',
              category: 'methods',
              packageId,
              symbolName: inputDoc.name,
              subtitle: `${doc.name} · ${packageId}`,
              title: `[${inputDoc.name}]`,
              description: inputDesc || `Input (${inputDoc.type}) on ${doc.name}`,
              url,
              icon,
              tags: [packageId, doc.name, doc.importPath, 'input', inputDoc.type],
            },
            inputDoc.name,
            [`[${inputDoc.name}]`],
          ),
        );
      }

      // Component Outputs
      for (const outputDoc of doc.outputs ?? []) {
        const outputDesc = stripMarkdownBackticks(outputDoc.description);
        entries.push(
          createEntry(
            {
              id: `output:${packageId}:${doc.id}:${outputDoc.name}`,
              type: 'docs',
              kind: 'output',
              category: 'methods',
              packageId,
              symbolName: outputDoc.name,
              subtitle: `${doc.name} · ${packageId}`,
              title: `(${outputDoc.name})`,
              description: outputDesc || `Output (${outputDoc.type}) on ${doc.name}`,
              url,
              icon,
              tags: [packageId, doc.name, doc.importPath, 'output', outputDoc.type],
            },
            outputDoc.name,
            [`(${outputDoc.name})`],
          ),
        );
      }
    }
  }

  // 3. Preserve any DOCS_NAV_LIBRARIES items not already indexed by PACKAGES or ServiceDoc[]
  for (const lib of DOCS_NAV_LIBRARIES) {
    for (const section of lib.sections) {
      for (const item of section.items) {
        if (packageUrls.has(item.route) || indexedDocRoutes.has(item.route)) {
          continue;
        }
        const isFn =
          lib.id !== 'schematics' && (Boolean(item.hasFn) || isFunctionSymbolName(item.label));
        entries.push(
          createEntry(
            {
              id: `nav:${lib.id}:${item.route}`,
              type: 'docs',
              kind: isFn ? 'function' : 'service',
              category: isFn ? 'functions' : 'services',
              packageId: lib.id,
              symbolName: item.label,
              subtitle: `${lib.label} — ${section.title}`,
              title: item.label,
              description: `${lib.label} — ${section.title}`,
              url: item.route,
              icon: packageIcons.get(lib.id) ?? '📘',
              tags: [
                lib.id,
                lib.label,
                section.title,
                ...(item.hasFn ? ['inject', 'function'] : []),
                ...(item.experimental ? ['experimental'] : []),
              ],
            },
            item.label,
          ),
        );
      }
    }
  }

  // 4. Blog Posts
  for (const post of BLOG_POSTS) {
    entries.push(
      createEntry(
        {
          id: `blog:${post.slug}`,
          type: 'blog',
          kind: 'blog',
          category: 'guides',
          subtitle: `Blog · ${post.publishedAt}`,
          title: post.title,
          description: post.excerpt,
          url: `/blog/${post.slug}`,
          icon: '📄',
          tags: post.tags,
          ...(post.lang ? { lang: post.lang } : {}),
        },
        post.title,
        [post.slug],
      ),
    );
  }

  // 5. Top-level Public Demo Sections and Sub-Demos
  for (const demo of PUBLIC_DEMO_SECTIONS) {
    entries.push(
      createEntry(
        {
          id: `demo:section:${demo.path}`,
          type: 'demo',
          kind: 'demo',
          category: 'demos',
          packageId: normalizeDemoPackageId(demo.packageName),
          subtitle: demo.packageName,
          title: demo.title,
          description: demo.description,
          url: demo.path,
          icon: demo.icon,
          tags: [demo.packageName, 'demo', 'playground'],
        },
        demo.title,
        [demo.packageName],
      ),
    );

    for (const sub of demo.subDemos ?? []) {
      if (sub.path === demo.path) {
        continue;
      }
      const subPkg = sub.packageName ?? demo.packageName;
      entries.push(
        createEntry(
          {
            id: `demo:section:${sub.path}`,
            type: 'demo',
            kind: 'demo',
            category: 'demos',
            packageId: normalizeDemoPackageId(subPkg),
            subtitle: subPkg,
            title: sub.title,
            description: sub.description,
            url: sub.path,
            icon: sub.icon ?? demo.icon,
            tags: [subPkg, 'demo', 'playground'],
          },
          sub.title,
          [subPkg],
        ),
      );
    }
  }

  // 6. Individual Browser Web API Demos
  for (const demo of BROWSER_API_DEMOS) {
    const meta = resolveDemoRouteMeta('browser-web-apis', demo.id);
    const queryParams = meta
      ? {
          ...(meta.demoTab ? { tab: meta.demoTab } : {}),
          service: demo.id,
        }
      : undefined;
    entries.push(
      createEntry(
        {
          id: `demo:browser-apis:${demo.id}`,
          type: 'demo',
          kind: 'demo',
          category: 'demos',
          packageId: 'browser-web-apis',
          subtitle: `Interactive Playground · ${demo.tab}`,
          title: demo.title,
          description: demo.description,
          url: meta?.demoRoute ?? '/demo/browser-apis',
          ...(queryParams ? { queryParams } : {}),
          ...(meta?.anchorId ? { fragment: meta.anchorId } : {}),
          icon: '🌐',
          tags: [...demo.tags, 'demo', 'playground', demo.tab.toLowerCase()],
        },
        demo.title,
        [demo.id],
      ),
    );
  }

  return entries;
}

function isWordBoundaryMatch(original: string, matchIndex: number): boolean {
  if (matchIndex === 0) return true;
  const prev = original[matchIndex - 1];
  const curr = original[matchIndex];
  if (prev === '-' || prev === '_' || prev === ' ' || prev === '/' || prev === '.') {
    return true;
  }
  return prev === prev.toLowerCase() && curr === curr.toUpperCase() && curr !== curr.toLowerCase();
}

/**
 * Bounded Damerau-Levenshtein distance with early exit when distance exceeds maxDistance.
 */
function damerauLevenshtein(a: string, b: string, maxDistance: number): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > maxDistance) {
    return maxDistance + 1;
  }

  let prevPrev = new Int32Array(n + 1);
  let prev = new Int32Array(n + 1);
  let curr = new Int32Array(n + 1);

  for (let j = 0; j <= n; j++) {
    prev[j] = j;
  }

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    let rowMin = curr[0];

    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);

      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, prevPrev[j - 2] + 1);
      }

      curr[j] = val;
      if (val < rowMin) {
        rowMin = val;
      }
    }

    if (rowMin > maxDistance) {
      return maxDistance + 1;
    }

    const tmp = prevPrev;
    prevPrev = prev;
    prev = curr;
    curr = tmp;
  }

  return prev[n];
}

const KIND_TIE_BREAK_BONUS: Record<SearchResultKind, number> = {
  function: 45,
  service: 35,
  method: 25,
  input: 20,
  output: 20,
  demo: 15,
  guide: 12,
  blog: 10,
};

function buildSnippet(
  description: string,
  notesRaw: string[],
  notesLower: string[],
  queryLower: string,
): string {
  const maxLen = 140;

  if (description.toLowerCase().includes(queryLower)) {
    return excerptAround(description, queryLower, maxLen);
  }

  const matchedNoteIdx = notesLower.findIndex((n) => n.includes(queryLower));
  if (matchedNoteIdx !== -1) {
    return excerptAround(notesRaw[matchedNoteIdx], queryLower, maxLen);
  }

  return description.length > maxLen
    ? `${trimToWordBoundary(description.slice(0, maxLen - 1))}…`
    : description;
}

function trimToWordBoundary(text: string): string {
  const trimmed = text.trimEnd();
  const lastSpace = trimmed.lastIndexOf(' ');
  return lastSpace > trimmed.length * 0.6 ? trimmed.slice(0, lastSpace) : trimmed;
}

function excerptAround(text: string, queryLower: string, maxLen: number): string {
  if (text.length <= maxLen) {
    return text;
  }
  const idx = text.toLowerCase().indexOf(queryLower);
  if (idx === -1 || idx + queryLower.length <= maxLen - 10) {
    return `${trimToWordBoundary(text.slice(0, maxLen - 1))}…`;
  }
  const start = Math.max(0, idx - Math.floor((maxLen - queryLower.length) / 2));
  const end = Math.min(text.length, start + maxLen);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < text.length ? '…' : '';
  return `${prefix}${text.slice(start, end).trim()}${suffix}`;
}

export function searchIndexWithMeta(
  entries: readonly SearchIndexEntry[],
  rawQuery: string,
  options: SearchOptions = {},
): SearchResponse {
  const trimmed = (rawQuery ?? '').trim();
  if (!trimmed) {
    return { results: [], unfilteredCount: 0 };
  }

  const limit = options.limit ?? DEFAULT_SEARCH_LIMIT;
  const category = options.category ?? 'all';
  const packageId = options.packageId && options.packageId !== 'all' ? options.packageId : 'all';
  const excludedRoutes = getExcludedRoutesForVersion(options.version);
  const excludedFnRoutes = getExcludedFnRoutes(options.version);
  const normalizedQuery = trimmed.toLowerCase().replace(/\(\)$/, '');
  const tokens = normalizedQuery.split(/\s+/).filter(Boolean);

  if (tokens.length === 0) {
    return { results: [], unfilteredCount: 0 };
  }

  const scored: Array<{ entry: SearchIndexEntry; score: number }> = [];
  let unfilteredCount = 0;

  for (const entry of entries) {
    if (excludedRoutes && excludedRoutes.has(entry.result.url)) {
      continue;
    }
    if (
      excludedFnRoutes &&
      entry.result.queryParams?.['variant'] === 'fn' &&
      excludedFnRoutes.has(entry.result.url)
    ) {
      continue;
    }

    let score = 0;

    // 1. Primary symbol / title match
    if (entry.primarySymbolLower === normalizedQuery) {
      score += 1000;
    } else if (entry.primarySymbolLower.startsWith(normalizedQuery)) {
      score +=
        650 +
        Math.round(50 * (normalizedQuery.length / Math.max(entry.primarySymbolLower.length, 1)));
    } else {
      const idx = entry.primarySymbolLower.indexOf(normalizedQuery);
      if (idx !== -1) {
        const boundaryBonus = isWordBoundaryMatch(entry.primarySymbol, idx) ? 80 : 0;
        score +=
          420 +
          boundaryBonus +
          Math.round(30 * (normalizedQuery.length / Math.max(entry.primarySymbolLower.length, 1)));
      }
    }

    // 2. Secondary symbol match (apiName, compound alias, slug)
    if (score === 0 && entry.secondarySymbolsLower.length > 0) {
      for (const sec of entry.secondarySymbolsLower) {
        if (sec === normalizedQuery) {
          score = Math.max(score, 900);
          break;
        }
        if (sec.startsWith(normalizedQuery)) {
          score = Math.max(score, 550);
        } else if (sec.includes(normalizedQuery)) {
          score = Math.max(score, 360);
        }
      }
    }

    // 3. Fuzzy typo-tolerant match on symbols (single-token queries >= 4 chars)
    if (score === 0 && tokens.length === 1 && normalizedQuery.length >= 4) {
      const maxDist = normalizedQuery.length >= 7 ? 2 : 1;
      const primaryDist = damerauLevenshtein(normalizedQuery, entry.primarySymbolLower, maxDist);
      if (primaryDist <= maxDist) {
        score = Math.max(score, 260 - primaryDist * 65);
      } else {
        for (const sec of entry.secondarySymbolsLower) {
          const secDist = damerauLevenshtein(normalizedQuery, sec, maxDist);
          if (secDist <= maxDist) {
            score = Math.max(score, 220 - secDist * 65);
            break;
          }
        }
      }
    }

    // 4. Tags / importPath match
    let tagScore = 0;
    for (const tag of entry.tagsLower) {
      if (tag === normalizedQuery) {
        tagScore = 220;
        break;
      }
      if (tag.startsWith(normalizedQuery)) {
        tagScore = Math.max(tagScore, 150);
      } else if (tag.includes(normalizedQuery)) {
        tagScore = Math.max(tagScore, 90);
      }
    }
    score += tagScore;

    // 5. Description match
    if (entry.descriptionLower.includes(normalizedQuery)) {
      score += 110;
    }

    // 6. Notes match
    if (entry.notesLower.some((note) => note.includes(normalizedQuery))) {
      score += 75;
    }

    // 7. Multi-token query fallback (all tokens present across fields)
    if (score === 0 && tokens.length > 1) {
      const haystack = `${entry.primarySymbolLower} ${entry.secondarySymbolsLower.join(' ')} ${entry.descriptionLower} ${entry.tagsLower.join(' ')} ${entry.notesLower.join(' ')}`;
      if (tokens.every((token) => haystack.includes(token))) {
        score += 280;
      }
    }

    if (score === 0) {
      continue;
    }

    unfilteredCount += 1;

    if (category !== 'all' && resolveSearchCategory(entry.result) !== category) {
      continue;
    }

    if (
      packageId !== 'all' &&
      resolveSearchPackageId(entry.result, KNOWN_PACKAGE_IDS) !== packageId
    ) {
      continue;
    }

    const kindBonus = entry.result.kind ? KIND_TIE_BREAK_BONUS[entry.result.kind] : 0;
    scored.push({ entry, score: score + kindBonus });
  }

  scored.sort(
    (a, b) => b.score - a.score || a.entry.result.title.localeCompare(b.entry.result.title),
  );

  const results = scored.slice(0, limit).map(({ entry }) => ({
    ...entry.result,
    snippet: buildSnippet(
      entry.result.description,
      entry.notesRaw,
      entry.notesLower,
      normalizedQuery,
    ),
  }));

  return { results, unfilteredCount };
}
