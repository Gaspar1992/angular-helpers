import { RenderMode } from '@angular/ssr';
import { describe, expect, it } from 'vitest';
import { serverRoutes } from './app.routes.server';
import { PUBLIC_DEMO_METADATA } from './demo/config/demo.config';

describe('app.routes.server', () => {
  it('prerenders the Spanish landing hub at /es', () => {
    const spanishHubRoute = serverRoutes.find((route) => route.path === 'es');
    expect(spanishHubRoute).toBeDefined();
    expect(spanishHubRoute?.renderMode).toBe(RenderMode.Prerender);
  });

  it('keeps demo/library-services on RenderMode.Client', () => {
    const harnessRoute = serverRoutes.find((route) => route.path === 'demo/library-services');
    expect(harnessRoute).toBeDefined();
    expect(harnessRoute?.renderMode).toBe(RenderMode.Client);
  });

  it('does not leave demo/** on RenderMode.Client', () => {
    const wildcardDemoClient = serverRoutes.find(
      (route) => route.path === 'demo/**' && route.renderMode === RenderMode.Client,
    );
    expect(wildcardDemoClient).toBeUndefined();
  });

  it('prerenders /demo and all public demo routes including sub-demos and tooling playgrounds', () => {
    for (const entry of PUBLIC_DEMO_METADATA) {
      const expectedPath = entry.path.replace(/^\//, '');
      const serverRoute = serverRoutes.find((route) => route.path === expectedPath);
      expect(serverRoute, `Expected server route for ${expectedPath}`).toBeDefined();
      expect(serverRoute?.renderMode).toBe(RenderMode.Prerender);
    }
  });

  it('prerenders /404, redirects demo/browser-web-apis with 301, and serves wildcard routes via RenderMode.Server with HTTP 404', () => {
    const static404 = serverRoutes.find((route) => route.path === '404');
    expect(static404?.renderMode).toBe(RenderMode.Prerender);

    const legacyDemoRedirect = serverRoutes.find((route) => route.path === 'demo/browser-web-apis');
    expect(legacyDemoRedirect?.renderMode).toBe(RenderMode.Server);
    expect(
      legacyDemoRedirect && 'status' in legacyDemoRedirect ? legacyDemoRedirect.status : undefined,
    ).toBe(301);

    for (const wildcardPath of ['docs/**', 'demo/**', '**']) {
      const wildcardRoute = serverRoutes.find((route) => route.path === wildcardPath);
      expect(wildcardRoute, `Expected server route for ${wildcardPath}`).toBeDefined();
      expect(wildcardRoute?.renderMode).toBe(RenderMode.Server);
      expect(wildcardRoute && 'status' in wildcardRoute ? wildcardRoute.status : undefined).toBe(
        404,
      );
    }
  });
});
