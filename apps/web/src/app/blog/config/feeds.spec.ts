import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { PUBLIC_DEMO_METADATA } from '../../demo/config/demo.config';
import { DOCS_NAV_LIBRARIES } from '../../docs/config/docs-nav.data';
import { BLOG_POSTS } from './posts.data';

interface FeedsModule {
  escapeXml: (value: string) => string;
  generateRssXml: (
    posts: readonly unknown[],
    baseUrl?: string,
    options?: { lang?: 'en' | 'es' },
  ) => string;
  generateSpanishRssXml: (posts: readonly unknown[], baseUrl?: string) => string;
  generateSitemapXml: (
    posts: readonly unknown[],
    docsRoutes: { overviewRoutes: string[]; detailRoutes: string[] },
    demoRoutes?: readonly string[],
    baseUrl?: string,
  ) => string;
  parseBlogPosts: (sourceCode: string) => Array<{ slug: string; lang: 'en' | 'es' }>;
  parseDemoRoutes: (sourceCode: string) => string[];
  parseDocsRoutes: (sourceCode: string) => { overviewRoutes: string[]; detailRoutes: string[] };
}

let feeds: FeedsModule;

describe('generate-feeds.mjs', () => {
  beforeAll(async () => {
    const scriptUrl = pathToFileURL(resolve(process.cwd(), 'scripts/generate-feeds.mjs')).href;
    feeds = (await import(scriptUrl)) as FeedsModule;
  });

  it('escapes all XML special characters', () => {
    expect(feeds.escapeXml(`A & B <tag attr="1" single='2'>`)).toBe(
      'A &amp; B &lt;tag attr=&quot;1&quot; single=&apos;2&apos;&gt;',
    );
  });

  it('parses all BLOG_POSTS, DOCS_NAV_LIBRARIES, and PUBLIC_DEMO_SECTIONS routes accurately', () => {
    const postsSource = readFileSync(
      resolve(process.cwd(), 'apps/web/src/app/blog/config/posts.data.ts'),
      'utf8',
    );
    const docsNavSource = readFileSync(
      resolve(process.cwd(), 'apps/web/src/app/docs/config/docs-nav.data.ts'),
      'utf8',
    );
    const demoConfigSource = readFileSync(
      resolve(process.cwd(), 'apps/web/src/app/demo/config/demo.config.ts'),
      'utf8',
    );

    const parsedPosts = feeds.parseBlogPosts(postsSource);
    expect(parsedPosts.length).toBe(BLOG_POSTS.length);
    expect(parsedPosts.length).toBeGreaterThanOrEqual(28);
    expect(parsedPosts.filter((post) => post.lang === 'es').length).toBeGreaterThanOrEqual(3);
    expect(parsedPosts.filter((post) => post.lang === 'en').length).toBe(
      BLOG_POSTS.filter((post) => (post.lang ?? 'en') === 'en').length,
    );

    const parsedDocs = feeds.parseDocsRoutes(docsNavSource);
    expect(parsedDocs.overviewRoutes.length).toBe(DOCS_NAV_LIBRARIES.length);

    const expectedDetailRoutes = new Set(
      DOCS_NAV_LIBRARIES.flatMap((lib) =>
        lib.sections.flatMap((section) =>
          section.items
            .filter((item) => item.route.startsWith(`${lib.overviewRoute}/`))
            .map((item) => item.route),
        ),
      ),
    );
    expect(parsedDocs.detailRoutes.length).toBe(expectedDetailRoutes.size);

    const expectedDemoRoutes = PUBLIC_DEMO_METADATA.filter((entry) => entry.path !== '/demo').map(
      (entry) => entry.path,
    );
    const parsedDemoRoutes = feeds.parseDemoRoutes(demoConfigSource);
    expect(parsedDemoRoutes).toEqual(expectedDemoRoutes);
    expect(parsedDemoRoutes).toHaveLength(12);
    expect(parsedDemoRoutes).not.toContain('/demo/browser-web-apis');
    expect(parsedDemoRoutes).not.toContain('/demo/library-services');
  });

  it('generates sitemap.xml with all top-level pages, doc routes, blog posts, and public demo routes', () => {
    const docsRoutes = {
      overviewRoutes: DOCS_NAV_LIBRARIES.map((lib) => lib.overviewRoute),
      detailRoutes: DOCS_NAV_LIBRARIES.flatMap((lib) =>
        lib.sections.flatMap((section) =>
          section.items
            .filter((item) => item.route.startsWith(`${lib.overviewRoute}/`))
            .map((item) => item.route),
        ),
      ),
    };
    const demoRoutes = PUBLIC_DEMO_METADATA.filter((entry) => entry.path !== '/demo').map(
      (entry) => entry.path,
    );

    const xml = feeds.generateSitemapXml(BLOG_POSTS, docsRoutes, demoRoutes);

    expect(xml).toContain(
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    );
    expect(xml).toContain('<loc>https://gaspar1992.github.io/angular-helpers/</loc>');
    expect(xml).toContain('<loc>https://gaspar1992.github.io/angular-helpers/es</loc>');

    const urlBlocks = xml.match(/<url>[\s\S]*?<\/url>/g) ?? [];
    const rootBlock = urlBlocks.find((block) =>
      block.includes('<loc>https://gaspar1992.github.io/angular-helpers/</loc>'),
    );
    const esBlock = urlBlocks.find((block) =>
      block.includes('<loc>https://gaspar1992.github.io/angular-helpers/es</loc>'),
    );
    for (const block of [rootBlock, esBlock]) {
      expect(block).toBeDefined();
      expect(block).toContain(
        '<xhtml:link rel="alternate" hreflang="en" href="https://gaspar1992.github.io/angular-helpers/" />',
      );
      expect(block).toContain(
        '<xhtml:link rel="alternate" hreflang="es" href="https://gaspar1992.github.io/angular-helpers/es" />',
      );
      expect(block).toContain(
        '<xhtml:link rel="alternate" hreflang="x-default" href="https://gaspar1992.github.io/angular-helpers/" />',
      );
    }
    expect(xml).toContain('<loc>https://gaspar1992.github.io/angular-helpers/docs</loc>');
    expect(xml).toContain('<loc>https://gaspar1992.github.io/angular-helpers/blog</loc>');
    expect(xml).toContain('<loc>https://gaspar1992.github.io/angular-helpers/demo</loc>');

    for (const post of BLOG_POSTS) {
      expect(xml).toContain(
        `<loc>https://gaspar1992.github.io/angular-helpers/blog/${post.slug}</loc>`,
      );
    }

    for (const route of docsRoutes.detailRoutes) {
      expect(xml).toContain(`<loc>https://gaspar1992.github.io/angular-helpers${route}</loc>`);
    }

    for (const route of demoRoutes) {
      expect(xml).toContain(`<loc>https://gaspar1992.github.io/angular-helpers${route}</loc>`);
    }

    expect(xml).not.toContain('/demo/browser-web-apis');
    expect(xml).not.toContain('/demo/library-services');

    const xmlWithoutDemoRoutes = feeds.generateSitemapXml(BLOG_POSTS, docsRoutes);
    expect(xmlWithoutDemoRoutes).toContain(
      '<loc>https://gaspar1992.github.io/angular-helpers/demo</loc>',
    );
  });

  it('generates valid RSS 2.0 ordered by publishedAt descending with escaped fields', () => {
    const samplePosts = [
      {
        slug: 'older-post',
        title: 'Older <Post> & "Quotes"',
        publishedAt: '2026-04-01',
        tags: ['angular', 'r&d'],
        excerpt: "Excerpt with 'quotes' & <angles>",
      },
      {
        slug: 'newer-post',
        title: 'Newer Post',
        publishedAt: '2026-06-30',
        tags: ['signals'],
        excerpt: 'Latest updates.',
      },
    ];

    const rss = feeds.generateRssXml(samplePosts);

    expect(rss).toContain('<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">');
    expect(rss).toContain(
      '<atom:link href="https://gaspar1992.github.io/angular-helpers/rss.xml" rel="self" type="application/rss+xml" />',
    );
    expect(rss.indexOf('newer-post')).toBeLessThan(rss.indexOf('older-post'));
    expect(rss).toContain('<title>Older &lt;Post&gt; &amp; &quot;Quotes&quot;</title>');
    expect(rss).toContain(
      '<description>Excerpt with &apos;quotes&apos; &amp; &lt;angles&gt;</description>',
    );
    expect(rss).toContain('<category>r&amp;d</category>');
    expect(rss).toContain(
      '<guid isPermaLink="true">https://gaspar1992.github.io/angular-helpers/blog/newer-post</guid>',
    );
  });

  it('defaults omitted lang to en and separates English rss.xml from Spanish rss-es.xml', () => {
    const mixedPosts = [
      {
        slug: 'en-default-post',
        title: 'English Default Post',
        publishedAt: '2026-12-20',
        tags: ['angular'],
        excerpt: 'English post without explicit lang.',
      },
      {
        slug: 'en-explicit-post',
        title: 'English Explicit Post',
        publishedAt: '2026-12-22',
        lang: 'en',
        tags: ['signals'],
        excerpt: 'English post with explicit lang.',
      },
      {
        slug: 'es-flagship-post',
        title: 'Artículo en Español',
        publishedAt: '2026-12-25',
        lang: 'es',
        tags: ['angular', 'signals'],
        excerpt: 'Resumen técnico en español.',
      },
    ];

    const enRss = feeds.generateRssXml(mixedPosts);
    expect(enRss).toContain('<language>en-us</language>');
    expect(enRss).toContain(
      '<atom:link href="https://gaspar1992.github.io/angular-helpers/rss.xml" rel="self" type="application/rss+xml" />',
    );
    expect(enRss).toContain('en-default-post');
    expect(enRss).toContain('en-explicit-post');
    expect(enRss).not.toContain('es-flagship-post');

    const esRss = feeds.generateSpanishRssXml(mixedPosts);
    expect(esRss).toContain('<title>Angular Helpers Blog (Español)</title>');
    expect(esRss).toContain(
      '<link>https://gaspar1992.github.io/angular-helpers/blog?lang=es</link>',
    );
    expect(esRss).toContain('<language>es</language>');
    expect(esRss).toContain(
      '<atom:link href="https://gaspar1992.github.io/angular-helpers/rss-es.xml" rel="self" type="application/rss+xml" />',
    );
    expect(esRss).toContain('es-flagship-post');
    expect(esRss).not.toContain('en-default-post');
    expect(esRss).not.toContain('en-explicit-post');
  });
});
