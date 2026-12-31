import { PACKAGES } from '../../../core/config/packages.data';
import { getNavLibrariesForVersion } from '../../config/docs-nav.data';
import { AngularVersion } from '../../models/angular-version.model';
import type { SsrSupport } from '../../models/doc-meta.model';
import { API_EXPLORER_DOC_META, type ApiExplorerDocMeta } from './api-explorer-meta.generated';

export type ApiSortOption = 'package' | 'az' | 'section';

export type ApiStabilityStatus = 'stable' | 'experimental' | 'deprecated';

export const ALL_API_STATUSES: readonly ApiStabilityStatus[] = [
  'stable',
  'experimental',
  'deprecated',
];

export const DEFAULT_API_STATUSES: readonly ApiStabilityStatus[] = ['stable', 'experimental'];

const VALID_API_STATUS_SET = new Set<string>(ALL_API_STATUSES);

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
  readonly deprecated: boolean;
  readonly status: ApiStabilityStatus;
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
        const ssrSupport = meta?.ssrSupport ?? null;
        const deprecated = Boolean(meta?.deprecated);
        const experimental = Boolean(item.experimental);
        const status: ApiStabilityStatus = deprecated
          ? 'deprecated'
          : experimental
            ? 'experimental'
            : 'stable';
        const importPath = meta?.importPath ?? npmPackage;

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
          experimental ? 'exp experimental' : '',
          deprecated ? 'dep deprecated' : '',
          status,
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
          experimental,
          deprecated,
          status,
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

export function parseStatusParam(
  rawValues: readonly string[],
  legacyExp: boolean,
): readonly ApiStabilityStatus[] {
  const parsed = rawValues
    .flatMap((entry) => entry.split(','))
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry): entry is ApiStabilityStatus => VALID_API_STATUS_SET.has(entry));

  if (parsed.length > 0) {
    const selectedSet = new Set(parsed);
    return ALL_API_STATUSES.filter((status) => selectedSet.has(status));
  }

  if (legacyExp) {
    return ['experimental'];
  }

  return DEFAULT_API_STATUSES;
}

export function isDefaultStatusSelection(statuses: readonly ApiStabilityStatus[]): boolean {
  if (statuses.length !== DEFAULT_API_STATUSES.length) {
    return false;
  }
  const set = new Set(statuses);
  return DEFAULT_API_STATUSES.every((status) => set.has(status));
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
