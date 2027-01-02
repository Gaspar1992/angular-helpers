#!/usr/bin/env node
/* oxlint-disable no-console */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import {
  ALL_SPOTLIGHT_SLUGS,
  PACKAGE_SPOTLIGHT_SLUGS,
} from '../apps/web/src/app/core/config/spotlight-slugs.ts';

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

const SPOTLIGHT_DIMENSIONS = { width: 2400, height: 1350 };
const DEFAULT_OG_IMAGE_PATH = '/og-card.png';
const DEFAULT_OG_IMAGE_ES_PATH = '/og-card-es.png';
const DEFAULT_OG_DIMENSIONS = { width: 1200, height: 627 };
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const imageMetaCache = new Map();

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
    const spotlightImageRaw = getStringLiteral(getPropertyInitializer(element, 'spotlightImage'));
    const spotlightImage = spotlightImageRaw?.trim() || undefined;
    const alternateSlugRaw = getStringLiteral(getPropertyInitializer(element, 'alternateSlug'));
    const alternateSlug = alternateSlugRaw?.trim() || undefined;
    const rawLang = getStringLiteral(getPropertyInitializer(element, 'lang'));
    const lang = rawLang === 'es' ? 'es' : 'en';
    const rawChannel = getStringLiteral(getPropertyInitializer(element, 'channel'));
    const channel = rawChannel === 'next' || rawChannel === 'experimental' ? rawChannel : 'stable';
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
      posts.push({
        slug,
        title,
        publishedAt,
        tags,
        excerpt,
        lang,
        ...(alternateSlug ? { alternateSlug } : {}),
        channel,
        ...(spotlightImage ? { spotlightImage } : {}),
      });
    }
  }

  return posts;
}

function findNamedImportPaths(sourceFile) {
  const importsByIdentifier = new Map();
  for (const statement of sourceFile.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !statement.importClause ||
      statement.importClause.isTypeOnly ||
      !ts.isStringLiteral(statement.moduleSpecifier)
    ) {
      continue;
    }
    const bindings = statement.importClause.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) {
      continue;
    }
    const specifier = statement.moduleSpecifier.text;
    for (const element of bindings.elements) {
      if (element.isTypeOnly) continue;
      const localName = element.name.text;
      const exportedName = element.propertyName ? element.propertyName.text : localName;
      importsByIdentifier.set(localName, { specifier, exportedName });
    }
  }
  return importsByIdentifier;
}

function findExportedObjectLiteral(sourceFile, varName) {
  let found = null;
  const visit = (node) => {
    if (found) return;
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === varName &&
      node.initializer &&
      ts.isObjectLiteralExpression(node.initializer)
    ) {
      found = node.initializer;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

function resolveNavFragmentObject(identifierName, importsByIdentifier, baseDir) {
  const importInfo = importsByIdentifier.get(identifierName);
  if (!importInfo || !baseDir) {
    return null;
  }
  const relPath = importInfo.specifier.endsWith('.ts')
    ? importInfo.specifier
    : `${importInfo.specifier}.ts`;
  const fragmentPath = path.resolve(baseDir, relPath);
  if (!fs.existsSync(fragmentPath)) {
    throw new Error(
      `Could not resolve nav fragment "${importInfo.specifier}" (${fragmentPath}) referenced by "${identifierName}" in docs-nav.data.ts`,
    );
  }
  const fragmentSource = fs.readFileSync(fragmentPath, 'utf8');
  const fragmentFile = ts.createSourceFile(
    fragmentPath,
    fragmentSource,
    ts.ScriptTarget.Latest,
    true,
  );
  const obj = findExportedObjectLiteral(fragmentFile, importInfo.exportedName);
  if (!obj) {
    throw new Error(
      `Could not find exported object "${importInfo.exportedName}" in ${fragmentPath}`,
    );
  }
  return obj;
}

/**
 * Extracts all documentation overview and prerendered detail routes from docs-nav.data.ts
 * (supporting both inline library objects and sharded per-package nav fragments under `./nav/`).
 */
export function parseDocsRoutes(sourceCode, options = {}) {
  const baseDir = options.baseDir ?? path.dirname(DOCS_NAV_DATA_PATH);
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

  const importsByIdentifier = findNamedImportPaths(sourceFile);
  const overviewRoutes = [];
  const detailRoutes = [];
  const seen = new Set();

  for (const el of arrayLiteral.elements) {
    const libEl = ts.isObjectLiteralExpression(el)
      ? el
      : ts.isIdentifier(el)
        ? resolveNavFragmentObject(el.text, importsByIdentifier, baseDir)
        : null;
    if (!libEl) continue;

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

/**
 * Converts a YYYY-MM-DD date string to an RFC 3339 UTC timestamp for JSON Feed 1.1.
 */
export function toRfc3339Date(isoDate) {
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid publishedAt date: ${isoDate}`);
  }
  return `${isoDate}T00:00:00Z`;
}

function normalizeSpotlightSlug(value) {
  if (typeof value !== 'string') return '';
  return value
    .trim()
    .toLowerCase()
    .replace(/^\/?assets\/social\/spotlights\//, '')
    .replace(/\.png$/, '');
}

function normalizePackageTag(value) {
  if (typeof value !== 'string') return '';
  return value
    .trim()
    .toLowerCase()
    .replace(/^@angular-helpers\//, '')
    .split('/')[0];
}

function readPngMetadata(filePath, fallbackDimensions) {
  const cached = imageMetaCache.get(filePath);
  if (cached) {
    return cached;
  }

  const stat = fs.statSync(filePath);
  let width = fallbackDimensions.width;
  let height = fallbackDimensions.height;

  const fd = fs.openSync(filePath, 'r');
  try {
    const header = Buffer.alloc(24);
    const bytesRead = fs.readSync(fd, header, 0, 24, 0);
    if (bytesRead === 24 && header.subarray(0, 8).equals(PNG_SIGNATURE)) {
      width = header.readUInt32BE(16);
      height = header.readUInt32BE(20);
    }
  } finally {
    fs.closeSync(fd);
  }

  const meta = { length: stat.size, width, height };
  imageMetaCache.set(filePath, meta);
  return meta;
}

/**
 * Resolves a blog post's spotlight PNG or default /og-card.png fallback using the same
 * precedence as blog-post.resolver.ts and spotlight-image.config.ts.
 */
export function resolvePostImage(post, publicDir = PUBLIC_DIR) {
  let imagePath = DEFAULT_OG_IMAGE_PATH;
  let fallbackDimensions = DEFAULT_OG_DIMENSIONS;

  const explicitSlug = normalizeSpotlightSlug(post?.spotlightImage);
  if (explicitSlug && ALL_SPOTLIGHT_SLUGS.has(explicitSlug)) {
    imagePath = `/assets/social/spotlights/${explicitSlug}.png`;
    fallbackDimensions = SPOTLIGHT_DIMENSIONS;
  } else {
    for (const tag of post?.tags ?? []) {
      const packageSlug = normalizePackageTag(tag);
      if (packageSlug && PACKAGE_SPOTLIGHT_SLUGS.has(packageSlug)) {
        imagePath = `/assets/social/spotlights/${packageSlug}.png`;
        fallbackDimensions = SPOTLIGHT_DIMENSIONS;
        break;
      }
    }
  }

  const localPath = path.resolve(publicDir, imagePath.replace(/^\//, ''));
  const { length, width, height } = readPngMetadata(localPath, fallbackDimensions);

  return {
    path: imagePath,
    length,
    width,
    height,
    type: 'image/png',
  };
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
    return ['/', '/es', '/es/blog', '/docs', '/docs/getting-started', '/docs/api', '/blog'];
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
    if (route === '/blog' || route === '/es/blog') continue;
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
  if (staticRoutes.includes('/es/blog')) {
    add('/es/blog');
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
  if (route === '/blog' || route === '/es/blog') {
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
  const blogAlternates = [
    { hreflang: 'en', href: `${baseUrl}/blog` },
    { hreflang: 'es', href: `${baseUrl}/es/blog` },
    { hreflang: 'x-default', href: `${baseUrl}/blog` },
  ];

  const overviewSet = new Set(docsRoutes.overviewRoutes);
  const detailSet = new Set(docsRoutes.detailRoutes);
  const postByRoute = new Map(sortedPosts.map((post) => [`/blog/${post.slug}`, post]));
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
    if (postByRoute.has(route)) {
      const post = postByRoute.get(route);
      let alternates = [];
      if (post?.alternateSlug) {
        const isSpanish = post.lang === 'es';
        const enSlug = isSpanish ? post.alternateSlug : post.slug;
        const esSlug = isSpanish ? post.slug : post.alternateSlug;
        alternates = [
          { hreflang: 'en', href: `${baseUrl}/blog/${enSlug}` },
          { hreflang: 'es', href: `${baseUrl}/blog/${esSlug}` },
          { hreflang: 'x-default', href: `${baseUrl}/blog/${enSlug}` },
        ];
      }
      return buildUrlEntry({
        loc,
        lastmod: post.publishedAt,
        changefreq: 'monthly',
        priority: '0.7',
        alternates,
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
    const alternates =
      route === '/' || route === '/es'
        ? homeAlternates
        : route === '/blog' || route === '/es/blog'
          ? blogAlternates
          : undefined;
    return buildUrlEntry({
      loc,
      ...getStaticRouteMeta(route, latestDate),
      ...(alternates ? { alternates } : {}),
    });
  });

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${entries.join('\n')}\n</urlset>\n`;
}

/**
 * Returns true if a blog post belongs to the `'stable'` release channel
 * (omitted values default to `'stable'`). Only stable posts are syndicated
 * to RSS and JSON feeds.
 */
export function isStableBlogPost(post) {
  return (post?.channel ?? 'stable') === 'stable';
}

/**
 * Generates a valid RSS 2.0 feed with Media RSS tags ordered by publishedAt descending.
 * Only `'stable'` posts are included. Defaults to English posts (`lang !== 'es'`);
 * pass `{ lang: 'es' }` for the Spanish feed.
 */
export function generateRssXml(posts, baseUrl = SITE_BASE_URL, optionsOrPublicDir = {}) {
  const options =
    typeof optionsOrPublicDir === 'string' ? { publicDir: optionsOrPublicDir } : optionsOrPublicDir;
  const publicDir = options.publicDir ?? PUBLIC_DIR;
  const targetLang = options.lang === 'es' ? 'es' : 'en';
  const filteredPosts = posts.filter(
    (post) =>
      isStableBlogPost(post) && (targetLang === 'es' ? post.lang === 'es' : post.lang !== 'es'),
  );
  const sortedPosts = sortPostsDescending(filteredPosts);
  const latestDate = sortedPosts[0]?.publishedAt;
  const lastBuildDate = latestDate ? toRfc2822Date(latestDate) : new Date(0).toUTCString();
  const channelImageUrl = `${baseUrl}${
    targetLang === 'es' ? DEFAULT_OG_IMAGE_ES_PATH : DEFAULT_OG_IMAGE_PATH
  }`;

  const channelTitle =
    options.title ??
    (targetLang === 'es' ? 'Angular Helpers Blog (Español)' : 'Angular Helpers Blog');
  const channelLink =
    options.link ?? (targetLang === 'es' ? `${baseUrl}/es/blog` : `${baseUrl}/blog`);
  const channelDescription =
    options.description ??
    (targetLang === 'es'
      ? 'Artículos técnicos, guías de Angular 20–22 con Signals y arquitectura para las librerías @angular-helpers.'
      : 'Release notes, architecture deep dives, and Angular 20–22 guides for @angular-helpers libraries.');
  const channelLanguage = options.language ?? (targetLang === 'es' ? 'es' : 'en-us');
  const selfHref =
    options.selfHref ?? (targetLang === 'es' ? `${baseUrl}/rss-es.xml` : `${baseUrl}/rss.xml`);

  const itemsXml = sortedPosts
    .map((post) => {
      const postUrl = `${baseUrl}/blog/${post.slug}`;
      const image = resolvePostImage(post, publicDir);
      const imageUrl = `${baseUrl}${image.path}`;
      const categoriesXml = (post.tags ?? [])
        .map((tag) => `      <category>${escapeXml(tag)}</category>`)
        .join('\n');

      const lines = [
        '    <item>',
        `      <title>${escapeXml(post.title)}</title>`,
        `      <link>${escapeXml(postUrl)}</link>`,
        `      <guid isPermaLink="true">${escapeXml(postUrl)}</guid>`,
        `      <pubDate>${escapeXml(toRfc2822Date(post.publishedAt))}</pubDate>`,
        `      <description>${escapeXml(post.excerpt)}</description>`,
        `      <enclosure url="${escapeXml(imageUrl)}" length="${escapeXml(image.length)}" type="${escapeXml(image.type)}" />`,
        `      <media:content url="${escapeXml(imageUrl)}" type="${escapeXml(image.type)}" medium="image" width="${escapeXml(image.width)}" height="${escapeXml(image.height)}" />`,
        `      <media:thumbnail url="${escapeXml(imageUrl)}" width="${escapeXml(image.width)}" height="${escapeXml(image.height)}" />`,
      ];
      if (categoriesXml) {
        lines.push(categoriesXml);
      }
      lines.push('    </item>');
      return lines.join('\n');
    })
    .join('\n');

  const itemsBlock = itemsXml ? `\n${itemsXml}` : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <title>${escapeXml(channelTitle)}</title>
    <link>${escapeXml(channelLink)}</link>
    <description>${escapeXml(channelDescription)}</description>
    <language>${escapeXml(channelLanguage)}</language>
    <lastBuildDate>${escapeXml(lastBuildDate)}</lastBuildDate>
    <atom:link href="${escapeXml(selfHref)}" rel="self" type="application/rss+xml" />
    <image>
      <url>${escapeXml(channelImageUrl)}</url>
      <title>${escapeXml(channelTitle)}</title>
      <link>${escapeXml(channelLink)}</link>
    </image>${itemsBlock}
  </channel>
</rss>
`;
}

/**
 * Generates the Spanish RSS 2.0 feed (`rss-es.xml`) scoped to posts with `lang: 'es'`.
 */
export function generateSpanishRssXml(posts, baseUrl = SITE_BASE_URL, publicDir = PUBLIC_DIR) {
  return generateRssXml(posts, baseUrl, { lang: 'es', publicDir });
}

/**
 * Generates a valid JSON Feed 1.1 document ordered by publishedAt descending.
 * Defaults to English posts (`lang !== 'es'`); pass `{ lang: 'es' }` for the Spanish feed.
 * Only `'stable'` posts are included.
 */
export function generateJsonFeed(posts, baseUrl = SITE_BASE_URL, optionsOrPublicDir = {}) {
  const options =
    typeof optionsOrPublicDir === 'string' ? { publicDir: optionsOrPublicDir } : optionsOrPublicDir;
  const publicDir = options.publicDir ?? PUBLIC_DIR;
  const targetLang = options.lang === 'es' ? 'es' : 'en';
  const filteredPosts = posts
    .filter(isStableBlogPost)
    .filter((post) => (targetLang === 'es' ? post.lang === 'es' : post.lang !== 'es'));
  const sortedPosts = sortPostsDescending(filteredPosts);
  const feed = {
    version: 'https://jsonfeed.org/version/1.1',
    title:
      options.title ??
      (targetLang === 'es' ? 'Angular Helpers Blog (Español)' : 'Angular Helpers Blog'),
    home_page_url:
      options.homePageUrl ?? (targetLang === 'es' ? `${baseUrl}/es/blog` : `${baseUrl}/blog`),
    feed_url:
      options.feedUrl ?? (targetLang === 'es' ? `${baseUrl}/feed-es.json` : `${baseUrl}/feed.json`),
    description:
      options.description ??
      (targetLang === 'es'
        ? 'Artículos técnicos, guías de Angular 20–22 con Signals y arquitectura para las librerías @angular-helpers.'
        : 'Release notes, architecture deep dives, and Angular 20–22 guides for @angular-helpers libraries.'),
    language: options.language ?? targetLang,
    icon: `${baseUrl}/icon.png`,
    favicon: `${baseUrl}/icon.png`,
    items: sortedPosts.map((post) => {
      const postUrl = `${baseUrl}/blog/${post.slug}`;
      const image = resolvePostImage(post, publicDir);
      const imageUrl = `${baseUrl}${image.path}`;
      return {
        id: postUrl,
        url: postUrl,
        title: post.title,
        summary: post.excerpt,
        date_published: toRfc3339Date(post.publishedAt),
        language: targetLang,
        image: imageUrl,
        banner_image: imageUrl,
        tags: [...(post.tags ?? [])],
      };
    }),
  };

  return `${JSON.stringify(feed, null, 2)}\n`;
}

/**
 * Generates the Spanish JSON Feed 1.1 document (`feed-es.json`) scoped to posts with `lang: 'es'`.
 */
export function generateSpanishJsonFeed(posts, baseUrl = SITE_BASE_URL, publicDir = PUBLIC_DIR) {
  return generateJsonFeed(posts, baseUrl, { lang: 'es', publicDir });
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
  const stablePosts = posts.filter(isStableBlogPost);
  const englishPosts = stablePosts.filter((post) => post.lang !== 'es');
  const spanishPosts = stablePosts.filter((post) => post.lang === 'es');
  const docsRoutes = parseDocsRoutes(docsNavSource);
  const demoRoutes = parseDemoRoutes(demoConfigSource);
  const staticRoutes = parseServerPrerenderRoutes(serverRoutesSource);

  const sitemapXml = generateSitemapXml(posts, docsRoutes, demoRoutes, SITE_BASE_URL, staticRoutes);
  const rssXml = generateRssXml(posts);
  const rssEsXml = generateSpanishRssXml(posts);
  const jsonFeed = generateJsonFeed(posts);
  const jsonFeedEs = generateSpanishJsonFeed(posts);

  const sitemapPath = path.resolve(PUBLIC_DIR, 'sitemap.xml');
  const rssPath = path.resolve(PUBLIC_DIR, 'rss.xml');
  const rssEsPath = path.resolve(PUBLIC_DIR, 'rss-es.xml');
  const jsonFeedPath = path.resolve(PUBLIC_DIR, 'feed.json');
  const jsonFeedEsPath = path.resolve(PUBLIC_DIR, 'feed-es.json');

  console.log('🗺️  Generating sitemap.xml, rss.xml, rss-es.xml, feed.json, and feed-es.json...');
  if (writeFileIfChanged(sitemapPath, sitemapXml)) {
    console.log(
      `✅ Generated ${sitemapPath} (${posts.length} blog posts, ${docsRoutes.overviewRoutes.length} library overviews, ${docsRoutes.detailRoutes.length} doc pages, ${demoRoutes.length + 1} demo pages)`,
    );
  } else {
    console.log(`✅ ${sitemapPath} is already up to date`);
  }

  if (writeFileIfChanged(rssPath, rssXml)) {
    console.log(`✅ Generated ${rssPath} (${englishPosts.length} English RSS items)`);
  } else {
    console.log(`✅ ${rssPath} is already up to date`);
  }

  if (writeFileIfChanged(rssEsPath, rssEsXml)) {
    console.log(`✅ Generated ${rssEsPath} (${spanishPosts.length} Spanish RSS items)`);
  } else {
    console.log(`✅ ${rssEsPath} is already up to date`);
  }

  if (writeFileIfChanged(jsonFeedPath, jsonFeed)) {
    console.log(
      `✅ Generated ${jsonFeedPath} (${stablePosts.filter((p) => p.lang !== 'es').length} English JSON Feed items)`,
    );
  } else {
    console.log(`✅ ${jsonFeedPath} is already up to date`);
  }

  if (writeFileIfChanged(jsonFeedEsPath, jsonFeedEs)) {
    console.log(`✅ Generated ${jsonFeedEsPath} (${spanishPosts.length} Spanish JSON Feed items)`);
  } else {
    console.log(`✅ ${jsonFeedEsPath} is already up to date`);
  }
}

const isMain =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === import.meta.filename;

if (isMain) {
  generateFeeds();
}
