#!/usr/bin/env node
/**
 * Bilingual LinkedIn Content Bank Validator
 *
 * Verifies:
 * 1. Bilingual pair completeness (en.md + es.md in every <package>/<release>/ directory)
 * 2. Frontmatter schema and cross-pair metadata consistency
 * 3. Stable-API compliance (rejects @angular-helpers/browser-web-apis/experimental
 *    and unknown @angular-helpers/* packages)
 * 4. Spotlight image asset verification (frontmatter `image` points to an existing PNG under
 *    apps/web/public/assets/social/spotlights/) and LinkedIn UTM link compliance
 * 5. Educational content guardrails (non-empty body, code snippet, no promotional spam)
 * 6. Package coverage for release targets (--package <pkg> or --require-all-packages)
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CARDS } from './generate-social-code-cards.mjs';
import { parseBlogFrontmatter } from './lib/blog-frontmatter.mjs';
import {
  DEFAULT_BLOG_MIN_PUBLISHED_AT,
  collectBlogSnippets,
  collectCardSnippets,
  collectLinkedInSnippets,
  collectPackageReadmeSnippets,
  collectRootReadmeSnippets,
  extractTsSnippetsFromMarkdown,
  typeCheckSnippets,
} from './validate-social-snippets.mjs';

export const PUBLISHED_PACKAGES = Object.freeze([
  'core',
  'browser-web-apis',
  'security',
  'storage',
  'worker-http',
  'openlayers',
  'yjs',
  'testing',
  'schematics',
]);

/**
 * Subpath exports excluded across all libraries (experimental, internal utilities, test harnesses).
 */
export const EXCLUDED_SECONDARY_SUBPATHS = Object.freeze([
  './experimental',
  './utils',
  './testing',
]);

/**
 * Explicit secondary entry-point exclusions (`<pkg>/<subpath>`):
 * - Experimental / internal / build-time / low-level transport subpaths
 * - Pre-existing non-promotional subpaths without dedicated LinkedIn drafts
 *
 * Newly added public secondary entry points in `libs/<pkg>/package.json` will fail
 * `--require-all-packages` until covered by a bilingual LinkedIn draft pair or
 * explicitly listed here.
 */
export const EXCLUDED_SECONDARY_ENTRY_POINTS = Object.freeze([
  'browser-web-apis/clipboard',
  'browser-web-apis/common',
  'browser-web-apis/dom',
  'browser-web-apis/experimental',
  'browser-web-apis/hardware',
  'browser-web-apis/media',
  'browser-web-apis/observers',
  'browser-web-apis/realtime',
  'browser-web-apis/router',
  'browser-web-apis/sensors',
  'core/utils',
  'core/state',
  'openlayers/controls',
  'openlayers/interactions',
  'openlayers/overlays',
  'openlayers/testing',
  'security/auth',
  'security/crypto',
  'security/forms',
  'security/regex',
  'security/sanitization',
  'security/session',
  'security/signal-forms',
  'storage/worker',
  'testing/forms',
  'testing/router',
  'worker-http/backend',
  'worker-http/crypto',
  'worker-http/esbuild-plugin',
  'worker-http/realtime',
  'worker-http/serializer',
  'worker-http/streams-polyfill',
  'worker-http/transport',
  'yjs/awareness',
  'yjs/indexeddb',
]);

const CANONICAL_DOCS_BASE_URL = 'https://gaspar1992.github.io/angular-helpers/';
const MISSPELLED_HOST_PATTERN = /gasparrv92\.github\.io/i;
const GITHUB_IO_ANGULAR_HELPERS_URL_REGEX =
  /https?:\/\/[a-z0-9-]+\.github\.io\/angular-helpers[^\s)'"`<>]*/gi;

const SPOTLIGHTS_DIR_PREFIX = 'apps/web/public/assets/social/spotlights/';
const SITE_ORIGIN = 'https://gaspar1992.github.io';
const SITE_BASE_PATH = '/angular-helpers';
const PACKAGE_OPT_OUT = 'none';
const PACKAGES_DATA_REL_PATH = 'apps/web/src/app/core/config/packages.data.ts';

const ALLOWED_STATUSES = new Set(['draft', 'ready', 'published']);
const PUBLISHABLE_STATUSES = new Set(['ready', 'published']);
const DEFAULT_NPM_REGISTRY_URL = 'https://registry.npmjs.org';
const RELEASE_VERSION_REGEX = /^v?(\d+\.\d+\.\d+)(?:-[a-z0-9-]+)?$/i;
const CODE_FENCE_REGEX = /```(?:typescript|ts|javascript|js|mts|mjs|cts|cjs)\r?\n([\s\S]*?)```/gi;
const PACKAGE_IMPORT_SPECIFIER_REGEX =
  /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)['"](@angular-helpers\/([a-z0-9-]+)(?:\/([^'"\s]+))?)['"]/g;

const FORBIDDEN_PATTERNS = [
  {
    pattern: /@angular-helpers\/browser-web-apis\/experimental\b/,
    reason:
      'References excluded experimental entry point "@angular-helpers/browser-web-apis/experimental"',
  },
];

const PROMOTIONAL_SPAM_PATTERNS = [
  /\bpaid promotion\b/i,
  /\bsponsored post\b/i,
  /\bbuy now\b/i,
  /\blimited[- ]time offer\b/i,
  /\bclick here to buy\b/i,
];

function stripQuotes(value) {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

/**
 * Parses a minimal YAML frontmatter header delimited by `---`.
 */
export function parseFrontmatter(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return { frontmatter: null, body: content };
  }

  const rawHeader = match[1];
  const body = match[2] ?? '';
  const frontmatter = {};

  for (const line of rawHeader.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const sepIdx = trimmed.indexOf(':');
    if (sepIdx === -1) continue;

    const key = trimmed.slice(0, sepIdx).trim();
    const rawValue = trimmed.slice(sepIdx + 1).trim();

    if (rawValue.startsWith('[') && rawValue.endsWith(']')) {
      const inner = rawValue.slice(1, -1).trim();
      frontmatter[key] = inner
        ? inner
            .split(',')
            .map((item) => stripQuotes(item))
            .filter(Boolean)
        : [];
    } else {
      frontmatter[key] = stripQuotes(rawValue);
    }
  }

  return { frontmatter, body };
}

function normalizePackageIdentifier(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/^@angular-helpers\//, '');
}

function normalizeRoutePath(routePath) {
  const trimmed = String(routePath ?? '').trim();
  if (!trimmed) return null;
  const withLeadingSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  if (withLeadingSlash.length > 1 && withLeadingSlash.endsWith('/')) {
    return withLeadingSlash.replace(/\/+$/, '');
  }
  return withLeadingSlash;
}

export function extractNormalizedSitePath(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') {
    return null;
  }

  if (
    parsed.origin !== SITE_ORIGIN ||
    (parsed.pathname !== SITE_BASE_PATH && !parsed.pathname.startsWith(`${SITE_BASE_PATH}/`))
  ) {
    return { isSiteUrl: false, routePath: null };
  }

  const relativePath = parsed.pathname.slice(SITE_BASE_PATH.length) || '/';
  return {
    isSiteUrl: true,
    routePath: normalizeRoutePath(relativePath),
  };
}

export function loadPackageRoutes(repoRoot = process.cwd()) {
  const routesByPackage = new Map();
  const packagesDataPath = path.resolve(repoRoot, PACKAGES_DATA_REL_PATH);

  if (fs.existsSync(packagesDataPath)) {
    const content = fs.readFileSync(packagesDataPath, 'utf8');
    const entryPattern =
      /name:\s*['"]([a-z0-9-]+)['"][\s\S]*?docsLink:\s*['"]([^'"]+)['"][\s\S]*?demoLink:\s*(?:['"]([^'"]+)['"]|null)/g;
    for (const match of content.matchAll(entryPattern)) {
      const [, pkgName, docsLink, demoLink] = match;
      routesByPackage.set(pkgName, {
        docsLink: normalizeRoutePath(docsLink),
        demoLink: demoLink ? normalizeRoutePath(demoLink) : null,
      });
    }
  }

  for (const pkg of PUBLISHED_PACKAGES) {
    if (!routesByPackage.has(pkg)) {
      routesByPackage.set(pkg, {
        docsLink: `/docs/${pkg}`,
        demoLink: pkg === 'browser-web-apis' ? '/demo/browser-apis' : `/demo/${pkg}`,
      });
    }
  }

  return routesByPackage;
}

function normalizeImageAssetPath(image) {
  return String(image ?? '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '');
}

function normalizeSpotlightSlug(spotlightImage) {
  return String(spotlightImage ?? '')
    .trim()
    .toLowerCase()
    .replace(/^\/?assets\/social\/spotlights\//, '')
    .replace(/\.png$/, '');
}

function resolveBlogPostPackage(frontmatter) {
  const normalizedPkg = frontmatter.package ? normalizePackageIdentifier(frontmatter.package) : '';
  if (normalizedPkg === PACKAGE_OPT_OUT) {
    return { optedOut: true, resolvedPkg: null };
  }

  if (normalizedPkg) {
    return { optedOut: false, resolvedPkg: normalizedPkg };
  }

  for (const tag of frontmatter.tags ?? []) {
    const candidate = normalizePackageIdentifier(tag);
    if (PUBLISHED_PACKAGES.includes(candidate)) {
      return { optedOut: false, resolvedPkg: candidate };
    }
  }

  return { optedOut: false, resolvedPkg: null };
}

function matchesRoutePrefix(routePath, baseRoute) {
  if (!baseRoute) return false;
  return routePath === baseRoute || routePath.startsWith(`${baseRoute}/`);
}

function validateTargetRoute(
  rawUrl,
  label,
  expectedPkg,
  filePath,
  { packageRoutes, blogDir },
  errors,
) {
  if (!expectedPkg || !PUBLISHED_PACKAGES.includes(expectedPkg)) {
    return;
  }

  const siteInfo = extractNormalizedSitePath(rawUrl);
  if (!siteInfo) {
    return;
  }

  const routes = packageRoutes.get(expectedPkg) ?? {
    docsLink: `/docs/${expectedPkg}`,
    demoLink: expectedPkg === 'browser-web-apis' ? '/demo/browser-apis' : `/demo/${expectedPkg}`,
  };

  if (!siteInfo.isSiteUrl || !siteInfo.routePath) {
    errors.push(
      `${filePath}: ${label} must target ${SITE_ORIGIN}${SITE_BASE_PATH}${routes.docsLink}, ${routes.demoLink ?? `/demo/${expectedPkg}`}, or a blog post for "${expectedPkg}"`,
    );
    return;
  }

  const { routePath } = siteInfo;
  if (
    matchesRoutePrefix(routePath, routes.docsLink) ||
    matchesRoutePrefix(routePath, routes.demoLink)
  ) {
    return;
  }

  const blogMatch = routePath.match(/^\/blog\/([a-z0-9-]+)$/);
  if (blogMatch) {
    const slug = blogMatch[1];
    const blogPostPath = path.join(blogDir, `${slug}.md`);
    if (!fs.existsSync(blogPostPath)) {
      errors.push(
        `${filePath}: ${label} targets blog post "/blog/${slug}" which does not exist at "${blogPostPath}"`,
      );
      return;
    }

    const blogRaw = fs.readFileSync(blogPostPath, 'utf8');
    const blogFrontmatter = parseBlogFrontmatter(blogRaw);
    const { optedOut, resolvedPkg } = resolveBlogPostPackage(blogFrontmatter);

    if (optedOut) {
      errors.push(
        `${filePath}: ${label} targets opted-out umbrella blog post "/blog/${slug}" (package: none), expected a "${expectedPkg}" landing page`,
      );
      return;
    }

    if (resolvedPkg !== expectedPkg) {
      errors.push(
        `${filePath}: ${label} targets blog post "/blog/${slug}" bound to package "${resolvedPkg ?? 'none'}", expected "${expectedPkg}"`,
      );
    }
    return;
  }

  const allowedTargets = [routes.docsLink, routes.demoLink, `/blog/<${expectedPkg}-post>`]
    .filter(Boolean)
    .join(', ');
  errors.push(
    `${filePath}: ${label} targets route "${routePath}" which does not match package "${expectedPkg}" (allowed: ${allowedTargets})`,
  );
}

function validateUtmUrl(rawUrl, label, expectedLang, filePath, errors) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    errors.push(`${filePath}: ${label} must be a valid https:// URL`);
    return;
  }

  if (parsed.protocol !== 'https:') {
    errors.push(`${filePath}: ${label} must be a valid https:// URL`);
    return;
  }

  if (parsed.searchParams.get('utm_source') !== 'linkedin') {
    errors.push(`${filePath}: ${label} must include utm_source=linkedin`);
  }
  if (parsed.searchParams.get('utm_medium') !== 'social') {
    errors.push(`${filePath}: ${label} must include utm_medium=social`);
  }
  if (!parsed.searchParams.get('utm_campaign')?.trim()) {
    errors.push(`${filePath}: ${label} must include a non-empty utm_campaign parameter`);
  }
  if (parsed.searchParams.get('utm_content') !== expectedLang) {
    errors.push(`${filePath}: ${label} must include utm_content=${expectedLang}`);
  }
}

function parseReleaseVersion(release) {
  const match = String(release ?? '')
    .trim()
    .match(RELEASE_VERSION_REGEX);
  return match ? match[1] : null;
}

function compareSemver(a, b) {
  const [aMaj, aMin, aPat] = a.split('.').map(Number);
  const [bMaj, bMin, bPat] = b.split('.').map(Number);
  if (aMaj !== bMaj) return aMaj - bMaj;
  if (aMin !== bMin) return aMin - bMin;
  return aPat - bPat;
}

function compareMajorMinor(a, b) {
  const [aMaj, aMin] = a.split('.').map(Number);
  const [bMaj, bMin] = b.split('.').map(Number);
  if (aMaj !== bMaj) return aMaj - bMaj;
  return aMin - bMin;
}

function recordHighestVersion(versionMap, pkgName, version) {
  if (!version) return;
  const existing = versionMap.get(pkgName);
  if (!existing || compareSemver(version, existing) > 0) {
    versionMap.set(pkgName, version);
  }
}

function evaluateVersionFreshness({
  pkgName,
  latestDraftVersion,
  targetVersion,
  sourceLabel,
  errors,
  warnings,
}) {
  const parsedTarget = parseReleaseVersion(targetVersion);
  if (!parsedTarget) {
    return;
  }

  if (!latestDraftVersion) {
    errors.push(
      `Published package "${pkgName}" (${sourceLabel} version "${parsedTarget}") has no versioned bilingual LinkedIn draft pair`,
    );
    return;
  }

  const majorMinorDiff = compareMajorMinor(latestDraftVersion, parsedTarget);
  if (majorMinorDiff < 0) {
    errors.push(
      `Published package "${pkgName}" is at ${sourceLabel} version "${parsedTarget}", but newest bilingual LinkedIn draft is "${latestDraftVersion}" (major.minor lags behind; add docs/social/linkedin/${pkgName}/v${parsedTarget}/{en,es}.md)`,
    );
    return;
  }

  if (majorMinorDiff === 0 && compareSemver(latestDraftVersion, parsedTarget) < 0) {
    warnings.push(
      `Published package "${pkgName}" is at ${sourceLabel} patch version "${parsedTarget}", while newest bilingual LinkedIn draft is "${latestDraftVersion}" (patch-only bump; non-blocking)`,
    );
  }
}

function extractExportsSet(exportsField) {
  if (typeof exportsField === 'string') {
    return new Set(['.']);
  }
  if (!exportsField || typeof exportsField !== 'object' || Array.isArray(exportsField)) {
    return new Set();
  }
  const keys = Object.keys(exportsField);
  if (keys.length === 0) {
    return new Set();
  }
  if (keys.some((key) => key.startsWith('.'))) {
    return new Set(keys);
  }
  return new Set(['.']);
}

function loadLocalPackageManifests(libsDir) {
  const manifests = new Map();
  if (!libsDir || !fs.existsSync(libsDir)) {
    return manifests;
  }

  for (const pkg of PUBLISHED_PACKAGES) {
    const pkgJsonPath = path.join(libsDir, pkg, 'package.json');
    if (!fs.existsSync(pkgJsonPath)) {
      continue;
    }
    try {
      const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
      manifests.set(pkg, {
        name: pkgJson.name ?? `@angular-helpers/${pkg}`,
        version: typeof pkgJson.version === 'string' ? pkgJson.version : null,
        exports: extractExportsSet(pkgJson.exports),
      });
    } catch {
      // Ignore unreadable package.json; handled elsewhere if needed.
    }
  }

  return manifests;
}

function extractPackageImportsFromMarkdown(body) {
  const seen = new Set();
  const imports = [];

  for (const fenceMatch of body.matchAll(CODE_FENCE_REGEX)) {
    const code = fenceMatch[1] ?? '';
    for (const importMatch of code.matchAll(PACKAGE_IMPORT_SPECIFIER_REGEX)) {
      const specifier = importMatch[1];
      const pkg = importMatch[2];
      const rawSubpath = importMatch[3];
      const subpath = rawSubpath ? `./${rawSubpath.replace(/^\/+|\/+$/g, '')}` : '.';

      if (seen.has(specifier)) continue;
      seen.add(specifier);
      imports.push({ specifier, pkg, subpath });
    }
  }

  return imports;
}

function validateLocalExportAndVersionParity({
  filePath,
  expectedPkg,
  frontmatter,
  body,
  localManifests,
  errors,
}) {
  if (!PUBLISHABLE_STATUSES.has(frontmatter.status)) {
    return;
  }

  const releaseVersion = parseReleaseVersion(frontmatter.release);
  if (frontmatter.release && !releaseVersion) {
    errors.push(
      `${filePath}: Frontmatter release "${frontmatter.release}" must start with a valid semver version (e.g. "22.9.0" or "22.9.0-router")`,
    );
  } else if (releaseVersion) {
    const ownManifest = localManifests.get(expectedPkg);
    if (ownManifest?.version && compareSemver(releaseVersion, ownManifest.version) > 0) {
      errors.push(
        `${filePath}: Frontmatter release "${frontmatter.release}" (version ${releaseVersion}) exceeds local libs/${expectedPkg}/package.json version "${ownManifest.version}"`,
      );
    }
  }

  const importedSpecifiers = extractPackageImportsFromMarkdown(body);
  for (const { specifier, pkg, subpath } of importedSpecifiers) {
    if (!PUBLISHED_PACKAGES.includes(pkg)) {
      continue;
    }
    const manifest = localManifests.get(pkg);
    if (!manifest) {
      continue;
    }
    if (!manifest.exports.has(subpath)) {
      errors.push(
        `${filePath}: Imports "${specifier}" (subpath "${subpath}") which is not declared in libs/${pkg}/package.json exports`,
      );
    }
  }
}

function validateDraftFile({
  filePath,
  expectedPkg,
  expectedRelease,
  expectedLang,
  repoRoot,
  packageRoutes,
  localManifests,
  blogDir,
  errors,
}) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const { frontmatter, body } = parseFrontmatter(raw);

  if (!frontmatter) {
    errors.push(`${filePath}: Missing YAML frontmatter block`);
    return null;
  }

  const requiredFields = [
    'package',
    'release',
    'lang',
    'title',
    'status',
    'target_url',
    'image',
    'tags',
  ];
  for (const field of requiredFields) {
    const value = frontmatter[field];
    const isEmpty =
      value === undefined || value === '' || (Array.isArray(value) && value.length === 0);
    if (isEmpty) {
      errors.push(`${filePath}: Missing required frontmatter field "${field}"`);
    }
  }

  if (frontmatter.package && !PUBLISHED_PACKAGES.includes(frontmatter.package)) {
    errors.push(
      `${filePath}: Invalid package "${frontmatter.package}". Must be one of: ${PUBLISHED_PACKAGES.join(', ')}`,
    );
  }

  if (frontmatter.package && frontmatter.package !== expectedPkg) {
    errors.push(
      `${filePath}: Frontmatter package "${frontmatter.package}" does not match directory "${expectedPkg}"`,
    );
  }

  const normalizedFolderRelease = expectedRelease.replace(/^v/, '');
  const normalizedFrontmatterRelease = String(frontmatter.release ?? '').replace(/^v/, '');
  if (frontmatter.release && normalizedFrontmatterRelease !== normalizedFolderRelease) {
    errors.push(
      `${filePath}: Frontmatter release "${frontmatter.release}" does not match directory "${expectedRelease}"`,
    );
  }

  if (frontmatter.lang && frontmatter.lang !== expectedLang) {
    errors.push(`${filePath}: Frontmatter lang "${frontmatter.lang}" must be "${expectedLang}"`);
  }

  if (frontmatter.status && !ALLOWED_STATUSES.has(frontmatter.status)) {
    errors.push(
      `${filePath}: Invalid status "${frontmatter.status}". Allowed: draft, ready, published`,
    );
  }

  if (frontmatter.target_url) {
    const targetUrl = String(frontmatter.target_url);
    validateUtmUrl(targetUrl, 'target_url', expectedLang, filePath, errors);
    validateTargetRoute(
      targetUrl,
      'target_url',
      expectedPkg,
      filePath,
      { packageRoutes, blogDir },
      errors,
    );
  }

  if (frontmatter.image) {
    const normalizedImage = normalizeImageAssetPath(frontmatter.image);
    if (
      !normalizedImage.startsWith(SPOTLIGHTS_DIR_PREFIX) ||
      !normalizedImage.endsWith('.png') ||
      normalizedImage.includes('..')
    ) {
      errors.push(
        `${filePath}: image "${frontmatter.image}" must point to a .png file under ${SPOTLIGHTS_DIR_PREFIX}`,
      );
    } else {
      const resolvedImagePath = path.resolve(repoRoot, normalizedImage);
      if (!fs.existsSync(resolvedImagePath)) {
        errors.push(`${filePath}: image asset not found at "${normalizedImage}"`);
      }

      if (frontmatter.target_url) {
        const siteInfo = extractNormalizedSitePath(String(frontmatter.target_url));
        const blogMatch = siteInfo?.isSiteUrl
          ? siteInfo.routePath?.match(/^\/blog\/([a-z0-9-]+)$/)
          : null;
        if (blogMatch) {
          const blogPostPath = path.join(blogDir, `${blogMatch[1]}.md`);
          if (fs.existsSync(blogPostPath)) {
            const blogFrontmatter = parseBlogFrontmatter(fs.readFileSync(blogPostPath, 'utf8'));
            if (blogFrontmatter.spotlightImage) {
              const expectedSpotlightSlug = normalizeSpotlightSlug(blogFrontmatter.spotlightImage);
              const expectedImage = `${SPOTLIGHTS_DIR_PREFIX}${expectedSpotlightSlug}.png`;
              if (normalizedImage !== expectedImage) {
                errors.push(
                  `${filePath}: image "${normalizedImage}" does not match target blog post "/blog/${blogMatch[1]}" spotlightImage "${expectedSpotlightSlug}" (expected "${expectedImage}")`,
                );
              }
            }
          }
        }
      }
    }
  }

  if (
    frontmatter.tags !== undefined &&
    (!Array.isArray(frontmatter.tags) || frontmatter.tags.length === 0)
  ) {
    errors.push(`${filePath}: tags must be a non-empty array`);
  }

  if (!body.trim()) {
    errors.push(`${filePath}: Draft body must not be empty`);
  }

  if (!/```[a-zA-Z0-9_-]*\r?\n[\s\S]*?```/.test(body)) {
    errors.push(`${filePath}: Draft must include at least one fenced code snippet`);
  }

  const bodyUrls = body.matchAll(/https:\/\/gaspar1992\.github\.io\/angular-helpers[^\s)'"`<>]*/g);
  for (const match of bodyUrls) {
    validateUtmUrl(match[0], `inline URL "${match[0]}"`, expectedLang, filePath, errors);
    validateTargetRoute(
      match[0],
      `inline URL "${match[0]}"`,
      expectedPkg,
      filePath,
      { packageRoutes, blogDir },
      errors,
    );
  }

  for (const { pattern, reason } of FORBIDDEN_PATTERNS) {
    if (pattern.test(raw)) {
      errors.push(`${filePath}: ${reason}`);
    }
  }

  const pkgRefMatches = raw.matchAll(/@angular-helpers\/([a-z0-9-]+)/g);
  for (const match of pkgRefMatches) {
    const referencedPkg = match[1];
    if (!PUBLISHED_PACKAGES.includes(referencedPkg)) {
      errors.push(
        `${filePath}: References unknown or unpublished package "@angular-helpers/${referencedPkg}"`,
      );
    }
  }

  for (const spamPattern of PROMOTIONAL_SPAM_PATTERNS) {
    if (spamPattern.test(body)) {
      errors.push(`${filePath}: Contains disallowed promotional/spam language (${spamPattern})`);
    }
  }

  validateLocalExportAndVersionParity({
    filePath,
    expectedPkg,
    frontmatter,
    body,
    localManifests,
    errors,
  });

  return frontmatter;
}

/**
 * Validates published package READMEs (`libs/<pkg>/README.md`) for canonical
 * docs/demo host URLs, `ng add @angular-helpers/<pkg>` commands, disallowed
 * experimental imports in TypeScript snippets, and optional TypeScript compilation.
 */
export function validatePackageReadmes({
  libsDir = path.resolve('libs'),
  packages = PUBLISHED_PACKAGES,
  checkTypeScript = false,
  repoRoot = process.cwd(),
} = {}) {
  const errors = [];
  let checkedReadmes = 0;
  let checkedSnippets = 0;

  for (const pkg of packages) {
    const readmePath = path.join(libsDir, pkg, 'README.md');
    if (!fs.existsSync(readmePath)) {
      errors.push(`${readmePath}: Missing package README.md`);
      continue;
    }

    checkedReadmes += 1;
    const content = fs.readFileSync(readmePath, 'utf8');

    if (MISSPELLED_HOST_PATTERN.test(content)) {
      errors.push(
        `${readmePath}: Contains misspelled host "gasparrv92.github.io" (expected "gaspar1992.github.io")`,
      );
    }

    for (const match of content.matchAll(GITHUB_IO_ANGULAR_HELPERS_URL_REGEX)) {
      const url = match[0];
      if (!url.startsWith(CANONICAL_DOCS_BASE_URL)) {
        errors.push(
          `${readmePath}: URL "${url}" must use exact canonical host "${CANONICAL_DOCS_BASE_URL}"`,
        );
      }
    }

    const docsUrlPattern = new RegExp(
      `https:\\/\\/gaspar1992\\.github\\.io\\/angular-helpers\\/docs\\/${pkg}(?:[/?#\\s)'"\\]]|$)`,
    );
    if (!docsUrlPattern.test(content)) {
      errors.push(`${readmePath}: Missing docs URL "${CANONICAL_DOCS_BASE_URL}docs/${pkg}"`);
    }

    const demoUrlPattern = /https:\/\/gaspar1992\.github\.io\/angular-helpers\/demo\/[a-z0-9-]+/;
    if (!demoUrlPattern.test(content)) {
      errors.push(`${readmePath}: Missing live demo URL under "${CANONICAL_DOCS_BASE_URL}demo/"`);
    }

    const expectedNgAdd = `ng add @angular-helpers/${pkg}`;
    if (!content.includes(expectedNgAdd)) {
      errors.push(`${readmePath}: Missing installation command "${expectedNgAdd}"`);
    }

    const snippets = extractTsSnippetsFromMarkdown(content, readmePath);
    for (const snippet of snippets) {
      for (const { pattern, reason } of FORBIDDEN_PATTERNS) {
        if (pattern.test(snippet.code)) {
          errors.push(`${readmePath} (snippet #${snippet.index}): ${reason}`);
        }
      }
    }
  }

  if (checkTypeScript) {
    const snippets = collectPackageReadmeSnippets({ libsDir, packages });
    const tsResult = typeCheckSnippets(snippets, { repoRoot });
    checkedSnippets = tsResult.checkedSnippets;
    errors.push(...tsResult.errors);
  }

  return {
    valid: errors.length === 0,
    errors,
    checkedReadmes,
    checkedSnippets,
  };
}

const SECONDARY_ENTRY_POINT_REGEX = /@angular-helpers\/([a-z0-9-]+\/[a-z0-9-]+)/g;

function normalizeSubpathExclusion(subpath) {
  const trimmed = String(subpath ?? '').trim();
  if (!trimmed) return '';
  return trimmed.startsWith('./') ? trimmed : `./${trimmed.replace(/^\/+/, '')}`;
}

function extractSecondaryEntryPointsForPackage(content, pkgName) {
  const found = new Set();
  const prefix = `${pkgName}/`;
  for (const match of content.matchAll(SECONDARY_ENTRY_POINT_REGEX)) {
    const entryPoint = match[1];
    if (entryPoint.startsWith(prefix)) {
      found.add(entryPoint);
    }
  }
  return found;
}

/**
 * Discovers public secondary entry points from `libs/<pkg>/package.json` `exports`
 * fields, skipping the root export (`.`) and any excluded internal or experimental
 * subpaths.
 */
export function discoverSecondaryEntryPoints({
  libsDir = path.resolve('libs'),
  packages = PUBLISHED_PACKAGES,
  excludedSubpaths = EXCLUDED_SECONDARY_SUBPATHS,
  excludedEntryPoints = EXCLUDED_SECONDARY_ENTRY_POINTS,
} = {}) {
  if (!fs.existsSync(libsDir)) {
    return [];
  }

  const excludedSubpathSet = new Set(
    excludedSubpaths.map(normalizeSubpathExclusion).filter(Boolean),
  );
  const excludedEntryPointSet = new Set(
    excludedEntryPoints.map((entry) => normalizePackageIdentifier(entry)).filter(Boolean),
  );

  const discovered = new Set();

  for (const pkg of packages) {
    const pkgJsonPath = path.join(libsDir, pkg, 'package.json');
    if (!fs.existsSync(pkgJsonPath)) {
      continue;
    }

    let pkgJson;
    try {
      pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
    } catch {
      continue;
    }

    const exportsField = pkgJson?.exports;
    if (!exportsField || typeof exportsField !== 'object' || Array.isArray(exportsField)) {
      continue;
    }

    for (const exportKey of Object.keys(exportsField)) {
      if (exportKey === '.' || !exportKey.startsWith('./')) {
        continue;
      }

      if (excludedSubpathSet.has(exportKey)) {
        continue;
      }

      const subpath = exportKey.slice(2);
      if (!subpath || subpath.includes('*')) {
        continue;
      }

      const entryPoint = `${pkg}/${subpath}`;
      if (excludedEntryPointSet.has(entryPoint)) {
        continue;
      }

      discovered.add(entryPoint);
    }
  }

  return Array.from(discovered).sort();
}

function resolveTargetPackages(targetPackage) {
  if (targetPackage === 'all') {
    return {
      valid: true,
      isAll: true,
      packages: PUBLISHED_PACKAGES,
      set: new Set(PUBLISHED_PACKAGES),
    };
  }

  const packages = String(targetPackage ?? '')
    .split(',')
    .map((pkg) => pkg.trim())
    .filter(Boolean);

  if (packages.length === 0 || packages.some((pkg) => !PUBLISHED_PACKAGES.includes(pkg))) {
    return { valid: false, isAll: false, packages: [], set: new Set() };
  }

  const uniquePackages = Array.from(new Set(packages));
  return {
    valid: true,
    isAll: false,
    packages: uniquePackages,
    set: new Set(uniquePackages),
  };
}

/**
 * Validates the bilingual LinkedIn content bank at `rootDir`.
 */
export function validateContentBank({
  rootDir = path.resolve('docs/social/linkedin'),
  repoRoot = process.cwd(),
  targetPackage = 'all',
  requireAllPackages = false,
  requireLatestMinor = false,
  checkTypeScript = true,
  includeCards = false,
  includeBlogs = false,
  includePackageReadmes = false,
  includeRootReadmes = includePackageReadmes,
  libsDir = path.resolve(repoRoot, 'libs'),
  blogDir = path.resolve('apps/web/public/content/blog'),
  blogMinPublishedAt = DEFAULT_BLOG_MIN_PUBLISHED_AT,
  cards = CARDS,
  excludedSecondarySubpaths = EXCLUDED_SECONDARY_SUBPATHS,
  excludedSecondaryEntryPoints = EXCLUDED_SECONDARY_ENTRY_POINTS,
} = {}) {
  const errors = [];
  const warnings = [];
  const coveredPackages = new Set();
  const coveredSecondaryEntryPoints = new Set();
  const latestDraftVersions = new Map();
  const packageRoutes = loadPackageRoutes(repoRoot);
  const localManifests = loadLocalPackageManifests(libsDir);
  let checkedPairs = 0;
  let checkedSnippets = 0;

  const targetPackages = resolveTargetPackages(targetPackage);
  if (!targetPackages.valid) {
    errors.push(
      `Invalid target package "${targetPackage}". Allowed: all, ${PUBLISHED_PACKAGES.join(', ')}`,
    );
    return {
      valid: false,
      errors,
      warnings,
      checkedPairs,
      coveredPackages: [],
      coveredSecondaryEntryPoints: [],
      latestDraftVersions: {},
      checkedSnippets,
    };
  }

  if (!fs.existsSync(rootDir)) {
    errors.push(`Content bank directory not found: ${rootDir}`);
    return {
      valid: false,
      errors,
      warnings,
      checkedPairs,
      coveredPackages: [],
      coveredSecondaryEntryPoints: [],
      latestDraftVersions: {},
      checkedSnippets,
    };
  }

  const pkgEntries = fs
    .readdirSync(rootDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory());

  for (const pkgEntry of pkgEntries) {
    const pkgName = pkgEntry.name;
    if (!PUBLISHED_PACKAGES.includes(pkgName)) {
      errors.push(
        `${path.join(rootDir, pkgName)}: Directory "${pkgName}" is not one of the ${PUBLISHED_PACKAGES.length} published packages`,
      );
      continue;
    }

    const pkgDir = path.join(rootDir, pkgName);
    const releaseEntries = fs
      .readdirSync(pkgDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory());

    if (releaseEntries.length === 0) {
      errors.push(`${pkgDir}: Package directory has no versioned release folders`);
      continue;
    }

    for (const relEntry of releaseEntries) {
      const releaseDir = path.join(pkgDir, relEntry.name);
      const enPath = path.join(releaseDir, 'en.md');
      const esPath = path.join(releaseDir, 'es.md');

      const hasEn = fs.existsSync(enPath);
      const hasEs = fs.existsSync(esPath);

      if (!hasEn) {
        errors.push(`${releaseDir}: Missing English draft (en.md)`);
      }
      if (!hasEs) {
        errors.push(`${releaseDir}: Missing Spanish draft (es.md)`);
      }

      if (!hasEn || !hasEs) {
        continue;
      }

      const enMeta = validateDraftFile({
        filePath: enPath,
        expectedPkg: pkgName,
        expectedRelease: relEntry.name,
        expectedLang: 'en',
        repoRoot,
        packageRoutes,
        localManifests,
        blogDir,
        errors,
      });

      const esMeta = validateDraftFile({
        filePath: esPath,
        expectedPkg: pkgName,
        expectedRelease: relEntry.name,
        expectedLang: 'es',
        repoRoot,
        packageRoutes,
        localManifests,
        blogDir,
        errors,
      });

      if (enMeta && esMeta) {
        if (enMeta.package !== esMeta.package) {
          errors.push(`${releaseDir}: Package mismatch between en.md and es.md`);
        }
        if (enMeta.release !== esMeta.release) {
          errors.push(`${releaseDir}: Release mismatch between en.md and es.md`);
        }
        if (enMeta.target_url && esMeta.target_url) {
          const enSite = extractNormalizedSitePath(String(enMeta.target_url));
          const esSite = extractNormalizedSitePath(String(esMeta.target_url));
          if (enSite?.routePath && esSite?.routePath && enSite.routePath !== esSite.routePath) {
            errors.push(
              `${releaseDir}: Target URL path mismatch between en.md ("${enSite.routePath}") and es.md ("${esSite.routePath}")`,
            );
          }
        }
        if (enMeta.image && esMeta.image) {
          const enImage = normalizeImageAssetPath(enMeta.image);
          const esImage = normalizeImageAssetPath(esMeta.image);
          if (enImage !== esImage) {
            errors.push(
              `${releaseDir}: Image mismatch between en.md ("${enImage}") and es.md ("${esImage}")`,
            );
          }
        }
      }

      checkedPairs += 1;
      coveredPackages.add(pkgName);
      const pairReleaseVersion =
        parseReleaseVersion(enMeta?.release) ??
        parseReleaseVersion(esMeta?.release) ??
        parseReleaseVersion(relEntry.name);
      recordHighestVersion(latestDraftVersions, pkgName, pairReleaseVersion);

      const enSecondary = extractSecondaryEntryPointsForPackage(
        fs.readFileSync(enPath, 'utf8'),
        pkgName,
      );
      const esSecondary = extractSecondaryEntryPointsForPackage(
        fs.readFileSync(esPath, 'utf8'),
        pkgName,
      );
      for (const entryPoint of enSecondary) {
        if (esSecondary.has(entryPoint)) {
          coveredSecondaryEntryPoints.add(entryPoint);
        }
      }
    }
  }

  if (!targetPackages.isAll) {
    for (const pkg of targetPackages.packages) {
      if (!coveredPackages.has(pkg)) {
        errors.push(
          `Target package "${pkg}" has no valid bilingual LinkedIn draft pair in ${rootDir}`,
        );
      }
    }
  } else if (requireAllPackages) {
    for (const pkg of PUBLISHED_PACKAGES) {
      if (!coveredPackages.has(pkg)) {
        errors.push(`Published package "${pkg}" is missing a bilingual LinkedIn draft pair`);
      }
    }

    const requiredSecondaryEntryPoints = discoverSecondaryEntryPoints({
      libsDir,
      packages: PUBLISHED_PACKAGES,
      excludedSubpaths: excludedSecondarySubpaths,
      excludedEntryPoints: excludedSecondaryEntryPoints,
    });
    for (const entryPoint of requiredSecondaryEntryPoints) {
      if (!coveredSecondaryEntryPoints.has(entryPoint)) {
        errors.push(
          `Published secondary entry point "@angular-helpers/${entryPoint}" is missing bilingual LinkedIn draft coverage`,
        );
      }
    }
  }

  if (requireLatestMinor) {
    for (const pkg of targetPackages.packages) {
      const manifest = localManifests.get(pkg);
      if (!manifest?.version) {
        continue;
      }
      evaluateVersionFreshness({
        pkgName: pkg,
        latestDraftVersion: latestDraftVersions.get(pkg) ?? null,
        targetVersion: manifest.version,
        sourceLabel: `libs/${pkg}/package.json`,
        errors,
        warnings,
      });
    }
  }

  if (includePackageReadmes) {
    const readmeResult = validatePackageReadmes({
      libsDir,
      checkTypeScript: false,
    });
    errors.push(...readmeResult.errors);
  }

  if (checkTypeScript) {
    const socialSnippets = [...collectLinkedInSnippets(rootDir)];
    if (includeCards) {
      socialSnippets.push(...collectCardSnippets(cards));
    }
    if (includeBlogs) {
      socialSnippets.push(...collectBlogSnippets({ blogDir, minPublishedAt: blogMinPublishedAt }));
    }

    const socialResult = typeCheckSnippets(socialSnippets, {
      repoRoot,
      useAngularCompiler: false,
      verbatimModuleSyntax: false,
    });
    checkedSnippets += socialResult.checkedSnippets;
    errors.push(...socialResult.errors);

    const readmeSnippets = [];
    if (includeRootReadmes) {
      readmeSnippets.push(...collectRootReadmeSnippets({ repoRoot }));
    }
    if (includePackageReadmes) {
      readmeSnippets.push(...collectPackageReadmeSnippets({ libsDir }));
    }

    if (readmeSnippets.length > 0) {
      const readmeTsResult = typeCheckSnippets(readmeSnippets, { repoRoot });
      checkedSnippets += readmeTsResult.checkedSnippets;
      errors.push(...readmeTsResult.errors);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    checkedPairs,
    coveredPackages: Array.from(coveredPackages),
    coveredSecondaryEntryPoints: Array.from(coveredSecondaryEntryPoints).sort(),
    latestDraftVersions: Object.fromEntries(latestDraftVersions),
    checkedSnippets,
  };
}

async function fetchNpmManifest({
  pkgName,
  version,
  registryUrl,
  fetchImpl,
  retries = 0,
  retryDelayMs = 3000,
}) {
  const base = registryUrl.replace(/\/+$/, '');
  const url = `${base}/@angular-helpers/${pkgName}/${encodeURIComponent(version)}`;
  let lastResult = { ok: false, status: 0, error: 'Unknown npm registry error', manifest: null };

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        headers: { accept: 'application/json' },
      });
      if (response.ok) {
        const manifest = await response.json();
        return { ok: true, status: response.status, error: null, manifest };
      }
      lastResult = {
        ok: false,
        status: response.status,
        error: `HTTP ${response.status}`,
        manifest: null,
      };
    } catch (err) {
      lastResult = {
        ok: false,
        status: 0,
        error: err instanceof Error ? err.message : String(err),
        manifest: null,
      };
    }

    if (attempt < retries && retryDelayMs > 0) {
      await new Promise((resolve) => {
        setTimeout(resolve, retryDelayMs);
      });
    }
  }

  return lastResult;
}

/**
 * Verifies live npm registry parity for all `status: ready` and `status: published`
 * LinkedIn drafts: confirms each promoted package version exists on npm and that
 * every imported `@angular-helpers/*` subpath is present in the published manifest `exports`.
 *
 * When `publishedOnly` is true, drafts whose semver matches an unpublished local
 * `libs/<pkg>/package.json` version (HTTP 404 on npm) are skipped, while all
 * already-published or historical versions are strictly verified against npm.
 */
export async function validateNpmRegistryParity({
  rootDir = path.resolve('docs/social/linkedin'),
  libsDir = path.resolve('libs'),
  targetPackage = 'all',
  requireLatestMinor = false,
  registryUrl = DEFAULT_NPM_REGISTRY_URL,
  fetchImpl = globalThis.fetch,
  retries = 0,
  retryDelayMs = 3000,
  publishedOnly = false,
} = {}) {
  const errors = [];
  const warnings = [];
  let skippedUnpublishedDrafts = 0;

  const targetPackages = resolveTargetPackages(targetPackage);
  if (!targetPackages.valid) {
    errors.push(
      `Invalid target package "${targetPackage}". Allowed: all, ${PUBLISHED_PACKAGES.join(', ')}`,
    );
    return { valid: false, errors, warnings, checkedManifests: 0, skippedUnpublishedDrafts };
  }

  if (!fs.existsSync(rootDir)) {
    errors.push(`Content bank directory not found: ${rootDir}`);
    return { valid: false, errors, warnings, checkedManifests: 0, skippedUnpublishedDrafts };
  }

  const localManifests = loadLocalPackageManifests(libsDir);
  const manifestCache = new Map();
  const latestPublishableDraftVersions = new Map();

  const getManifest = (pkgName, version) => {
    const cacheKey = `${pkgName}@${version}`;
    if (!manifestCache.has(cacheKey)) {
      manifestCache.set(
        cacheKey,
        fetchNpmManifest({
          pkgName,
          version,
          registryUrl,
          fetchImpl,
          retries,
          retryDelayMs,
        }),
      );
    }
    return manifestCache.get(cacheKey);
  };

  const pkgEntries = fs
    .readdirSync(rootDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && PUBLISHED_PACKAGES.includes(entry.name))
    .filter((entry) => targetPackages.isAll || targetPackages.set.has(entry.name));

  for (const pkgEntry of pkgEntries) {
    const pkgName = pkgEntry.name;
    const pkgDir = path.join(rootDir, pkgName);
    const releaseEntries = fs
      .readdirSync(pkgDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory());

    for (const relEntry of releaseEntries) {
      const releaseDir = path.join(pkgDir, relEntry.name);
      const publishableLangVersions = new Map();
      for (const langFile of ['en.md', 'es.md']) {
        const filePath = path.join(releaseDir, langFile);
        if (!fs.existsSync(filePath)) continue;

        const raw = fs.readFileSync(filePath, 'utf8');
        const { frontmatter, body } = parseFrontmatter(raw);
        if (!frontmatter || !PUBLISHABLE_STATUSES.has(frontmatter.status)) {
          continue;
        }

        const releaseVersion = parseReleaseVersion(frontmatter.release);
        if (!releaseVersion) {
          errors.push(
            `${filePath}: Cannot verify npm parity because frontmatter release "${frontmatter.release}" is not a valid semver version`,
          );
          continue;
        }

        publishableLangVersions.set(langFile, releaseVersion);

        const localVersion = localManifests.get(pkgName)?.version ?? null;
        const ownResult = await getManifest(pkgName, releaseVersion);
        if (!ownResult.ok) {
          if (publishedOnly && ownResult.status === 404 && localVersion === releaseVersion) {
            skippedUnpublishedDrafts += 1;
            continue;
          }
          errors.push(
            `${filePath}: Promoted version "@angular-helpers/${pkgName}@${releaseVersion}" is not published on npm (${ownResult.error})`,
          );
          continue;
        }

        const ownPublishedExports = extractExportsSet(ownResult.manifest?.exports);
        const importedSpecifiers = extractPackageImportsFromMarkdown(body);

        for (const { specifier, pkg: importedPkg, subpath } of importedSpecifiers) {
          if (!PUBLISHED_PACKAGES.includes(importedPkg)) {
            continue;
          }

          if (importedPkg === pkgName) {
            if (!ownPublishedExports.has(subpath)) {
              errors.push(
                `${filePath}: Imports "${specifier}" (subpath "${subpath}") which is missing from published npm manifest "@angular-helpers/${pkgName}@${releaseVersion}"`,
              );
            }
          } else {
            const otherLocalVersion = localManifests.get(importedPkg)?.version ?? null;
            const otherVersion = otherLocalVersion ?? 'latest';
            const otherResult = await getManifest(importedPkg, otherVersion);
            if (!otherResult.ok) {
              if (
                publishedOnly &&
                otherResult.status === 404 &&
                otherLocalVersion === otherVersion
              ) {
                continue;
              }
              errors.push(
                `${filePath}: Imported package "@angular-helpers/${importedPkg}@${otherVersion}" is not published on npm (${otherResult.error})`,
              );
              continue;
            }
            const otherPublishedExports = extractExportsSet(otherResult.manifest?.exports);
            if (!otherPublishedExports.has(subpath)) {
              errors.push(
                `${filePath}: Imports "${specifier}" (subpath "${subpath}") which is missing from published npm manifest "@angular-helpers/${importedPkg}@${otherVersion}"`,
              );
            }
          }
        }
      }
      if (publishableLangVersions.has('en.md') && publishableLangVersions.has('es.md')) {
        recordHighestVersion(
          latestPublishableDraftVersions,
          pkgName,
          publishableLangVersions.get('en.md'),
        );
      }
    }
  }

  if (requireLatestMinor) {
    for (const pkgName of targetPackages.packages) {
      const latestResult = await getManifest(pkgName, 'latest');
      if (!latestResult.ok) {
        errors.push(
          `Failed to fetch npm dist-tags.latest for "@angular-helpers/${pkgName}" (${latestResult.error})`,
        );
        continue;
      }

      const latestNpmVersion =
        latestResult.manifest?.['dist-tags']?.latest ?? latestResult.manifest?.version;
      evaluateVersionFreshness({
        pkgName,
        latestDraftVersion: latestPublishableDraftVersions.get(pkgName) ?? null,
        targetVersion: latestNpmVersion,
        sourceLabel: 'npm dist-tags.latest',
        errors,
        warnings,
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    checkedManifests: manifestCache.size,
    skippedUnpublishedDrafts,
  };
}

function parseCliArgs(argv) {
  const args = {
    rootDir: path.resolve('docs/social/linkedin'),
    targetPackage: 'all',
    requireAllPackages: false,
    requireLatestMinor: false,
    includeCards: true,
    includeBlogs: true,
    includePackageReadmes: true,
    checkNpm: false,
    checkNpmPublished: false,
    npmRetries: 0,
    registryUrl: DEFAULT_NPM_REGISTRY_URL,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--dir' && argv[i + 1]) {
      args.rootDir = path.resolve(argv[i + 1]);
      i += 1;
    } else if (token === '--package' && argv[i + 1]) {
      args.targetPackage = argv[i + 1];
      i += 1;
    } else if (token === '--require-all-packages') {
      args.requireAllPackages = true;
    } else if (token === '--require-latest-minor') {
      args.requireLatestMinor = true;
    } else if (token === '--linkedin-only') {
      args.includeCards = false;
      args.includeBlogs = false;
      args.includePackageReadmes = false;
    } else if (token === '--check-npm') {
      args.checkNpm = true;
    } else if (token === '--check-npm-published') {
      args.checkNpmPublished = true;
    } else if (token === '--npm-retries' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1], 10);
      args.npmRetries = Number.isNaN(parsed) || parsed < 0 ? 0 : parsed;
      i += 1;
    } else if (token === '--registry' && argv[i + 1]) {
      args.registryUrl = argv[i + 1];
      i += 1;
    }
  }

  return args;
}

const isDirectExecution =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  const options = parseCliArgs(process.argv.slice(2));
  const result = validateContentBank(options);
  const allErrors = [...result.errors];
  const allWarnings = [...result.warnings];
  let checkedManifests = 0;
  let skippedUnpublishedDrafts = 0;
  const shouldCheckNpm = options.checkNpm || options.checkNpmPublished;

  if (shouldCheckNpm) {
    const npmResult = await validateNpmRegistryParity({
      rootDir: options.rootDir,
      targetPackage: options.targetPackage,
      requireLatestMinor: options.requireLatestMinor,
      registryUrl: options.registryUrl,
      retries: options.npmRetries,
      publishedOnly: !options.checkNpm && options.checkNpmPublished,
    });
    allErrors.push(...npmResult.errors);
    allWarnings.push(...npmResult.warnings);
    checkedManifests = npmResult.checkedManifests;
    skippedUnpublishedDrafts = npmResult.skippedUnpublishedDrafts;
  }

  if (allWarnings.length > 0) {
    console.warn(`⚠️ LinkedIn content bank warnings (${allWarnings.length}):`);
    for (const warning of allWarnings) {
      console.warn(`  - ${warning}`);
      if (process.env.GITHUB_ACTIONS === 'true') {
        console.warn(`::warning::${warning}`);
      }
    }
  }

  if (allErrors.length === 0) {
    const skippedSummary =
      skippedUnpublishedDrafts > 0
        ? `, ${skippedUnpublishedDrafts} unpublished local draft(s) skipped`
        : '';
    const npmSummary = shouldCheckNpm
      ? `, ${checkedManifests} npm manifests verified${skippedSummary}`
      : '';
    const warningSummary = allWarnings.length > 0 ? `, ${allWarnings.length} warning(s)` : '';
    console.log(
      `✅ LinkedIn content bank validation passed (${result.checkedPairs} bilingual pairs across ${result.coveredPackages.length} packages, ${result.checkedSnippets} TypeScript snippets compiled${npmSummary}${warningSummary}).`,
    );
    process.exit(0);
  } else {
    console.error(
      `❌ LinkedIn content bank validation failed with ${allErrors.length} error(s):\n`,
    );
    for (const err of allErrors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
}
