/* oxlint-disable no-console */
import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '..');
const browserDir = path.join(rootDir, 'dist', 'angular-helpers', 'browser');
const publicOgCardPath = path.join(rootDir, 'apps', 'web', 'public', 'og-card.png');
const distOgCardPath = path.join(browserDir, 'og-card.png');

const BASE_URL = 'https://gaspar1992.github.io/angular-helpers';
const EXPECTED_OG_IMAGE = `${BASE_URL}/og-card.png`;
const MAX_OG_CARD_BYTES = 300 * 1024;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const DOC_PACKAGES = [
  'core',
  'browser-web-apis',
  'security',
  'worker-http',
  'storage',
  'openlayers',
  'yjs',
  'testing',
  'schematics',
];

const GENERIC_DOCS_TITLES = new Set([
  'Utility — Angular Helpers',
  'Service — Angular Helpers',
  'Entry Point — Angular Helpers',
  'Component — Angular Helpers',
  'Testing Utility — Angular Helpers',
  'Schematic — Angular Helpers',
]);

const REQUIRED_BLOG_TITLES = new Map([
  [
    'worker-http-performance-boost',
    'Boosting Angular Web Worker HTTP Performance: Zero-Copy and Smart Routing',
  ],
  [
    'signal-primitives-for-browser-apis',
    'browser-web-apis v21.9: signal primitives for clipboard, geolocation, battery, and wake-lock',
  ],
]);

const errors = [];

function fail(message) {
  errors.push(message);
}

function verifyOgCardAsset(filePath, label) {
  if (!fs.existsSync(filePath)) {
    fail(`${label} is missing at ${filePath}`);
    return;
  }
  const buf = fs.readFileSync(filePath);
  if (buf.length < 24 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
    fail(`${label} is not a valid PNG file`);
    return;
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (width !== 1200 || height !== 627) {
    fail(`${label} dimensions are ${width}x${height}, expected 1200x627`);
  }
  if (buf.length >= MAX_OG_CARD_BYTES) {
    fail(`${label} size is ${buf.length} bytes, must be < ${MAX_OG_CARD_BYTES} bytes`);
  }
}

function getMetaContent(html, attrName, attrValue) {
  const escaped = attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patternA = new RegExp(
    `<meta\\b[^>]*\\b${attrName}=["']${escaped}["'][^>]*\\bcontent=["']([^"']*)["'][^>]*>`,
    'i',
  );
  const patternB = new RegExp(
    `<meta\\b[^>]*\\bcontent=["']([^"']*)["'][^>]*\\b${attrName}=["']${escaped}["'][^>]*>`,
    'i',
  );
  return (html.match(patternA) ?? html.match(patternB))?.[1] ?? null;
}

function getAllMetaContents(html, attrName, attrValue) {
  const escaped = attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tagPattern = new RegExp(`<meta\\b[^>]*\\b${attrName}=["']${escaped}["'][^>]*>`, 'gi');
  const results = [];
  for (const match of html.matchAll(tagPattern)) {
    const contentMatch = match[0].match(/\bcontent=["']([^"']*)["']/i);
    if (contentMatch?.[1]) {
      results.push(decodeHtmlEntities(contentMatch[1]));
    }
  }
  return results;
}

function getRouteJsonLd(html) {
  const match = html.match(
    /<script\b[^>]*\btype=["']application\/ld\+json["'][^>]*\bdata-seo-jsonld=["']route["'][^>]*>([\s\S]*?)<\/script>/i,
  );
  if (!match) return null;
  try {
    return JSON.parse(match[1].trim());
  } catch {
    return { __parseError: true };
  }
}

function getCanonicalHref(html) {
  const patternA = /<link\b[^>]*\brel=["']canonical["'][^>]*\bhref=["']([^"']*)["'][^>]*>/i;
  const patternB = /<link\b[^>]*\bhref=["']([^"']*)["'][^>]*\brel=["']canonical["'][^>]*>/i;
  return (html.match(patternA) ?? html.match(patternB))?.[1] ?? null;
}

function getTitle(html) {
  const match = html.match(/<title>([\s\S]*?)<\/title>/i);
  return match ? match[1].trim() : null;
}

function decodeHtmlEntities(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function verifyRouteHtml(routePath, htmlPath) {
  if (!fs.existsSync(htmlPath)) {
    fail(`Missing prerendered HTML for route ${routePath}: ${htmlPath}`);
    return null;
  }

  const html = fs.readFileSync(htmlPath, 'utf8');
  const expectedUrl = routePath === '/' ? BASE_URL : `${BASE_URL}${routePath}`;

  const ogImage = getMetaContent(html, 'property', 'og:image');
  const ogWidth = getMetaContent(html, 'property', 'og:image:width');
  const ogHeight = getMetaContent(html, 'property', 'og:image:height');
  const ogImageAlt = getMetaContent(html, 'property', 'og:image:alt');
  const ogLocale = getMetaContent(html, 'property', 'og:locale');
  const twitterImage = getMetaContent(html, 'name', 'twitter:image');
  const ogUrl = getMetaContent(html, 'property', 'og:url');
  const twitterUrl = getMetaContent(html, 'name', 'twitter:url');
  const canonical = getCanonicalHref(html);

  if (ogImage !== EXPECTED_OG_IMAGE) {
    fail(`[${routePath}] og:image is "${ogImage}", expected "${EXPECTED_OG_IMAGE}"`);
  }
  if (twitterImage !== EXPECTED_OG_IMAGE) {
    fail(`[${routePath}] twitter:image is "${twitterImage}", expected "${EXPECTED_OG_IMAGE}"`);
  }
  if (ogWidth !== '1200') {
    fail(`[${routePath}] og:image:width is "${ogWidth}", expected "1200"`);
  }
  if (ogHeight !== '627') {
    fail(`[${routePath}] og:image:height is "${ogHeight}", expected "627"`);
  }
  if (!ogImageAlt || !ogImageAlt.trim()) {
    fail(`[${routePath}] og:image:alt is missing or empty`);
  }
  if (ogLocale !== 'en_US') {
    fail(`[${routePath}] og:locale is "${ogLocale}", expected "en_US"`);
  }
  if (ogUrl !== expectedUrl) {
    fail(`[${routePath}] og:url is "${ogUrl}", expected "${expectedUrl}"`);
  }
  if (twitterUrl !== expectedUrl) {
    fail(`[${routePath}] twitter:url is "${twitterUrl}", expected "${expectedUrl}"`);
  }
  if (canonical !== expectedUrl) {
    fail(`[${routePath}] link[rel="canonical"] is "${canonical}", expected "${expectedUrl}"`);
  }

  return html;
}

verifyOgCardAsset(publicOgCardPath, 'apps/web/public/og-card.png');
verifyOgCardAsset(distOgCardPath, 'dist/angular-helpers/browser/og-card.png');

if (!fs.existsSync(browserDir)) {
  fail(`Prerendered browser output directory not found: ${browserDir}`);
} else {
  const routesToCheck = [
    ['/', path.join(browserDir, 'index.html')],
    ['/docs', path.join(browserDir, 'docs', 'index.html')],
    ...DOC_PACKAGES.map((pkg) => [
      `/docs/${pkg}`,
      path.join(browserDir, 'docs', pkg, 'index.html'),
    ]),
    ['/blog', path.join(browserDir, 'blog', 'index.html')],
  ];

  for (const [routePath, htmlPath] of routesToCheck) {
    verifyRouteHtml(routePath, htmlPath);
  }

  let docsDetailCount = 0;
  for (const pkg of DOC_PACKAGES) {
    const pkgDir = path.join(browserDir, 'docs', pkg);
    const detailSlugs = fs.existsSync(pkgDir)
      ? fs
          .readdirSync(pkgDir, { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => entry.name)
          .sort()
      : [];

    if (detailSlugs.length === 0) {
      fail(`No prerendered docs detail pages found under dist/angular-helpers/browser/docs/${pkg}`);
      continue;
    }

    for (const slug of detailSlugs) {
      const routePath = `/docs/${pkg}/${slug}`;
      const htmlPath = path.join(pkgDir, slug, 'index.html');
      if (fs.existsSync(htmlPath)) {
        const previewHtml = fs.readFileSync(htmlPath, 'utf8');
        if (/<meta\b[^>]*\bhttp-equiv=["']refresh["']/i.test(previewHtml)) {
          continue;
        }
      }

      const html = verifyRouteHtml(routePath, htmlPath);
      if (!html) continue;

      docsDetailCount++;
      const rawTitle = getTitle(html);
      const decodedTitle = rawTitle ? decodeHtmlEntities(rawTitle) : null;
      const rawOgTitle = getMetaContent(html, 'property', 'og:title');
      const decodedOgTitle = rawOgTitle ? decodeHtmlEntities(rawOgTitle) : null;

      if (!decodedTitle || GENERIC_DOCS_TITLES.has(decodedTitle)) {
        fail(`[${routePath}] <title> is "${decodedTitle}", expected a specific API title`);
      }
      if (decodedTitle && decodedOgTitle && decodedTitle !== decodedOgTitle) {
        fail(
          `[${routePath}] <title> "${decodedTitle}" does not match og:title "${decodedOgTitle}"`,
        );
      }
    }
  }

  const blogDir = path.join(browserDir, 'blog');
  const blogSlugs = fs.existsSync(blogDir)
    ? fs
        .readdirSync(blogDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort()
    : [];

  if (blogSlugs.length === 0) {
    fail('No prerendered blog post directories found under dist/angular-helpers/browser/blog');
  }

  for (const requiredSlug of REQUIRED_BLOG_TITLES.keys()) {
    if (!blogSlugs.includes(requiredSlug)) {
      fail(`Required blog post slug "${requiredSlug}" was not prerendered`);
    }
  }

  for (const slug of blogSlugs) {
    const routePath = `/blog/${slug}`;
    const html = verifyRouteHtml(routePath, path.join(blogDir, slug, 'index.html'));
    if (!html) continue;

    const rawTitle = getTitle(html);
    const decodedTitle = rawTitle ? decodeHtmlEntities(rawTitle) : null;
    if (!decodedTitle || decodedTitle === 'Article — Angular Helpers') {
      fail(`[${routePath}] <title> is "${decodedTitle}", expected the article title`);
    }

    const expectedPrefix = REQUIRED_BLOG_TITLES.get(slug);
    if (expectedPrefix && (!decodedTitle || !decodedTitle.includes(expectedPrefix))) {
      fail(`[${routePath}] <title> "${decodedTitle}" does not contain "${expectedPrefix}"`);
    }

    const publishedTime = getMetaContent(html, 'property', 'article:published_time');
    const author = getMetaContent(html, 'property', 'article:author');
    const articleTags = getAllMetaContents(html, 'property', 'article:tag');
    const jsonLd = getRouteJsonLd(html);

    if (!publishedTime || !publishedTime.trim()) {
      fail(`[${routePath}] article:published_time is missing or empty`);
    }
    if (!author || !author.trim()) {
      fail(`[${routePath}] article:author is missing or empty`);
    }
    if (articleTags.length === 0) {
      fail(`[${routePath}] expected at least one article:tag meta tag`);
    }
    if (!jsonLd || jsonLd.__parseError) {
      fail(`[${routePath}] route-scoped BlogPosting JSON-LD script is missing or invalid JSON`);
    } else {
      if (jsonLd['@type'] !== 'BlogPosting') {
        fail(`[${routePath}] route JSON-LD @type is "${jsonLd['@type']}", expected "BlogPosting"`);
      }
      if (!jsonLd.headline) {
        fail(`[${routePath}] BlogPosting JSON-LD is missing headline`);
      }
      const expectedUrl = `${BASE_URL}${routePath}`;
      if (jsonLd.url !== expectedUrl) {
        fail(
          `[${routePath}] BlogPosting JSON-LD url is "${jsonLd.url}", expected "${expectedUrl}"`,
        );
      }
    }
  }

  console.log(
    `Checked ${routesToCheck.length} core/docs/blog index routes, ${docsDetailCount} docs detail routes, and ${blogSlugs.length} blog post routes.`,
  );
}

if (errors.length > 0) {
  console.error(`\nPrerender SEO verification failed with ${errors.length} error(s):`);
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log('Prerender SEO metadata verification passed.');
