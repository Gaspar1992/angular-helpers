/* oxlint-disable no-console */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CARDS } from './generate-social-code-cards.mjs';
import {
  NON_INDEXABLE_ROUTES,
  isStableBlogPost,
  parseBlogPosts,
  parseDemoRoutes,
  resolvePostImage,
} from './generate-feeds.mjs';
import { parseBlogFrontmatter } from './lib/blog-frontmatter.mjs';
import {
  FEATURE_SPOTLIGHT_SLUGS,
  PACKAGE_SPOTLIGHT_SLUGS,
} from '../apps/web/src/app/core/config/spotlight-slugs.ts';

const rootDir = path.resolve(import.meta.dirname, '..');
const publicDir = path.join(rootDir, 'apps', 'web', 'public');
const browserDir = path.join(rootDir, 'dist', 'angular-helpers', 'browser');
const postsDataPath = path.join(
  rootDir,
  'apps',
  'web',
  'src',
  'app',
  'blog',
  'config',
  'posts.data.ts',
);
const demoConfigPath = path.join(
  rootDir,
  'apps',
  'web',
  'src',
  'app',
  'demo',
  'config',
  'demo.config.ts',
);
const blogContentDir = path.join(rootDir, 'apps', 'web', 'public', 'content', 'blog');
const indexHtmlPath = path.join(rootDir, 'apps', 'web', 'src', 'index.html');
const publicOgCardPath = path.join(rootDir, 'apps', 'web', 'public', 'og-card.png');
const distOgCardPath = path.join(browserDir, 'og-card.png');
const publicOgCardEsPath = path.join(rootDir, 'apps', 'web', 'public', 'og-card-es.png');
const distOgCardEsPath = path.join(browserDir, 'og-card-es.png');
const publicSpotlightsDir = path.join(
  rootDir,
  'apps',
  'web',
  'public',
  'assets',
  'social',
  'spotlights',
);
const distSpotlightsDir = path.join(browserDir, 'assets', 'social', 'spotlights');
const publicLegacyBrowserApisRedirectPath = path.join(
  rootDir,
  'apps',
  'web',
  'public',
  'demo',
  'browser-web-apis',
  'index.html',
);
const distLegacyBrowserApisRedirectPath = path.join(
  browserDir,
  'demo',
  'browser-web-apis',
  'index.html',
);

const BASE_URL = 'https://gaspar1992.github.io/angular-helpers';
const EXPECTED_OG_IMAGE = `${BASE_URL}/og-card.png`;
const EXPECTED_OG_IMAGE_ES = `${BASE_URL}/og-card-es.png`;
const DEFAULT_IMAGE_SPEC = {
  url: EXPECTED_OG_IMAGE,
  width: '1200',
  height: '627',
};
const ES_IMAGE_SPEC = {
  url: EXPECTED_OG_IMAGE_ES,
  width: '1200',
  height: '627',
};
const SPOTLIGHT_WIDTH = 2400;
const SPOTLIGHT_HEIGHT = 1350;
const MAX_OG_CARD_BYTES = 300 * 1024;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PACKAGE_OPT_OUT = 'none';

const DOC_PACKAGES = [
  'core',
  'browser-web-apis',
  'security',
  'worker-http',
  'storage',
  'openlayers',
  'yjs',
  'ai',
  'testing',
  'schematics',
];
const VALID_PACKAGE_NAMES = new Set(DOC_PACKAGES);
const SPOTLIGHT_SLUGS = CARDS.map((card) => card.slug);
const VALID_SPOTLIGHT_SLUGS = new Set(SPOTLIGHT_SLUGS);
// Intentionally staged/unpublished package cards excluded from published spotlight parity checks.
const UNPUBLISHED_SPOTLIGHT_SLUGS = new Set(['ai']);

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
    'angular-helpers-22-4-to-22-12-tree-shaking-di-and-breaking-cleanup',
    'Angular Helpers 22.4 to 22.12: Tree-Shaking, DI Primitives, and Breaking API Cleanup',
  ],
  [
    'core-signal-primitives-previous-signal-and-worker-pool',
    'Signal Primitives, SSR Platform Guards, and Worker Pools in @angular-helpers/core',
  ],
  [
    'yjs-collaborative-signals-and-multi-doc-di',
    'Collaborative Angular Apps with @angular-helpers/yjs: Signals and Multi-Doc DI',
  ],
  [
    'testing-zoneless-angular-components-with-render',
    'Zoneless Angular 22 Component Testing with @angular-helpers/testing',
  ],
  [
    'angular-helpers-22-7-to-22-11-architecture-and-dx',
    'Angular Helpers 22.7 to 22.11: Tree-Shakable Security, Hardened Storage, and Open/Closed DI',
  ],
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

function verifyOgCardAsset(filePath, label, expectedWidth = 1200, expectedHeight = 627) {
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
  if (width !== expectedWidth || height !== expectedHeight) {
    fail(`${label} dimensions are ${width}x${height}, expected ${expectedWidth}x${expectedHeight}`);
  }
  if (buf.length >= MAX_OG_CARD_BYTES) {
    fail(`${label} size is ${buf.length} bytes, must be < ${MAX_OG_CARD_BYTES} bytes`);
  }
}

function getExpectedImageSpec(spotlightSlug) {
  if (spotlightSlug && VALID_SPOTLIGHT_SLUGS.has(spotlightSlug)) {
    return {
      url: `${BASE_URL}/assets/social/spotlights/${spotlightSlug}.png`,
      width: String(SPOTLIGHT_WIDTH),
      height: String(SPOTLIGHT_HEIGHT),
    };
  }
  return DEFAULT_IMAGE_SPEC;
}

const DEMO_ROUTE_PACKAGE_PREFIXES = [
  ['/demo/browser-apis', 'browser-web-apis'],
  ['/demo/security', 'security'],
  ['/demo/worker-http', 'worker-http'],
  ['/demo/openlayers', 'openlayers'],
  ['/demo/storage', 'storage'],
  ['/demo/yjs', 'yjs'],
  ['/demo/ai', 'ai'],
  ['/demo/core', 'core'],
  ['/demo/testing', 'testing'],
  ['/demo/schematics', 'schematics'],
];

function resolveDemoPackageSlug(routePath) {
  if (routePath === '/demo') return null;
  for (const [prefix, pkg] of DEMO_ROUTE_PACKAGE_PREFIXES) {
    if (
      routePath === prefix ||
      routePath.startsWith(`${prefix}-`) ||
      routePath.startsWith(`${prefix}/`)
    ) {
      return pkg;
    }
  }
  return null;
}

const MIN_BLOG_DESCRIPTION_LENGTH = 20;
const YAML_BLOCK_SCALAR_INDICATOR_REGEX = /^[>|][+-]?$/;

function getMetaContent(html, attrName, attrValue) {
  const escaped = attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tagPattern = new RegExp(
    `<meta\\b[^>]*\\b${attrName}=(?:"${escaped}"|'${escaped}')[^>]*>`,
    'i',
  );
  const tagMatch = html.match(tagPattern);
  if (!tagMatch) return null;
  const contentMatch = tagMatch[0].match(/\bcontent=(?:"([^"]*)"|'([^']*)')/i);
  return contentMatch ? (contentMatch[1] ?? contentMatch[2] ?? null) : null;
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

function getHtmlLang(html) {
  const match = html.match(/<html\b[^>]*\blang=["']([^"']*)["'][^>]*>/i);
  return match ? match[1].trim() : null;
}

function getHreflangLinks(html) {
  const links = new Map();
  const tagPattern = /<link\b[^>]*\brel=["']alternate["'][^>]*>/gi;
  for (const match of html.matchAll(tagPattern)) {
    const tag = match[0];
    const hreflangMatch = tag.match(/\bhreflang=["']([^"']*)["']/i);
    const hrefMatch = tag.match(/\bhref=["']([^"']*)["']/i);
    if (hreflangMatch?.[1] && hrefMatch?.[1]) {
      links.set(hreflangMatch[1].trim().toLowerCase(), hrefMatch[1].trim());
    }
  }
  return links;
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
    .replace(/&#(?:39|x27);/gi, "'");
}

export function verifyBlogDescriptions(routePath, html, jsonLd) {
  const descriptionErrors = [];
  const rawMetaDesc = getMetaContent(html, 'name', 'description');
  const rawOgDesc = getMetaContent(html, 'property', 'og:description');
  const rawTwitterDesc = getMetaContent(html, 'name', 'twitter:description');

  const metaDesc = rawMetaDesc !== null ? decodeHtmlEntities(rawMetaDesc).trim() : null;
  const ogDesc = rawOgDesc !== null ? decodeHtmlEntities(rawOgDesc).trim() : null;
  const twitterDesc = rawTwitterDesc !== null ? decodeHtmlEntities(rawTwitterDesc).trim() : null;
  const hasValidJsonLd = Boolean(jsonLd && !jsonLd.__parseError);
  const jsonLdDesc =
    hasValidJsonLd && typeof jsonLd.description === 'string' ? jsonLd.description.trim() : null;

  const entries = [
    ['meta[name="description"]', metaDesc],
    ['og:description', ogDesc],
    ['twitter:description', twitterDesc],
    ...(hasValidJsonLd ? [['BlogPosting JSON-LD description', jsonLdDesc]] : []),
  ];

  for (const [label, value] of entries) {
    if (!value) {
      descriptionErrors.push(`[${routePath}] ${label} is missing or empty`);
    } else if (YAML_BLOCK_SCALAR_INDICATOR_REGEX.test(value)) {
      descriptionErrors.push(
        `[${routePath}] ${label} contains raw YAML block scalar indicator "${value}"`,
      );
    } else if (value.length < MIN_BLOG_DESCRIPTION_LENGTH) {
      descriptionErrors.push(
        `[${routePath}] ${label} is too short (${value.length} chars, minimum ${MIN_BLOG_DESCRIPTION_LENGTH}): "${value}"`,
      );
    }
  }

  if (metaDesc) {
    if (ogDesc && ogDesc !== metaDesc) {
      descriptionErrors.push(
        `[${routePath}] og:description ("${ogDesc}") does not match meta[name="description"] ("${metaDesc}")`,
      );
    }
    if (twitterDesc && twitterDesc !== metaDesc) {
      descriptionErrors.push(
        `[${routePath}] twitter:description ("${twitterDesc}") does not match meta[name="description"] ("${metaDesc}")`,
      );
    }
    if (jsonLdDesc && jsonLdDesc !== metaDesc) {
      descriptionErrors.push(
        `[${routePath}] BlogPosting JSON-LD description ("${jsonLdDesc}") does not match meta[name="description"] ("${metaDesc}")`,
      );
    }
  }

  return descriptionErrors;
}

function verifyRouteHtml(routePath, htmlPath, options = {}) {
  if (!fs.existsSync(htmlPath)) {
    fail(`Missing prerendered HTML for route ${routePath}: ${htmlPath}`);
    return null;
  }

  const html = fs.readFileSync(htmlPath, 'utf8');
  const expectedUrl =
    options.expectedUrl ?? (routePath === '/' ? BASE_URL : `${BASE_URL}${routePath}`);
  const expectedImage = options.expectedImage ?? DEFAULT_IMAGE_SPEC;
  const expectedLocale = options.expectedLocale ?? 'en_US';
  const expectedLang = options.expectedLang ?? null;
  const expectedHreflangs = options.expectedHreflangs ?? null;

  const ogImage = getMetaContent(html, 'property', 'og:image');
  const ogWidth = getMetaContent(html, 'property', 'og:image:width');
  const ogHeight = getMetaContent(html, 'property', 'og:image:height');
  const ogImageAlt = getMetaContent(html, 'property', 'og:image:alt');
  const ogLocale = getMetaContent(html, 'property', 'og:locale');
  const twitterImage = getMetaContent(html, 'name', 'twitter:image');
  const ogUrl = getMetaContent(html, 'property', 'og:url');
  const twitterUrl = getMetaContent(html, 'name', 'twitter:url');
  const canonical = getCanonicalHref(html);

  if (ogImage !== expectedImage.url) {
    fail(`[${routePath}] og:image is "${ogImage}", expected "${expectedImage.url}"`);
  }
  if (twitterImage !== expectedImage.url) {
    fail(`[${routePath}] twitter:image is "${twitterImage}", expected "${expectedImage.url}"`);
  }
  if (ogWidth !== expectedImage.width) {
    fail(`[${routePath}] og:image:width is "${ogWidth}", expected "${expectedImage.width}"`);
  }
  if (ogHeight !== expectedImage.height) {
    fail(`[${routePath}] og:image:height is "${ogHeight}", expected "${expectedImage.height}"`);
  }
  if (!ogImageAlt || !ogImageAlt.trim()) {
    fail(`[${routePath}] og:image:alt is missing or empty`);
  }
  if (ogLocale !== expectedLocale) {
    fail(`[${routePath}] og:locale is "${ogLocale}", expected "${expectedLocale}"`);
  }
  if (expectedLang !== null) {
    const htmlLang = getHtmlLang(html);
    if (htmlLang !== expectedLang) {
      fail(`[${routePath}] <html lang> is "${htmlLang}", expected "${expectedLang}"`);
    }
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
  if (expectedHreflangs) {
    const actualHreflangs = getHreflangLinks(html);
    for (const [lang, href] of Object.entries(expectedHreflangs)) {
      const actualHref = actualHreflangs.get(lang);
      if (actualHref !== href) {
        fail(
          `[${routePath}] link[rel="alternate"][hreflang="${lang}"] is "${actualHref ?? null}", expected "${href}"`,
        );
      }
    }
  }

  return html;
}

function verifyLegacyBrowserApisRedirect(htmlPath, label) {
  const html = verifyRouteHtml(label, htmlPath, {
    expectedUrl: `${BASE_URL}/demo/browser-apis`,
    expectedImage: getExpectedImageSpec('browser-web-apis'),
  });
  if (!html) return;

  const ogType = getMetaContent(html, 'property', 'og:type');
  const ogTitle = getMetaContent(html, 'property', 'og:title');
  const ogDescription = getMetaContent(html, 'property', 'og:description');
  const twitterCard = getMetaContent(html, 'name', 'twitter:card');
  const twitterTitle = getMetaContent(html, 'name', 'twitter:title');
  const twitterDescription = getMetaContent(html, 'name', 'twitter:description');
  const refreshContent = getMetaContent(html, 'http-equiv', 'refresh');

  if (ogType !== 'website') {
    fail(`[${label}] og:type is "${ogType}", expected "website"`);
  }
  if (!ogTitle || !ogTitle.trim()) {
    fail(`[${label}] og:title is missing or empty`);
  }
  if (!ogDescription || !ogDescription.trim()) {
    fail(`[${label}] og:description is missing or empty`);
  }
  if (twitterCard !== 'summary_large_image') {
    fail(`[${label}] twitter:card is "${twitterCard}", expected "summary_large_image"`);
  }
  if (!twitterTitle || !twitterTitle.trim()) {
    fail(`[${label}] twitter:title is missing or empty`);
  }
  if (!twitterDescription || !twitterDescription.trim()) {
    fail(`[${label}] twitter:description is missing or empty`);
  }
  if (refreshContent !== '0; url=../browser-apis') {
    fail(
      `[${label}] meta[http-equiv="refresh"] is "${refreshContent}", expected "0; url=../browser-apis"`,
    );
  }
}

function normalizePackageIdentifier(value) {
  return value
    .trim()
    .toLowerCase()
    .replace(/^@angular-helpers\//, '');
}

function verifyBlogMarkdownFrontmatter() {
  const metaBySlug = new Map();
  if (!fs.existsSync(blogContentDir)) {
    fail(`Blog markdown directory not found: ${blogContentDir}`);
    return metaBySlug;
  }

  const mdFiles = fs
    .readdirSync(blogContentDir)
    .filter((file) => file.endsWith('.md'))
    .sort();

  for (const fileName of mdFiles) {
    const slug = fileName.replace(/\.md$/, '');
    const raw = fs.readFileSync(path.join(blogContentDir, fileName), 'utf8');
    const fm = parseBlogFrontmatter(raw);

    if (!fm.hasFrontmatter) {
      fail(`[blog/${fileName}] missing YAML frontmatter`);
    }
    if (fm.tags.length === 0) {
      fail(`[blog/${fileName}] missing non-empty frontmatter tags`);
    }

    const normalizedPkg = fm.package ? normalizePackageIdentifier(fm.package) : '';
    const optedOut = normalizedPkg === PACKAGE_OPT_OUT;
    let resolvedPkg = null;

    if (fm.package && !optedOut) {
      if (!VALID_PACKAGE_NAMES.has(normalizedPkg)) {
        fail(
          `[blog/${fileName}] unknown frontmatter package "${fm.package}" (expected a valid package name or "${PACKAGE_OPT_OUT}")`,
        );
      } else {
        resolvedPkg = normalizedPkg;
      }
    } else if (!optedOut) {
      for (const tag of fm.tags) {
        const candidate = normalizePackageIdentifier(tag);
        if (VALID_PACKAGE_NAMES.has(candidate)) {
          resolvedPkg = candidate;
          break;
        }
      }
    }

    if (!optedOut && !resolvedPkg) {
      fail(
        `[blog/${fileName}] resolves neither a valid package CTA nor explicit opt-out (package: ${PACKAGE_OPT_OUT})`,
      );
    }

    let resolvedSpotlightImage = null;
    if (fm.spotlightImage) {
      const normalizedSpotlight = fm.spotlightImage
        .trim()
        .toLowerCase()
        .replace(/^\/?assets\/social\/spotlights\//, '')
        .replace(/\.png$/, '');
      if (!VALID_SPOTLIGHT_SLUGS.has(normalizedSpotlight)) {
        fail(
          `[blog/${fileName}] unknown frontmatter spotlightImage "${fm.spotlightImage}" (expected one of: ${SPOTLIGHT_SLUGS.join(', ')})`,
        );
      } else {
        resolvedSpotlightImage = normalizedSpotlight;
      }
    }

    metaBySlug.set(slug, {
      optedOut,
      resolvedPkg,
      spotlightImage: resolvedSpotlightImage,
      tags: fm.tags,
      lang: fm.lang ?? 'en',
    });
  }

  return metaBySlug;
}

function verifySpotlightCardParity(blogMetaBySlug) {
  const referencedBlogSpotlights = new Set();
  for (const meta of blogMetaBySlug.values()) {
    if (meta.spotlightImage) {
      referencedBlogSpotlights.add(meta.spotlightImage);
    }
  }

  for (const pkg of VALID_PACKAGE_NAMES) {
    if (!PACKAGE_SPOTLIGHT_SLUGS.has(pkg)) {
      fail(
        `Package "${pkg}" is missing from PACKAGE_SPOTLIGHT_SLUGS in apps/web/src/app/core/config/spotlight-slugs.ts`,
      );
    }
  }

  for (const slug of PACKAGE_SPOTLIGHT_SLUGS) {
    if (!VALID_SPOTLIGHT_SLUGS.has(slug)) {
      fail(
        `PACKAGE_SPOTLIGHT_SLUGS entry "${slug}" in apps/web/src/app/core/config/spotlight-slugs.ts has no matching card in scripts/generate-social-code-cards.mjs`,
      );
    }
  }

  for (const slug of SPOTLIGHT_SLUGS) {
    if (UNPUBLISHED_SPOTLIGHT_SLUGS.has(slug) || VALID_PACKAGE_NAMES.has(slug)) {
      continue;
    }
    if (!FEATURE_SPOTLIGHT_SLUGS.has(slug)) {
      fail(
        `Spotlight card "${slug}" in scripts/generate-social-code-cards.mjs is missing from FEATURE_SPOTLIGHT_SLUGS in apps/web/src/app/core/config/spotlight-slugs.ts`,
      );
    }
    if (!referencedBlogSpotlights.has(slug)) {
      fail(
        `Spotlight card "${slug}" in scripts/generate-social-code-cards.mjs is not referenced by any blog post frontmatter spotlightImage`,
      );
    }
  }

  for (const slug of FEATURE_SPOTLIGHT_SLUGS) {
    if (!VALID_SPOTLIGHT_SLUGS.has(slug)) {
      fail(
        `FEATURE_SPOTLIGHT_SLUGS entry "${slug}" in apps/web/src/app/core/config/spotlight-slugs.ts has no matching card in scripts/generate-social-code-cards.mjs`,
      );
    }
  }
}

function verifyIndexFeedAlternateLinks() {
  if (!fs.existsSync(indexHtmlPath)) {
    fail(`index.html not found at ${indexHtmlPath}`);
    return;
  }

  const indexHtml = fs.readFileSync(indexHtmlPath, 'utf8');
  const expectedAlternates = [
    { href: 'rss.xml', type: 'application/rss+xml' },
    { href: 'rss-es.xml', type: 'application/rss+xml' },
    { href: 'feed.json', type: 'application/feed+json' },
    { href: 'feed-es.json', type: 'application/feed+json' },
  ];

  for (const { href, type } of expectedAlternates) {
    const linkMatches = indexHtml.match(/<link\b[^>]*>/gi) ?? [];
    const found = linkMatches.some(
      (tag) =>
        /\brel=["']alternate["']/i.test(tag) &&
        new RegExp(`\\btype=["']${type.replace('+', '\\+')}["']`, 'i').test(tag) &&
        new RegExp(`\\bhref=["']${href.replace('.', '\\.')}["']`, 'i').test(tag),
    );
    if (!found) {
      fail(`[index.html] missing <link rel="alternate" type="${type}" href="${href}"> declaration`);
    }
  }
}

function verifyFeedImageOnDisk(imageUrl, expectedPath, targetDir, contextLabel) {
  const expectedUrl = `${BASE_URL}${expectedPath}`;
  if (imageUrl !== expectedUrl) {
    fail(`[${contextLabel}] image is "${imageUrl}", expected "${expectedUrl}"`);
    return;
  }

  const relPath = expectedPath.replace(/^\//, '');
  const localPath = path.join(targetDir, relPath);
  if (!fs.existsSync(localPath)) {
    fail(`[${contextLabel}] referenced image does not exist on disk: ${localPath}`);
  }
}

function verifyRssFeedFile({ filePath, label, targetLang, expectedPosts, postsBySlug, targetDir }) {
  if (!fs.existsSync(filePath)) {
    fail(`[${label}] feed file is missing at ${filePath}`);
    return;
  }

  const xml = fs.readFileSync(filePath, 'utf8');
  const expectedChannelImage = targetLang === 'es' ? EXPECTED_OG_IMAGE_ES : EXPECTED_OG_IMAGE;
  const channelImageMatch = xml.match(/<image>\s*<url>([^<]+)<\/url>/i);
  if (!channelImageMatch || channelImageMatch[1].trim() !== expectedChannelImage) {
    fail(
      `[${label}] channel <image><url> is "${channelImageMatch?.[1]?.trim() ?? 'missing'}", expected "${expectedChannelImage}"`,
    );
  }

  const itemBlocks = xml.match(/<item>[\s\S]*?<\/item>/g) ?? [];
  if (itemBlocks.length !== expectedPosts.length) {
    fail(`[${label}] has ${itemBlocks.length} items, expected ${expectedPosts.length}`);
  }

  for (const block of itemBlocks) {
    const linkMatch = block.match(/<link>([^<]+)<\/link>/i);
    const itemUrl = linkMatch?.[1]?.trim() ?? '';
    const slug = itemUrl.replace(`${BASE_URL}/blog/`, '');
    const post = postsBySlug.get(slug);
    if (!post) {
      fail(`[${label}] item "${itemUrl}" does not match any post in posts.data.ts`);
      continue;
    }

    const postLang = post.lang === 'es' ? 'es' : 'en';
    if (postLang !== targetLang) {
      fail(`[${label}] contains cross-language post "${slug}" (lang="${postLang}")`);
    }

    const expectedImage = resolvePostImage(post, publicDir);
    const enclosureMatch = block.match(/<enclosure\b[^>]*\burl="([^"]+)"/i);
    const mediaContentMatch = block.match(/<media:content\b[^>]*\burl="([^"]+)"/i);
    const mediaThumbMatch = block.match(/<media:thumbnail\b[^>]*\burl="([^"]+)"/i);

    verifyFeedImageOnDisk(
      enclosureMatch?.[1] ?? '',
      expectedImage.path,
      targetDir,
      `${label}:${slug}:enclosure`,
    );
    verifyFeedImageOnDisk(
      mediaContentMatch?.[1] ?? '',
      expectedImage.path,
      targetDir,
      `${label}:${slug}:media:content`,
    );
    verifyFeedImageOnDisk(
      mediaThumbMatch?.[1] ?? '',
      expectedImage.path,
      targetDir,
      `${label}:${slug}:media:thumbnail`,
    );
  }
}

function verifyJsonFeedFile({
  filePath,
  label,
  targetLang,
  expectedPosts,
  postsBySlug,
  targetDir,
}) {
  if (!fs.existsSync(filePath)) {
    fail(`[${label}] feed file is missing at ${filePath}`);
    return;
  }

  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    fail(`[${label}] invalid JSON: ${err.message}`);
    return;
  }

  if (parsed.language !== targetLang) {
    fail(`[${label}] top-level language is "${parsed.language}", expected "${targetLang}"`);
  }

  const expectedFeedUrl =
    targetLang === 'es' ? `${BASE_URL}/feed-es.json` : `${BASE_URL}/feed.json`;
  const expectedHomeUrl = targetLang === 'es' ? `${BASE_URL}/blog?lang=es` : `${BASE_URL}/blog`;
  if (parsed.feed_url !== expectedFeedUrl) {
    fail(`[${label}] feed_url is "${parsed.feed_url}", expected "${expectedFeedUrl}"`);
  }
  if (parsed.home_page_url !== expectedHomeUrl) {
    fail(`[${label}] home_page_url is "${parsed.home_page_url}", expected "${expectedHomeUrl}"`);
  }

  const items = Array.isArray(parsed.items) ? parsed.items : [];
  if (items.length !== expectedPosts.length) {
    fail(`[${label}] has ${items.length} items, expected ${expectedPosts.length}`);
  }

  for (const item of items) {
    const slug = String(item.url ?? '').replace(`${BASE_URL}/blog/`, '');
    const post = postsBySlug.get(slug);
    if (!post) {
      fail(`[${label}] item "${item.url}" does not match any post in posts.data.ts`);
      continue;
    }

    const postLang = post.lang === 'es' ? 'es' : 'en';
    if (postLang !== targetLang) {
      fail(`[${label}] contains cross-language post "${slug}" (lang="${postLang}")`);
    }
    if (item.language !== targetLang) {
      fail(`[${label}:${slug}] item language is "${item.language}", expected "${targetLang}"`);
    }

    const expectedImage = resolvePostImage(post, publicDir);
    verifyFeedImageOnDisk(
      item.image ?? '',
      expectedImage.path,
      targetDir,
      `${label}:${slug}:image`,
    );
    verifyFeedImageOnDisk(
      item.banner_image ?? '',
      expectedImage.path,
      targetDir,
      `${label}:${slug}:banner_image`,
    );
  }
}

function verifySyndicationFeeds(targetDir, labelPrefix) {
  if (!fs.existsSync(postsDataPath)) {
    fail(`Blog posts data not found: ${postsDataPath}`);
    return;
  }

  const posts = parseBlogPosts(fs.readFileSync(postsDataPath, 'utf8'));
  const postsBySlug = new Map(posts.map((post) => [post.slug, post]));
  const stablePosts = posts.filter(isStableBlogPost);
  const englishPosts = stablePosts.filter((post) => post.lang !== 'es');
  const spanishPosts = stablePosts.filter((post) => post.lang === 'es');

  verifyRssFeedFile({
    filePath: path.join(targetDir, 'rss.xml'),
    label: `${labelPrefix}/rss.xml`,
    targetLang: 'en',
    expectedPosts: englishPosts,
    postsBySlug,
    targetDir,
  });
  verifyRssFeedFile({
    filePath: path.join(targetDir, 'rss-es.xml'),
    label: `${labelPrefix}/rss-es.xml`,
    targetLang: 'es',
    expectedPosts: spanishPosts,
    postsBySlug,
    targetDir,
  });
  verifyJsonFeedFile({
    filePath: path.join(targetDir, 'feed.json'),
    label: `${labelPrefix}/feed.json`,
    targetLang: 'en',
    expectedPosts: englishPosts,
    postsBySlug,
    targetDir,
  });
  verifyJsonFeedFile({
    filePath: path.join(targetDir, 'feed-es.json'),
    label: `${labelPrefix}/feed-es.json`,
    targetLang: 'es',
    expectedPosts: spanishPosts,
    postsBySlug,
    targetDir,
  });
}

export function extractSitemapRoutes(sitemapXml, baseUrl = BASE_URL) {
  const routes = [];
  const locPattern = /<loc>([^<]+)<\/loc>/gi;
  for (const match of sitemapXml.matchAll(locPattern)) {
    const loc = match[1].trim();
    if (!loc.startsWith(baseUrl)) {
      routes.push(loc);
      continue;
    }
    const suffix = loc.slice(baseUrl.length);
    const normalized = suffix === '' || suffix === '/' ? '/' : suffix.replace(/\/+$/, '');
    routes.push(normalized);
  }
  return routes;
}

function routeToHtmlPath(distBrowserDir, routePath) {
  if (routePath === '/') {
    return path.join(distBrowserDir, 'index.html');
  }
  return path.join(distBrowserDir, ...routePath.replace(/^\//, '').split('/'), 'index.html');
}

export function verifySitemapParity({
  sitemapXml,
  expectedRoutes,
  distBrowserDir,
  label = 'sitemap.xml',
  baseUrl = BASE_URL,
}) {
  const localErrors = [];
  const actualRoutes = extractSitemapRoutes(sitemapXml, baseUrl);
  const actualSet = new Set(actualRoutes);
  const expectedSet = new Set(expectedRoutes);

  for (const route of expectedRoutes) {
    if (!actualSet.has(route)) {
      localErrors.push(`[${label}] missing expected prerendered route "${route}"`);
    }
    if (distBrowserDir) {
      const htmlPath = routeToHtmlPath(distBrowserDir, route);
      if (!fs.existsSync(htmlPath)) {
        localErrors.push(
          `[${label}] expected route "${route}" has no prerendered HTML at ${htmlPath}`,
        );
      }
    }
  }

  for (const route of actualRoutes) {
    if (NON_INDEXABLE_ROUTES.has(route)) {
      localErrors.push(`[${label}] contains non-indexable route "${route}"`);
      continue;
    }
    if (!expectedSet.has(route)) {
      localErrors.push(`[${label}] contains unexpected or stale route "${route}"`);
    }
  }

  return localErrors;
}

export function extractLlmsDocsRoutes(llmsContent, baseUrl = BASE_URL) {
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const prefix = `${normalizedBase}/docs`;
  const lowerContent = llmsContent.toLowerCase();
  const lowerPrefix = prefix.toLowerCase();
  const routes = new Set();

  let searchFrom = 0;
  while (searchFrom < lowerContent.length) {
    const idx = lowerContent.indexOf(lowerPrefix, searchFrom);
    if (idx === -1) break;

    const routeStart = idx + normalizedBase.length;
    const remainder = llmsContent.slice(routeStart);
    const routeMatch = /^\/docs(?:\/[a-z0-9-]+)*/i.exec(remainder);
    if (routeMatch) {
      routes.add(routeMatch[0].replace(/\/+$/, ''));
      searchFrom = routeStart + routeMatch[0].length;
    } else {
      searchFrom = idx + prefix.length;
    }
  }

  return [...routes].sort();
}

export function verifyLlmsLinks({
  llmsContent,
  distBrowserDir,
  label = 'llms.txt',
  baseUrl = BASE_URL,
}) {
  const localErrors = [];
  const docsRoutes = extractLlmsDocsRoutes(llmsContent, baseUrl);
  const allowedStaticDocsSegments = new Set(['getting-started', 'api']);

  for (const route of docsRoutes) {
    const htmlPath = routeToHtmlPath(distBrowserDir, route);
    if (!fs.existsSync(htmlPath)) {
      localErrors.push(
        `[${label}] links to "${route}" which has no prerendered page at ${htmlPath}`,
      );
    }

    const parts = route.split('/').filter(Boolean);
    if (parts[0] === 'docs' && parts.length >= 2) {
      const segment = parts[1];
      if (!VALID_PACKAGE_NAMES.has(segment) && !allowedStaticDocsSegments.has(segment)) {
        localErrors.push(
          `[${label}] links to unpublished or unknown docs route "${route}" (not in PUBLISHED_PACKAGES)`,
        );
      }
    }
  }

  return localErrors;
}

function runVerification() {
  const defaultKeywords = fs.existsSync(indexHtmlPath)
    ? getMetaContent(fs.readFileSync(indexHtmlPath, 'utf8'), 'name', 'keywords')
    : null;
  const blogFrontmatterBySlug = verifyBlogMarkdownFrontmatter();
  verifySpotlightCardParity(blogFrontmatterBySlug);
  verifyIndexFeedAlternateLinks();
  verifySyndicationFeeds(publicDir, 'apps/web/public');

  verifyOgCardAsset(publicOgCardPath, 'apps/web/public/og-card.png');
  verifyOgCardAsset(distOgCardPath, 'dist/angular-helpers/browser/og-card.png');
  verifyOgCardAsset(publicOgCardEsPath, 'apps/web/public/og-card-es.png');
  verifyOgCardAsset(distOgCardEsPath, 'dist/angular-helpers/browser/og-card-es.png');
  for (const slug of SPOTLIGHT_SLUGS) {
    verifyOgCardAsset(
      path.join(publicSpotlightsDir, `${slug}.png`),
      `apps/web/public/assets/social/spotlights/${slug}.png`,
      SPOTLIGHT_WIDTH,
      SPOTLIGHT_HEIGHT,
    );
    verifyOgCardAsset(
      path.join(distSpotlightsDir, `${slug}.png`),
      `dist/angular-helpers/browser/assets/social/spotlights/${slug}.png`,
      SPOTLIGHT_WIDTH,
      SPOTLIGHT_HEIGHT,
    );
  }
  verifyLegacyBrowserApisRedirect(
    publicLegacyBrowserApisRedirectPath,
    'apps/web/public/demo/browser-web-apis/index.html',
  );

  if (!fs.existsSync(browserDir)) {
    fail(`Prerendered browser output directory not found: ${browserDir}`);
  } else {
    verifySyndicationFeeds(browserDir, 'dist/angular-helpers/browser');
    verifyLegacyBrowserApisRedirect(
      distLegacyBrowserApisRedirectPath,
      '/demo/browser-web-apis/index.html',
    );

    const demoRoutes = parseDemoRoutes(fs.readFileSync(demoConfigPath, 'utf8'));
    if (demoRoutes.length === 0) {
      fail('No PUBLIC_DEMO_SECTIONS routes found in apps/web/src/app/demo/config/demo.config.ts');
    }

    const homeHreflangs = {
      en: BASE_URL,
      es: `${BASE_URL}/es`,
      'x-default': BASE_URL,
    };

    const genericRoutes = [
      [
        '/',
        path.join(browserDir, 'index.html'),
        { expectedLang: 'en', expectedLocale: 'en_US', expectedHreflangs: homeHreflangs },
      ],
      [
        '/es',
        path.join(browserDir, 'es', 'index.html'),
        {
          expectedLang: 'es',
          expectedLocale: 'es_ES',
          expectedHreflangs: homeHreflangs,
          expectedImage: ES_IMAGE_SPEC,
        },
      ],
      ['/docs', path.join(browserDir, 'docs', 'index.html'), { expectedLang: 'en' }],
      ['/blog', path.join(browserDir, 'blog', 'index.html'), { expectedLang: 'en' }],
      ['/demo', path.join(browserDir, 'demo', 'index.html'), { expectedLang: 'en' }],
    ];

    for (const [routePath, htmlPath, routeOptions] of genericRoutes) {
      verifyRouteHtml(routePath, htmlPath, {
        expectedImage: DEFAULT_IMAGE_SPEC,
        ...routeOptions,
      });
    }

    for (const pkg of DOC_PACKAGES) {
      const routePath = `/docs/${pkg}`;
      const htmlPath = path.join(browserDir, 'docs', pkg, 'index.html');
      const html = verifyRouteHtml(routePath, htmlPath, {
        expectedImage: getExpectedImageSpec(pkg),
      });
      if (!html) continue;

      const rawTitle = getTitle(html);
      const decodedTitle = rawTitle ? decodeHtmlEntities(rawTitle) : null;
      const rawOgTitle = getMetaContent(html, 'property', 'og:title');
      const decodedOgTitle = rawOgTitle ? decodeHtmlEntities(rawOgTitle) : null;
      const expectedTitle = `@angular-helpers/${pkg} — Angular Helpers`;

      if (decodedTitle === `${pkg} — Angular Helpers` || decodedTitle !== expectedTitle) {
        fail(`[${routePath}] <title> is "${decodedTitle}", expected "${expectedTitle}"`);
      }
      if (decodedOgTitle !== expectedTitle) {
        fail(`[${routePath}] og:title is "${decodedOgTitle}", expected "${expectedTitle}"`);
      }
      if (!html.includes('data-testid="share-linkedin"')) {
        fail(`[${routePath}] missing data-testid="share-linkedin" in prerendered HTML`);
      }
      if (
        !html.includes('utm_campaign%3Ddocs-share') &&
        !html.includes('utm_campaign=docs-share')
      ) {
        fail(`[${routePath}] LinkedIn share link is missing utm_campaign=docs-share`);
      }
    }

    for (const routePath of demoRoutes) {
      const htmlPath = path.join(
        browserDir,
        ...routePath.replace(/^\//, '').split('/'),
        'index.html',
      );
      const demoPkg = resolveDemoPackageSlug(routePath);
      if (!demoPkg) {
        fail(`[${routePath}] could not map demo route to a package spotlight image`);
        continue;
      }
      verifyRouteHtml(routePath, htmlPath, {
        expectedImage: getExpectedImageSpec(demoPkg),
      });
    }

    const checkedIndexCount = genericRoutes.length + DOC_PACKAGES.length + demoRoutes.length;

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
        fail(
          `No prerendered docs detail pages found under dist/angular-helpers/browser/docs/${pkg}`,
        );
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

        const html = verifyRouteHtml(routePath, htmlPath, {
          expectedImage: getExpectedImageSpec(pkg),
        });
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
      const fmInfo = blogFrontmatterBySlug.get(slug);
      const expectedSpotlightSlug =
        fmInfo?.spotlightImage ?? (fmInfo && !fmInfo.optedOut ? fmInfo.resolvedPkg : null);
      const expectedBlogImage = expectedSpotlightSlug
        ? getExpectedImageSpec(expectedSpotlightSlug)
        : DEFAULT_IMAGE_SPEC;
      const expectedBlogLang = fmInfo?.lang === 'es' ? 'es' : 'en';
      const expectedBlogLocale = expectedBlogLang === 'es' ? 'es_ES' : 'en_US';
      const html = verifyRouteHtml(routePath, path.join(blogDir, slug, 'index.html'), {
        expectedImage: expectedBlogImage,
        expectedLang: expectedBlogLang,
        expectedLocale: expectedBlogLocale,
      });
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

      const keywords = getMetaContent(html, 'name', 'keywords');
      if (!keywords || !keywords.trim()) {
        fail(`[${routePath}] missing non-empty <meta name="keywords">`);
      } else if (defaultKeywords && keywords.trim() === defaultKeywords.trim()) {
        fail(`[${routePath}] <meta name="keywords"> still uses site-wide default keywords`);
      }

      const hasTagPill =
        /data-purpose="article-tags"[\s\S]*?<a\b[^>]*>/.test(html) ||
        /class="[^"]*\bbadge\b[^"]*\bbadge-primary\b[^"]*"/.test(html);
      if (!hasTagPill) {
        fail(
          `[${routePath}] missing header tag pill (data-purpose="article-tags" link) in prerendered HTML`,
        );
      }

      const hasPackageSwitcher = html.includes('<app-package-manager-switcher');
      if (!fmInfo) {
        fail(
          `[${routePath}] no source markdown found under apps/web/public/content/blog/${slug}.md`,
        );
      } else if (fmInfo.optedOut) {
        if (hasPackageSwitcher) {
          fail(
            `[${routePath}] opted out with package: none but still rendered <app-package-manager-switcher>`,
          );
        }
        if (!html.includes('Explore Angular Helpers')) {
          fail(`[${routePath}] opted out with package: none but missing generic Explore CTA`);
        }
      } else if (!hasPackageSwitcher) {
        fail(
          `[${routePath}] missing <app-package-manager-switcher> CTA for package "${fmInfo.resolvedPkg ?? 'unknown'}"`,
        );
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
          fail(
            `[${routePath}] route JSON-LD @type is "${jsonLd['@type']}", expected "BlogPosting"`,
          );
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
        if (jsonLd.image !== expectedBlogImage.url) {
          fail(
            `[${routePath}] BlogPosting JSON-LD image is "${jsonLd.image}", expected "${expectedBlogImage.url}"`,
          );
        }
        if (jsonLd.inLanguage !== expectedBlogLang) {
          fail(
            `[${routePath}] BlogPosting JSON-LD inLanguage is "${jsonLd.inLanguage}", expected "${expectedBlogLang}"`,
          );
        }
      }

      for (const descErr of verifyBlogDescriptions(routePath, html, jsonLd)) {
        fail(descErr);
      }
    }

    console.log(
      `Checked ${checkedIndexCount} core/docs/blog/demo index routes, ${docsDetailCount} docs detail routes, and ${blogSlugs.length} blog post routes.`,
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
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  runVerification();
}
