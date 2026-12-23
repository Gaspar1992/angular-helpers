import { RenderMode } from '@angular/ssr';
import { describe, expect, it } from 'vitest';
import { serverRoutes } from './app.routes.server';
import { PUBLIC_DEMO_METADATA } from './demo/config/demo.config';

describe('app.routes.server', () => {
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
});
