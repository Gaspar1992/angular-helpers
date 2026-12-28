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

/**
 * Generates sitemap.xml covering top-level pages, all prerendered documentation routes,
 * all blog posts, and all public demo routes.
 */
export function generateSitemapXml(posts, docsRoutes, demoRoutes = [], baseUrl = SITE_BASE_URL) {
  const sortedPosts = sortPostsDescending(posts);
  const latestDate = sortedPosts[0]?.publishedAt;
  const homeAlternates = [
    { hreflang: 'en', href: `${baseUrl}/` },
    { hreflang: 'es', href: `${baseUrl}/es` },
    { hreflang: 'x-default', href: `${baseUrl}/` },
  ];

  const entries = [
    buildUrlEntry({
      loc: `${baseUrl}/`,
      lastmod: latestDate,
      changefreq: 'weekly',
      priority: '1.0',
      alternates: homeAlternates,
    }),
    buildUrlEntry({
      loc: `${baseUrl}/es`,
      lastmod: latestDate,
      changefreq: 'weekly',
      priority: '0.9',
      alternates: homeAlternates,
    }),
    buildUrlEntry({
      loc: `${baseUrl}/docs`,
      lastmod: latestDate,
      changefreq: 'weekly',
      priority: '0.9',
    }),
    ...docsRoutes.overviewRoutes.map((route) =>
      buildUrlEntry({
        loc: `${baseUrl}${route}`,
        changefreq: 'weekly',
        priority: '0.8',
      }),
    ),
    ...docsRoutes.detailRoutes.map((route) =>
      buildUrlEntry({
        loc: `${baseUrl}${route}`,
        changefreq: 'weekly',
        priority: '0.7',
      }),
    ),
    buildUrlEntry({
      loc: `${baseUrl}/blog`,
      lastmod: latestDate,
      changefreq: 'daily',
      priority: '0.8',
    }),
    ...sortedPosts.map((post) =>
      buildUrlEntry({
        loc: `${baseUrl}/blog/${post.slug}`,
        lastmod: post.publishedAt,
        changefreq: 'monthly',
        priority: '0.7',
      }),
    ),
    buildUrlEntry({
      loc: `${baseUrl}/demo`,
      lastmod: latestDate,
      changefreq: 'monthly',
      priority: '0.7',
    }),
    ...demoRoutes.map((route) =>
      buildUrlEntry({
        loc: `${baseUrl}${route}`,
        lastmod: latestDate,
        changefreq: 'monthly',
        priority: '0.7',
      }),
    ),
  ];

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
    <description>Release notes, architecture deep dives, and Angular 22+ guides for @angular-helpers libraries.</description>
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

  const posts = parseBlogPosts(postsSource);
  const docsRoutes = parseDocsRoutes(docsNavSource);
  const demoRoutes = parseDemoRoutes(demoConfigSource);

  const sitemapXml = generateSitemapXml(posts, docsRoutes, demoRoutes);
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
