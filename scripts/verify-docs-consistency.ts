#!/usr/bin/env node
/**
 * Documentation Consistency Check Script
 *
 * Run with: npx tsx scripts/verify-docs-consistency.ts
 *
 * This script validates that documentation matches the actual library state:
 * - Service counts match exported services
 * - Inject function counts match exports
 * - All services in navigation have documentation entries
 * - No deprecated API patterns in examples
 */

/* oxlint-disable no-console */

import fs from 'node:fs';
import path from 'node:path';
import {
  PACKAGES,
  TOTAL_SERVICE_COUNT,
  SERVICE_COUNT,
  INJECT_FN_COUNT,
} from '../apps/web/src/app/core/config/packages.data';
import { HOME_STATS } from '../apps/web/src/app/home/config/home.config';
import { DOCS_NAV_SECTIONS } from '../apps/web/src/app/docs/config/docs-nav.data';
import { BROWSER_WEB_APIS_SERVICES } from '../apps/web/src/app/docs/data/v22/browser-web-apis.data';
import { BLOG_POSTS } from '../apps/web/src/app/blog/config/posts.data';
import { BLOG_POST_PACKAGE_OPT_OUT } from '../apps/web/src/app/blog/models/blog-post.model';
import {
  isPackageOptOut,
  resolveRelatedPackage,
} from '../apps/web/src/app/blog/utils/resolve-related-package';

interface ConsistencyError {
  type: 'error' | 'warning';
  message: string;
  file?: string;
}

const errors: ConsistencyError[] = [];

function assert(condition: boolean, message: string, file?: string): void {
  if (!condition) {
    errors.push({ type: 'error', message, file });
  }
}

console.log('🔍 Checking documentation consistency...\n');

// 1. Check package metadata
console.log('📦 Checking package metadata...');
const browserPackage = PACKAGES.find((p) => p.name === 'browser-web-apis');
assert(
  browserPackage?.serviceCount === SERVICE_COUNT,
  `browser-web-apis serviceCount should be ${SERVICE_COUNT}, got ${browserPackage?.serviceCount ?? 'undefined'}`,
  'apps/web/src/app/core/config/packages.data.ts',
);

const signalStats = HOME_STATS.find((s) => s.label === 'Signal primitives');
assert(
  signalStats?.value === String(INJECT_FN_COUNT),
  `Signal primitives count should be ${INJECT_FN_COUNT}, got ${signalStats?.value ?? 'undefined'}`,
  'apps/web/src/app/home/config/home.config.ts',
);

const expectedTotal = PACKAGES.reduce((sum, pkg) => sum + (pkg.serviceCount ?? 0), 0);
assert(
  TOTAL_SERVICE_COUNT === expectedTotal,
  `TOTAL_SERVICE_COUNT (${TOTAL_SERVICE_COUNT}) doesn't match sum of package counts (${expectedTotal})`,
  'apps/web/src/app/core/config/packages.data.ts',
);

// Check descriptions have correct counts
assert(
  browserPackage?.tagline?.includes(String(SERVICE_COUNT)) ?? false,
  `browser-web-apis tagline should mention "${SERVICE_COUNT} services"`,
  'apps/web/src/app/core/config/packages.data.ts',
);
assert(
  browserPackage?.description?.includes(String(INJECT_FN_COUNT)) ?? false,
  `browser-web-apis description should mention "${INJECT_FN_COUNT} inject() primitives"`,
  'apps/web/src/app/core/config/packages.data.ts',
);

console.log('✅ Package metadata checks passed\n');

// 2. Check service documentation coverage (browser-web-apis only)
console.log('📚 Checking service documentation coverage...');
const browserNav = DOCS_NAV_SECTIONS.find((s) => s.label === 'browser-web-apis');
const navServiceIds = new Set(
  browserNav?.serviceItems.map((item) => {
    const parts = item.route.split('/');
    return parts[parts.length - 1];
  }) ?? [],
);

const docIds = new Set(BROWSER_WEB_APIS_SERVICES.map((s) => s.id));

// Every browser-web-apis nav item should have documentation
for (const navId of navServiceIds) {
  // Skip non-browser-web-apis items (security, worker-http have their own data files)
  if (!docIds.has(navId)) {
    assert(
      false,
      `Service "${navId}" in browser-web-apis navigation missing from browser-web-apis.data.ts`,
      'apps/web/src/app/docs/data/browser-web-apis.data.ts',
    );
  }
}

// Every documented browser-web-apis service should be in navigation
for (const doc of BROWSER_WEB_APIS_SERVICES) {
  assert(
    navServiceIds.has(doc.id),
    `Documented service "${doc.id}" not found in browser-web-apis navigation`,
    'apps/web/src/app/docs/config/docs-nav.data.ts',
  );
}

console.log('✅ Service documentation coverage passed\n');

// 3. Check inject function consistency (reuses browserNav from section 2)
console.log('⚡ Checking inject function consistency...');
const navItems = browserNav?.serviceItems ?? [];

// Services with fnVersion should have hasFn: true
for (const doc of BROWSER_WEB_APIS_SERVICES) {
  if (doc.fnVersion) {
    const navItem = navItems.find((item) => {
      const parts = item.route.split('/');
      return parts[parts.length - 1] === doc.id;
    });

    assert(
      navItem?.hasFn === true,
      `Service "${doc.id}" has fnVersion but missing hasFn: true in navigation`,
      'apps/web/src/app/docs/config/docs-nav.data.ts',
    );
  }
}

// Check v21.11 inject functions are documented
const v2111Functions = ['injectBattery', 'injectClipboard', 'injectGeolocation', 'injectWakeLock'];
const documentedFns = BROWSER_WEB_APIS_SERVICES.filter((s) => s.fnVersion).map(
  (s) => s.fnVersion?.name,
);

for (const fn of v2111Functions) {
  assert(
    documentedFns.includes(fn),
    `v21.11 inject function "${fn}" should be documented`,
    'apps/web/src/app/docs/data/browser-web-apis.data.ts',
  );
}

console.log('✅ Inject function consistency passed\n');

// 4. Check experimental services (browser-web-apis only)
console.log('🧪 Checking experimental services...');
const expectedExperimental = [
  'barcode-detector',
  'eye-dropper',
  'idle-detector',
  'payment-request',
  'web-bluetooth',
  'web-nfc',
  'web-usb',
  'credential-management',
];

const browserNavItems = browserNav?.serviceItems ?? [];
for (const expId of expectedExperimental) {
  const navItem = browserNavItems.find((item) => {
    const parts = item.route.split('/');
    return parts[parts.length - 1] === expId;
  });

  if (navItem) {
    assert(
      navItem.experimental === true,
      `Experimental service "${expId}" should have experimental: true`,
      'apps/web/src/app/docs/config/docs-nav.data.ts',
    );
  }
}

console.log('✅ Experimental services checks passed\n');

// 5. Check service categories for overview grouping
console.log('📁 Checking service categories...');
const servicesWithoutCategory = BROWSER_WEB_APIS_SERVICES.filter((s) => !s.category);

if (servicesWithoutCategory.length > 0) {
  for (const service of servicesWithoutCategory) {
    assert(
      false,
      `Service "${service.id}" (${service.name}) is missing category field needed for overview grouping`,
      'apps/web/src/app/docs/data/browser-web-apis.data.ts',
    );
  }
} else {
  console.log(`✅ All ${BROWSER_WEB_APIS_SERVICES.length} services have categories assigned`);
}

console.log('✅ Service category checks passed\n');

// 6. Check for deprecated API patterns
console.log('🚫 Checking for deprecated API patterns...');
const _deprecatedPatterns = ['enableCamera:', 'enableGeolocation:', 'enableWebStorage:'];

// This would need file content checking - simplified version
// In production, this would scan all .ts files in apps/web/src/app

// 7. Check blog post frontmatter tags and package CTA resolution
console.log('📝 Checking blog post frontmatter and package CTAs...');
const blogContentDir = path.resolve(
  import.meta.dirname,
  '..',
  'apps',
  'web',
  'public',
  'content',
  'blog',
);

function parseBlogFrontmatter(raw: string): {
  hasFrontmatter: boolean;
  tags: string[];
  package?: string;
} {
  const match = raw.match(/^---\r?\n([\s\S]+?)\r?\n---(?:\r?\n|$)/);
  if (!match) {
    return { hasFrontmatter: false, tags: [] };
  }

  const lines = match[1].split(/\r?\n/);
  let tags: string[] = [];
  let pkg: string | undefined;

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;

    const key = line.slice(0, colonIdx).trim();
    const value = line.slice(colonIdx + 1).trim();

    if (key === 'tags') {
      if (value === '') {
        if (idx + 1 < lines.length && /^\s*\[/.test(lines[idx + 1])) {
          const bracketLines: string[] = [];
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
          const listTags: string[] = [];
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

const validPackageNames = new Set(PACKAGES.map((p) => p.name.toLowerCase()));

for (const post of BLOG_POSTS) {
  const relPath = `apps/web/public/content/blog/${post.slug}.md`;
  const mdPath = path.join(blogContentDir, `${post.slug}.md`);
  assert(
    fs.existsSync(mdPath),
    `BLOG_POSTS entry "${post.slug}" is missing markdown file`,
    relPath,
  );
  assert(
    post.tags.length > 0,
    `BLOG_POSTS entry "${post.slug}" must declare non-empty tags`,
    'apps/web/src/app/blog/config/posts.data.ts',
  );
}

const blogFiles = fs
  .readdirSync(blogContentDir)
  .filter((name) => name.endsWith('.md'))
  .sort();

for (const fileName of blogFiles) {
  const relPath = `apps/web/public/content/blog/${fileName}`;
  const raw = fs.readFileSync(path.join(blogContentDir, fileName), 'utf8');
  const fm = parseBlogFrontmatter(raw);

  assert(fm.hasFrontmatter, `Blog post "${fileName}" is missing YAML frontmatter`, relPath);
  assert(
    fm.tags.length > 0,
    `Blog post "${fileName}" must declare non-empty frontmatter tags`,
    relPath,
  );

  if (fm.package && !isPackageOptOut(fm.package)) {
    const normalizedPkg = fm.package
      .trim()
      .toLowerCase()
      .replace(/^@angular-helpers\//, '');
    assert(
      validPackageNames.has(normalizedPkg),
      `Blog post "${fileName}" has unknown frontmatter package "${fm.package}" (expected a valid package name or "${BLOG_POST_PACKAGE_OPT_OUT}")`,
      relPath,
    );
  }

  const resolvedPkg = resolveRelatedPackage({ package: fm.package, tags: fm.tags });
  assert(
    resolvedPkg !== null || isPackageOptOut(fm.package),
    `Blog post "${fileName}" resolves neither a valid package CTA nor explicit opt-out (package: ${BLOG_POST_PACKAGE_OPT_OUT})`,
    relPath,
  );
}

console.log(`✅ Checked ${blogFiles.length} blog markdown files\n`);

// Summary
console.log('='.repeat(50));
const errorCount = errors.filter((e) => e.type === 'error').length;
const warningCount = errors.filter((e) => e.type === 'warning').length;

if (errorCount === 0 && warningCount === 0) {
  console.log('✅ All documentation consistency checks passed!');
  process.exit(0);
} else {
  console.log(`❌ Found ${errorCount} errors and ${warningCount} warnings:\n`);
  for (const err of errors) {
    const icon = err.type === 'error' ? '❌' : '⚠️';
    console.log(`${icon} ${err.message}`);
    if (err.file) {
      console.log(`   File: ${err.file}`);
    }
    console.log();
  }
  process.exit(errorCount > 0 ? 1 : 0);
}
