import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { PUBLIC_DEMO_METADATA } from '../../demo/config/demo.config';
import { DOCS_NAV_LIBRARIES } from '../../docs/config/docs-nav.data';
import { BLOG_POSTS } from './posts.data';

interface ParsedBlogPost {
  slug: string;
  title: string;
  publishedAt: string;
  tags: string[];
  excerpt: string;
  alternateSlug?: string;
  spotlightImage?: string;
}

interface ResolvedPostImage {
  path: string;
  length: number;
  width: number;
  height: number;
  type: string;
}

interface JsonFeedItem {
  id: string;
  url: string;
  title: string;
  summary: string;
  date_published: string;
  language: string;
  image: string;
  banner_image: string;
  tags: string[];
}

interface JsonFeedDocument {
  version: string;
  title: string;
  home_page_url: string;
  feed_url: string;
  description: string;
  language: string;
  icon: string;
  favicon: string;
  items: JsonFeedItem[];
}

interface FeedsModule {
  escapeXml: (value: string) => string;
  generateJsonFeed: (
    posts: readonly unknown[],
    baseUrl?: string,
    options?: { lang?: 'en' | 'es'; publicDir?: string } | string,
  ) => string;
  generateSpanishJsonFeed: (
    posts: readonly unknown[],
    baseUrl?: string,
    publicDir?: string,
  ) => string;
  generateRssXml: (
    posts: readonly unknown[],
    baseUrl?: string,
    options?: { lang?: 'en' | 'es'; publicDir?: string } | string,
  ) => string;
  generateSpanishRssXml: (posts: readonly unknown[], baseUrl?: string) => string;
  generateSitemapXml: (
    posts: readonly unknown[],
    docsRoutes: { overviewRoutes: string[]; detailRoutes: string[] },
    demoRoutes?: readonly string[],
    baseUrl?: string,
  ) => string;
  parseBlogPosts: (sourceCode: string) => Array<ParsedBlogPost & { lang: 'en' | 'es' }>;
  parseDemoRoutes: (sourceCode: string) => string[];
  parseDocsRoutes: (sourceCode: string) => { overviewRoutes: string[]; detailRoutes: string[] };
  resolvePostImage: (post: unknown, publicDir?: string) => ResolvedPostImage;
  toRfc3339Date: (isoDate: string) => string;
  parseServerPrerenderRoutes: (sourceCode: string) => string[];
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

    const postsWithSpotlight = BLOG_POSTS.filter((p) => Boolean(p.spotlightImage));
    expect(postsWithSpotlight.length).toBeGreaterThanOrEqual(4);
    for (const expected of postsWithSpotlight) {
      const parsed = parsedPosts.find((p) => p.slug === expected.slug);
      expect(parsed?.spotlightImage).toBe(expected.spotlightImage);
    }

    const postWithoutSpotlight = BLOG_POSTS.find((p) => !p.spotlightImage);
    expect(postWithoutSpotlight).toBeDefined();
    const parsedWithoutSpotlight = parsedPosts.find((p) => p.slug === postWithoutSpotlight?.slug);
    expect(parsedWithoutSpotlight?.spotlightImage).toBeUndefined();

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
    expect(parsedDemoRoutes).toHaveLength(13);
    expect(parsedDemoRoutes).toContain('/demo/ai');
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
    expect(xml).toContain(
      '<loc>https://gaspar1992.github.io/angular-helpers/docs/getting-started</loc>',
    );
    expect(xml).toContain('<loc>https://gaspar1992.github.io/angular-helpers/docs/api</loc>');
    expect(xml).toContain('<loc>https://gaspar1992.github.io/angular-helpers/blog</loc>');
    expect(xml).toContain('<loc>https://gaspar1992.github.io/angular-helpers/es/blog</loc>');
    const blogBlock = urlBlocks.find((block) =>
      block.includes('<loc>https://gaspar1992.github.io/angular-helpers/blog</loc>'),
    );
    const esBlogBlock = urlBlocks.find((block) =>
      block.includes('<loc>https://gaspar1992.github.io/angular-helpers/es/blog</loc>'),
    );
    for (const block of [blogBlock, esBlogBlock]) {
      expect(block).toBeDefined();
      expect(block).toContain(
        '<xhtml:link rel="alternate" hreflang="en" href="https://gaspar1992.github.io/angular-helpers/blog" />',
      );
      expect(block).toContain(
        '<xhtml:link rel="alternate" hreflang="es" href="https://gaspar1992.github.io/angular-helpers/es/blog" />',
      );
      expect(block).toContain(
        '<xhtml:link rel="alternate" hreflang="x-default" href="https://gaspar1992.github.io/angular-helpers/blog" />',
      );
    }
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

    expect(xml).not.toContain('/404</loc>');
    expect(xml).not.toContain('/demo/browser-web-apis');
    expect(xml).not.toContain('/demo/library-services');

    const serverRoutesSource = readFileSync(
      resolve(process.cwd(), 'apps/web/src/app/app.routes.server.ts'),
      'utf8',
    );
    const parsedStaticRoutes = feeds.parseServerPrerenderRoutes(serverRoutesSource);
    expect(parsedStaticRoutes).toContain('/docs/getting-started');
    expect(parsedStaticRoutes).toContain('/docs/api');
    expect(parsedStaticRoutes).not.toContain('/404');
    expect(parsedStaticRoutes).not.toContain('/demo/library-services');
    expect(parsedStaticRoutes).not.toContain('/demo/browser-web-apis');

    const xmlWithoutDemoRoutes = feeds.generateSitemapXml(BLOG_POSTS, docsRoutes);
    expect(xmlWithoutDemoRoutes).toContain(
      '<loc>https://gaspar1992.github.io/angular-helpers/demo</loc>',
    );
  });

  it('resolves post images with explicit spotlightImage, package tag, and /og-card.png fallback precedence', () => {
    const publicDir = resolve(process.cwd(), 'apps/web/public');

    // 1. Explicit feature spotlightImage takes precedence over package tag
    const featureResolved = feeds.resolvePostImage(
      {
        slug: 'router-post',
        tags: ['core', 'router'],
        spotlightImage: 'core-router',
      },
      publicDir,
    );
    expect(featureResolved).toEqual({
      path: '/assets/social/spotlights/core-router.png',
      length: statSync(resolve(publicDir, 'assets/social/spotlights/core-router.png')).size,
      width: 2400,
      height: 1350,
      type: 'image/png',
    });

    // 2. Invalid spotlightImage falls back to matching package tag (including @angular-helpers/ prefix)
    const tagFallbackResolved = feeds.resolvePostImage(
      {
        slug: 'storage-post',
        tags: ['angular', '@angular-helpers/storage/indexeddb', 'signals'],
        spotlightImage: 'does-not-exist',
      },
      publicDir,
    );
    expect(tagFallbackResolved).toEqual({
      path: '/assets/social/spotlights/storage.png',
      length: statSync(resolve(publicDir, 'assets/social/spotlights/storage.png')).size,
      width: 2400,
      height: 1350,
      type: 'image/png',
    });

    // 3. No spotlightImage and no package tag falls back to /og-card.png
    const defaultFallbackResolved = feeds.resolvePostImage(
      {
        slug: 'general-post',
        tags: ['angular', 'v22', 'roadmap'],
      },
      publicDir,
    );
    expect(defaultFallbackResolved).toEqual({
      path: '/og-card.png',
      length: statSync(resolve(publicDir, 'og-card.png')).size,
      width: 1200,
      height: 627,
      type: 'image/png',
    });
  });

  it('generates valid RSS 2.0 with Media RSS tags, channel image, enclosures, and escaped fields', () => {
    const publicDir = resolve(process.cwd(), 'apps/web/public');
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
        tags: ['core', 'signals'],
        spotlightImage: 'core-router',
        excerpt: 'Latest updates.',
      },
    ];

    const rss = feeds.generateRssXml(samplePosts);
    const routerSize = statSync(
      resolve(publicDir, 'assets/social/spotlights/core-router.png'),
    ).size;
    const ogSize = statSync(resolve(publicDir, 'og-card.png')).size;

    expect(rss).toContain(
      '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/">',
    );
    expect(rss).toContain(
      '<description>Release notes, architecture deep dives, and Angular 20–22 guides for @angular-helpers libraries.</description>',
    );
    expect(rss).toContain(
      '<atom:link href="https://gaspar1992.github.io/angular-helpers/rss.xml" rel="self" type="application/rss+xml" />',
    );
    expect(rss).toContain(
      [
        '    <image>',
        '      <url>https://gaspar1992.github.io/angular-helpers/og-card.png</url>',
        '      <title>Angular Helpers Blog</title>',
        '      <link>https://gaspar1992.github.io/angular-helpers/blog</link>',
        '    </image>',
      ].join('\n'),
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

    // Explicit spotlightImage item media tags
    expect(rss).toContain(
      `<enclosure url="https://gaspar1992.github.io/angular-helpers/assets/social/spotlights/core-router.png" length="${routerSize}" type="image/png" />`,
    );
    expect(rss).toContain(
      '<media:content url="https://gaspar1992.github.io/angular-helpers/assets/social/spotlights/core-router.png" type="image/png" medium="image" width="2400" height="1350" />',
    );
    expect(rss).toContain(
      '<media:thumbnail url="https://gaspar1992.github.io/angular-helpers/assets/social/spotlights/core-router.png" width="2400" height="1350" />',
    );

    // Fallback /og-card.png item media tags
    expect(rss).toContain(
      `<enclosure url="https://gaspar1992.github.io/angular-helpers/og-card.png" length="${ogSize}" type="image/png" />`,
    );
    expect(rss).toContain(
      '<media:content url="https://gaspar1992.github.io/angular-helpers/og-card.png" type="image/png" medium="image" width="1200" height="627" />',
    );
    expect(rss).toContain(
      '<media:thumbnail url="https://gaspar1992.github.io/angular-helpers/og-card.png" width="1200" height="627" />',
    );
  });

  it('generates valid JSON Feed 1.1 ordered by publishedAt descending with resolved images', () => {
    const samplePosts = [
      {
        slug: 'older-post',
        title: 'Older Post',
        publishedAt: '2026-04-01',
        tags: ['angular', 'roadmap'],
        excerpt: 'Older excerpt.',
      },
      {
        slug: 'newer-post',
        title: 'Newer Post',
        publishedAt: '2026-06-30',
        tags: ['worker-http', 'performance'],
        excerpt: 'Newer excerpt.',
      },
      {
        slug: 'featured-post',
        title: 'Featured Post',
        publishedAt: '2026-12-24',
        tags: ['openlayers', 'webgl'],
        spotlightImage: 'openlayers-webgl',
        excerpt: 'Featured excerpt.',
      },
    ];

    const raw = feeds.generateJsonFeed(samplePosts);
    const parsed = JSON.parse(raw) as JsonFeedDocument;

    expect(parsed.version).toBe('https://jsonfeed.org/version/1.1');
    expect(parsed.title).toBe('Angular Helpers Blog');
    expect(parsed.home_page_url).toBe('https://gaspar1992.github.io/angular-helpers/blog');
    expect(parsed.feed_url).toBe('https://gaspar1992.github.io/angular-helpers/feed.json');
    expect(parsed.description).toBe(
      'Release notes, architecture deep dives, and Angular 20–22 guides for @angular-helpers libraries.',
    );
    expect(parsed.language).toBe('en');
    expect(parsed.icon).toBe('https://gaspar1992.github.io/angular-helpers/icon.png');
    expect(parsed.favicon).toBe('https://gaspar1992.github.io/angular-helpers/icon.png');
    expect(parsed.items).toHaveLength(3);

    expect(parsed.items[0]).toEqual({
      id: 'https://gaspar1992.github.io/angular-helpers/blog/featured-post',
      url: 'https://gaspar1992.github.io/angular-helpers/blog/featured-post',
      title: 'Featured Post',
      summary: 'Featured excerpt.',
      date_published: '2026-12-24T00:00:00Z',
      language: 'en',
      image:
        'https://gaspar1992.github.io/angular-helpers/assets/social/spotlights/openlayers-webgl.png',
      banner_image:
        'https://gaspar1992.github.io/angular-helpers/assets/social/spotlights/openlayers-webgl.png',
      tags: ['openlayers', 'webgl'],
    });

    expect(parsed.items[1].image).toBe(
      'https://gaspar1992.github.io/angular-helpers/assets/social/spotlights/worker-http.png',
    );
    expect(parsed.items[1].banner_image).toBe(parsed.items[1].image);
    expect(parsed.items[1].date_published).toBe('2026-06-30T00:00:00Z');

    expect(parsed.items[2].image).toBe('https://gaspar1992.github.io/angular-helpers/og-card.png');
    expect(parsed.items[2].banner_image).toBe(
      'https://gaspar1992.github.io/angular-helpers/og-card.png',
    );
    expect(parsed.items[2].date_published).toBe('2026-04-01T00:00:00Z');
  });

  it('resolves an existing local PNG asset for every stable blog post across English and Spanish RSS and JSON feeds', () => {
    const publicDir = resolve(process.cwd(), 'apps/web/public');
    const stablePosts = BLOG_POSTS.filter((p) => (p.channel ?? 'stable') === 'stable');
    const nonStablePosts = BLOG_POSTS.filter((p) => (p.channel ?? 'stable') !== 'stable');
    expect(nonStablePosts.length).toBeGreaterThan(0);

    const enPosts = stablePosts.filter((p) => (p.lang ?? 'en') !== 'es');
    const esPosts = stablePosts.filter((p) => p.lang === 'es');

    const enRss = feeds.generateRssXml(BLOG_POSTS);
    const esRss = feeds.generateSpanishRssXml(BLOG_POSTS);
    const enJsonFeed = JSON.parse(feeds.generateJsonFeed(BLOG_POSTS)) as JsonFeedDocument;
    const esJsonFeed = JSON.parse(feeds.generateSpanishJsonFeed(BLOG_POSTS)) as JsonFeedDocument;

    for (const post of nonStablePosts) {
      expect(enRss).not.toContain(`/blog/${post.slug}</link>`);
      expect(esRss).not.toContain(`/blog/${post.slug}</link>`);
      expect(enJsonFeed.items.some((item) => item.url.endsWith(`/blog/${post.slug}`))).toBe(false);
      expect(esJsonFeed.items.some((item) => item.url.endsWith(`/blog/${post.slug}`))).toBe(false);
    }

    const enItemBlocks = enRss.match(/<item>[\s\S]*?<\/item>/g) ?? [];
    const esItemBlocks = esRss.match(/<item>[\s\S]*?<\/item>/g) ?? [];
    expect(enItemBlocks).toHaveLength(enPosts.length);
    expect(esItemBlocks).toHaveLength(esPosts.length);
    expect(enJsonFeed.items).toHaveLength(enPosts.length);
    expect(esJsonFeed.items).toHaveLength(esPosts.length);
    expect(enJsonFeed.language).toBe('en');
    expect(esJsonFeed.language).toBe('es');

    for (const block of [...enItemBlocks, ...esItemBlocks]) {
      const enclosureMatch = block.match(
        /<enclosure url="https:\/\/gaspar1992\.github\.io\/angular-helpers(\/[^"]+\.png)" length="(\d+)" type="image\/png" \/>/,
      );
      expect(enclosureMatch).not.toBeNull();
      const relPath = enclosureMatch![1];
      const byteLength = Number(enclosureMatch![2]);
      const localPath = resolve(publicDir, relPath.replace(/^\//, ''));
      expect(existsSync(localPath)).toBe(true);
      expect(byteLength).toBe(statSync(localPath).size);
      expect(byteLength).toBeGreaterThan(0);

      expect(block).toContain('<media:content ');
      expect(block).toContain('<media:thumbnail ');
    }

    for (const item of enJsonFeed.items) {
      expect(item.language).toBe('en');
      expect(item.image).toMatch(/^https:\/\/gaspar1992\.github\.io\/angular-helpers\/.+\.png$/);
      expect(item.banner_image).toBe(item.image);
      const relPath = item.image.replace('https://gaspar1992.github.io/angular-helpers/', '');
      expect(existsSync(resolve(publicDir, relPath))).toBe(true);
    }

    for (const item of esJsonFeed.items) {
      expect(item.language).toBe('es');
      expect(item.image).toMatch(/^https:\/\/gaspar1992\.github\.io\/angular-helpers\/.+\.png$/);
      expect(item.banner_image).toBe(item.image);
      const relPath = item.image.replace('https://gaspar1992.github.io/angular-helpers/', '');
      expect(existsSync(resolve(publicDir, relPath))).toBe(true);
    }

    // Verify all 5 newest posts emit their matching 2400x1350 spotlight PNGs
    const expectedNewestSpotlights = [
      {
        slug: 'core-forms-reactive-signal-bridges',
        lang: 'en',
        image:
          'https://gaspar1992.github.io/angular-helpers/assets/social/spotlights/core-forms.png',
      },
      {
        slug: 'core-forms-reactive-signal-bridges-es',
        lang: 'es',
        image:
          'https://gaspar1992.github.io/angular-helpers/assets/social/spotlights/core-forms.png',
      },
    ] as const;

    for (const entry of expectedNewestSpotlights) {
      const jsonFeed = entry.lang === 'es' ? esJsonFeed : enJsonFeed;
      const rssFeed = entry.lang === 'es' ? esRss : enRss;
      const jsonItem = jsonFeed.items.find((item) => item.url.endsWith(`/blog/${entry.slug}`));
      expect(jsonItem).toBeDefined();
      expect(jsonItem?.image).toBe(entry.image);
      expect(jsonItem?.banner_image).toBe(entry.image);

      const rssBlock = (rssFeed.match(/<item>[\s\S]*?<\/item>/g) ?? []).find((block) =>
        block.includes(`/blog/${entry.slug}</link>`),
      );
      expect(rssBlock).toBeDefined();
      expect(rssBlock).toContain(`<enclosure url="${entry.image}"`);
      expect(rssBlock).toContain(
        `<media:content url="${entry.image}" type="image/png" medium="image" width="2400" height="1350" />`,
      );
    }
  });

  it('defaults omitted lang to en and separates English and Spanish RSS and JSON feeds', () => {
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
    expect(enRss).toContain('<url>https://gaspar1992.github.io/angular-helpers/og-card.png</url>');
    expect(enRss).toContain('en-default-post');
    expect(enRss).toContain('en-explicit-post');
    expect(enRss).not.toContain('es-flagship-post');

    const esRss = feeds.generateSpanishRssXml(mixedPosts);
    expect(esRss).toContain('<title>Angular Helpers Blog (Español)</title>');
    expect(esRss).toContain('<link>https://gaspar1992.github.io/angular-helpers/es/blog</link>');
    expect(esRss).toContain('<language>es</language>');
    expect(esRss).toContain(
      '<atom:link href="https://gaspar1992.github.io/angular-helpers/rss-es.xml" rel="self" type="application/rss+xml" />',
    );
    expect(esRss).toContain(
      '<url>https://gaspar1992.github.io/angular-helpers/og-card-es.png</url>',
    );
    expect(esRss).toContain('es-flagship-post');
    expect(esRss).not.toContain('en-default-post');
    expect(esRss).not.toContain('en-explicit-post');

    const enJson = JSON.parse(feeds.generateJsonFeed(mixedPosts)) as JsonFeedDocument;
    expect(enJson.language).toBe('en');
    expect(enJson.home_page_url).toBe('https://gaspar1992.github.io/angular-helpers/blog');
    expect(enJson.feed_url).toBe('https://gaspar1992.github.io/angular-helpers/feed.json');
    expect(enJson.items.map((item) => item.url)).toEqual([
      'https://gaspar1992.github.io/angular-helpers/blog/en-explicit-post',
      'https://gaspar1992.github.io/angular-helpers/blog/en-default-post',
    ]);
    expect(enJson.items.every((item) => item.language === 'en')).toBe(true);

    const esJson = JSON.parse(feeds.generateSpanishJsonFeed(mixedPosts)) as JsonFeedDocument;
    expect(esJson.title).toBe('Angular Helpers Blog (Español)');
    expect(esJson.language).toBe('es');
    expect(esJson.home_page_url).toBe('https://gaspar1992.github.io/angular-helpers/es/blog');
    expect(esJson.feed_url).toBe('https://gaspar1992.github.io/angular-helpers/feed-es.json');
    expect(esJson.description).toBe(
      'Artículos técnicos, guías de Angular 20–22 con Signals y arquitectura para las librerías @angular-helpers.',
    );
    expect(esJson.items.map((item) => item.url)).toEqual([
      'https://gaspar1992.github.io/angular-helpers/blog/es-flagship-post',
    ]);
    expect(esJson.items.every((item) => item.language === 'es')).toBe(true);
  });

  it('parses alternateSlug and emits reciprocal xhtml:link alternates only on paired blog posts in sitemap.xml', () => {
    const postsSource = readFileSync(
      resolve(process.cwd(), 'apps/web/src/app/blog/config/posts.data.ts'),
      'utf8',
    );
    const parsedPosts = feeds.parseBlogPosts(postsSource);
    const pairedPosts = parsedPosts.filter((p) => Boolean(p.alternateSlug));
    const expectedPairedCount = BLOG_POSTS.filter((p) => Boolean(p.alternateSlug)).length;
    expect(pairedPosts).toHaveLength(expectedPairedCount);
    expect(pairedPosts.length).toBeGreaterThanOrEqual(24);

    const xml = feeds.generateSitemapXml(parsedPosts, { overviewRoutes: [], detailRoutes: [] });
    const urlBlocks = xml.match(/<url>[\s\S]*?<\/url>/g) ?? [];

    for (const post of pairedPosts) {
      const block = urlBlocks.find((b) =>
        b.includes(`<loc>https://gaspar1992.github.io/angular-helpers/blog/${post.slug}</loc>`),
      );
      expect(block).toBeDefined();
      const enSlug = post.lang === 'es' ? post.alternateSlug : post.slug;
      const esSlug = post.lang === 'es' ? post.slug : post.alternateSlug;
      expect(block).toContain(
        `<xhtml:link rel="alternate" hreflang="en" href="https://gaspar1992.github.io/angular-helpers/blog/${enSlug}" />`,
      );
      expect(block).toContain(
        `<xhtml:link rel="alternate" hreflang="es" href="https://gaspar1992.github.io/angular-helpers/blog/${esSlug}" />`,
      );
      expect(block).toContain(
        `<xhtml:link rel="alternate" hreflang="x-default" href="https://gaspar1992.github.io/angular-helpers/blog/${enSlug}" />`,
      );
    }

    const unpairedPost = parsedPosts.find((p) => !p.alternateSlug);
    expect(unpairedPost).toBeDefined();
    const unpairedBlock = urlBlocks.find((b) =>
      b.includes(
        `<loc>https://gaspar1992.github.io/angular-helpers/blog/${unpairedPost?.slug}</loc>`,
      ),
    );
    expect(unpairedBlock).toBeDefined();
    expect(unpairedBlock).not.toContain('<xhtml:link');

    const formsEs = parsedPosts.find((p) => p.slug === 'core-forms-reactive-signal-bridges-es');
    expect(formsEs?.spotlightImage).toBe('core-forms');
    const resolvedFormsImage = feeds.resolvePostImage(
      formsEs,
      resolve(process.cwd(), 'apps/web/public'),
    );
    expect(resolvedFormsImage.path).toBe('/assets/social/spotlights/core-forms.png');
  });
});
