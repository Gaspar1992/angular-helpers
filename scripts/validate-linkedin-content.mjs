#!/usr/bin/env node
/**
 * Bilingual LinkedIn Content Bank Validator
 *
 * Verifies:
 * 1. Bilingual pair completeness (en.md + es.md in every <package>/<release>/ directory)
 * 2. Frontmatter schema and cross-pair metadata consistency
 * 3. Stable-API compliance (rejects @angular-helpers/browser-web-apis/experimental,
 *    unpublished @angular-helpers/schematics, and unknown @angular-helpers/* packages)
 * 4. Educational content guardrails (non-empty body, code snippet, no promotional spam)
 * 5. Package coverage for release targets (--package <pkg> or --require-all-packages)
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CARDS } from './generate-social-code-cards.mjs';
import {
  DEFAULT_BLOG_MIN_PUBLISHED_AT,
  collectBlogSnippets,
  collectCardSnippets,
  collectLinkedInSnippets,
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
]);

const ALLOWED_STATUSES = new Set(['draft', 'ready', 'published']);

const FORBIDDEN_PATTERNS = [
  {
    pattern: /@angular-helpers\/browser-web-apis\/experimental\b/,
    reason:
      'References excluded experimental entry point "@angular-helpers/browser-web-apis/experimental"',
  },
  {
    pattern: /@angular-helpers\/schematics\b/,
    reason: 'References unpublished private package "@angular-helpers/schematics"',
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

function validateDraftFile({ filePath, expectedPkg, expectedRelease, expectedLang, errors }) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const { frontmatter, body } = parseFrontmatter(raw);

  if (!frontmatter) {
    errors.push(`${filePath}: Missing YAML frontmatter block`);
    return null;
  }

  const requiredFields = ['package', 'release', 'lang', 'title', 'status', 'target_url', 'tags'];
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

  if (frontmatter.target_url && !String(frontmatter.target_url).startsWith('https://')) {
    errors.push(`${filePath}: target_url must be a valid https:// URL`);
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

  for (const { pattern, reason } of FORBIDDEN_PATTERNS) {
    if (pattern.test(raw)) {
      errors.push(`${filePath}: ${reason}`);
    }
  }

  const pkgRefMatches = raw.matchAll(/@angular-helpers\/([a-z0-9-]+)/g);
  for (const match of pkgRefMatches) {
    const referencedPkg = match[1];
    if (referencedPkg === 'schematics') continue; // already reported by FORBIDDEN_PATTERNS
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

  return frontmatter;
}

/**
 * Validates the bilingual LinkedIn content bank at `rootDir`.
 */
export function validateContentBank({
  rootDir = path.resolve('docs/social/linkedin'),
  targetPackage = 'all',
  requireAllPackages = false,
  checkTypeScript = true,
  includeCards = false,
  includeBlogs = false,
  blogDir = path.resolve('apps/web/public/content/blog'),
  blogMinPublishedAt = DEFAULT_BLOG_MIN_PUBLISHED_AT,
  cards = CARDS,
} = {}) {
  const errors = [];
  const coveredPackages = new Set();
  let checkedPairs = 0;
  let checkedSnippets = 0;

  if (targetPackage !== 'all' && !PUBLISHED_PACKAGES.includes(targetPackage)) {
    errors.push(
      `Invalid target package "${targetPackage}". Allowed: all, ${PUBLISHED_PACKAGES.join(', ')}`,
    );
    return { valid: false, errors, checkedPairs, coveredPackages: [], checkedSnippets };
  }

  if (!fs.existsSync(rootDir)) {
    errors.push(`Content bank directory not found: ${rootDir}`);
    return { valid: false, errors, checkedPairs, coveredPackages: [], checkedSnippets };
  }

  const pkgEntries = fs
    .readdirSync(rootDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory());

  for (const pkgEntry of pkgEntries) {
    const pkgName = pkgEntry.name;
    if (!PUBLISHED_PACKAGES.includes(pkgName)) {
      errors.push(
        `${path.join(rootDir, pkgName)}: Directory "${pkgName}" is not one of the 8 published packages`,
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
        errors,
      });

      const esMeta = validateDraftFile({
        filePath: esPath,
        expectedPkg: pkgName,
        expectedRelease: relEntry.name,
        expectedLang: 'es',
        errors,
      });

      if (enMeta && esMeta) {
        if (enMeta.package !== esMeta.package) {
          errors.push(`${releaseDir}: Package mismatch between en.md and es.md`);
        }
        if (enMeta.release !== esMeta.release) {
          errors.push(`${releaseDir}: Release mismatch between en.md and es.md`);
        }
      }

      checkedPairs += 1;
      coveredPackages.add(pkgName);
    }
  }

  if (targetPackage !== 'all') {
    if (!coveredPackages.has(targetPackage)) {
      errors.push(
        `Target package "${targetPackage}" has no valid bilingual LinkedIn draft pair in ${rootDir}`,
      );
    }
  } else if (requireAllPackages) {
    for (const pkg of PUBLISHED_PACKAGES) {
      if (!coveredPackages.has(pkg)) {
        errors.push(`Published package "${pkg}" is missing a bilingual LinkedIn draft pair`);
      }
    }
  }

  if (checkTypeScript) {
    const snippets = [...collectLinkedInSnippets(rootDir)];
    if (includeCards) {
      snippets.push(...collectCardSnippets(cards));
    }
    if (includeBlogs) {
      snippets.push(...collectBlogSnippets({ blogDir, minPublishedAt: blogMinPublishedAt }));
    }

    const tsResult = typeCheckSnippets(snippets);
    checkedSnippets = tsResult.checkedSnippets;
    errors.push(...tsResult.errors);
  }

  return {
    valid: errors.length === 0,
    errors,
    checkedPairs,
    coveredPackages: Array.from(coveredPackages),
    checkedSnippets,
  };
}

function parseCliArgs(argv) {
  const args = {
    rootDir: path.resolve('docs/social/linkedin'),
    targetPackage: 'all',
    requireAllPackages: false,
    includeCards: true,
    includeBlogs: true,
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
    } else if (token === '--linkedin-only') {
      args.includeCards = false;
      args.includeBlogs = false;
    }
  }

  return args;
}

const isDirectExecution =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  const options = parseCliArgs(process.argv.slice(2));
  const result = validateContentBank(options);

  if (result.valid) {
    console.log(
      `✅ LinkedIn content bank validation passed (${result.checkedPairs} bilingual pairs across ${result.coveredPackages.length} packages, ${result.checkedSnippets} TypeScript snippets compiled).`,
    );
    process.exit(0);
  } else {
    console.error(
      `❌ LinkedIn content bank validation failed with ${result.errors.length} error(s):\n`,
    );
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
}
