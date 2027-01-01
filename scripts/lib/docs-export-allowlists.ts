import * as fs from 'node:fs';
import * as path from 'node:path';
import { findNgPackages } from './ts-package-helpers.ts';

export const DOCS_ALLOWLIST_FILENAME = 'docs-allowlist.json';

export interface DocsAllowlistIssue {
  readonly message: string;
  readonly file: string;
}

export interface ParsePackageDocsAllowlistResult {
  readonly entries: Record<string, ReadonlySet<string>>;
  readonly issues: DocsAllowlistIssue[];
}

export interface LoadDocsAllowlistsOptions {
  readonly libsDir?: string;
}

export interface LoadDocsAllowlistsResult {
  readonly allowlists: Record<string, ReadonlySet<string>>;
  readonly loadedFiles: string[];
  readonly issues: DocsAllowlistIssue[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isOwnedEntryPoint(pkg: string, entryPoint: string): boolean {
  if (entryPoint === pkg) {
    return true;
  }
  return (
    entryPoint.startsWith(`${pkg}/`) &&
    entryPoint.length > pkg.length + 1 &&
    !entryPoint.endsWith('/')
  );
}

/**
 * Discovers unique top-level workspace package directory names under `libsDir`
 * using `findNgPackages`.
 */
export function discoverWorkspacePackageNames(libsDir: string): string[] {
  const packages = new Set<string>();
  for (const ngPkgPath of findNgPackages(libsDir)) {
    const relDir = path.relative(libsDir, path.dirname(ngPkgPath)).replaceAll('\\', '/');
    const pkg = relDir.split('/')[0];
    if (pkg && pkg !== '.' && pkg !== '..') {
      packages.add(pkg);
    }
  }
  return [...packages].sort();
}

/**
 * Parses and validates a single package's `docs-allowlist.json` content.
 *
 * Enforces:
 * - Valid JSON syntax and a top-level plain object
 * - Entry point ownership (`key === pkg` or `key.startsWith(`${pkg}/`)`)
 * - Array of non-empty trimmed string symbol names
 * - No duplicate symbols within an entry point
 */
export function parsePackageDocsAllowlist(
  pkg: string,
  rawContent: string,
  file: string,
): ParsePackageDocsAllowlistResult {
  const entries: Record<string, ReadonlySet<string>> = {};
  const issues: DocsAllowlistIssue[] = [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawContent);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    issues.push({
      message: `Invalid JSON in ${file}: ${reason}`,
      file,
    });
    return { entries, issues };
  }

  if (!isPlainObject(parsed)) {
    issues.push({
      message: `Expected top-level JSON object mapping entry points to symbol arrays in ${file}`,
      file,
    });
    return { entries, issues };
  }

  for (const [entryPoint, rawSymbols] of Object.entries(parsed)) {
    if (!isOwnedEntryPoint(pkg, entryPoint)) {
      issues.push({
        message: `Entry point "${entryPoint}" in ${file} does not belong to package "${pkg}" (expected "${pkg}" or "${pkg}/*")`,
        file,
      });
      continue;
    }

    if (!Array.isArray(rawSymbols)) {
      issues.push({
        message: `Entry point "${entryPoint}" in ${file} must map to an array of symbol names`,
        file,
      });
      continue;
    }

    const seen = new Set<string>();
    for (const rawSymbol of rawSymbols) {
      if (
        typeof rawSymbol !== 'string' ||
        rawSymbol.trim().length === 0 ||
        rawSymbol !== rawSymbol.trim()
      ) {
        issues.push({
          message: `Entry point "${entryPoint}" in ${file} contains an invalid symbol entry (${JSON.stringify(rawSymbol)})`,
          file,
        });
        continue;
      }

      if (seen.has(rawSymbol)) {
        issues.push({
          message: `Duplicate allowlisted symbol "${rawSymbol}" for entry point "${entryPoint}" in ${file}`,
          file,
        });
        continue;
      }

      seen.add(rawSymbol);
    }

    entries[entryPoint] = seen;
  }

  return { entries, issues };
}

/**
 * Discovers and loads per-package `libs/<pkg>/docs-allowlist.json` files for all
 * workspace packages found by `findNgPackages(libsDir)`.
 *
 * Packages without a `docs-allowlist.json` file are treated as having an empty allowlist.
 */
export function loadDocsExportAllowlists(
  options: LoadDocsAllowlistsOptions = {},
): LoadDocsAllowlistsResult {
  const libsDir = options.libsDir ?? 'libs';
  const resolvedLibsDir = path.resolve(libsDir);
  const workspaceRoot = path.dirname(resolvedLibsDir);

  const allowlists: Record<string, ReadonlySet<string>> = {};
  const loadedFiles: string[] = [];
  const issues: DocsAllowlistIssue[] = [];

  for (const pkg of discoverWorkspacePackageNames(resolvedLibsDir)) {
    const allowlistPath = path.join(resolvedLibsDir, pkg, DOCS_ALLOWLIST_FILENAME);
    if (!fs.existsSync(allowlistPath)) {
      continue;
    }

    const relFile = path.relative(workspaceRoot, allowlistPath).replaceAll('\\', '/');
    loadedFiles.push(relFile);

    const rawContent = fs.readFileSync(allowlistPath, 'utf-8');
    const result = parsePackageDocsAllowlist(pkg, rawContent, relFile);
    Object.assign(allowlists, result.entries);
    issues.push(...result.issues);
  }

  return {
    allowlists,
    loadedFiles,
    issues,
  };
}
