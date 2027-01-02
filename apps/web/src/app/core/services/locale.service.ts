import { isPlatformBrowser, Location } from '@angular/common';
import { Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';

export type AppLocale = 'en' | 'es';

export interface BlogLocaleEntry {
  readonly slug: string;
  readonly lang?: AppLocale;
  readonly alternateSlug?: string;
}

export interface LocaleSwitchTarget {
  readonly path: string;
  readonly queryParams: Readonly<Record<string, string>> | null;
  readonly hreflang: AppLocale;
}

export const SPANISH_ORIGIN_STORAGE_KEY = 'ah-spanish-origin';

export interface LocaleMessages {
  readonly skipToMain: string;
  readonly nav: {
    readonly brandAriaLabel: string;
    readonly releasesAriaSuffix: string;
    readonly searchPlaceholder: string;
    readonly mainNavAriaLabel: string;
    readonly docs: string;
    readonly demo: string;
    readonly blog: string;
    readonly githubAriaLabel: string;
    readonly openMenuAriaLabel: string;
    readonly closeMenuAriaLabel: string;
    readonly mobileNavAriaLabel: string;
    readonly mobileNavHeading: string;
    readonly closeMobileNavAriaLabel: string;
    readonly releases: string;
  };
  readonly themeSwitcher: {
    readonly heading: string;
    readonly menuAriaLabel: string;
    readonly system: string;
    readonly light: string;
    readonly dark: string;
    readonly triggerAriaLabel: (currentLabel: string) => string;
    readonly systemAnnouncement: (resolvedLabel: string) => string;
    readonly modeAnnouncement: (modeLabel: string) => string;
  };
  readonly releaseBanner: {
    readonly asideAriaLabel: string;
    readonly badgeLabel: string;
    readonly leadText: string;
    readonly conjunction: string;
    readonly migrationLinkLabel: string;
    readonly dismissAriaLabel: string;
  };
  readonly packageManagerSwitcher: {
    readonly tablistAriaLabel: string;
    readonly selectPackageAriaLabel: string;
    readonly commandRegionLabel: (pkg: string) => string;
    readonly copyLabel: string;
    readonly copiedLabel: string;
    readonly copyFailedLabel: string;
    readonly copyAriaLabel: string;
    readonly copiedAriaLabel: string;
    readonly copyFailedAriaLabel: string;
    readonly copiedAnnouncement: (pm: string) => string;
    readonly copyFailedAnnouncement: (pm: string) => string;
    readonly prereleaseBadgeLabel: string;
    readonly unpublishedBadgeLabel: string;
  };
  readonly footer: {
    readonly navAriaLabel: string;
    readonly docs: string;
    readonly demo: string;
    readonly blog: string;
    readonly languageLabel: string;
    readonly languagePath: string;
    readonly languageHreflang: AppLocale;
    readonly rssPath: string;
    readonly rssAriaLabel: string;
    readonly reportIssue: string;
    readonly license: string;
  };
  readonly searchModal: {
    readonly dialogTitle: string;
    readonly inputPlaceholder: string;
    readonly inputAriaLabel: string;
    readonly clearQueryAriaLabel: string;
    readonly categoryFiltersAriaLabel: string;
    readonly scrollCategoryLeftAriaLabel: string;
    readonly scrollCategoryRightAriaLabel: string;
    readonly packageFiltersAriaLabel: string;
    readonly scrollPackageLeftAriaLabel: string;
    readonly scrollPackageRightAriaLabel: string;
    readonly categories: {
      readonly all: string;
      readonly functions: string;
      readonly services: string;
      readonly methods: string;
      readonly guides: string;
      readonly demos: string;
    };
    readonly kindLabels: {
      readonly function: string;
      readonly service: string;
      readonly method: string;
      readonly input: string;
      readonly output: string;
      readonly demo: string;
      readonly guide: string;
      readonly blog: string;
      readonly docs: string;
    };
    readonly allPackagesLabel: string;
    readonly resultsAriaLabel: string;
    readonly resultsCount: (count: number) => string;
    readonly searchingLabel: string;
    readonly noResultsFor: (query: string) => string;
    readonly otherFiltersHint: (count: number) => string;
    readonly showAllResults: string;
    readonly noResultsHint: string;
    readonly suggestedSearches: string;
    readonly browsePackages: string;
    readonly recentHistory: string;
    readonly clearHistory: string;
    readonly resultsAnnouncement: (count: number, query: string) => string;
    readonly noResultsAnnouncement: (query: string) => string;
    readonly keyboardHint: string;
    readonly apiExplorer: string;
    readonly fullDocsShort: string;
    readonly fullDocsLong: string;
  };
  readonly notFound: {
    readonly eyebrow: string;
    readonly heading: string;
    readonly description: string;
    readonly searchCta: string;
    readonly homeCta: string;
    readonly recoveryNavAriaLabel: string;
    readonly docs: string;
    readonly demo: string;
    readonly blog: string;
    readonly suggestionsHeading: string;
    readonly suggestionsSubtitle: string;
    readonly suggestionsLoading: string;
    readonly suggestionsEmpty: string;
  };
}

const LOCALE_DICTIONARY: Readonly<Record<AppLocale, LocaleMessages>> = {
  en: {
    skipToMain: 'Skip to main content',
    nav: {
      brandAriaLabel: 'Angular Helpers home',
      releasesAriaSuffix: 'GitHub releases',
      searchPlaceholder: 'Search...',
      mainNavAriaLabel: 'Main navigation',
      docs: 'Docs',
      demo: 'Demo',
      blog: 'Blog',
      githubAriaLabel: 'GitHub repository',
      openMenuAriaLabel: 'Open navigation menu',
      closeMenuAriaLabel: 'Close navigation menu',
      mobileNavAriaLabel: 'Mobile navigation',
      mobileNavHeading: 'Navigation',
      closeMobileNavAriaLabel: 'Close mobile navigation',
      releases: 'Releases',
    },
    themeSwitcher: {
      heading: 'Theme',
      menuAriaLabel: 'Color theme',
      system: 'System',
      light: 'Light',
      dark: 'Dark',
      triggerAriaLabel: (currentLabel) => `Switch color theme (current: ${currentLabel})`,
      systemAnnouncement: (resolvedLabel) => `Theme set to System (${resolvedLabel})`,
      modeAnnouncement: (modeLabel) => `Theme set to ${modeLabel}`,
    },
    releaseBanner: {
      asideAriaLabel: 'Release announcement',
      badgeLabel: 'Migration',
      leadText: 'Breaking API cleanups landed in',
      conjunction: ', and',
      migrationLinkLabel: 'Read migration guide',
      dismissAriaLabel: 'Dismiss release announcement',
    },
    packageManagerSwitcher: {
      tablistAriaLabel: 'Package manager',
      selectPackageAriaLabel: 'Select package',
      commandRegionLabel: (pkg) => `Install command for ${pkg}`,
      copyLabel: 'Copy',
      copiedLabel: 'Copied',
      copyFailedLabel: 'Copy failed',
      copyAriaLabel: 'Copy install command',
      copiedAriaLabel: 'Copied install command',
      copyFailedAriaLabel: 'Copy failed for install command',
      copiedAnnouncement: (pm) => `${pm} install command copied to clipboard`,
      copyFailedAnnouncement: (pm) => `Failed to copy ${pm} install command to clipboard`,
      prereleaseBadgeLabel: 'Prerelease (@next)',
      unpublishedBadgeLabel: 'Coming in next release',
    },
    footer: {
      navAriaLabel: 'Footer navigation',
      docs: 'Docs',
      demo: 'Demo',
      blog: 'Blog',
      languageLabel: 'Español',
      languagePath: '/es',
      languageHreflang: 'es',
      rssPath: 'rss.xml',
      rssAriaLabel: 'RSS feed',
      reportIssue: 'Report Issue',
      license: 'MIT License',
    },
    searchModal: {
      dialogTitle: 'Search Ecosystem',
      inputPlaceholder: 'Search functions, services, methods, demos...',
      inputAriaLabel: 'Search documentation, blog, and demos',
      clearQueryAriaLabel: 'Clear search query',
      categoryFiltersAriaLabel: 'Filter search results by category',
      scrollCategoryLeftAriaLabel: 'Scroll category filters left',
      scrollCategoryRightAriaLabel: 'Scroll category filters right',
      packageFiltersAriaLabel: 'Filter search results by package',
      scrollPackageLeftAriaLabel: 'Scroll package filters left',
      scrollPackageRightAriaLabel: 'Scroll package filters right',
      categories: {
        all: 'All',
        functions: 'Functions',
        services: 'Services',
        methods: 'Methods',
        guides: 'Guides & Blog',
        demos: 'Demos',
      },
      kindLabels: {
        function: 'FUNCTION',
        service: 'SERVICE',
        method: 'METHOD',
        input: 'INPUT',
        output: 'OUTPUT',
        demo: 'DEMO',
        guide: 'GUIDE',
        blog: 'BLOG',
        docs: 'DOCS',
      },
      allPackagesLabel: 'All Packages',
      resultsAriaLabel: 'Search results',
      resultsCount: (count) => `Found ${count} ${count === 1 ? 'result' : 'results'}`,
      searchingLabel: 'Searching…',
      noResultsFor: (query) => `No results for "${query}"`,
      otherFiltersHint: (count) =>
        `${count} ${count === 1 ? 'result exists' : 'results exist'} with other filters.`,
      showAllResults: 'Show all results',
      noResultsHint: 'Try a popular API symbol or jump directly to a package overview.',
      suggestedSearches: 'Suggested searches',
      browsePackages: 'Browse packages',
      recentHistory: 'Recent History',
      clearHistory: 'Clear history',
      resultsAnnouncement: (count, query) =>
        `Found ${count} ${count === 1 ? 'result' : 'results'} for ${query}`,
      noResultsAnnouncement: (query) => `No results for "${query}"`,
      keyboardHint: '↑↓ Navigate · ↵ Open',
      apiExplorer: 'API Explorer',
      fullDocsShort: 'Full Docs',
      fullDocsLong: 'Full Documentation',
    },
    notFound: {
      eyebrow: 'ERROR 404',
      heading: 'Page not found',
      description:
        "We couldn't find a page at this address. The link may be outdated or the path may have moved.",
      searchCta: 'Search Docs',
      homeCta: 'Back to Home',
      recoveryNavAriaLabel: 'Recovery destinations',
      docs: 'Docs',
      demo: 'Demo',
      blog: 'Blog',
      suggestionsHeading: 'Suggested matches',
      suggestionsSubtitle: 'Closest pages matching your URL',
      suggestionsLoading: 'Finding closest matches…',
      suggestionsEmpty:
        'No close matches were found for this URL. Use Search Docs or explore a section from the links on the left.',
    },
  },
  es: {
    skipToMain: 'Saltar al contenido principal',
    nav: {
      brandAriaLabel: 'Inicio de Angular Helpers',
      releasesAriaSuffix: 'lanzamientos en GitHub',
      searchPlaceholder: 'Buscar...',
      mainNavAriaLabel: 'Navegación principal',
      docs: 'Documentación',
      demo: 'Demos',
      blog: 'Blog',
      githubAriaLabel: 'Repositorio de GitHub',
      openMenuAriaLabel: 'Abrir menú de navegación',
      closeMenuAriaLabel: 'Cerrar menú de navegación',
      mobileNavAriaLabel: 'Navegación móvil',
      mobileNavHeading: 'Navegación',
      closeMobileNavAriaLabel: 'Cerrar navegación móvil',
      releases: 'Lanzamientos',
    },
    themeSwitcher: {
      heading: 'Tema',
      menuAriaLabel: 'Tema de color',
      system: 'Sistema',
      light: 'Claro',
      dark: 'Oscuro',
      triggerAriaLabel: (currentLabel) => `Cambiar tema de color (actual: ${currentLabel})`,
      systemAnnouncement: (resolvedLabel) => `Tema establecido en Sistema (${resolvedLabel})`,
      modeAnnouncement: (modeLabel) => `Tema establecido en ${modeLabel}`,
    },
    releaseBanner: {
      asideAriaLabel: 'Aviso de lanzamiento',
      badgeLabel: 'Migración',
      leadText: 'Cambios de API en',
      conjunction: ' y',
      migrationLinkLabel: 'Leer guía de migración',
      dismissAriaLabel: 'Cerrar aviso de lanzamiento',
    },
    packageManagerSwitcher: {
      tablistAriaLabel: 'Gestor de paquetes',
      selectPackageAriaLabel: 'Seleccionar paquete',
      commandRegionLabel: (pkg) => `Comando de instalación para ${pkg}`,
      copyLabel: 'Copiar',
      copiedLabel: 'Copiado',
      copyFailedLabel: 'Error al copiar',
      copyAriaLabel: 'Copiar comando de instalación',
      copiedAriaLabel: 'Comando de instalación copiado',
      copyFailedAriaLabel: 'No se pudo copiar el comando de instalación',
      copiedAnnouncement: (pm) => `Comando de instalación de ${pm} copiado al portapapeles`,
      copyFailedAnnouncement: (pm) =>
        `No se pudo copiar el comando de instalación de ${pm} al portapapeles`,
      prereleaseBadgeLabel: 'Prelanzamiento (@next)',
      unpublishedBadgeLabel: 'Disponible en la próxima versión',
    },
    footer: {
      navAriaLabel: 'Navegación del pie de página',
      docs: 'Documentación',
      demo: 'Demos',
      blog: 'Blog',
      languageLabel: 'English',
      languagePath: '/',
      languageHreflang: 'en',
      rssPath: 'rss-es.xml',
      rssAriaLabel: 'Feed RSS',
      reportIssue: 'Reportar problema',
      license: 'Licencia MIT',
    },
    searchModal: {
      dialogTitle: 'Buscador de Angular Helpers',
      inputPlaceholder: 'Buscar funciones, servicios, métodos, demos...',
      inputAriaLabel: 'Buscar en documentación, blog y demos',
      clearQueryAriaLabel: 'Limpiar búsqueda',
      categoryFiltersAriaLabel: 'Filtrar resultados de búsqueda por categoría',
      scrollCategoryLeftAriaLabel: 'Desplazar filtros de categoría a la izquierda',
      scrollCategoryRightAriaLabel: 'Desplazar filtros de categoría a la derecha',
      packageFiltersAriaLabel: 'Filtrar resultados de búsqueda por paquete',
      scrollPackageLeftAriaLabel: 'Desplazar filtros de paquete a la izquierda',
      scrollPackageRightAriaLabel: 'Desplazar filtros de paquete a la derecha',
      categories: {
        all: 'Todo',
        functions: 'Funciones',
        services: 'Servicios',
        methods: 'Métodos',
        guides: 'Guías y Blog',
        demos: 'Demos',
      },
      kindLabels: {
        function: 'FUNCIÓN',
        service: 'SERVICIO',
        method: 'MÉTODO',
        input: 'ENTRADA',
        output: 'SALIDA',
        demo: 'DEMO',
        guide: 'GUÍA',
        blog: 'BLOG',
        docs: 'DOCS',
      },
      allPackagesLabel: 'Todos los paquetes',
      resultsAriaLabel: 'Resultados de búsqueda',
      resultsCount: (count) =>
        `${count} ${count === 1 ? 'resultado encontrado' : 'resultados encontrados'}`,
      searchingLabel: 'Buscando…',
      noResultsFor: (query) => `Sin resultados para "${query}"`,
      otherFiltersHint: (count) =>
        `Hay ${count} ${count === 1 ? 'resultado' : 'resultados'} con otros filtros.`,
      showAllResults: 'Mostrar todos los resultados',
      noResultsHint: 'Prueba con un símbolo de API popular o salta directamente a un paquete.',
      suggestedSearches: 'Búsquedas sugeridas',
      browsePackages: 'Explorar paquetes',
      recentHistory: 'Historial reciente',
      clearHistory: 'Borrar historial',
      resultsAnnouncement: (count, query) =>
        `Se ${count === 1 ? 'encontró' : 'encontraron'} ${count} ${count === 1 ? 'resultado' : 'resultados'} para ${query}`,
      noResultsAnnouncement: (query) => `Sin resultados para "${query}"`,
      keyboardHint: '↑↓ Navegar · ↵ Abrir',
      apiExplorer: 'Explorador de API',
      fullDocsShort: 'Docs',
      fullDocsLong: 'Documentación completa',
    },
    notFound: {
      eyebrow: 'ERROR 404',
      heading: 'Página no encontrada',
      description:
        'No pudimos encontrar una página en esta dirección. El enlace puede estar desactualizado o la ruta puede haberse movido.',
      searchCta: 'Buscar documentación',
      homeCta: 'Volver al inicio',
      recoveryNavAriaLabel: 'Destinos de recuperación',
      docs: 'Documentación',
      demo: 'Demos',
      blog: 'Blog',
      suggestionsHeading: 'Coincidencias sugeridas',
      suggestionsSubtitle: 'Páginas más cercanas a tu URL',
      suggestionsLoading: 'Buscando coincidencias cercanas…',
      suggestionsEmpty:
        'No se encontraron coincidencias cercanas para esta URL. Usa Buscar documentación o explora una sección desde los enlaces de la izquierda.',
    },
  },
};

interface BlogAlternateTarget {
  readonly alternateSlug: string;
  readonly targetLocale: AppLocale;
}

interface BlogLocaleMetadataState {
  readonly spanishSlugs: ReadonlySet<string>;
  readonly alternates: ReadonlyMap<string, BlogAlternateTarget>;
}

function normalizeCleanPath(url: string): string {
  return url.split(/[?#]/, 1)[0].replace(/\/+$/, '') || '/';
}

function decodeSlugSegment(segment: string): string {
  try {
    return decodeURIComponent(segment).toLowerCase();
  } catch {
    return segment.toLowerCase();
  }
}

function isSpanishRoute(url: string, spanishSlugs: ReadonlySet<string>): boolean {
  const cleanPath = normalizeCleanPath(url);
  if (cleanPath === '/es' || cleanPath.startsWith('/es/')) {
    return true;
  }

  if (cleanPath.startsWith('/blog/')) {
    const rawSlug = cleanPath.slice('/blog/'.length).split('/', 1)[0] ?? '';
    const slug = rawSlug ? decodeSlugSegment(rawSlug) : '';
    if (slug && (slug.endsWith('-es') || spanishSlugs.has(slug))) {
      return true;
    }
  }

  if (cleanPath === '/blog') {
    try {
      const parsed = new URL(url, 'https://angular-helpers.local');
      return parsed.searchParams.get('lang')?.trim().toLowerCase() === 'es';
    } catch {
      return false;
    }
  }

  return false;
}

function resolveLanguageSwitchTarget(
  url: string,
  isSpanish: boolean,
  alternates: ReadonlyMap<string, BlogAlternateTarget>,
): LocaleSwitchTarget {
  const cleanPath = normalizeCleanPath(url);

  if (cleanPath.startsWith('/blog/')) {
    const rawSlug = cleanPath.slice('/blog/'.length).split('/', 1)[0] ?? '';
    const slug = rawSlug ? decodeSlugSegment(rawSlug) : '';
    const alternate = slug ? alternates.get(slug) : undefined;
    if (alternate) {
      return {
        path: `/blog/${alternate.alternateSlug}`,
        queryParams: null,
        hreflang: alternate.targetLocale,
      };
    }
  }

  if (cleanPath === '/blog' || cleanPath === '/es/blog') {
    return isSpanish
      ? { path: '/blog', queryParams: null, hreflang: 'en' }
      : { path: '/es/blog', queryParams: null, hreflang: 'es' };
  }

  return isSpanish
    ? { path: '/', queryParams: null, hreflang: 'en' }
    : { path: '/es', queryParams: null, hreflang: 'es' };
}

function hasSpanishUtmParam(url: string): boolean {
  try {
    const parsed = new URL(url, 'https://angular-helpers.local');
    return parsed.searchParams.get('utm_content') === 'es';
  } catch {
    return false;
  }
}

@Injectable({
  providedIn: 'root',
})
export class LocaleService {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly router = inject(Router, { optional: true });
  private readonly location = inject(Location, { optional: true });

  private readonly currentUrl = signal<string>(this.readInitialUrl());
  private readonly _hasSpanishOrigin = signal<boolean>(this.readSpanishOrigin());
  private readonly blogLocaleMetadata = signal<BlogLocaleMetadataState>({
    spanishSlugs: new Set(),
    alternates: new Map(),
  });

  readonly locale = computed<AppLocale>(() =>
    isSpanishRoute(this.currentUrl(), this.blogLocaleMetadata().spanishSlugs) ? 'es' : 'en',
  );
  readonly isSpanish = computed<boolean>(() => this.locale() === 'es');
  readonly blogIndexPath = computed<'/es/blog' | '/blog'>(() =>
    this.isSpanish() ? '/es/blog' : '/blog',
  );
  readonly languageSwitchTarget = computed<LocaleSwitchTarget>(() =>
    resolveLanguageSwitchTarget(
      this.currentUrl(),
      this.isSpanish(),
      this.blogLocaleMetadata().alternates,
    ),
  );
  readonly messages = computed<LocaleMessages>(() => LOCALE_DICTIONARY[this.locale()]);
  readonly hasSpanishOrigin = this._hasSpanishOrigin.asReadonly();

  constructor() {
    this.syncSpanishOriginFromUrl(this.currentUrl());

    this.router?.events
      ?.pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe((event) => {
        this.currentUrl.set(event.urlAfterRedirects);
        this.syncSpanishOriginFromUrl(event.urlAfterRedirects);
      });
  }

  registerBlogLocaleMetadata(entries: readonly BlogLocaleEntry[]): void {
    if (entries.length === 0) {
      return;
    }

    const current = this.blogLocaleMetadata();
    let spanishSlugs: Set<string> | null = null;
    let alternates: Map<string, BlogAlternateTarget> | null = null;

    for (const entry of entries) {
      const normalizedSlug = entry.slug.trim().toLowerCase();
      if (!normalizedSlug) {
        continue;
      }

      if (entry.lang === 'es' && !current.spanishSlugs.has(normalizedSlug)) {
        spanishSlugs ??= new Set(current.spanishSlugs);
        spanishSlugs.add(normalizedSlug);
      }

      const trimmedAlternate = entry.alternateSlug?.trim();
      if (trimmedAlternate) {
        const targetLocale: AppLocale = entry.lang === 'es' ? 'en' : 'es';
        const existing = (alternates ?? current.alternates).get(normalizedSlug);
        if (
          !existing ||
          existing.alternateSlug !== trimmedAlternate ||
          existing.targetLocale !== targetLocale
        ) {
          alternates ??= new Map(current.alternates);
          alternates.set(normalizedSlug, {
            alternateSlug: trimmedAlternate,
            targetLocale,
          });
        }
      }
    }

    if (!spanishSlugs && !alternates) {
      return;
    }

    this.blogLocaleMetadata.set({
      spanishSlugs: spanishSlugs ?? current.spanishSlugs,
      alternates: alternates ?? current.alternates,
    });

    if (spanishSlugs) {
      this.syncSpanishOriginFromUrl(this.currentUrl());
    }
  }

  clearSpanishOrigin(): void {
    this._hasSpanishOrigin.set(false);
    if (!this.isBrowser) {
      return;
    }
    try {
      window.sessionStorage.removeItem(SPANISH_ORIGIN_STORAGE_KEY);
    } catch {
      // Ignore storage failures (e.g., private browsing or disabled storage)
    }
  }

  private readInitialUrl(): string {
    const routerUrl = this.router?.url;
    if (routerUrl && routerUrl !== '/') {
      return routerUrl;
    }
    const locationPath = this.location?.path(false);
    if (locationPath && locationPath !== '/') {
      return locationPath.startsWith('/') ? locationPath : `/${locationPath}`;
    }
    if (this.isBrowser && (window.location.pathname !== '/' || window.location.search)) {
      return `${window.location.pathname}${window.location.search}`;
    }
    return routerUrl || '/';
  }

  private readSpanishOrigin(): boolean {
    if (!this.isBrowser) {
      return false;
    }
    try {
      return window.sessionStorage.getItem(SPANISH_ORIGIN_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }

  private syncSpanishOriginFromUrl(url: string): void {
    if (!this.isBrowser) {
      return;
    }
    if (!isSpanishRoute(url, this.blogLocaleMetadata().spanishSlugs) && !hasSpanishUtmParam(url)) {
      return;
    }
    this._hasSpanishOrigin.set(true);
    try {
      window.sessionStorage.setItem(SPANISH_ORIGIN_STORAGE_KEY, '1');
    } catch {
      // Ignore storage failures (e.g., private browsing or disabled storage)
    }
  }
}
