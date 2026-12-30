import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_WORKSPACE_ROOT = path.resolve(import.meta.dirname, '..', '..');
const PACKAGE_SCOPE = '@angular-helpers/';
const SCHEMATICS_SLUG = 'schematics';

/**
 * Single authoritative canonical order for publishable `@angular-helpers/*` packages under `libs/`.
 */
export const CANONICAL_PACKAGE_ORDER = Object.freeze([
  'core',
  'browser-web-apis',
  'storage',
  'security',
  'worker-http',
  'openlayers',
  'testing',
  'yjs',
  'ai',
  'schematics',
]);

const CANONICAL_ORDER_INDEX = new Map(CANONICAL_PACKAGE_ORDER.map((slug, idx) => [slug, idx]));

/**
 * Discovers workspace packages under `libs/<pkg>/package.json`, classifying Angular Package Format
 * (APF) libraries separately from `@angular-helpers/schematics`.
 *
 * By default, skips `private: true` manifests, requires `@angular-helpers/` scope, and sorts
 * alphabetically by slug.
 *
 * @param {string} [rootDir]
 * @param {{
 *   includePrivate?: boolean;
 *   requireScope?: boolean;
 *   sortByCanonicalOrder?: boolean;
 *   ignoreInvalidJson?: boolean;
 * }} [options]
 */
export function discoverWorkspacePackages(rootDir = DEFAULT_WORKSPACE_ROOT, options = {}) {
  const {
    includePrivate = false,
    requireScope = true,
    sortByCanonicalOrder = false,
    ignoreInvalidJson = false,
  } = options;

  const libsDir = path.resolve(rootDir, 'libs');
  if (!fs.existsSync(libsDir)) {
    return {
      all: [],
      apfPackages: [],
      schematicsPackage: null,
      allSlugs: [],
      apfSlugs: [],
      schematicsPackageNames: [],
    };
  }

  const all = [];
  const entries = fs
    .readdirSync(libsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    const libDir = path.join(libsDir, entry.name);
    const manifestPath = path.join(libDir, 'package.json');
    if (!fs.existsSync(manifestPath)) {
      continue;
    }

    let pkgJson;
    try {
      pkgJson = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    } catch (error) {
      if (ignoreInvalidJson) {
        continue;
      }
      throw error;
    }

    if (!includePrivate && pkgJson.private === true) {
      continue;
    }

    const name = typeof pkgJson.name === 'string' ? pkgJson.name : null;
    if (requireScope && (!name || !name.startsWith(PACKAGE_SCOPE))) {
      continue;
    }

    const slug = entry.name;
    const version = typeof pkgJson.version === 'string' ? pkgJson.version : null;
    const isSchematics = slug === SCHEMATICS_SLUG || name === `${PACKAGE_SCOPE}${SCHEMATICS_SLUG}`;
    const hasSchematics =
      typeof pkgJson.schematics === 'string' && pkgJson.schematics.trim().length > 0;

    all.push({
      slug,
      name,
      version,
      libDir,
      manifestPath,
      manifest: pkgJson,
      isSchematics,
      hasSchematics,
    });
  }

  if (sortByCanonicalOrder) {
    all.sort((a, b) => {
      const ai = CANONICAL_ORDER_INDEX.get(a.slug) ?? Number.MAX_SAFE_INTEGER;
      const bi = CANONICAL_ORDER_INDEX.get(b.slug) ?? Number.MAX_SAFE_INTEGER;
      return ai !== bi ? ai - bi : a.slug.localeCompare(b.slug);
    });
  }

  const apfPackages = all.filter((pkg) => !pkg.isSchematics);
  const schematicsPackage = all.find((pkg) => pkg.isSchematics) ?? null;

  return {
    all,
    apfPackages,
    schematicsPackage,
    allSlugs: all.map((pkg) => pkg.slug),
    apfSlugs: apfPackages.map((pkg) => pkg.slug),
    schematicsPackageNames: all
      .filter((pkg) => pkg.hasSchematics && typeof pkg.name === 'string')
      .map((pkg) => pkg.name),
  };
}

/**
 * Parses `workflow_dispatch.inputs.package.options` from `.github/workflows/release.yml`
 * using lightweight indentation-aware line parsing (no third-party YAML dependency).
 *
 * @param {string} [rootDir]
 * @returns {string[]}
 */
export function parseReleaseWorkflowPackageOptions(rootDir = DEFAULT_WORKSPACE_ROOT) {
  const workflowPath = path.join(rootDir, '.github', 'workflows', 'release.yml');
  if (!fs.existsSync(workflowPath)) {
    return [];
  }

  const lines = fs.readFileSync(workflowPath, 'utf8').split(/\r?\n/);
  let workflowDispatchIndent = -1;
  let inputsIndent = -1;
  let packageIndent = -1;
  let optionsIndent = -1;
  const options = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const indent = rawLine.length - rawLine.trimStart().length;

    if (optionsIndent !== -1) {
      if (indent <= optionsIndent) {
        break;
      }
      const itemMatch = /^-\s+(['"]?)([^'"#\s]+)\1(?:\s+#.*)?$/.exec(trimmed);
      if (itemMatch) {
        options.push(itemMatch[2]);
      }
      continue;
    }

    if (packageIndent !== -1 && indent <= packageIndent) {
      packageIndent = -1;
    }
    if (inputsIndent !== -1 && indent <= inputsIndent) {
      inputsIndent = -1;
      packageIndent = -1;
    }
    if (workflowDispatchIndent !== -1 && indent <= workflowDispatchIndent) {
      workflowDispatchIndent = -1;
      inputsIndent = -1;
      packageIndent = -1;
    }

    if (workflowDispatchIndent === -1) {
      if (/^workflow_dispatch:\s*(?:#.*)?$/.test(trimmed)) {
        workflowDispatchIndent = indent;
      }
      continue;
    }

    if (inputsIndent === -1) {
      if (/^inputs:\s*(?:#.*)?$/.test(trimmed)) {
        inputsIndent = indent;
      }
      continue;
    }

    if (packageIndent === -1) {
      if (/^package:\s*(?:#.*)?$/.test(trimmed)) {
        packageIndent = indent;
      }
      continue;
    }

    if (/^options:\s*(?:#.*)?$/.test(trimmed)) {
      optionsIndent = indent;
    }
  }

  return options;
}

/**
 * Verifies that package-linting, Angular LTS verification, release publishing, and
 * release workflow dispatch options cover every non-private `@angular-helpers/*`
 * library discovered under `libs/`.
 *
 * @param {string} rootDir
 * @param {{
 *   lintApfSlugs: readonly string[];
 *   lintHasSchematics: boolean;
 *   ltsSlugs: readonly string[];
 *   ltsSchematicsPackageNames: readonly string[];
 *   publishSlugs: readonly string[];
 *   releaseWorkflowOptions: readonly string[];
 * }} actual
 */
export function assertWorkspacePackageParity(rootDir, actual) {
  const expected = discoverWorkspacePackages(rootDir);
  const errors = [];

  const lintApfSet = new Set(actual.lintApfSlugs);
  const missingFromLint = expected.apfSlugs.filter((slug) => !lintApfSet.has(slug));
  if (missingFromLint.length > 0) {
    errors.push(
      `scripts/lint-packages.mjs is missing APF workspace package(s): ${missingFromLint.join(', ')}`,
    );
  }

  if (expected.schematicsPackage && !actual.lintHasSchematics) {
    errors.push('scripts/lint-packages.mjs is missing @angular-helpers/schematics');
  }

  const ltsSet = new Set(actual.ltsSlugs);
  const missingFromLts = expected.allSlugs.filter((slug) => !ltsSet.has(slug));
  if (missingFromLts.length > 0) {
    errors.push(
      `scripts/verify-angular-lts.mjs is missing workspace package(s): ${missingFromLts.join(', ')}`,
    );
  }

  const ltsSchematicsSet = new Set(actual.ltsSchematicsPackageNames);
  const missingFromNgAdd = expected.schematicsPackageNames.filter(
    (name) => !ltsSchematicsSet.has(name),
  );
  if (missingFromNgAdd.length > 0) {
    errors.push(
      `scripts/verify-angular-lts.mjs ng-add checks are missing schematics package(s): ${missingFromNgAdd.join(', ')}`,
    );
  }

  const publishSet = new Set(actual.publishSlugs);
  const missingFromPublish = expected.allSlugs.filter((slug) => !publishSet.has(slug));
  if (missingFromPublish.length > 0) {
    errors.push(
      `scripts/publish-packages.mjs is missing workspace package(s): ${missingFromPublish.join(', ')}`,
    );
  }

  const releaseOptionsSet = new Set(actual.releaseWorkflowOptions);
  if (!releaseOptionsSet.has('all')) {
    errors.push(
      '.github/workflows/release.yml workflow_dispatch.inputs.package.options is missing "all"',
    );
  }
  const missingFromReleaseWorkflow = expected.allSlugs.filter(
    (slug) => !releaseOptionsSet.has(slug),
  );
  if (missingFromReleaseWorkflow.length > 0) {
    errors.push(
      `.github/workflows/release.yml workflow_dispatch.inputs.package.options is missing workspace package(s): ${missingFromReleaseWorkflow.join(', ')}`,
    );
  }

  if (errors.length > 0) {
    throw new Error(`Workspace package CI parity check failed:\n- ${errors.join('\n- ')}`);
  }
}
