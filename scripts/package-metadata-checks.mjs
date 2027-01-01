import fs from 'node:fs';
import path from 'node:path';
import { discoverWorkspacePackages } from './lib/workspace-packages.mjs';

const INTERNAL_DESCRIPTION_PATTERN = /\b(internal|private)\b/i;
const EXCLUDED_SUB_ENTRIES = new Set(['utils', 'testing', 'experimental', 'core']);

export const REQUIRED_README_DISCOVERY_URLS = [
  'https://gaspar1992.github.io/angular-helpers/blog',
  'https://gaspar1992.github.io/angular-helpers/es',
  'https://gaspar1992.github.io/angular-helpers/rss.xml',
  'https://gaspar1992.github.io/angular-helpers/rss-es.xml',
  'https://gaspar1992.github.io/angular-helpers/feed.json',
];

/**
 * Extracts sorted unique Angular major versions from a semver peerDependencies range.
 * Example: "^20.0.0 || ^21.0.0 || ^22.0.0" -> { minMajor: 20, maxMajor: 22, majors: [20, 21, 22] }
 */
export function parseAngularMajorRange(peerRange) {
  if (typeof peerRange !== 'string' || peerRange.trim().length === 0) {
    return null;
  }

  const majors = new Set();
  for (const match of peerRange.matchAll(/(?:^|[\s|^~>=<])(\d+)\.\d+\.\d+/g)) {
    majors.add(Number(match[1]));
  }

  if (majors.size === 0) {
    return null;
  }

  const sorted = [...majors].sort((a, b) => a - b);
  return {
    majors: sorted,
    minMajor: sorted[0],
    maxMajor: sorted[sorted.length - 1],
  };
}

function getReadmeHeader(content) {
  const headingIdx = content.search(/^##\s+/m);
  return headingIdx === -1 ? content : content.slice(0, headingIdx);
}

/**
 * Validates that `libs/<pkg>/README.md` advertises the Angular major version range
 * declared in `libs/<pkg>/package.json`'s peerDependencies.
 */
export function validatePackageReadmeVersion(pkg, repoRoot = process.cwd()) {
  const errors = [];
  const pkgJsonPath = path.join(repoRoot, 'libs', pkg, 'package.json');
  const readmePath = path.join(repoRoot, 'libs', pkg, 'README.md');

  if (!fs.existsSync(pkgJsonPath)) {
    return {
      ok: false,
      errors: [`Missing source package.json for @angular-helpers/${pkg} at ${pkgJsonPath}.`],
    };
  }
  if (!fs.existsSync(readmePath)) {
    return {
      ok: false,
      errors: [`Missing README.md for @angular-helpers/${pkg} at ${readmePath}.`],
    };
  }

  const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
  const peerKey = pkgJson.peerDependencies?.['@angular/core']
    ? '@angular/core'
    : pkgJson.peerDependencies?.['@angular-devkit/core']
      ? '@angular-devkit/core'
      : null;

  if (!peerKey) {
    return { ok: true, errors: [] };
  }

  const peerRange = pkgJson.peerDependencies[peerKey];
  const parsed = parseAngularMajorRange(peerRange);
  if (!parsed) {
    return {
      ok: false,
      errors: [
        `Could not parse Angular major version range from peerDependencies["${peerKey}"] ("${peerRange}") in libs/${pkg}/package.json.`,
      ],
    };
  }

  const { minMajor, maxMajor } = parsed;
  const readmeContent = fs.readFileSync(readmePath, 'utf8');
  const header = getReadmeHeader(readmeContent);

  if (minMajor < maxMajor) {
    const plusMatches = [...header.matchAll(/Angular\s+(\d+)\+/gi)];
    for (const match of plusMatches) {
      errors.push(
        `README for ${pkgJson.name} (libs/${pkg}/README.md) advertises "${match[0]}" instead of Angular ${minMajor}–${maxMajor} (from peerDependencies["${peerKey}"]: "${peerRange}").`,
      );
    }

    const expectedRangePattern = new RegExp(
      `Angular\\s+${minMajor}\\s*[–-]\\s*${maxMajor}\\b`,
      'i',
    );
    if (!expectedRangePattern.test(header)) {
      errors.push(
        `README for ${pkgJson.name} (libs/${pkg}/README.md) header must state Angular ${minMajor}–${maxMajor} support to match peerDependencies["${peerKey}"] ("${peerRange}").`,
      );
    }
  } else {
    const expectedSinglePattern = new RegExp(`Angular\\s+${minMajor}\\b`, 'i');
    if (!expectedSinglePattern.test(header)) {
      errors.push(
        `README for ${pkgJson.name} (libs/${pkg}/README.md) header must state Angular ${minMajor} support to match peerDependencies["${peerKey}"] ("${peerRange}").`,
      );
    }
  }

  return { ok: errors.length === 0, errors };
}

function keywordCoversSubEntry(keywords, subEntry) {
  const normalizedTarget = subEntry.toLowerCase();
  return keywords.some((rawKw) => {
    const kw = rawKw.toLowerCase().trim();
    if (kw === normalizedTarget) return true;
    if (kw.split('-').includes(normalizedTarget)) return true;
    return kw.includes(normalizedTarget);
  });
}

/**
 * Validates that `libs/<pkg>/package.json` contains public-facing discovery metadata:
 * - non-empty `description` without internal-only wording
 * - non-empty HTTPS `homepage`
 * - non-empty `keywords` covering declared public sub-entry exports
 */
export function validatePackageManifestMetadata(pkg, repoRoot = process.cwd()) {
  const errors = [];
  const pkgJsonPath = path.join(repoRoot, 'libs', pkg, 'package.json');

  if (!fs.existsSync(pkgJsonPath)) {
    return {
      ok: false,
      errors: [`Missing source package.json for @angular-helpers/${pkg} at ${pkgJsonPath}.`],
    };
  }

  const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
  const pkgName = pkgJson.name ?? `@angular-helpers/${pkg}`;

  const description = typeof pkgJson.description === 'string' ? pkgJson.description.trim() : '';
  if (description.length === 0) {
    errors.push(
      `Package ${pkgName} (libs/${pkg}/package.json) is missing a non-empty "description".`,
    );
  } else if (INTERNAL_DESCRIPTION_PATTERN.test(description)) {
    errors.push(
      `Package ${pkgName} (libs/${pkg}/package.json) has internal-only wording in "description": "${description}". Use a public-facing description.`,
    );
  }

  const homepage = typeof pkgJson.homepage === 'string' ? pkgJson.homepage.trim() : '';
  if (!homepage.startsWith('https://')) {
    errors.push(
      `Package ${pkgName} (libs/${pkg}/package.json) must declare a non-empty HTTPS "homepage" URL.`,
    );
  }

  const keywords = Array.isArray(pkgJson.keywords)
    ? pkgJson.keywords.filter((kw) => typeof kw === 'string' && kw.trim().length > 0)
    : [];

  if (keywords.length === 0) {
    errors.push(`Package ${pkgName} (libs/${pkg}/package.json) must declare non-empty "keywords".`);
  }

  const seenKeywords = new Set();
  const reportedDuplicates = new Set();
  for (const rawKw of keywords) {
    const normalized = rawKw.toLowerCase().trim();
    if (seenKeywords.has(normalized)) {
      if (!reportedDuplicates.has(normalized)) {
        reportedDuplicates.add(normalized);
        errors.push(
          `Package ${pkgName} (libs/${pkg}/package.json) contains duplicate keyword "${rawKw.trim()}" in "keywords".`,
        );
      }
    } else {
      seenKeywords.add(normalized);
    }
  }

  if (pkgJson.exports && typeof pkgJson.exports === 'object' && !Array.isArray(pkgJson.exports)) {
    const publicSubEntries = Object.keys(pkgJson.exports)
      .filter((key) => key.startsWith('./') && key !== './package.json')
      .map((key) => key.slice(2))
      .filter((subEntry) => !EXCLUDED_SUB_ENTRIES.has(subEntry));

    for (const subEntry of publicSubEntries) {
      if (!keywordCoversSubEntry(keywords, subEntry)) {
        errors.push(
          `Package ${pkgName} (libs/${pkg}/package.json) exports public sub-entry "./${subEntry}" without matching coverage in "keywords".`,
        );
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Validates that every public secondary entry point declared in `libs/<pkg>/package.json`'s
 * `exports` map (excluding `EXCLUDED_SUB_ENTRIES`) is documented in `libs/<pkg>/README.md`.
 */
export function validatePackageReadmeExports(pkg, repoRoot = process.cwd()) {
  const errors = [];
  const pkgJsonPath = path.join(repoRoot, 'libs', pkg, 'package.json');
  const readmePath = path.join(repoRoot, 'libs', pkg, 'README.md');

  if (!fs.existsSync(pkgJsonPath)) {
    return {
      ok: false,
      errors: [`Missing source package.json for @angular-helpers/${pkg} at ${pkgJsonPath}.`],
    };
  }
  if (!fs.existsSync(readmePath)) {
    return {
      ok: false,
      errors: [`Missing README.md for @angular-helpers/${pkg} at ${readmePath}.`],
    };
  }

  const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
  const pkgName = pkgJson.name ?? `@angular-helpers/${pkg}`;

  if (!pkgJson.exports || typeof pkgJson.exports !== 'object' || Array.isArray(pkgJson.exports)) {
    return { ok: true, errors: [] };
  }

  const publicSubEntries = Object.keys(pkgJson.exports)
    .filter((key) => key.startsWith('./') && key !== './package.json')
    .map((key) => key.slice(2))
    .filter((subEntry) => !EXCLUDED_SUB_ENTRIES.has(subEntry));

  if (publicSubEntries.length === 0) {
    return { ok: true, errors: [] };
  }

  const readmeContent = fs.readFileSync(readmePath, 'utf8');
  for (const subEntry of publicSubEntries) {
    const fullEntry = `${pkgName}/${subEntry}`;
    const escapedEntry = fullEntry.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const entryPattern = new RegExp(`${escapedEntry}(?![A-Za-z0-9_-])`);
    if (!entryPattern.test(readmeContent)) {
      errors.push(
        `README for ${pkgName} (libs/${pkg}/README.md) is missing documentation for exported secondary entry point "${fullEntry}" ("./${subEntry}").`,
      );
    }
  }

  return { ok: errors.length === 0, errors };
}

function stripFencedCodeBlocks(markdown) {
  const lines = markdown.split(/\r?\n/);
  const keptLines = [];
  let activeFenceChar = null;
  let activeFenceLen = 0;

  for (const line of lines) {
    if (activeFenceChar === null) {
      const openMatch = line.match(/^\s{0,3}(`{3,}|~{3,})/);
      if (openMatch) {
        activeFenceChar = openMatch[1][0];
        activeFenceLen = openMatch[1].length;
        continue;
      }
      keptLines.push(line);
    } else {
      const closeMatch = line.match(/^\s{0,3}(`{3,}|~{3,})\s*$/);
      if (
        closeMatch &&
        closeMatch[1][0] === activeFenceChar &&
        closeMatch[1].length >= activeFenceLen
      ) {
        activeFenceChar = null;
        activeFenceLen = 0;
      }
    }
  }

  return keptLines.join('\n');
}

function stripInlineCodeSpans(text) {
  return text.replace(/(`+)([\s\S]*?)\1/g, '');
}

function extractMarkdownLinkTargets(markdown) {
  const withoutCode = stripInlineCodeSpans(stripFencedCodeBlocks(markdown));
  const targets = [];

  const inlineLinkPattern = /!?\[[^\]]*\]\(((?:\([^)\n]*\)|[^()\n])+)\)/g;
  for (const match of withoutCode.matchAll(inlineLinkPattern)) {
    const rawTarget = match[1].trim();
    if (!rawTarget) continue;
    const urlPart = rawTarget.startsWith('<')
      ? rawTarget.slice(1, rawTarget.indexOf('>') === -1 ? undefined : rawTarget.indexOf('>'))
      : rawTarget.split(/\s+/)[0];
    if (urlPart) {
      targets.push(urlPart);
    }
  }

  const refDefPattern = /^\s{0,3}\[[^\]]+\]:\s*<?([^\s>]+)>?/gm;
  for (const match of withoutCode.matchAll(refDefPattern)) {
    const urlPart = match[1].trim();
    if (urlPart) {
      targets.push(urlPart);
    }
  }

  return targets;
}

function isAllowedAbsoluteOrAnchorLink(target) {
  return (
    target.startsWith('https://') ||
    target.startsWith('http://') ||
    target.startsWith('#') ||
    target.startsWith('mailto:')
  );
}

function normalizeDiscoveryUrl(url) {
  return url.replace(/\/+$/, '');
}

/**
 * Validates that `libs/<pkg>/README.md`:
 * - contains no relative Markdown links outside fenced code blocks
 * - includes absolute HTTPS discovery links to `/blog`, `/es`, `rss.xml`, `rss-es.xml`, and `feed.json`
 */
export function validatePackageReadmeLinks(pkg, repoRoot = process.cwd()) {
  const errors = [];
  const pkgJsonPath = path.join(repoRoot, 'libs', pkg, 'package.json');
  const readmePath = path.join(repoRoot, 'libs', pkg, 'README.md');

  if (!fs.existsSync(readmePath)) {
    return {
      ok: false,
      errors: [`Missing README.md for @angular-helpers/${pkg} at ${readmePath}.`],
    };
  }

  let pkgName = `@angular-helpers/${pkg}`;
  if (fs.existsSync(pkgJsonPath)) {
    try {
      const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
      if (typeof pkgJson.name === 'string' && pkgJson.name.trim().length > 0) {
        pkgName = pkgJson.name.trim();
      }
    } catch {
      // Fallback to @angular-helpers/<pkg> if package.json is unreadable
    }
  }

  const readmeContent = fs.readFileSync(readmePath, 'utf8');
  const targets = extractMarkdownLinkTargets(readmeContent);

  const reportedRelative = new Set();
  for (const target of targets) {
    if (!isAllowedAbsoluteOrAnchorLink(target) && !reportedRelative.has(target)) {
      reportedRelative.add(target);
      errors.push(
        `README for ${pkgName} (libs/${pkg}/README.md) contains a relative Markdown link "${target}". Use an absolute HTTPS URL so links resolve on npmjs.com.`,
      );
    }
  }

  const normalizedTargets = new Set(targets.map(normalizeDiscoveryUrl));
  for (const requiredUrl of REQUIRED_README_DISCOVERY_URLS) {
    if (!normalizedTargets.has(normalizeDiscoveryUrl(requiredUrl))) {
      errors.push(
        `README for ${pkgName} (libs/${pkg}/README.md) is missing required discovery link "${requiredUrl}".`,
      );
    }
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Validates that an npm registry packument contains a non-empty `readme`,
 * optionally a non-empty `readmeFilename`, and all `REQUIRED_README_DISCOVERY_URLS`.
 *
 * @param {string} pkgName
 * @param {{ readme?: unknown; readmeFilename?: unknown } | null | undefined} packument
 * @param {{ requireReadmeFilename?: boolean }} [options]
 * @returns {{ ok: boolean; errors: string[] }}
 */
export function validatePackumentReadme(pkgName, packument, options = {}) {
  const { requireReadmeFilename = false } = options;
  const errors = [];

  const readme = typeof packument?.readme === 'string' ? packument.readme : '';
  const readmeFilename =
    typeof packument?.readmeFilename === 'string' ? packument.readmeFilename.trim() : '';

  if (requireReadmeFilename && readmeFilename.length === 0) {
    errors.push(`Published npm packument for ${pkgName} has an empty "readmeFilename" field.`);
  }

  if (readme.trim().length === 0) {
    errors.push(`Published npm packument for ${pkgName} has an empty "readme" field.`);
    return { ok: false, errors };
  }

  const normalizedTargets = new Set(extractMarkdownLinkTargets(readme).map(normalizeDiscoveryUrl));
  for (const requiredUrl of REQUIRED_README_DISCOVERY_URLS) {
    if (!normalizedTargets.has(normalizeDiscoveryUrl(requiredUrl))) {
      errors.push(
        `Published npm packument README for ${pkgName} is missing required discovery link "${requiredUrl}".`,
      );
    }
  }

  return { ok: errors.length === 0, errors };
}

function extractAngularVersionRanges(text) {
  const ranges = [];
  for (const match of text.matchAll(/Angular\s+(\d+)\s*[–-]\s*(\d+)\b/gi)) {
    ranges.push(`${match[1]}-${match[2]}`);
  }
  return ranges;
}

function extractListedTablePackages(markdown) {
  const packages = new Set();
  for (const line of markdown.split(/\r?\n/)) {
    if (!line.trim().startsWith('|')) continue;
    const match = line.match(/^\|\s*\[`(@angular-helpers\/[^`]+)`\]/);
    if (match) {
      packages.add(match[1]);
    }
  }
  return packages;
}

function extractNgAddPackages(markdown) {
  const packages = new Set();
  for (const match of markdown.matchAll(/^\s*ng\s+add\s+(@angular-helpers\/[^\s]+)/gm)) {
    packages.add(match[1]);
  }
  return packages;
}

/**
 * Validates that `README.es.md` lists the same published packages and Angular version range
 * as `README.md`, without stale `Angular <N>+` claims.
 */
export function validateReadmeLocaleParity(repoRoot = process.cwd()) {
  const errors = [];
  const enPath = path.join(repoRoot, 'README.md');
  const esPath = path.join(repoRoot, 'README.es.md');

  if (!fs.existsSync(enPath)) {
    return { ok: false, errors: [`Missing README.md at ${enPath}.`] };
  }
  if (!fs.existsSync(esPath)) {
    return { ok: false, errors: [`Missing README.es.md at ${esPath}.`] };
  }

  const enContent = fs.readFileSync(enPath, 'utf8');
  const esContent = fs.readFileSync(esPath, 'utf8');

  const enHeader = getReadmeHeader(enContent);
  const esHeader = getReadmeHeader(esContent);

  const enHeaderRanges = extractAngularVersionRanges(enHeader);
  const esHeaderRanges = extractAngularVersionRanges(esHeader);

  if (enHeaderRanges.length === 0) {
    errors.push('README.md header is missing an Angular major version range (e.g. Angular 20–22).');
  } else if (esHeaderRanges.length === 0) {
    errors.push(
      `README.es.md header is missing an Angular major version range matching README.md (Angular ${enHeaderRanges[0].replace('-', '–')}).`,
    );
  } else if (enHeaderRanges[0] !== esHeaderRanges[0]) {
    errors.push(
      `README.es.md header declares Angular ${esHeaderRanges[0].replace('-', '–')} while README.md declares Angular ${enHeaderRanges[0].replace('-', '–')}.`,
    );
  }

  for (const match of esContent.matchAll(/Angular\s+(\d+)\+/gi)) {
    errors.push(
      `README.es.md contains outdated compatibility claim "${match[0]}"; align it with README.md.`,
    );
  }

  const enTablePackages = extractListedTablePackages(enContent);
  const esTablePackages = extractListedTablePackages(esContent);

  for (const pkg of [...enTablePackages].sort()) {
    if (!esTablePackages.has(pkg)) {
      errors.push(`README.es.md packages table is missing "${pkg}" (listed in README.md).`);
    }
  }
  for (const pkg of [...esTablePackages].sort()) {
    if (!enTablePackages.has(pkg)) {
      errors.push(`README.es.md packages table lists "${pkg}" which is not in README.md.`);
    }
  }

  const enNgAdd = extractNgAddPackages(enContent);
  const esNgAdd = extractNgAddPackages(esContent);

  for (const pkg of [...enNgAdd].sort()) {
    if (!esNgAdd.has(pkg)) {
      errors.push(`README.es.md Quick Start is missing "ng add ${pkg}" (listed in README.md).`);
    }
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Discovers all publishable libraries under `libs/*\/package.json` and verifies that each
 * library has:
 * - a docs route in `apps/web/src/app/docs/docs.routes.ts`
 * - a navigation entry in `apps/web/src/app/docs/config/docs-nav.data.ts` or
 *   `apps/web/src/app/docs/config/nav/<packageId>.nav.ts` (imported by `docs-nav.data.ts`)
 * - a packages table row in `README.md`
 */
export function validatePublishableLibraryDocsParity(repoRoot = process.cwd()) {
  const errors = [];
  const libsDir = path.join(repoRoot, 'libs');
  const docsRoutesPath = path.join(repoRoot, 'apps', 'web', 'src', 'app', 'docs', 'docs.routes.ts');
  const docsConfigDir = path.join(repoRoot, 'apps', 'web', 'src', 'app', 'docs', 'config');
  const docsNavPath = path.join(docsConfigDir, 'docs-nav.data.ts');
  const docsNavFragmentsDir = path.join(docsConfigDir, 'nav');
  const readmePath = path.join(repoRoot, 'README.md');

  if (!fs.existsSync(libsDir)) {
    return { ok: false, errors: [`Missing libs directory at ${libsDir}.`], discoveredCount: 0 };
  }
  if (!fs.existsSync(docsRoutesPath)) {
    return {
      ok: false,
      errors: [`Missing docs routes file at ${docsRoutesPath}.`],
      discoveredCount: 0,
    };
  }
  if (!fs.existsSync(docsNavPath)) {
    return { ok: false, errors: [`Missing docs nav file at ${docsNavPath}.`], discoveredCount: 0 };
  }
  if (!fs.existsSync(readmePath)) {
    return { ok: false, errors: [`Missing README.md at ${readmePath}.`], discoveredCount: 0 };
  }

  const docsRoutesContent = fs.readFileSync(docsRoutesPath, 'utf8');
  const docsNavContent = fs.readFileSync(docsNavPath, 'utf8');
  const readmePackages = extractListedTablePackages(fs.readFileSync(readmePath, 'utf8'));

  const publishableLibs = discoverWorkspacePackages(repoRoot).all.map((pkg) => ({
    id: pkg.slug,
    npmName: pkg.name,
  }));

  for (const { id, npmName } of publishableLibs) {
    const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const routePattern = new RegExp(`path:\\s*['"]${escapedId}['"]`);
    if (!routePattern.test(docsRoutesContent)) {
      errors.push(
        `Publishable library "${npmName}" (libs/${id}) is missing a docs route "path: '${id}'" in apps/web/src/app/docs/docs.routes.ts.`,
      );
    }

    const navPattern = new RegExp(`overviewRoute:\\s*['"]/docs/${escapedId}['"]`);
    const fragmentPath = path.join(docsNavFragmentsDir, `${id}.nav.ts`);
    const fragmentImportPattern = new RegExp(`from\\s+['"]\\./nav/${escapedId}\\.nav['"]`);
    const hasInlineNav = navPattern.test(docsNavContent);
    const hasFragmentNav =
      fs.existsSync(fragmentPath) &&
      navPattern.test(fs.readFileSync(fragmentPath, 'utf8')) &&
      fragmentImportPattern.test(docsNavContent);

    if (!hasInlineNav && !hasFragmentNav) {
      errors.push(
        `Publishable library "${npmName}" (libs/${id}) is missing a navigation entry "overviewRoute: '/docs/${id}'" in apps/web/src/app/docs/config/docs-nav.data.ts or apps/web/src/app/docs/config/nav/${id}.nav.ts.`,
      );
    }

    if (!readmePackages.has(npmName)) {
      errors.push(
        `Publishable library "${npmName}" (libs/${id}) is missing a row in the README.md Packages table.`,
      );
    }
  }

  return { ok: errors.length === 0, errors, discoveredCount: publishableLibs.length };
}
