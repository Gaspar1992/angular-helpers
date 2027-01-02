import type { ActivatedRouteSnapshot, ResolveFn } from '@angular/router';
import { inject } from '@angular/core';
import { AngularVersion, resolveDocsVersion } from '../services/docs-version.service';
import {
  DOCS_NAV_LIBRARIES,
  getExcludedNavRoutesForVersion,
  getNavLibrariesForVersion,
} from '../config/docs-nav.data';
import type {
  ServiceDetailConfig,
  InterfaceDoc,
} from '../feature/unified-service-detail/unified-service-detail.component';
import type { RelatedApiLink, ServiceDoc } from '../models/doc-meta.model';
import { SeoService, getPackageSpotlightImage } from '../../core/services/seo.service';

const BASE_TITLE = 'Angular Helpers';
const FALLBACK_DOCS_TITLE = `Documentation — ${BASE_TITLE}`;

function getDetailRouteParams(route: ActivatedRouteSnapshot): {
  section: string;
  itemId: string;
} {
  const section = route.url[0]?.path ?? '';
  const paramName =
    section === 'worker-http' || section === 'core' || section === 'schematics' || section === 'ai'
      ? 'entry'
      : section === 'openlayers'
        ? 'component'
        : 'service';
  const itemId = route.paramMap.get(paramName) ?? '';
  return { section, itemId };
}

export type ServiceDetailResolution =
  | {
      readonly status: 'found';
      readonly config: ServiceDetailConfig;
    }
  | {
      readonly status: 'version-unavailable';
      readonly section: string;
      readonly itemId: string;
      readonly itemName: string;
      readonly currentVersion: AngularVersion;
      readonly availableVersion: AngularVersion;
      readonly backRoute: string;
      readonly backLabel: string;
      readonly sectionLabel: string;
    }
  | {
      readonly status: 'not-found';
      readonly section: string;
      readonly itemId: string;
      readonly backRoute: string;
      readonly backLabel: string;
      readonly requestedPath: string;
    };

async function loadSectionData(
  section: string,
  isV21: boolean,
): Promise<{
  dataSource: ServiceDoc[];
  backRoute: string;
  backLabel: string;
  interfacesMap?: Record<string, InterfaceDoc[]>;
} | null> {
  switch (section) {
    case 'core': {
      const mod = isV21
        ? await import('../data/v21/core.data')
        : await import('../data/v22/core.data');
      return {
        dataSource: mod.CORE_SERVICES,
        backRoute: '/docs/core',
        backLabel: 'core',
      };
    }
    case 'browser-web-apis': {
      const mod = isV21
        ? await import('../data/v21/browser-web-apis.data')
        : await import('../data/v22/browser-web-apis.data');
      return {
        dataSource: mod.BROWSER_WEB_APIS_SERVICES,
        backRoute: '/docs/browser-web-apis',
        backLabel: 'browser-web-apis',
      };
    }
    case 'security': {
      const mod = isV21
        ? await import('../data/v21/security.data')
        : await import('../data/v22/security.data');
      return {
        dataSource: mod.SECURITY_SERVICES,
        backRoute: '/docs/security',
        backLabel: 'security',
        interfacesMap: mod.SECURITY_INTERFACES as unknown as Record<string, InterfaceDoc[]>,
      };
    }
    case 'worker-http': {
      const mod = isV21
        ? await import('../data/v21/worker-http.data')
        : await import('../data/v22/worker-http.data');
      return {
        dataSource: mod.WORKER_HTTP_ENTRIES,
        backRoute: '/docs/worker-http',
        backLabel: 'worker-http',
        interfacesMap: mod.WORKER_HTTP_INTERFACES as unknown as Record<string, InterfaceDoc[]>,
      };
    }
    case 'storage': {
      const mod = isV21
        ? await import('../data/v21/storage.data')
        : await import('../data/v22/storage.data');
      return {
        dataSource: mod.STORAGE_SERVICES,
        backRoute: '/docs/storage',
        backLabel: 'storage',
        interfacesMap: mod.STORAGE_INTERFACES as Record<string, InterfaceDoc[]>,
      };
    }
    case 'openlayers': {
      const mod = isV21
        ? await import('../data/v21/openlayers.data')
        : await import('../data/v22/openlayers.data');
      return {
        dataSource: mod.OPENLAYERS_SERVICES,
        backRoute: '/docs/openlayers',
        backLabel: 'openlayers',
      };
    }
    case 'yjs': {
      const mod = isV21
        ? await import('../data/v21/yjs.data')
        : await import('../data/v22/yjs.data');
      return {
        dataSource: mod.YJS_SERVICES,
        backRoute: '/docs/yjs',
        backLabel: 'yjs',
      };
    }
    case 'ai': {
      const mod = isV21 ? await import('../data/v21/ai.data') : await import('../data/v22/ai.data');
      return {
        dataSource: mod.AI_SERVICES,
        backRoute: '/docs/ai',
        backLabel: 'ai',
      };
    }
    case 'testing': {
      const mod = isV21
        ? await import('../data/v21/testing.data')
        : await import('../data/v22/testing.data');
      return {
        dataSource: mod.TESTING_SERVICES,
        backRoute: '/docs/testing',
        backLabel: 'testing',
      };
    }
    case 'schematics': {
      const mod = isV21
        ? await import('../data/v21/schematics.data')
        : await import('../data/v22/schematics.data');
      return {
        dataSource: mod.SCHEMATICS_SERVICES,
        backRoute: '/docs/schematics',
        backLabel: 'schematics',
      };
    }
    default:
      return null;
  }
}

function findNavMetadata(section: string, routePath: string) {
  const lib = DOCS_NAV_LIBRARIES.find((entry) => entry.id === section);
  if (!lib) {
    return { lib: undefined, navItem: undefined };
  }
  for (const navSection of lib.sections) {
    const match = navSection.items.find((item) => item.route === routePath);
    if (match) {
      return { lib, navItem: match };
    }
  }
  return { lib, navItem: undefined };
}

function normalizeRelatedRoute(section: string, slug: string): string {
  const trimmed = slug.trim();
  if (trimmed.startsWith('/docs/')) {
    return trimmed;
  }
  if (trimmed.includes('/')) {
    return `/docs/${trimmed.replace(/^\/+/, '')}`;
  }
  return `/docs/${section}/${trimmed}`;
}

function resolveRelatedLinks(
  section: string,
  currentRoute: string,
  relatedSlugs: readonly string[] | undefined,
  version: AngularVersion,
): RelatedApiLink[] {
  if (!relatedSlugs || relatedSlugs.length === 0) {
    return [];
  }

  const navByRoute = new Map<string, string>();
  for (const lib of getNavLibrariesForVersion(version)) {
    for (const navSection of lib.sections) {
      for (const item of navSection.items) {
        navByRoute.set(item.route, item.label);
      }
    }
  }

  const seen = new Set<string>();
  const links: RelatedApiLink[] = [];

  for (const slug of relatedSlugs) {
    const route = normalizeRelatedRoute(section, slug);
    if (route === currentRoute || seen.has(route)) {
      continue;
    }
    const label = navByRoute.get(route);
    if (!label) {
      continue;
    }
    seen.add(route);
    links.push({ label, route });
  }

  return links;
}

export async function resolveServiceDetailData(
  section: string,
  itemId: string,
  version: AngularVersion | 'v21' | 'v22',
  seo: SeoService,
): Promise<ServiceDetailResolution> {
  const normalizedVersion = version === 'v21' ? AngularVersion.v21 : AngularVersion.v22;
  const isV21 = normalizedVersion === AngularVersion.v21;
  const sectionData = await loadSectionData(section, isV21);

  if (!sectionData) {
    const requestedPath = itemId ? `/docs/${section}/${itemId}` : `/docs/${section}`;
    seo.setNotFound(requestedPath);
    return {
      status: 'not-found',
      section,
      itemId,
      backRoute: '/docs',
      backLabel: 'docs',
      requestedPath,
    };
  }

  const routePath = `${sectionData.backRoute}/${itemId}`;
  const isExcludedRoute = getExcludedNavRoutesForVersion(normalizedVersion).has(routePath);
  const item = isExcludedRoute ? undefined : sectionData.dataSource.find((s) => s.id === itemId);

  if (item) {
    const { navItem } = findNavMetadata(section, routePath);
    const relatedLinks = resolveRelatedLinks(section, routePath, item.related, normalizedVersion);

    const spotlight = getPackageSpotlightImage(
      section,
      `${item.name} — @angular-helpers/${section} — Angular Helpers`,
    );
    seo.updateMetadata({
      title: item.name,
      description: item.description,
      url: routePath,
      ...spotlight,
    });

    return {
      status: 'found',
      config: {
        service: item,
        section: section as ServiceDetailConfig['section'],
        backRoute: sectionData.backRoute,
        backLabel: sectionData.backLabel,
        interfaces: sectionData.interfacesMap?.[itemId],
        since: navItem?.since,
        experimental: navItem?.experimental,
        relatedLinks: relatedLinks.length > 0 ? relatedLinks : undefined,
      },
    };
  }

  // Absent from active version: check DOCS_NAV_LIBRARIES (`since`) and alternate version dataset
  const { lib, navItem } = findNavMetadata(section, routePath);
  const alternateVersion = isV21 ? AngularVersion.v22 : AngularVersion.v21;
  const alternateSectionData = await loadSectionData(
    section,
    alternateVersion === AngularVersion.v21,
  );
  const alternateItem = alternateSectionData?.dataSource.find((s) => s.id === itemId);

  if (alternateItem || isExcludedRoute || (navItem?.since && navItem.since !== normalizedVersion)) {
    const availableVersion = alternateItem
      ? alternateVersion
      : (navItem?.since ?? AngularVersion.v22);
    const itemName = alternateItem?.name ?? navItem?.label ?? itemId;
    const sectionLabel = lib?.label ?? sectionData.backLabel;

    const spotlight = getPackageSpotlightImage(
      section,
      `${itemName} (${availableVersion}) — @angular-helpers/${section} — Angular Helpers`,
    );
    seo.updateMetadata({
      title: `${itemName} (${availableVersion})`,
      description: `${itemName} is available starting in Angular ${availableVersion}.`,
      url: routePath,
      ...spotlight,
    });

    return {
      status: 'version-unavailable',
      section,
      itemId,
      itemName,
      currentVersion: normalizedVersion,
      availableVersion,
      backRoute: sectionData.backRoute,
      backLabel: sectionData.backLabel,
      sectionLabel,
    };
  }

  seo.setNotFound(routePath);
  return {
    status: 'not-found',
    section,
    itemId,
    backRoute: sectionData.backRoute,
    backLabel: sectionData.backLabel,
    requestedPath: routePath,
  };
}

export const serviceDetailResolver: ResolveFn<ServiceDetailResolution> = async (route) => {
  const seo = inject(SeoService);
  const { section, itemId } = getDetailRouteParams(route);
  const activeVersion = resolveDocsVersion(route.queryParamMap);

  return resolveServiceDetailData(section, itemId, activeVersion, seo);
};

export const docsDetailTitleResolver: ResolveFn<string> = async (route) => {
  const { section, itemId } = getDetailRouteParams(route);
  const isV21 = resolveDocsVersion(route.queryParamMap) === AngularVersion.v21;
  const sectionData = await loadSectionData(section, isV21);

  if (!sectionData) {
    return FALLBACK_DOCS_TITLE;
  }

  const item = sectionData.dataSource.find((s) => s.id === itemId);
  if (!item) {
    return `${sectionData.backLabel} — ${BASE_TITLE}`;
  }

  return `${item.name} — ${BASE_TITLE}`;
};
