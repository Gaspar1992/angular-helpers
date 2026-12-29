import { PACKAGES } from '../../../core/config/packages.data';
import { getNavLibrariesForVersion } from '../../config/docs-nav.data';
import { AngularVersion } from '../../models/angular-version.model';
import type { SsrSupport } from '../../models/doc-meta.model';
import { API_EXPLORER_DOC_META, type ApiExplorerDocMeta } from './api-explorer-meta.generated';

export type ApiSortOption = 'package' | 'az' | 'section';

export interface ApiCatalogEntry {
  readonly id: string;
  readonly label: string;
  readonly route: string;
  readonly packageId: string;
  readonly packageLabel: string;
  readonly npmPackage: string;
  readonly importPath: string;
  readonly packageOrder: number;
  readonly section: string;
  readonly description: string;
  readonly fnName: string | null;
  readonly hasFn: boolean;
  readonly experimental: boolean;
  readonly ssrSupport: SsrSupport | null;
  readonly since?: AngularVersion;
  readonly searchHaystack: string;
}

export interface ApiPackageOption {
  readonly id: string;
  readonly label: string;
  readonly npmPackage: string;
  readonly count: number;
}

const DOC_META_BY_ROUTE: ReadonlyMap<string, ApiExplorerDocMeta> = new Map(
  API_EXPLORER_DOC_META.map((entry) => [entry.route, entry]),
);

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
        const importPath = meta?.importPath ?? npmPackage;
        const ssrSupport = meta?.ssrSupport ?? null;

        const searchParts = [
          item.label,
          lib.id,
          lib.label,
          npmPackage,
          importPath,
          section.title,
          description,
          fnName ?? '',
          apiName ?? '',
          item.hasFn ? 'fn function inject' : '',
          item.experimental ? 'exp experimental' : '',
          ssrSupport === 'ssr-safe'
            ? 'ssr ssr-safe server'
            : ssrSupport === 'ssr-noop'
              ? 'ssr-noop noop'
              : ssrSupport === 'browser-only'
                ? 'browser-only'
                : '',
        ];

        entries.push({
          id: `${lib.id}:${item.route}`,
          label: item.label,
          route: item.route,
          packageId: lib.id,
          packageLabel: lib.label,
          npmPackage,
          importPath,
          packageOrder,
          section: section.title,
          description,
          fnName,
          hasFn: Boolean(item.hasFn),
          experimental: Boolean(item.experimental),
          ssrSupport,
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
