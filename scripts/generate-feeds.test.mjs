import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  generateJsonFeed,
  generateRssXml,
  generateSitemapXml,
  generateSpanishJsonFeed,
  isStableBlogPost,
  parseBlogPosts,
  parseDocsRoutes,
} from './generate-feeds.mjs';

const DOCS_NAV_DATA_PATH = path.resolve(
  import.meta.dirname,
  '..',
  'apps',
  'web',
  'src',
  'app',
  'docs',
  'config',
  'docs-nav.data.ts',
);

const POSTS_DATA_PATH = path.resolve(
  import.meta.dirname,
  '..',
  'apps',
  'web',
  'src',
  'app',
  'blog',
  'config',
  'posts.data.ts',
);

const SAMPLE_POSTS = [
  {
    slug: 'stable-en-post',
    title: 'Stable English Post',
    publishedAt: '2026-04-10',
    excerpt: 'Ships on npm latest.',
    tags: ['core'],
    author: 'Test Author',
    lang: 'en',
    channel: 'stable',
  },
  {
    slug: 'next-en-post',
    title: 'Next Channel Post',
    publishedAt: '2026-04-15',
    excerpt: 'Targets @next prerelease.',
    tags: ['core'],
    author: 'Test Author',
    lang: 'en',
    channel: 'next',
  },
  {
    slug: 'experimental-en-post',
    title: 'Experimental AI Post',
    publishedAt: '2026-04-16',
    excerpt: 'Experimental Chrome APIs.',
    tags: ['ai'],
    author: 'Test Author',
    lang: 'en',
    channel: 'experimental',
  },
  {
    slug: 'stable-es-post',
    title: 'Articulo Estable',
    publishedAt: '2026-04-12',
    excerpt: 'Disponible en npm latest.',
    tags: ['core'],
    author: 'Test Author',
    lang: 'es',
    channel: 'stable',
  },
  {
    slug: 'experimental-es-post',
    title: 'Articulo Experimental',
    publishedAt: '2026-04-16',
    excerpt: 'APIs experimentales.',
    tags: ['ai'],
    author: 'Test Author',
    lang: 'es',
    channel: 'experimental',
  },
];

describe('generate-feeds channel gating', () => {
  it('treats omitted or stable channel as stable and excludes next/experimental', () => {
    assert.equal(isStableBlogPost({ slug: 'a' }), true);
    assert.equal(isStableBlogPost({ slug: 'b', channel: 'stable' }), true);
    assert.equal(isStableBlogPost({ slug: 'c', channel: 'next' }), false);
    assert.equal(isStableBlogPost({ slug: 'd', channel: 'experimental' }), false);
  });

  it('parses channel from posts.data.ts including next, experimental, and default stable', () => {
    const source = fs.readFileSync(POSTS_DATA_PATH, 'utf8');
    const posts = parseBlogPosts(source);
    const bySlug = new Map(posts.map((post) => [post.slug, post]));

    assert.equal(bySlug.get('ai-browser-native-prompt-api-and-webmcp')?.channel, 'experimental');
    assert.equal(bySlug.get('ai-browser-native-prompt-api-and-webmcp-es')?.channel, 'experimental');
    assert.equal(bySlug.get('ai-rag-reasoning-ssr-and-indexeddb-threads')?.channel, 'next');
    assert.equal(bySlug.get('core-state-signal-state-and-storage-sync')?.channel, 'stable');
    assert.equal(bySlug.get('core-state-signal-state-and-storage-sync-es')?.channel, 'stable');
    assert.equal(bySlug.get('websocket-stateful-client')?.channel, 'stable');
  });

  it('excludes next and experimental posts from English and Spanish RSS feeds', () => {
    const enRss = generateRssXml(SAMPLE_POSTS, undefined, { lang: 'en' });
    assert.match(enRss, /stable-en-post/);
    assert.doesNotMatch(enRss, /next-en-post/);
    assert.doesNotMatch(enRss, /experimental-en-post/);
    assert.doesNotMatch(enRss, /stable-es-post/);

    const esRss = generateRssXml(SAMPLE_POSTS, undefined, { lang: 'es' });
    assert.match(
      esRss,
      /<link>https:\/\/gaspar1992\.github\.io\/angular-helpers\/es\/blog<\/link>/,
    );
    assert.match(esRss, /stable-es-post/);
    assert.doesNotMatch(esRss, /experimental-es-post/);
    assert.doesNotMatch(esRss, /stable-en-post/);
  });

  it('excludes next and experimental posts from English and Spanish JSON feeds', () => {
    const enFeed = JSON.parse(generateJsonFeed(SAMPLE_POSTS));
    const enIds = enFeed.items.map((item) => item.id);

    assert.equal(enIds.length, 1);
    assert.ok(enIds.some((id) => id.endsWith('/blog/stable-en-post')));
    assert.ok(!enIds.some((id) => id.includes('stable-es-post')));
    assert.ok(!enIds.some((id) => id.includes('next-en-post')));
    assert.ok(!enIds.some((id) => id.includes('experimental-en-post')));

    const esFeed = JSON.parse(generateSpanishJsonFeed(SAMPLE_POSTS));
    const esIds = esFeed.items.map((item) => item.id);

    assert.equal(esFeed.home_page_url, 'https://gaspar1992.github.io/angular-helpers/es/blog');
    assert.equal(esIds.length, 1);
    assert.ok(esIds.some((id) => id.endsWith('/blog/stable-es-post')));
    assert.ok(!esIds.some((id) => id.includes('experimental-es-post')));
    assert.ok(!esIds.some((id) => id.includes('stable-en-post')));
  });

  it('retains all posts (including next and experimental) in sitemap.xml', () => {
    const sitemap = generateSitemapXml(SAMPLE_POSTS, { overviewRoutes: [], detailRoutes: [] }, []);

    assert.match(
      sitemap,
      /<loc>https:\/\/gaspar1992\.github\.io\/angular-helpers\/es\/blog<\/loc>/,
    );
    for (const post of SAMPLE_POSTS) {
      assert.match(sitemap, new RegExp(`/blog/${post.slug}<`));
    }
  });

  it('parses overview and detail routes from sharded per-package nav fragments', () => {
    const source = fs.readFileSync(DOCS_NAV_DATA_PATH, 'utf8');
    const { overviewRoutes, detailRoutes } = parseDocsRoutes(source, {
      baseDir: path.dirname(DOCS_NAV_DATA_PATH),
    });

    assert.equal(overviewRoutes.length, 10);
    assert.ok(overviewRoutes.includes('/docs/core'));
    assert.ok(overviewRoutes.includes('/docs/storage'));
    assert.ok(overviewRoutes.includes('/docs/schematics'));
    assert.ok(detailRoutes.length > 100);
    assert.ok(detailRoutes.includes('/docs/core/debounced-signal'));
    assert.ok(detailRoutes.includes('/docs/storage/inject-storage-signal'));
  });
});
