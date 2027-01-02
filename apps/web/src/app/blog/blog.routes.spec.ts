import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  convertToParamMap,
  provideRouter,
  Router,
  type ActivatedRouteSnapshot,
  type RouterStateSnapshot,
} from '@angular/router';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { LocaleService } from '../core/services/locale.service';
import {
  BLOG_ROUTES,
  ES_BLOG_ROUTES,
  blogLocaleMetadataGuard,
  blogPostTitleResolver,
} from './blog.routes';
import { BLOG_POSTS } from './config/posts.data';

@Component({ template: '' })
class DummyBlogRouteComponent {}

function makeRoute(slug?: string): ActivatedRouteSnapshot {
  return {
    paramMap: convertToParamMap(slug ? { slug } : {}),
  } as ActivatedRouteSnapshot;
}

describe('blogPostTitleResolver', () => {
  const state = {} as RouterStateSnapshot;

  it('returns the full article title for known blog slugs', () => {
    expect(blogPostTitleResolver(makeRoute('worker-http-performance-boost'), state)).toBe(
      'Boosting Angular Web Worker HTTP Performance: Zero-Copy and Smart Routing — Angular Helpers',
    );
    expect(blogPostTitleResolver(makeRoute('signal-primitives-for-browser-apis'), state)).toBe(
      'browser-web-apis v21.9: signal primitives for clipboard, geolocation, battery, and wake-lock — Angular Helpers',
    );
  });

  it('falls back to Article not found title when the slug is unknown or missing', () => {
    expect(blogPostTitleResolver(makeRoute('does-not-exist'), state)).toBe(
      'Article not found — Angular Helpers',
    );
    expect(blogPostTitleResolver(makeRoute(), state)).toBe('Article not found — Angular Helpers');
  });

  it('wires blogPostTitleResolver and always reload on the :slug route', () => {
    const slugRoute = BLOG_ROUTES.find((r) => r.path === ':slug');
    expect(slugRoute?.title).toBe(blogPostTitleResolver);
    expect(slugRoute?.runGuardsAndResolvers).toBe('always');
  });

  it('isolates :slug article resolution behind a lazy loadChildren boundary', async () => {
    const slugRoute = BLOG_ROUTES.find((r) => r.path === ':slug');
    expect(slugRoute?.resolve).toBeUndefined();
    expect(typeof slugRoute?.loadChildren).toBe('function');

    const childRoutes = await slugRoute?.loadChildren?.();
    expect(Array.isArray(childRoutes)).toBe(true);
    expect((childRoutes as { path?: string; resolve?: Record<string, unknown> }[])[0]?.path).toBe(
      '',
    );
    expect(
      (childRoutes as { resolve?: Record<string, unknown> }[])[0]?.resolve?.['post'],
    ).toBeDefined();
  });

  it('wires blogLocaleMetadataGuard on blog routes and registers bilingual metadata before activation', async () => {
    const indexRoute = BLOG_ROUTES.find((r) => r.path === '');
    const slugRoute = BLOG_ROUTES.find((r) => r.path === ':slug');
    expect(indexRoute?.canActivate).toContain(blogLocaleMetadataGuard);
    expect(slugRoute?.canActivate).toContain(blogLocaleMetadataGuard);

    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          {
            path: 'blog/:slug',
            canActivate: [blogLocaleMetadataGuard],
            component: DummyBlogRouteComponent,
          },
        ]),
      ],
    });

    const router = TestBed.inject(Router);
    const locale = TestBed.inject(LocaleService);

    await router.navigateByUrl('/blog/core-forms-reactive-signal-bridges-es');
    expect(locale.locale()).toBe('es');
    expect(locale.languageSwitchTarget()).toEqual({
      path: '/blog/core-forms-reactive-signal-bridges',
      queryParams: null,
      hreflang: 'en',
    });

    await router.navigateByUrl('/blog/core-forms-reactive-signal-bridges');
    expect(locale.locale()).toBe('en');
    expect(locale.languageSwitchTarget()).toEqual({
      path: '/blog/core-forms-reactive-signal-bridges-es',
      queryParams: null,
      hreflang: 'es',
    });
  });

  it('wires blogLocaleMetadataGuard and defaultLang on ES_BLOG_ROUTES and registers bilingual metadata on direct /es/blog activation', async () => {
    const esIndexRoute = ES_BLOG_ROUTES.find((r) => r.path === '');
    expect(esIndexRoute?.canActivate).toContain(blogLocaleMetadataGuard);
    expect(esIndexRoute?.data).toEqual({ defaultLang: 'es' });
    expect(esIndexRoute?.title).toBe('Blog — Artículos Técnicos e Ingeniería — Angular Helpers');

    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          {
            path: 'es/blog',
            loadChildren: () =>
              Promise.resolve(
                ES_BLOG_ROUTES.map((route) => ({
                  ...route,
                  loadComponent: undefined,
                  component: DummyBlogRouteComponent,
                })),
              ),
          },
          {
            path: 'blog/:slug',
            component: DummyBlogRouteComponent,
          },
        ]),
      ],
    });

    const router = TestBed.inject(Router);
    const locale = TestBed.inject(LocaleService);
    const registerSpy = vi.spyOn(locale, 'registerBlogLocaleMetadata');

    await router.navigateByUrl('/es/blog');
    expect(registerSpy).toHaveBeenCalledWith(BLOG_POSTS);
    expect(locale.locale()).toBe('es');
    expect(locale.languageSwitchTarget()).toEqual({
      path: '/blog',
      queryParams: null,
      hreflang: 'en',
    });

    // Bilingual metadata registered during /es/blog activation is available for subsequent post navigation
    await router.navigateByUrl('/blog/core-forms-reactive-signal-bridges-es');
    expect(locale.locale()).toBe('es');
    expect(locale.languageSwitchTarget()).toEqual({
      path: '/blog/core-forms-reactive-signal-bridges',
      queryParams: null,
      hreflang: 'en',
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });
});
