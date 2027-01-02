import { Component, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BLOG_POSTS } from '../../blog/config/posts.data';
import {
  LocaleService,
  SPANISH_ORIGIN_STORAGE_KEY,
  type LocaleSwitchTarget,
} from './locale.service';

@Component({ template: '' })
class DummyRouteComponent {}

describe('LocaleService', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', component: DummyRouteComponent },
          { path: 'es', component: DummyRouteComponent },
          { path: 'es/blog', component: DummyRouteComponent },
          { path: 'docs', component: DummyRouteComponent },
          { path: 'docs/:pkg', component: DummyRouteComponent },
          { path: 'demo', component: DummyRouteComponent },
          { path: 'blog', component: DummyRouteComponent },
          { path: 'blog/:slug', component: DummyRouteComponent },
        ]),
      ],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.sessionStorage.clear();
    TestBed.resetTestingModule();
  });

  it('defaults to English locale and dictionary on non-Spanish routes', () => {
    const service = TestBed.inject(LocaleService);

    expect(service.locale()).toBe('en');
    expect(service.isSpanish()).toBe(false);
    expect(service.hasSpanishOrigin()).toBe(false);
    expect(service.messages().nav.docs).toBe('Docs');
    expect(service.messages().nav.searchPlaceholder).toBe('Search...');
    expect(service.messages().packageManagerSwitcher.copyFailedLabel).toBe('Copy failed');
    expect(service.messages().packageManagerSwitcher.copyFailedAriaLabel).toBe(
      'Copy failed for install command',
    );
    expect(
      service
        .messages()
        .packageManagerSwitcher.copyFailedAriaLabel.startsWith(
          service.messages().packageManagerSwitcher.copyFailedLabel,
        ),
    ).toBe(true);
    expect(service.messages().packageManagerSwitcher.prereleaseBadgeLabel).toBe(
      'Prerelease (@next)',
    );
    expect(service.messages().packageManagerSwitcher.unpublishedBadgeLabel).toBe(
      'Coming in next release',
    );
    expect(service.messages().footer.languageLabel).toBe('Español');
    expect(service.messages().footer.languagePath).toBe('/es');
    expect(service.messages().searchModal.inputPlaceholder).toBe(
      'Search functions, services, methods, demos...',
    );
    expect(service.messages().searchModal.allPackagesLabel).toBe('All Packages');
    expect(service.messages().searchModal.suggestedSearches).toBe('Suggested searches');
    expect(service.messages().searchModal.browsePackages).toBe('Browse packages');
    expect(service.messages().searchModal.resultsAnnouncement(1, 'storage')).toBe(
      'Found 1 result for storage',
    );
    expect(service.messages().searchModal.resultsAnnouncement(3, 'storage')).toBe(
      'Found 3 results for storage',
    );
    expect(service.messages().searchModal.noResultsAnnouncement('xyz')).toBe(
      'No results for "xyz"',
    );
    expect(service.messages().notFound.heading).toBe('Page not found');
    expect(service.messages().notFound.homeCta).toBe('Back to Home');
  });

  it('switches to Spanish locale and dictionary on /es and records Spanish origin in sessionStorage', async () => {
    const router = TestBed.inject(Router);
    const service = TestBed.inject(LocaleService);

    await router.navigateByUrl('/es');

    expect(service.locale()).toBe('es');
    expect(service.isSpanish()).toBe(true);
    expect(service.hasSpanishOrigin()).toBe(true);
    expect(window.sessionStorage.getItem(SPANISH_ORIGIN_STORAGE_KEY)).toBe('1');
    expect(service.messages().nav.searchPlaceholder).toBe('Buscar...');
    expect(service.messages().nav.docs).toBe('Documentación');
    expect(service.messages().nav.demo).toBe('Demos');
    expect(service.messages().packageManagerSwitcher.copyFailedLabel).toBe('Error al copiar');
    expect(service.messages().packageManagerSwitcher.copyFailedAriaLabel).toBe(
      'Error al copiar el comando de instalación',
    );
    expect(
      service
        .messages()
        .packageManagerSwitcher.copyFailedAriaLabel.startsWith(
          service.messages().packageManagerSwitcher.copyFailedLabel,
        ),
    ).toBe(true);
    expect(service.messages().packageManagerSwitcher.prereleaseBadgeLabel).toBe(
      'Prelanzamiento (@next)',
    );
    expect(service.messages().packageManagerSwitcher.unpublishedBadgeLabel).toBe(
      'Disponible en la próxima versión',
    );
    expect(service.messages().footer.languageLabel).toBe('English');
    expect(service.messages().footer.languagePath).toBe('/');
    expect(service.messages().footer.license).toBe('Licencia MIT');
    expect(service.messages().searchModal.inputPlaceholder).toBe(
      'Buscar funciones, servicios, métodos, demos...',
    );
    expect(service.messages().searchModal.allPackagesLabel).toBe('Todos los paquetes');
    expect(service.messages().searchModal.suggestedSearches).toBe('Búsquedas sugeridas');
    expect(service.messages().searchModal.browsePackages).toBe('Explorar paquetes');
    expect(service.messages().searchModal.recentHistory).toBe('Historial reciente');
    expect(service.messages().searchModal.resultsAnnouncement(1, 'storage')).toBe(
      'Se encontró 1 resultado para storage',
    );
    expect(service.messages().searchModal.resultsAnnouncement(3, 'storage')).toBe(
      'Se encontraron 3 resultados para storage',
    );
    expect(service.messages().searchModal.noResultsAnnouncement('xyz')).toBe(
      'Sin resultados para "xyz"',
    );
    expect(service.messages().notFound.heading).toBe('Página no encontrada');
    expect(service.messages().notFound.homeCta).toBe('Volver al inicio');

    // Navigating from /es to /docs switches locale back to en while preserving Spanish origin
    await router.navigateByUrl('/docs/security');
    expect(service.locale()).toBe('en');
    expect(service.isSpanish()).toBe(false);
    expect(service.hasSpanishOrigin()).toBe(true);
  });

  it('records Spanish origin when arriving on an English route with utm_content=es', async () => {
    const router = TestBed.inject(Router);
    const service = TestBed.inject(LocaleService);

    await router.navigateByUrl('/docs/security?utm_content=es');

    expect(service.locale()).toBe('en');
    expect(service.hasSpanishOrigin()).toBe(true);
    expect(window.sessionStorage.getItem(SPANISH_ORIGIN_STORAGE_KEY)).toBe('1');
  });

  it('restores Spanish origin from sessionStorage on initialization', () => {
    window.sessionStorage.setItem(SPANISH_ORIGIN_STORAGE_KEY, '1');

    const service = TestBed.inject(LocaleService);
    expect(service.hasSpanishOrigin()).toBe(true);
  });

  it('activates Spanish locale on /blog/*-es articles and /blog?lang=es while keeping English blog routes in en', async () => {
    const router = TestBed.inject(Router);
    const service = TestBed.inject(LocaleService);

    await router.navigateByUrl('/blog/core-forms-reactive-signal-bridges-es');
    expect(service.locale()).toBe('es');
    expect(service.isSpanish()).toBe(true);
    expect(service.messages().nav.docs).toBe('Documentación');
    expect(service.messages().packageManagerSwitcher.copyLabel).toBe('Copiar');
    expect(service.messages().packageManagerSwitcher.prereleaseBadgeLabel).toBe(
      'Prelanzamiento (@next)',
    );
    expect(service.messages().packageManagerSwitcher.unpublishedBadgeLabel).toBe(
      'Disponible en la próxima versión',
    );
    expect(service.messages().footer.license).toBe('Licencia MIT');

    await router.navigateByUrl('/es/blog');
    expect(service.locale()).toBe('es');
    expect(service.isSpanish()).toBe(true);

    await router.navigateByUrl('/blog?lang=es');
    expect(service.locale()).toBe('es');
    expect(service.isSpanish()).toBe(true);

    await router.navigateByUrl('/blog?lang=en');
    expect(service.locale()).toBe('en');
    expect(service.isSpanish()).toBe(false);

    await router.navigateByUrl('/blog/core-forms-reactive-signal-bridges');
    expect(service.locale()).toBe('en');
    expect(service.isSpanish()).toBe(false);
  });

  it('is SSR-safe and resolves Spanish blog routes on server platform without accessing sessionStorage', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', component: DummyRouteComponent },
          { path: 'blog', component: DummyRouteComponent },
          { path: 'blog/:slug', component: DummyRouteComponent },
        ]),
        { provide: PLATFORM_ID, useValue: 'server' },
      ],
    });

    const router = TestBed.inject(Router);
    const service = TestBed.inject(LocaleService);
    expect(service.locale()).toBe('en');
    expect(service.hasSpanishOrigin()).toBe(false);

    await router.navigateByUrl('/blog/ai-browser-native-prompt-api-and-webmcp-es');
    expect(service.locale()).toBe('es');
    expect(service.hasSpanishOrigin()).toBe(false);

    await router.navigateByUrl('/blog?lang=es');
    expect(service.locale()).toBe('es');
    expect(service.hasSpanishOrigin()).toBe(false);

    const removeItemSpy = vi.spyOn(Storage.prototype, 'removeItem');
    service.clearSpanishOrigin();
    expect(service.hasSpanishOrigin()).toBe(false);
    expect(removeItemSpy).not.toHaveBeenCalled();
  });

  it('clears Spanish origin state and removes sessionStorage key via clearSpanishOrigin()', async () => {
    const router = TestBed.inject(Router);
    const service = TestBed.inject(LocaleService);

    await router.navigateByUrl('/es');
    expect(service.hasSpanishOrigin()).toBe(true);
    expect(window.sessionStorage.getItem(SPANISH_ORIGIN_STORAGE_KEY)).toBe('1');

    service.clearSpanishOrigin();
    expect(service.hasSpanishOrigin()).toBe(false);
    expect(window.sessionStorage.getItem(SPANISH_ORIGIN_STORAGE_KEY)).toBeNull();
  });

  it('handles sessionStorage errors gracefully in clearSpanishOrigin()', async () => {
    const router = TestBed.inject(Router);
    const service = TestBed.inject(LocaleService);

    await router.navigateByUrl('/es');
    expect(service.hasSpanishOrigin()).toBe(true);

    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });

    expect(() => service.clearSpanishOrigin()).not.toThrow();
    expect(service.hasSpanishOrigin()).toBe(false);
  });

  it('exposes blogIndexPath as /es/blog for Spanish routes and /blog for English routes', async () => {
    const router = TestBed.inject(Router);
    const service = TestBed.inject(LocaleService);

    expect(service.blogIndexPath()).toBe('/blog');

    await router.navigateByUrl('/es');
    expect(service.blogIndexPath()).toBe('/es/blog');

    await router.navigateByUrl('/es/blog');
    expect(service.blogIndexPath()).toBe('/es/blog');

    await router.navigateByUrl('/blog?lang=es');
    expect(service.blogIndexPath()).toBe('/es/blog');

    await router.navigateByUrl('/blog/core-forms-reactive-signal-bridges-es');
    expect(service.blogIndexPath()).toBe('/es/blog');

    await router.navigateByUrl('/blog');
    expect(service.blogIndexPath()).toBe('/blog');

    await router.navigateByUrl('/blog/core-forms-reactive-signal-bridges');
    expect(service.blogIndexPath()).toBe('/blog');
  });

  it('computes route-aware languageSwitchTarget for bilingual posts, blog index, and non-blog routes', async () => {
    const router = TestBed.inject(Router);
    const service = TestBed.inject(LocaleService);

    const expectTarget = (expected: LocaleSwitchTarget) => {
      expect(service.languageSwitchTarget()).toEqual(expected);
    };

    // Non-blog English routes fall back to /es
    expectTarget({ path: '/es', queryParams: null, hreflang: 'es' });

    await router.navigateByUrl('/docs/security');
    expectTarget({ path: '/es', queryParams: null, hreflang: 'es' });

    // Non-blog Spanish route falls back to /
    await router.navigateByUrl('/es');
    expectTarget({ path: '/', queryParams: null, hreflang: 'en' });

    // Blog index maps between /blog and /es/blog (including legacy /blog?lang=es)
    await router.navigateByUrl('/blog');
    expectTarget({ path: '/es/blog', queryParams: null, hreflang: 'es' });

    await router.navigateByUrl('/blog?lang=en');
    expectTarget({ path: '/es/blog', queryParams: null, hreflang: 'es' });

    await router.navigateByUrl('/es/blog');
    expectTarget({ path: '/blog', queryParams: null, hreflang: 'en' });

    await router.navigateByUrl('/es/blog?topic=signals');
    expectTarget({ path: '/blog', queryParams: null, hreflang: 'en' });

    await router.navigateByUrl('/blog?lang=es');
    expectTarget({ path: '/blog', queryParams: null, hreflang: 'en' });

    await router.navigateByUrl('/blog?lang=es&topic=signals');
    expectTarget({ path: '/blog', queryParams: null, hreflang: 'en' });

    // Before blog locale metadata is registered, -es slugs still resolve Spanish locale and fall back to /
    await router.navigateByUrl('/blog/core-forms-reactive-signal-bridges-es');
    expect(service.locale()).toBe('es');
    expectTarget({ path: '/', queryParams: null, hreflang: 'en' });

    // Registering BLOG_POSTS reactively updates languageSwitchTarget for the current bilingual post
    service.registerBlogLocaleMetadata(BLOG_POSTS);
    expectTarget({
      path: '/blog/core-forms-reactive-signal-bridges',
      queryParams: null,
      hreflang: 'en',
    });

    // All bilingual Spanish posts map to their English alternateSlug
    const spanishPosts = BLOG_POSTS.filter((post) => post.lang === 'es');
    expect(spanishPosts.length).toBeGreaterThanOrEqual(12);
    for (const post of spanishPosts) {
      await router.navigateByUrl(`/blog/${post.slug}`);
      expectTarget({
        path: `/blog/${post.alternateSlug}`,
        queryParams: null,
        hreflang: 'en',
      });
    }

    // Bilingual English post maps to its Spanish alternateSlug
    await router.navigateByUrl('/blog/core-forms-reactive-signal-bridges');
    expectTarget({
      path: '/blog/core-forms-reactive-signal-bridges-es',
      queryParams: null,
      hreflang: 'es',
    });

    // Unpaired English post falls back to /es
    const unpairedEnPost = BLOG_POSTS.find((post) => post.lang !== 'es' && !post.alternateSlug);
    expect(unpairedEnPost).toBeDefined();
    await router.navigateByUrl(`/blog/${unpairedEnPost!.slug}`);
    expectTarget({ path: '/es', queryParams: null, hreflang: 'es' });
  });

  it('reactively detects registered Spanish slugs without -es suffix and ignores duplicate or empty entries', async () => {
    const router = TestBed.inject(Router);
    const service = TestBed.inject(LocaleService);

    await router.navigateByUrl('/blog/guia-signals-angular');
    expect(service.locale()).toBe('en');
    expect(service.hasSpanishOrigin()).toBe(false);

    service.registerBlogLocaleMetadata([]);
    service.registerBlogLocaleMetadata([{ slug: '   ', lang: 'es' }]);
    expect(service.locale()).toBe('en');

    service.registerBlogLocaleMetadata([
      {
        slug: 'guia-signals-angular',
        lang: 'es',
        alternateSlug: 'angular-signals-guide',
      },
    ]);
    expect(service.locale()).toBe('es');
    expect(service.isSpanish()).toBe(true);
    expect(service.blogIndexPath()).toBe('/es/blog');
    expect(service.hasSpanishOrigin()).toBe(true);
    expect(service.languageSwitchTarget()).toEqual({
      path: '/blog/angular-signals-guide',
      queryParams: null,
      hreflang: 'en',
    });

    // Re-registering identical metadata is a no-op
    service.registerBlogLocaleMetadata([
      {
        slug: 'guia-signals-angular',
        lang: 'es',
        alternateSlug: 'angular-signals-guide',
      },
    ]);
    expect(service.languageSwitchTarget()).toEqual({
      path: '/blog/angular-signals-guide',
      queryParams: null,
      hreflang: 'en',
    });
  });
});
