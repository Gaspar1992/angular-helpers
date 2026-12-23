import {
  convertToParamMap,
  type ActivatedRouteSnapshot,
  type RouterStateSnapshot,
} from '@angular/router';
import { describe, it, expect } from 'vitest';
import { BLOG_ROUTES, blogPostTitleResolver } from './blog.routes';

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
});
