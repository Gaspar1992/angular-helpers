export interface LibraryEntryPoint {
  pkg: string;
  entryPoint: string;
  file: string;
}

export interface LibraryDocsRegistration {
  file: string;
  corpus: string;
}

export interface DocsCoverageIssue {
  message: string;
  file: string;
}

export interface ExportCoverageResult {
  checkedRuntimeExports: number;
  verifiedEntryPoints: number;
  skippedAllowlistedEntryPoints: number;
  skippedAllowlistedLibraries: string[];
  unregisteredLibraries: string[];
  issues: DocsCoverageIssue[];
}

export interface CheckExportCoverageOptions {
  entryPoints: readonly LibraryEntryPoint[];
  docsByLibrary: Readonly<Record<string, LibraryDocsRegistration | undefined>>;
  undocumentedLibraries?: ReadonlySet<string>;
  getEntryPointExports: (entryPoint: LibraryEntryPoint) => readonly string[] | null;
  isExcludedSymbol?: (entryPoint: string, symbolName: string) => boolean;
}

/**
 * Verifies that every discovered workspace library entry point is registered in
 * `DOCS_BY_LIBRARY` (unless explicitly allowlisted in `UNDOCUMENTED_LIBRARIES`)
 * and that all non-excluded public runtime exports are documented.
 */
export function checkLibraryExportCoverage(
  options: CheckExportCoverageOptions,
): ExportCoverageResult {
  const {
    entryPoints,
    docsByLibrary,
    undocumentedLibraries = new Set<string>(),
    getEntryPointExports,
    isExcludedSymbol,
  } = options;

  let checkedRuntimeExports = 0;
  let verifiedEntryPoints = 0;
  let skippedAllowlistedEntryPoints = 0;
  const skippedAllowlistedLibraries = new Set<string>();
  const unregisteredLibraries = new Set<string>();
  const issues: DocsCoverageIssue[] = [];

  for (const ep of entryPoints) {
    const dataset = docsByLibrary[ep.pkg];
    if (!dataset) {
      if (undocumentedLibraries.has(ep.pkg)) {
        skippedAllowlistedEntryPoints++;
        skippedAllowlistedLibraries.add(ep.pkg);
        continue;
      }

      if (!unregisteredLibraries.has(ep.pkg)) {
        unregisteredLibraries.add(ep.pkg);
        issues.push({
          message: `Library "${ep.pkg}" discovered under libs/ is not registered in DOCS_BY_LIBRARY (add it to DOCS_BY_LIBRARY or explicitly opt it out via UNDOCUMENTED_LIBRARIES)`,
          file: 'scripts/verify-docs-consistency.ts',
        });
      }
      continue;
    }

    const runtimeExports = getEntryPointExports(ep);
    if (runtimeExports === null) {
      issues.push({
        message: `Could not load entry point source file: ${ep.file}`,
        file: ep.file,
      });
      continue;
    }

    verifiedEntryPoints++;

    for (const symbolName of runtimeExports) {
      if (isExcludedSymbol?.(ep.entryPoint, symbolName)) {
        continue;
      }

      checkedRuntimeExports++;
      const escaped = symbolName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const symbolPattern = new RegExp(`\\b${escaped}\\b`);
      if (!symbolPattern.test(dataset.corpus)) {
        issues.push({
          message: `Public runtime export "${symbolName}" from "@angular-helpers/${ep.entryPoint}" is not documented in ${dataset.file}`,
          file: dataset.file,
        });
      }
    }
  }

  return {
    checkedRuntimeExports,
    verifiedEntryPoints,
    skippedAllowlistedEntryPoints,
    skippedAllowlistedLibraries: [...skippedAllowlistedLibraries].sort(),
    unregisteredLibraries: [...unregisteredLibraries].sort(),
    issues,
  };
}
