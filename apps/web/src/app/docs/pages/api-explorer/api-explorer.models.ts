import { PACKAGES } from '../../../core/config/packages.data';
import { getNavLibrariesForVersion } from '../../config/docs-nav.data';
import { BROWSER_WEB_APIS_SERVICES } from '../../data/browser-web-apis.data';
import { CORE_SERVICES } from '../../data/core.data';
import { OPENLAYERS_SERVICES } from '../../data/openlayers.data';
import { SCHEMATICS_SERVICES } from '../../data/schematics.data';
import { SECURITY_SERVICES } from '../../data/security.data';
import { STORAGE_SERVICES } from '../../data/storage.data';
import { TESTING_SERVICES } from '../../data/testing.data';
import { WORKER_HTTP_ENTRIES } from '../../data/worker-http.data';
import { YJS_SERVICES } from '../../data/yjs.data';
import { AngularVersion } from '../../models/angular-version.model';
import type { ServiceDoc } from '../../models/doc-meta.model';

export type ApiSortOption = 'package' | 'az' | 'section';

export interface ApiCatalogEntry {
  readonly id: string;
  readonly label: string;
  readonly route: string;
  readonly packageId: string;
  readonly packageLabel: string;
  readonly npmPackage: string;
  readonly packageOrder: number;
  readonly section: string;
  readonly description: string;
  readonly fnName: string | null;
  readonly hasFn: boolean;
  readonly experimental: boolean;
  readonly since?: AngularVersion;
  readonly searchHaystack: string;
}

export interface ApiPackageOption {
  readonly id: string;
  readonly label: string;
  readonly npmPackage: string;
  readonly count: number;
}

interface DocMetadataLookup {
  readonly description: string;
  readonly fnName: string | null;
  readonly apiName: string | null;
}

const PACKAGE_DOC_SOURCES: readonly { packageId: string; docs: readonly ServiceDoc[] }[] = [
  { packageId: 'core', docs: CORE_SERVICES },
  { packageId: 'browser-web-apis', docs: BROWSER_WEB_APIS_SERVICES },
  { packageId: 'security', docs: SECURITY_SERVICES },
  { packageId: 'worker-http', docs: WORKER_HTTP_ENTRIES },
  { packageId: 'storage', docs: STORAGE_SERVICES },
  { packageId: 'openlayers', docs: OPENLAYERS_SERVICES },
  { packageId: 'yjs', docs: YJS_SERVICES },
  { packageId: 'testing', docs: TESTING_SERVICES },
  { packageId: 'schematics', docs: SCHEMATICS_SERVICES },
];

function stripMarkdownBackticks(text: string): string {
  return text.replace(/`/g, '').trim();
}

const DOC_META_BY_ROUTE: ReadonlyMap<string, DocMetadataLookup> = (() => {
  const map = new Map<string, DocMetadataLookup>();
  for (const { packageId, docs } of PACKAGE_DOC_SOURCES) {
    for (const doc of docs) {
      map.set(`/docs/${packageId}/${doc.id}`, {
        description: stripMarkdownBackticks(doc.description),
        fnName: doc.fnVersion?.name ?? null,
        apiName: doc.apiName ?? null,
      });
    }
  }
  return map;
})();

const NPM_PACKAGE_BY_ID: ReadonlyMap<string, string> = new Map(
  PACKAGES.map((pkg) => [pkg.name, pkg.npmPackage]),
);

export function buildApiCatalogForVersion(version: AngularVersion): readonly ApiCatalogEntry[] {
  const libraries = getNavLibrariesForVersion(version);
  const entries: ApiCatalogEntry[] = [];

  libraries.forEach((lib, packageOrder) => {
    const npmPackage = NPM_PACKAGE_BY_ID.get(lib.id) ?? `@angular-helpers/${lib.id}`;

    for (const section of lib.sections) {
      for (const item of section.items) {
        const meta = DOC_META_BY_ROUTE.get(item.route);
        const description = meta?.description || `${lib.label} — ${section.title}`;
        const fnName = meta?.fnName ?? null;
        const apiName = meta?.apiName ?? null;

        const searchParts = [
          item.label,
          lib.id,
          lib.label,
          npmPackage,
          section.title,
          description,
          fnName ?? '',
          apiName ?? '',
          item.hasFn ? 'fn function inject' : '',
          item.experimental ? 'exp experimental' : '',
        ];

        entries.push({
          id: `${lib.id}:${item.route}`,
          label: item.label,
          route: item.route,
          packageId: lib.id,
          packageLabel: lib.label,
          npmPackage,
          packageOrder,
          section: section.title,
          description,
          fnName,
          hasFn: Boolean(item.hasFn),
          experimental: Boolean(item.experimental),
          since: item.since,
          searchHaystack: searchParts.join(' ').toLowerCase(),
        });
      }
    }
  });

  return entries;
}

export function buildPackageOptionsForVersion(
  version: AngularVersion,
): readonly ApiPackageOption[] {
  const libraries = getNavLibrariesForVersion(version);
  return libraries.map((lib) => ({
    id: lib.id,
    label: lib.label,
    npmPackage: NPM_PACKAGE_BY_ID.get(lib.id) ?? `@angular-helpers/${lib.id}`,
    count: lib.sections.reduce((sum, sec) => sum + sec.items.length, 0),
  }));
}

export function parseSortOption(raw: string | null | undefined): ApiSortOption {
  if (raw === 'az' || raw === 'section') {
    return raw;
  }
  return 'package';
}

export function sortApiEntries(
  entries: readonly ApiCatalogEntry[],
  sort: ApiSortOption,
): ApiCatalogEntry[] {
  const sorted = [...entries];
  switch (sort) {
    case 'az':
      sorted.sort((a, b) => a.label.localeCompare(b.label) || a.packageOrder - b.packageOrder);
      break;
    case 'section':
      sorted.sort(
        (a, b) =>
          a.section.localeCompare(b.section) ||
          a.label.localeCompare(b.label) ||
          a.packageOrder - b.packageOrder,
      );
      break;
    case 'package':
    default:
      sorted.sort((a, b) => a.packageOrder - b.packageOrder || a.label.localeCompare(b.label));
      break;
  }
  return sorted;
}
