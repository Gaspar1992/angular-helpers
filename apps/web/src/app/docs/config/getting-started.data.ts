import { DISCOVERED_PACKAGES } from '../../core/config/packages-registry.generated';
import { DOCS_NAV_LIBRARIES, getNavLibrariesForVersion } from './docs-nav.data';
import { AngularVersion } from '../models/angular-version.model';

export interface GuideNavItem {
  readonly id: 'installation' | 'compatibility' | 'ssr-zoneless' | 'migration';
  readonly label: string;
  readonly pillLabel: string;
  readonly route: string;
  readonly fragment?: string;
}

export interface PeerDependencySpec {
  readonly name: string;
  readonly range: string;
  readonly optional: boolean;
}

export interface PackageCompatibilityEntry {
  readonly id: string;
  readonly label: string;
  readonly npmPackage: string;
  readonly docsLink: string;
  readonly angularRange: string;
  readonly externalPeers: readonly PeerDependencySpec[];
}

export interface AngularVersionSupportRow {
  readonly angular: string;
  readonly status: string;
  readonly packageSupport: string;
  readonly notes: string;
}

export interface V22ApiGroup {
  readonly libraryId: string;
  readonly libraryLabel: string;
  readonly items: readonly { readonly label: string; readonly route: string }[];
}

export function getNpmPackageUrl(npmPackage: string): string {
  return `https://www.npmjs.com/package/${npmPackage}`;
}

export const GETTING_STARTED_GUIDE_ITEMS: readonly GuideNavItem[] = [
  {
    id: 'installation',
    label: 'Installation',
    pillLabel: 'Installation',
    route: '/docs/getting-started',
  },
  {
    id: 'compatibility',
    label: 'Compatibility & Peers',
    pillLabel: 'Compatibility & Peers',
    route: '/docs/getting-started',
    fragment: 'compatibility',
  },
  {
    id: 'ssr-zoneless',
    label: 'SSR & Zoneless',
    pillLabel: 'SSR & Zoneless',
    route: '/docs/getting-started',
    fragment: 'ssr-zoneless',
  },
  {
    id: 'migration',
    label: 'v21 to v22 Migration',
    pillLabel: 'v21 → v22 Migration',
    route: '/docs/getting-started',
    fragment: 'migration',
  },
];

const V22_NEW_API_COUNT = getV22NewApisByLibrary().reduce(
  (sum, group) => sum + group.items.length,
  0,
);

const V21_DOCUMENTED_LIBRARY_IDS = new Set(
  getNavLibrariesForVersion(AngularVersion.v21).map((lib) => lib.id),
);

export const V21_DOCUMENTED_PACKAGE_COUNT = V21_DOCUMENTED_LIBRARY_IDS.size;

const DISCOVERED_PACKAGE_BY_ID = new Map(DISCOVERED_PACKAGES.map((pkg) => [pkg.id, pkg]));

function getAngularRangeForPackage(packageId: string): string {
  const angularRange = DISCOVERED_PACKAGE_BY_ID.get(packageId)?.angularRange;
  if (!angularRange) {
    throw new Error(`Missing Angular peer range in DISCOVERED_PACKAGES for "${packageId}"`);
  }
  return angularRange.replace(/^Angular\s+/, '');
}

export const PACKAGE_COMPATIBILITY_MATRIX: readonly PackageCompatibilityEntry[] = [
  {
    id: 'core',
    label: 'Core Foundation',
    npmPackage: '@angular-helpers/core',
    docsLink: '/docs/core',
    angularRange: getAngularRangeForPackage('core'),
    externalPeers: [],
  },
  {
    id: 'browser-web-apis',
    label: 'Browser Web APIs',
    npmPackage: '@angular-helpers/browser-web-apis',
    docsLink: '/docs/browser-web-apis',
    angularRange: getAngularRangeForPackage('browser-web-apis'),
    externalPeers: [],
  },
  {
    id: 'security',
    label: 'Security Utilities',
    npmPackage: '@angular-helpers/security',
    docsLink: '/docs/security',
    angularRange: getAngularRangeForPackage('security'),
    externalPeers: [],
  },
  {
    id: 'worker-http',
    label: 'Worker HTTP',
    npmPackage: '@angular-helpers/worker-http',
    docsLink: '/docs/worker-http',
    angularRange: getAngularRangeForPackage('worker-http'),
    externalPeers: [
      { name: 'seroval', range: '^1.0.0', optional: true },
      { name: '@toon-format/toon', range: '^2.0.0', optional: true },
      { name: 'web-streams-polyfill', range: '^4.0.0', optional: true },
      { name: 'esbuild', range: '>=0.20.0', optional: true },
    ],
  },
  {
    id: 'storage',
    label: 'Storage & Persistence',
    npmPackage: '@angular-helpers/storage',
    docsLink: '/docs/storage',
    angularRange: getAngularRangeForPackage('storage'),
    externalPeers: [{ name: '@toon-format/toon', range: '^2.0.0', optional: true }],
  },
  {
    id: 'openlayers',
    label: 'OpenLayers',
    npmPackage: '@angular-helpers/openlayers',
    docsLink: '/docs/openlayers',
    angularRange: getAngularRangeForPackage('openlayers'),
    externalPeers: [{ name: 'ol', range: '^10.0.0', optional: false }],
  },
  {
    id: 'yjs',
    label: 'Yjs CRDT',
    npmPackage: '@angular-helpers/yjs',
    docsLink: '/docs/yjs',
    angularRange: getAngularRangeForPackage('yjs'),
    externalPeers: [
      { name: 'yjs', range: '^13.6.0', optional: false },
      { name: 'y-indexeddb', range: '^9.0.0', optional: true },
      { name: 'y-protocols', range: '^1.0.5', optional: true },
      { name: 'y-websocket', range: '^2.0.0 || ^3.0.0', optional: true },
    ],
  },
  {
    id: 'ai',
    label: 'AI Utilities',
    npmPackage: '@angular-helpers/ai',
    docsLink: '/docs/ai',
    angularRange: getAngularRangeForPackage('ai'),
    externalPeers: [
      { name: '@google/adk', range: '^2.7.0', optional: true },
      { name: '@huggingface/transformers', range: '>=3.0.0', optional: true },
      { name: '@mlc-ai/web-llm', range: '>=0.2.0', optional: true },
      { name: 'express', range: '^4.21.0 || ^5.0.0', optional: true },
    ],
  },
  {
    id: 'testing',
    label: 'Testing Utilities',
    npmPackage: '@angular-helpers/testing',
    docsLink: '/docs/testing',
    angularRange: getAngularRangeForPackage('testing'),
    externalPeers: [{ name: 'vitest', range: '^3.0.0 || ^4.0.0', optional: true }],
  },
  {
    id: 'schematics',
    label: 'Angular CLI Schematics',
    npmPackage: '@angular-helpers/schematics',
    docsLink: '/docs/schematics',
    angularRange: getAngularRangeForPackage('schematics'),
    externalPeers: [{ name: 'typescript', range: '^5.8.0 || ^6.0.0', optional: false }],
  },
];

const PACKAGE_COUNT = PACKAGE_COMPATIBILITY_MATRIX.length;
const V22_ONLY_PACKAGES = PACKAGE_COMPATIBILITY_MATRIX.filter(
  (entry) => !V21_DOCUMENTED_LIBRARY_IDS.has(entry.id),
).map((entry) => entry.npmPackage);

export const ANGULAR_VERSION_MATRIX: readonly AngularVersionSupportRow[] = [
  {
    angular: 'Angular v22',
    status: 'Recommended',
    packageSupport: `All ${PACKAGE_COUNT} packages (full API surface)`,
    notes: `Includes all ${V22_NEW_API_COUNT} signal, AI/WebMCP, forms, platform, storage, and security APIs added in v22.`,
  },
  {
    angular: 'Angular v21',
    status: 'Supported (LTS)',
    packageSupport:
      V21_DOCUMENTED_PACKAGE_COUNT === PACKAGE_COUNT
        ? `All ${PACKAGE_COUNT} packages (v21 API docs)`
        : `${V21_DOCUMENTED_PACKAGE_COUNT} of ${PACKAGE_COUNT} packages (v21 API docs)`,
    notes:
      V22_ONLY_PACKAGES.length > 0
        ? `Switch the topbar version dropdown to Angular v21 to filter out v22-only APIs. ${V22_ONLY_PACKAGES.join(' and ')} require Angular v22 docs.`
        : 'Switch the topbar version dropdown to Angular v21 to filter out v22-only APIs.',
  },
  {
    angular: 'Angular v20',
    status: 'Peer Compatible',
    packageSupport: 'Peer range ^20.0.0 || ^21.0.0 || ^22.0.0',
    notes: 'Verified in CI against Angular 20 LTS; standalone providers and zoneless supported.',
  },
];

export const APP_CONFIG_SNIPPET = `import { ApplicationConfig } from '@angular/core';
import { provideBrowserWebApis } from '@angular-helpers/browser-web-apis';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserWebApis(),
  ],
};`;

export const SSR_ZONELESS_SNIPPET = `import { ApplicationConfig, Component, provideZonelessChangeDetection } from '@angular/core';
import { injectPlatform } from '@angular-helpers/core';
import { provideBrowserWebApis, injectClipboard } from '@angular-helpers/browser-web-apis';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZonelessChangeDetection(),
    provideBrowserWebApis(),
  ],
};

@Component({
  selector: 'app-share-button',
  template: \`<button type="button" (click)="copy()">Copy link</button>\`,
})
export class ShareButtonComponent {
  private readonly platform = injectPlatform();
  private readonly clipboard = injectClipboard();

  async copy(): Promise<void> {
    if (!this.platform.isBrowser) return;
    await this.clipboard.writeText(this.platform.window?.location.href ?? '');
  }
}`;

export const MIGRATION_UPGRADE_SNIPPET = `# 1. Upgrade Angular packages to v22
ng update @angular/core @angular/cli

# 2. Update Angular Helpers packages to latest v22.x
pnpm up "@angular-helpers/*"

# 3. Optional: scaffold new v22 standalone services or signal stores
ng add @angular-helpers/schematics`;

export function getV22NewApisByLibrary(): readonly V22ApiGroup[] {
  const groups: V22ApiGroup[] = [];
  for (const lib of DOCS_NAV_LIBRARIES) {
    const items = lib.sections.flatMap((section) =>
      section.items
        .filter((item) => item.since === AngularVersion.v22)
        .map((item) => ({ label: item.label, route: item.route })),
    );
    if (items.length > 0) {
      groups.push({
        libraryId: lib.id,
        libraryLabel: lib.label,
        items,
      });
    }
  }
  return groups;
}
