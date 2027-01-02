import { RenderMode, type ServerRoute } from '@angular/ssr';
import { BLOG_POSTS } from './blog/config/posts.data';
import { PUBLIC_DEMO_METADATA } from './demo/config/demo.config';
import { DOCS_NAV_LIBRARIES } from './docs/config/docs-nav.data';

function getDocSlugs(libId: string): string[] {
  const lib = DOCS_NAV_LIBRARIES.find((l) => l.id === libId);
  if (!lib) return [];
  const prefix = `${lib.overviewRoute}/`;
  return lib.sections.flatMap((section) =>
    section.items
      .filter((item) => item.route.startsWith(prefix))
      .map((item) => item.route.slice(prefix.length)),
  );
}

export const serverRoutes: ServerRoute[] = [
  {
    path: '',
    renderMode: RenderMode.Prerender,
  },
  {
    path: 'es',
    renderMode: RenderMode.Prerender,
  },
  {
    path: 'es/blog',
    renderMode: RenderMode.Prerender,
  },
  {
    path: 'docs',
    renderMode: RenderMode.Prerender,
  },
  {
    path: 'docs/getting-started',
    renderMode: RenderMode.Prerender,
  },
  {
    path: 'docs/api',
    renderMode: RenderMode.Prerender,
  },
  ...DOCS_NAV_LIBRARIES.map((lib) => ({
    path: lib.overviewRoute.replace(/^\//, ''),
    renderMode: RenderMode.Prerender as const,
  })),
  {
    path: 'docs/core/:entry',
    renderMode: RenderMode.Prerender,
    async getPrerenderParams() {
      return getDocSlugs('core').map((entry) => ({ entry }));
    },
  },
  {
    path: 'docs/browser-web-apis/:service',
    renderMode: RenderMode.Prerender,
    async getPrerenderParams() {
      return getDocSlugs('browser-web-apis').map((service) => ({ service }));
    },
  },
  {
    path: 'docs/security/:service',
    renderMode: RenderMode.Prerender,
    async getPrerenderParams() {
      return getDocSlugs('security').map((service) => ({ service }));
    },
  },
  {
    path: 'docs/worker-http/:entry',
    renderMode: RenderMode.Prerender,
    async getPrerenderParams() {
      return getDocSlugs('worker-http').map((entry) => ({ entry }));
    },
  },
  {
    path: 'docs/storage/:service',
    renderMode: RenderMode.Prerender,
    async getPrerenderParams() {
      return getDocSlugs('storage').map((service) => ({ service }));
    },
  },
  {
    path: 'docs/openlayers/:component',
    renderMode: RenderMode.Prerender,
    async getPrerenderParams() {
      return getDocSlugs('openlayers').map((component) => ({ component }));
    },
  },
  {
    path: 'docs/yjs/:service',
    renderMode: RenderMode.Prerender,
    async getPrerenderParams() {
      return getDocSlugs('yjs').map((service) => ({ service }));
    },
  },
  {
    path: 'docs/ai/:entry',
    renderMode: RenderMode.Prerender,
    async getPrerenderParams() {
      return getDocSlugs('ai').map((entry) => ({ entry }));
    },
  },
  {
    path: 'docs/testing/:service',
    renderMode: RenderMode.Prerender,
    async getPrerenderParams() {
      return getDocSlugs('testing').map((service) => ({ service }));
    },
  },
  {
    path: 'docs/schematics/:entry',
    renderMode: RenderMode.Prerender,
    async getPrerenderParams() {
      return getDocSlugs('schematics').map((entry) => ({ entry }));
    },
  },
  {
    path: 'demo/library-services',
    renderMode: RenderMode.Client,
  },
  ...PUBLIC_DEMO_METADATA.map((entry) => ({
    path: entry.path.replace(/^\//, ''),
    renderMode: RenderMode.Prerender as const,
  })),
  {
    path: 'blog',
    renderMode: RenderMode.Prerender,
  },
  {
    path: 'blog/:slug',
    renderMode: RenderMode.Prerender,
    async getPrerenderParams() {
      return BLOG_POSTS.map((post) => ({ slug: post.slug }));
    },
  },
  {
    path: 'studio',
    renderMode: RenderMode.Prerender,
  },
  {
    path: '404',
    renderMode: RenderMode.Prerender,
  },
  {
    path: 'demo/browser-web-apis',
    renderMode: RenderMode.Server,
    status: 301,
  },
  {
    path: 'docs/**',
    renderMode: RenderMode.Server,
    status: 404,
  },
  {
    path: 'demo/**',
    renderMode: RenderMode.Server,
    status: 404,
  },
  {
    path: '**',
    renderMode: RenderMode.Server,
    status: 404,
  },
];
