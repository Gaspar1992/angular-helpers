import { isPlatformBrowser, Location } from '@angular/common';
import { Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { BLOG_POSTS } from '../../blog/config/posts.data';

export type AppLocale = 'en' | 'es';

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
    readonly copyAriaLabel: string;
    readonly copiedAriaLabel: string;
    readonly copiedAnnouncement: (pm: string) => string;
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
      copyAriaLabel: 'Copy install command',
      copiedAriaLabel: 'Copied install command',
      copiedAnnouncement: (pm) => `${pm} install command copied to clipboard`,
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
      copyAriaLabel: 'Copiar comando de instalación',
      copiedAriaLabel: 'Comando de instalación copiado',
      copiedAnnouncement: (pm) => `Comando de instalación de ${pm} copiado al portapapeles`,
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
  },
};

const SPANISH_BLOG_SLUGS = new Set(
  BLOG_POSTS.filter((post) => post.lang === 'es').map((post) => post.slug.toLowerCase()),
);

function isSpanishRoute(url: string): boolean {
  const cleanPath = url.split(/[?#]/, 1)[0].replace(/\/+$/, '') || '/';
  if (cleanPath === '/es' || cleanPath.startsWith('/es/')) {
    return true;
  }

  if (cleanPath.startsWith('/blog/')) {
    const slug = cleanPath.slice('/blog/'.length).split('/', 1)[0]?.toLowerCase() ?? '';
    if (slug && (slug.endsWith('-es') || SPANISH_BLOG_SLUGS.has(slug))) {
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

  readonly locale = computed<AppLocale>(() => (isSpanishRoute(this.currentUrl()) ? 'es' : 'en'));
  readonly isSpanish = computed<boolean>(() => this.locale() === 'es');
  readonly messages = computed<LocaleMessages>(() => LOCALE_DICTIONARY[this.locale()]);
  readonly hasSpanishOrigin = this._hasSpanishOrigin.asReadonly();

  constructor() {
    this.syncSpanishOriginFromUrl(this.currentUrl());

    this.router?.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe((event) => {
        this.currentUrl.set(event.urlAfterRedirects);
        this.syncSpanishOriginFromUrl(event.urlAfterRedirects);
      });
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
    if (!isSpanishRoute(url) && !hasSpanishUtmParam(url)) {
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
