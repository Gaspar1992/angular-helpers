import { discoverWorkspacePackages } from './workspace-packages.mjs';

/**
 * Publishable libraries whose docs dataset contains non-TypeScript examples
 * (for example Angular CLI shell commands in `schematics.data.ts`) and are
 * therefore explicitly opted out of `ngc` compilation.
 */
export const NON_TS_DOC_LIBRARIES: Readonly<Record<string, string>> = Object.freeze({
  schematics:
    'SCHEMATICS_SERVICES in apps/web/src/app/docs/data/schematics.data.ts contains Angular CLI shell commands rather than TypeScript code.',
});

export interface SnippetLibraryCoverageResult {
  discoveredSlugs: string[];
  registeredSlugs: string[];
  nonTsSlugs: string[];
  missingSlugs: string[];
  overlappingSlugs: string[];
  unknownRegisteredSlugs: string[];
}

/**
 * Verifies that every publishable `@angular-helpers/*` library under `libs/` is
 * either registered for TypeScript snippet compilation or explicitly opted out
 * in `nonTsDocLibraries`.
 */
export function checkSnippetLibraryCoverage(
  rootDir: string,
  registeredDocLibraries: readonly string[],
  nonTsDocLibraries: Readonly<Record<string, string>> = NON_TS_DOC_LIBRARIES,
): SnippetLibraryCoverageResult {
  const discovered = discoverWorkspacePackages(rootDir);
  const discoveredSet = new Set(discovered.allSlugs);
  const registeredSet = new Set(registeredDocLibraries);
  const nonTsSlugs = Object.keys(nonTsDocLibraries).sort();
  const nonTsSet = new Set(nonTsSlugs);

  const missingSlugs = discovered.allSlugs.filter(
    (slug) => !registeredSet.has(slug) && !nonTsSet.has(slug),
  );
  const overlappingSlugs = [...registeredSet].filter((slug) => nonTsSet.has(slug)).sort();
  const unknownRegisteredSlugs = [...registeredSet]
    .filter((slug) => !discoveredSet.has(slug))
    .sort();

  return {
    discoveredSlugs: discovered.allSlugs,
    registeredSlugs: [...registeredSet].sort(),
    nonTsSlugs,
    missingSlugs,
    overlappingSlugs,
    unknownRegisteredSlugs,
  };
}

/**
 * Throws a descriptive error if any publishable workspace library under `libs/`
 * is missing from snippet verification discovery or ambiguously registered.
 */
export function assertSnippetLibraryCoverage(
  rootDir: string,
  registeredDocLibraries: readonly string[],
  nonTsDocLibraries: Readonly<Record<string, string>> = NON_TS_DOC_LIBRARIES,
): SnippetLibraryCoverageResult {
  const result = checkSnippetLibraryCoverage(rootDir, registeredDocLibraries, nonTsDocLibraries);
  const errors: string[] = [];

  if (result.missingSlugs.length > 0) {
    errors.push(
      `scripts/verify-snippets.ts is missing publishable workspace library dataset(s): ${result.missingSlugs.join(', ')}. Register each library in TS_DOC_DATASETS or explicitly opt it out in NON_TS_DOC_LIBRARIES.`,
    );
  }

  if (result.overlappingSlugs.length > 0) {
    errors.push(
      `scripts/verify-snippets.ts registers library dataset(s) in both TS_DOC_DATASETS and NON_TS_DOC_LIBRARIES: ${result.overlappingSlugs.join(', ')}.`,
    );
  }

  if (result.unknownRegisteredSlugs.length > 0) {
    errors.push(
      `scripts/verify-snippets.ts registers unknown workspace library dataset(s): ${result.unknownRegisteredSlugs.join(', ')}.`,
    );
  }

  if (errors.length > 0) {
    throw new Error(
      `Snippet verification library coverage check failed:\n- ${errors.join('\n- ')}`,
    );
  }

  return result;
}
