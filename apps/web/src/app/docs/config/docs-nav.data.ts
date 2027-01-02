import { AngularVersion } from '../models/angular-version.model';
import { CORE_NAV } from './nav/core.nav';
import { BROWSER_WEB_APIS_NAV } from './nav/browser-web-apis.nav';
import { SECURITY_NAV } from './nav/security.nav';
import { WORKER_HTTP_NAV } from './nav/worker-http.nav';
import { STORAGE_NAV } from './nav/storage.nav';
import { OPENLAYERS_NAV } from './nav/openlayers.nav';
import { YJS_NAV } from './nav/yjs.nav';
import { AI_NAV } from './nav/ai.nav';
import { TESTING_NAV } from './nav/testing.nav';
import { SCHEMATICS_NAV } from './nav/schematics.nav';

export interface NavItem {
  label: string;
  route: string;
  hasFn?: boolean;
  experimental?: boolean;
  since?: AngularVersion;
  fnSince?: AngularVersion;
}

export interface NavSection {
  title: string;
  items: NavItem[];
}

export interface LibraryNav {
  id: string;
  label: string;
  overviewRoute: string;
  sections: NavSection[];
}

export const DOCS_NAV_LIBRARIES: readonly LibraryNav[] = [
  CORE_NAV,
  BROWSER_WEB_APIS_NAV,
  SECURITY_NAV,
  WORKER_HTTP_NAV,
  STORAGE_NAV,
  OPENLAYERS_NAV,
  YJS_NAV,
  AI_NAV,
  TESTING_NAV,
  SCHEMATICS_NAV,
];

export function getNavLibrariesForVersion(version: AngularVersion): readonly LibraryNav[] {
  if (version === AngularVersion.v21) {
    return DOCS_NAV_LIBRARIES.map((lib) => ({
      ...lib,
      sections: lib.sections
        .map((section) => ({
          ...section,
          items: section.items
            .filter((item) => !item.experimental && item.since !== AngularVersion.v22)
            .map((item) =>
              item.fnSince === AngularVersion.v22 ? { ...item, hasFn: false } : item,
            ),
        }))
        .filter((section) => section.items.length > 0),
    })).filter((lib) => lib.sections.length > 0);
  }
  return DOCS_NAV_LIBRARIES;
}

export function getExcludedFnRoutesForVersion(version: AngularVersion): ReadonlySet<string> {
  if (version !== AngularVersion.v21) {
    return new Set();
  }

  const excluded = new Set<string>();
  for (const lib of DOCS_NAV_LIBRARIES) {
    for (const section of lib.sections) {
      for (const item of section.items) {
        if (item.fnSince === AngularVersion.v22) {
          excluded.add(item.route);
        }
      }
    }
  }
  return excluded;
}

export function getExcludedNavRoutesForVersion(version: AngularVersion): ReadonlySet<string> {
  const includedLibraries = getNavLibrariesForVersion(version);
  if (includedLibraries === DOCS_NAV_LIBRARIES) {
    return new Set();
  }

  const includedLibraryIds = new Set(includedLibraries.map((lib) => lib.id));
  const includedItemRoutes = new Set(
    includedLibraries.flatMap((lib) =>
      lib.sections.flatMap((section) => section.items.map((item) => item.route)),
    ),
  );

  const excluded = new Set<string>();
  for (const lib of DOCS_NAV_LIBRARIES) {
    if (!includedLibraryIds.has(lib.id)) {
      excluded.add(lib.overviewRoute);
    }
    for (const section of lib.sections) {
      for (const item of section.items) {
        if (!includedItemRoutes.has(item.route)) {
          excluded.add(item.route);
        }
      }
    }
  }
  return excluded;
}
