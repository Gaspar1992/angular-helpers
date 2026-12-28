#!/usr/bin/env node
/* oxlint-disable no-console */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

export const SITE_BASE_URL = 'https://gaspar1992.github.io/angular-helpers';

const ROOT_DIR = process.cwd();
const PUBLIC_DIR = path.resolve(ROOT_DIR, 'apps/web/public');
const POSTS_DATA_PATH = path.resolve(ROOT_DIR, 'apps/web/src/app/blog/config/posts.data.ts');
const DOCS_NAV_DATA_PATH = path.resolve(ROOT_DIR, 'apps/web/src/app/docs/config/docs-nav.data.ts');
const DEMO_CONFIG_PATH = path.resolve(ROOT_DIR, 'apps/web/src/app/demo/config/demo.config.ts');
const SERVER_ROUTES_PATH = path.resolve(ROOT_DIR, 'apps/web/src/app/app.routes.server.ts');

export const NON_INDEXABLE_ROUTES = new Set([
  '/404',
  '/demo/library-services',
  '/demo/browser-web-apis',
]);

/**
 * Escapes XML special characters so generated sitemap.xml and rss.xml remain well-formed.
 */
export function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function getStringLiteral(node) {
  if (!node) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  return null;
}

function getPropertyInitializer(obj, propName) {
  for (const prop of obj.properties) {
    if (!ts.isPropertyAssignment(prop)) continue;
    const name = ts.isIdentifier(prop.name)
      ? prop.name.text
      : ts.isStringLiteral(prop.name)
        ? prop.name.text
        : null;
    if (name === propName) {
      return prop.initializer;
    }
  }
  return null;
}

function findExportedArrayLiteral(sourceFile, varName) {
  let found = null;
  const visit = (node) => {
    if (found) return;
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === varName &&
      node.initializer &&
      ts.isArrayLiteralExpression(node.initializer)
    ) {
      found = node.initializer;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

/**
 * Extracts BlogPost entries from apps/web/src/app/blog/config/posts.data.ts using the TS AST.
 */
export function parseBlogPosts(sourceCode) {
  const sourceFile = ts.createSourceFile('posts.data.ts', sourceCode, ts.ScriptTarget.Latest, true);
  const arrayLiteral = findExportedArrayLiteral(sourceFile, 'BLOG_POSTS');
  if (!arrayLiteral) {
    throw new Error('Could not find BLOG_POSTS array in posts.data.ts');
  }

  const posts = [];
  for (const element of arrayLiteral.elements) {
    if (!ts.isObjectLiteralExpression(element)) continue;

    const slug = getStringLiteral(getPropertyInitializer(element, 'slug'));
    const title = getStringLiteral(getPropertyInitializer(element, 'title'));
    const publishedAt = getStringLiteral(getPropertyInitializer(element, 'publishedAt'));
    const excerpt = getStringLiteral(getPropertyInitializer(element, 'excerpt')) ?? '';
    const tagsNode = getPropertyInitializer(element, 'tags');
    const tags = [];

    if (tagsNode && ts.isArrayLiteralExpression(tagsNode)) {
      for (const tagEl of tagsNode.elements) {
        const tag = getStringLiteral(tagEl);
        if (tag && tag.trim() !== '') {
          tags.push(tag.trim());
        }
      }
    }

    if (slug && title && publishedAt) {
      posts.push({ slug, title, publishedAt, tags, excerpt });
    }
  }

  return posts;
}

/**
 * Extracts all documentation overview and prerendered detail routes from docs-nav.data.ts.
 */
export function parseDocsRoutes(sourceCode) {
  const sourceFile = ts.createSourceFile(
    'docs-nav.data.ts',
    sourceCode,
    ts.ScriptTarget.Latest,
    true,
  );
  const arrayLiteral = findExportedArrayLiteral(sourceFile, 'DOCS_NAV_LIBRARIES');
  if (!arrayLiteral) {
    throw new Error('Could not find DOCS_NAV_LIBRARIES array in docs-nav.data.ts');
  }

  const overviewRoutes = [];
  const detailRoutes = [];
  const seen = new Set();

  for (const libEl of arrayLiteral.elements) {
    if (!ts.isObjectLiteralExpression(libEl)) continue;

    const overviewRoute = getStringLiteral(getPropertyInitializer(libEl, 'overviewRoute'));
    if (overviewRoute && !seen.has(overviewRoute)) {
      seen.add(overviewRoute);
      overviewRoutes.push(overviewRoute);
    }

    const prefix = overviewRoute ? `${overviewRoute}/` : '/docs/';
    const sectionsNode = getPropertyInitializer(libEl, 'sections');
    if (!sectionsNode || !ts.isArrayLiteralExpression(sectionsNode)) continue;

    for (const sectionEl of sectionsNode.elements) {
      if (!ts.isObjectLiteralExpression(sectionEl)) continue;
      const itemsNode = getPropertyInitializer(sectionEl, 'items');
      if (!itemsNode || !ts.isArrayLiteralExpression(itemsNode)) continue;

      for (const itemEl of itemsNode.elements) {
        if (!ts.isObjectLiteralExpression(itemEl)) continue;
        const route = getStringLiteral(getPropertyInitializer(itemEl, 'route'));
        if (route && route.startsWith(prefix) && !seen.has(route)) {
          seen.add(route);
          detailRoutes.push(route);
        }
      }
    }
  }

  return { overviewRoutes, detailRoutes };
}

/**
 * Extracts all public demo sub-routes from apps/web/src/app/demo/config/demo.config.ts.
 */
export function parseDemoRoutes(sourceCode) {
  const sourceFile = ts.createSourceFile(
    'demo.config.ts',
    sourceCode,
    ts.ScriptTarget.Latest,
    true,
  );
  const arrayLiteral = findExportedArrayLiteral(sourceFile, 'PUBLIC_DEMO_SECTIONS');
  if (!arrayLiteral) {
    throw new Error('Could not find PUBLIC_DEMO_SECTIONS array in demo.config.ts');
  }

  const demoRoutes = [];
  const seen = new Set();

  for (const sectionEl of arrayLiteral.elements) {
    if (!ts.isObjectLiteralExpression(sectionEl)) continue;
    const route = getStringLiteral(getPropertyInitializer(sectionEl, 'path'));
    if (route && route.startsWith('/demo/') && !seen.has(route)) {
      seen.add(route);
      demoRoutes.push(route);
    }

    const subDemosNode = getPropertyInitializer(sectionEl, 'subDemos');
    if (subDemosNode && ts.isArrayLiteralExpression(subDemosNode)) {
      for (const subEl of subDemosNode.elements) {
        if (!ts.isObjectLiteralExpression(subEl)) continue;
        const subRoute = getStringLiteral(getPropertyInitializer(subEl, 'path'));
        if (subRoute && subRoute.startsWith('/demo/') && !seen.has(subRoute)) {
          seen.add(subRoute);
          demoRoutes.push(subRoute);
        }
      }
    }
  }

  return demoRoutes;
}

function isPrerenderModeNode(node) {
  if (!node) return false;
  const unwrapped = ts.isAsExpression(node) ? node.expression : node;
  return (
    ts.isPropertyAccessExpression(unwrapped) &&
    ts.isIdentifier(unwrapped.expression) &&
    unwrapped.expression.text === 'RenderMode' &&
    unwrapped.name.text === 'Prerender'
  );
}

/**
 * Extracts all indexable static RenderMode.Prerender routes from apps/web/src/app/app.routes.server.ts.
 * Excludes parameterized routes, wildcards, client/server routes, and non-indexable routes (such as /404).
 */
export function parseServerPrerenderRoutes(sourceCode) {
  const sourceFile = ts.createSourceFile(
    'app.routes.server.ts',
    sourceCode,
    ts.ScriptTarget.Latest,
    true,
  );
  const arrayLiteral = findExportedArrayLiteral(sourceFile, 'serverRoutes');
  if (!arrayLiteral) {
    throw new Error('Could not find serverRoutes array in app.routes.server.ts');
  }

  const routes = [];
  const seen = new Set();

  for (const element of arrayLiteral.elements) {
    if (!ts.isObjectLiteralExpression(element)) continue;

    const renderModeNode = getPropertyInitializer(element, 'renderMode');
    if (!isPrerenderModeNode(renderModeNode)) continue;

    const rawPath = getStringLiteral(getPropertyInitializer(element, 'path'));
    if (rawPath === null) continue;
    if (rawPath.includes(':') || rawPath.includes('*')) continue;

    const normalized = rawPath === '' ? '/' : `/${rawPath.replace(/^\/+/, '')}`;
    if (NON_INDEXABLE_ROUTES.has(normalized) || seen.has(normalized)) continue;

    seen.add(normalized);
    routes.push(normalized);
  }

  return routes;
}

/**
 * Sorts blog posts by publishedAt descending while preserving original order on date ties.
 */
export function sortPostsDescending(posts) {
  return posts
    .map((post, index) => ({ post, index }))
    .sort((a, b) => {
      const dateDiff = b.post.publishedAt.localeCompare(a.post.publishedAt);
      return dateDiff !== 0 ? dateDiff : a.index - b.index;
    })
    .map(({ post }) => post);
}

/**
 * Converts a YYYY-MM-DD date string to an RFC 2822 UTC date string for RSS 2.0.
 */
export function toRfc2822Date(isoDate) {
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid publishedAt date: ${isoDate}`);
  }
  return date.toUTCString();
}

function buildUrlEntry({ loc, lastmod, changefreq, priority, alternates = [] }) {
  const lines = ['  <url>', `    <loc>${escapeXml(loc)}</loc>`];
  for (const alternate of alternates) {
    lines.push(
      `    <xhtml:link rel="alternate" hreflang="${escapeXml(alternate.hreflang)}" href="${escapeXml(alternate.href)}" />`,
    );
  }
  if (lastmod) {
    lines.push(`    <lastmod>${escapeXml(lastmod)}</lastmod>`);
  }
  if (changefreq) {
    lines.push(`    <changefreq>${escapeXml(changefreq)}</changefreq>`);
  }
  if (priority) {
    lines.push(`    <priority>${escapeXml(priority)}</priority>`);
  }
  lines.push('  </url>');
  return lines.join('\n');
}

function readDefaultStaticPrerenderRoutes() {
  if (!fs.existsSync(SERVER_ROUTES_PATH)) {
    return ['/', '/es', '/docs', '/docs/getting-started', '/docs/api', '/blog'];
  }
  return parseServerPrerenderRoutes(fs.readFileSync(SERVER_ROUTES_PATH, 'utf8'));
}

/**
 * Returns the full deduplicated list of indexable prerendered route paths for sitemap.xml.
 */
export function collectExpectedSitemapRoutes({
  posts,
  docsRoutes,
  demoRoutes = [],
  staticRoutes = readDefaultStaticPrerenderRoutes(),
}) {
  const sortedPosts = sortPostsDescending(posts);
  const seen = new Set();
  const routes = [];

  const add = (route) => {
    if (!route || NON_INDEXABLE_ROUTES.has(route) || seen.has(route)) return;
    seen.add(route);
    routes.push(route);
  };

  // Static top-level & docs hub prerendered routes before /blog
  for (const route of staticRoutes) {
    if (route === '/blog') continue;
    add(route);
  }

  for (const route of docsRoutes.overviewRoutes) {
    add(route);
  }
  for (const route of docsRoutes.detailRoutes) {
    add(route);
  }

  if (staticRoutes.includes('/blog')) {
    add('/blog');
  }
  for (const post of sortedPosts) {
    add(`/blog/${post.slug}`);
  }

  add('/demo');
  for (const route of demoRoutes) {
    add(route);
  }

  return routes;
}

function getStaticRouteMeta(route, latestDate) {
  if (route === '/') {
    return { lastmod: latestDate, changefreq: 'weekly', priority: '1.0' };
  }
  if (
    route === '/es' ||
    route === '/docs' ||
    route === '/docs/getting-started' ||
    route === '/docs/api'
  ) {
    return { lastmod: latestDate, changefreq: 'weekly', priority: '0.9' };
  }
  if (route === '/blog') {
    return { lastmod: latestDate, changefreq: 'daily', priority: '0.8' };
  }
  if (route === '/demo') {
    return { lastmod: latestDate, changefreq: 'monthly', priority: '0.7' };
  }
  return { lastmod: latestDate, changefreq: 'weekly', priority: '0.8' };
}

/**
 * Generates sitemap.xml covering all indexable prerendered routes from app.routes.server.ts,
 * all documentation routes, all blog posts, and all public demo routes.
 */
export function generateSitemapXml(
  posts,
  docsRoutes,
  demoRoutes = [],
  baseUrl = SITE_BASE_URL,
  staticRoutes = readDefaultStaticPrerenderRoutes(),
) {
  const sortedPosts = sortPostsDescending(posts);
  const latestDate = sortedPosts[0]?.publishedAt;
  const homeAlternates = [
    { hreflang: 'en', href: `${baseUrl}/` },
    { hreflang: 'es', href: `${baseUrl}/es` },
    { hreflang: 'x-default', href: `${baseUrl}/` },
  ];

  const overviewSet = new Set(docsRoutes.overviewRoutes);
  const detailSet = new Set(docsRoutes.detailRoutes);
  const postDateByRoute = new Map(
    sortedPosts.map((post) => [`/blog/${post.slug}`, post.publishedAt]),
  );
  const demoSet = new Set(demoRoutes);

  const expectedRoutes = collectExpectedSitemapRoutes({
    posts: sortedPosts,
    docsRoutes,
    demoRoutes,
    staticRoutes,
  });

  const entries = expectedRoutes.map((route) => {
    const loc = route === '/' ? `${baseUrl}/` : `${baseUrl}${route}`;
    if (overviewSet.has(route)) {
      return buildUrlEntry({ loc, changefreq: 'weekly', priority: '0.8' });
    }
    if (detailSet.has(route)) {
      return buildUrlEntry({ loc, changefreq: 'weekly', priority: '0.7' });
    }
    if (postDateByRoute.has(route)) {
      return buildUrlEntry({
        loc,
        lastmod: postDateByRoute.get(route),
        changefreq: 'monthly',
        priority: '0.7',
      });
    }
    if (demoSet.has(route)) {
      return buildUrlEntry({
        loc,
        lastmod: latestDate,
        changefreq: 'monthly',
        priority: '0.7',
      });
    }
    return buildUrlEntry({
      loc,
      ...getStaticRouteMeta(route, latestDate),
      alternates: route === '/' || route === '/es' ? homeAlternates : [],
    });
  });

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${entries.join('\n')}\n</urlset>\n`;
}

/**
 * Generates a valid RSS 2.0 feed ordered by publishedAt descending.
 */
export function generateRssXml(posts, baseUrl = SITE_BASE_URL) {
  const sortedPosts = sortPostsDescending(posts);
  const latestDate = sortedPosts[0]?.publishedAt;
  const lastBuildDate = latestDate ? toRfc2822Date(latestDate) : new Date(0).toUTCString();

  const itemsXml = sortedPosts
    .map((post) => {
      const postUrl = `${baseUrl}/blog/${post.slug}`;
      const categoriesXml = post.tags
        .map((tag) => `      <category>${escapeXml(tag)}</category>`)
        .join('\n');

      const lines = [
        '    <item>',
        `      <title>${escapeXml(post.title)}</title>`,
        `      <link>${escapeXml(postUrl)}</link>`,
        `      <guid isPermaLink="true">${escapeXml(postUrl)}</guid>`,
        `      <pubDate>${escapeXml(toRfc2822Date(post.publishedAt))}</pubDate>`,
        `      <description>${escapeXml(post.excerpt)}</description>`,
      ];
      if (categoriesXml) {
        lines.push(categoriesXml);
      }
      lines.push('    </item>');
      return lines.join('\n');
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Angular Helpers Blog</title>
    <link>${escapeXml(`${baseUrl}/blog`)}</link>
    <description>Release notes, architecture deep dives, and Angular 20–22 guides for @angular-helpers libraries.</description>
    <language>en-us</language>
    <lastBuildDate>${escapeXml(lastBuildDate)}</lastBuildDate>
    <atom:link href="${escapeXml(`${baseUrl}/rss.xml`)}" rel="self" type="application/rss+xml" />
${itemsXml}
  </channel>
</rss>
`;
}

function writeFileIfChanged(filePath, content) {
  const existing = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null;
  if (existing === content) {
    return false;
  }
  fs.writeFileSync(filePath, content, 'utf8');
  return true;
}

export function generateFeeds() {
  if (!fs.existsSync(PUBLIC_DIR)) {
    fs.mkdirSync(PUBLIC_DIR, { recursive: true });
  }

  const postsSource = fs.readFileSync(POSTS_DATA_PATH, 'utf8');
  const docsNavSource = fs.readFileSync(DOCS_NAV_DATA_PATH, 'utf8');
  const demoConfigSource = fs.readFileSync(DEMO_CONFIG_PATH, 'utf8');
  const serverRoutesSource = fs.readFileSync(SERVER_ROUTES_PATH, 'utf8');

  const posts = parseBlogPosts(postsSource);
  const docsRoutes = parseDocsRoutes(docsNavSource);
  const demoRoutes = parseDemoRoutes(demoConfigSource);
  const staticRoutes = parseServerPrerenderRoutes(serverRoutesSource);

  const sitemapXml = generateSitemapXml(posts, docsRoutes, demoRoutes, SITE_BASE_URL, staticRoutes);
  const rssXml = generateRssXml(posts);

  const sitemapPath = path.resolve(PUBLIC_DIR, 'sitemap.xml');
  const rssPath = path.resolve(PUBLIC_DIR, 'rss.xml');

  console.log('🗺️  Generating sitemap.xml and rss.xml...');
  if (writeFileIfChanged(sitemapPath, sitemapXml)) {
    console.log(
      `✅ Generated ${sitemapPath} (${posts.length} blog posts, ${docsRoutes.overviewRoutes.length} library overviews, ${docsRoutes.detailRoutes.length} doc pages, ${demoRoutes.length + 1} demo pages)`,
    );
  } else {
    console.log(`✅ ${sitemapPath} is already up to date`);
  }

  if (writeFileIfChanged(rssPath, rssXml)) {
    console.log(`✅ Generated ${rssPath} (${posts.length} RSS items)`);
  } else {
    console.log(`✅ ${rssPath} is already up to date`);
  }
}

const isMain =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === import.meta.filename;

if (isMain) {
  generateFeeds();
}
