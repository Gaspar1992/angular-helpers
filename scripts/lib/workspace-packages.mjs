import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_WORKSPACE_ROOT = path.resolve(import.meta.dirname, '..', '..');
const PACKAGE_SCOPE = '@angular-helpers/';
const SCHEMATICS_SLUG = 'schematics';

/**
 * Discovers all non-private `@angular-helpers/*` packages under `libs/<pkg>/package.json`,
 * classifying Angular Package Format (APF) libraries separately from `@angular-helpers/schematics`.
 *
 * @param {string} [rootDir]
 */
export function discoverWorkspacePackages(rootDir = DEFAULT_WORKSPACE_ROOT) {
  const libsDir = path.join(rootDir, 'libs');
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
    const manifestPath = path.join(libsDir, entry.name, 'package.json');
    if (!fs.existsSync(manifestPath)) {
      continue;
    }

    const pkgJson = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (pkgJson.private === true) {
      continue;
    }
    if (typeof pkgJson.name !== 'string' || !pkgJson.name.startsWith(PACKAGE_SCOPE)) {
      continue;
    }

    const slug = entry.name;
    const isSchematics =
      slug === SCHEMATICS_SLUG || pkgJson.name === `${PACKAGE_SCOPE}${SCHEMATICS_SLUG}`;
    const hasSchematics =
      typeof pkgJson.schematics === 'string' && pkgJson.schematics.trim().length > 0;

    all.push({
      slug,
      name: pkgJson.name,
      manifestPath,
      isSchematics,
      hasSchematics,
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
    schematicsPackageNames: all.filter((pkg) => pkg.hasSchematics).map((pkg) => pkg.name),
  };
}

/**
 * Verifies that package-linting and Angular LTS verification scripts cover every non-private
 * `@angular-helpers/*` library discovered under `libs/`.
 *
 * @param {string} rootDir
 * @param {{
 *   lintApfSlugs: readonly string[];
 *   lintHasSchematics: boolean;
 *   ltsSlugs: readonly string[];
 *   ltsSchematicsPackageNames: readonly string[];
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

  if (errors.length > 0) {
    throw new Error(`Workspace package CI parity check failed:\n- ${errors.join('\n- ')}`);
  }
}
