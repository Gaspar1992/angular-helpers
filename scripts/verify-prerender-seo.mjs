/* oxlint-disable no-console */
import fs from 'node:fs';
import path from 'node:path';
import { parseDemoRoutes } from './generate-feeds.mjs';

const rootDir = path.resolve(import.meta.dirname, '..');
const browserDir = path.join(rootDir, 'dist', 'angular-helpers', 'browser');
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

const BASE_URL = 'https://gaspar1992.github.io/angular-helpers';
const EXPECTED_OG_IMAGE = `${BASE_URL}/og-card.png`;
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
  'testing',
  'schematics',
];
const VALID_PACKAGE_NAMES = new Set(DOC_PACKAGES);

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

function normalizePackageIdentifier(value) {
  return value
    .trim()
    .toLowerCase()
    .replace(/^@angular-helpers\//, '');
}

function parseBlogFrontmatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]+?)\r?\n---(?:\r?\n|$)/);
  if (!match) {
    return { hasFrontmatter: false, tags: [], package: undefined };
  }

  const lines = match[1].split(/\r?\n/);
  let tags = [];
  let pkg;

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;

    const key = line.slice(0, colonIdx).trim();
    const value = line.slice(colonIdx + 1).trim();

    if (key === 'tags') {
      if (value === '') {
        if (idx + 1 < lines.length && /^\s*\[/.test(lines[idx + 1])) {
          const bracketLines = [];
          while (idx + 1 < lines.length) {
            idx++;
            bracketLines.push(lines[idx].trim());
            if (lines[idx].includes(']')) break;
          }
          tags = bracketLines
            .join(' ')
            .replace(/^\[|\]$/g, '')
            .split(',')
            .map((t) =>
              t
                .trim()
                .replace(/^['"]|['"]$/g, '')
                .trim(),
            )
            .filter(Boolean);
        } else {
          const listTags = [];
          while (idx + 1 < lines.length && /^\s*-\s+/.test(lines[idx + 1])) {
            idx++;
            const tag = lines[idx]
              .replace(/^\s*-\s+/, '')
              .trim()
              .replace(/^['"]|['"]$/g, '')
              .trim();
            if (tag) listTags.push(tag);
          }
          tags = listTags;
        }
      } else {
        tags = value
          .replace(/^\[|\]$/g, '')
          .split(',')
          .map((t) =>
            t
              .trim()
              .replace(/^['"]|['"]$/g, '')
              .trim(),
          )
          .filter(Boolean);
      }
    } else if (key === 'package') {
      pkg = value.replace(/^['"]|['"]$/g, '').trim();
    }
  }

  return { hasFrontmatter: true, tags, package: pkg };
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

    metaBySlug.set(slug, { optedOut, resolvedPkg, tags: fm.tags });
  }

  return metaBySlug;
}

const defaultKeywords = fs.existsSync(indexHtmlPath)
  ? getMetaContent(fs.readFileSync(indexHtmlPath, 'utf8'), 'name', 'keywords')
  : null;
const blogFrontmatterBySlug = verifyBlogMarkdownFrontmatter();

verifyOgCardAsset(publicOgCardPath, 'apps/web/public/og-card.png');
verifyOgCardAsset(distOgCardPath, 'dist/angular-helpers/browser/og-card.png');

if (!fs.existsSync(browserDir)) {
  fail(`Prerendered browser output directory not found: ${browserDir}`);
} else {
  const demoRoutes = parseDemoRoutes(fs.readFileSync(demoConfigPath, 'utf8'));
  if (demoRoutes.length === 0) {
    fail('No PUBLIC_DEMO_SECTIONS routes found in apps/web/src/app/demo/config/demo.config.ts');
  }

  const routesToCheck = [
    ['/', path.join(browserDir, 'index.html')],
    ['/docs', path.join(browserDir, 'docs', 'index.html')],
    ...DOC_PACKAGES.map((pkg) => [
      `/docs/${pkg}`,
      path.join(browserDir, 'docs', pkg, 'index.html'),
    ]),
    ['/blog', path.join(browserDir, 'blog', 'index.html')],
    ['/demo', path.join(browserDir, 'demo', 'index.html')],
    ...demoRoutes.map((routePath) => [
      routePath,
      path.join(browserDir, ...routePath.replace(/^\//, '').split('/'), 'index.html'),
    ]),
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

    const fmInfo = blogFrontmatterBySlug.get(slug);
    const hasPackageSwitcher = html.includes('<app-package-manager-switcher');
    if (!fmInfo) {
      fail(`[${routePath}] no source markdown found under apps/web/public/content/blog/${slug}.md`);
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
    `Checked ${routesToCheck.length} core/docs/blog/demo index routes, ${docsDetailCount} docs detail routes, and ${blogSlugs.length} blog post routes.`,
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
