import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';

const DEFAULT_IGNORED_DIRS: ReadonlySet<string> = new Set(['node_modules', 'dist', 'coverage']);

function walkNgPackages(dir: string, ignored: ReadonlySet<string>, results: string[]): void {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!ignored.has(entry.name)) {
        walkNgPackages(full, ignored, results);
      }
    } else if (entry.name === 'ng-package.json') {
      results.push(full);
    }
  }
}

/**
 * Recursively discovers `ng-package.json` files under `dir`, skipping ignored directory names.
 * Returns an empty array when `dir` does not exist.
 */
export function findNgPackages(
  dir: string,
  ignoredDirs: Iterable<string> = DEFAULT_IGNORED_DIRS,
): string[] {
  const ignored =
    ignoredDirs instanceof Set
      ? (ignoredDirs as ReadonlySet<string>)
      : new Set<string>(ignoredDirs);
  const results: string[] = [];
  walkNgPackages(dir, ignored, results);
  return results;
}

/**
 * Follows TypeScript alias symbols to their underlying target symbol, guarding
 * against self-referential or cyclic alias chains.
 */
export function resolveAliasedSymbol(checker: ts.TypeChecker, sym: ts.Symbol): ts.Symbol {
  let resolved = sym;
  const seen = new Set<ts.Symbol>([resolved]);
  while (resolved.flags & ts.SymbolFlags.Alias) {
    const next = checker.getAliasedSymbol(resolved);
    if (!next || next === resolved || seen.has(next)) break;
    seen.add(next);
    resolved = next;
  }
  return resolved;
}

/**
 * Resolves aliased TypeScript symbols (with cycle guards) and returns true if the
 * underlying symbol represents a runtime value export rather than a type-only export.
 */
export function isRuntimeSymbol(checker: ts.TypeChecker, sym: ts.Symbol): boolean {
  const resolved = resolveAliasedSymbol(checker, sym);
  const valueFlags =
    ts.SymbolFlags.Function |
    ts.SymbolFlags.Class |
    ts.SymbolFlags.RegularEnum |
    ts.SymbolFlags.ConstEnum |
    ts.SymbolFlags.BlockScopedVariable |
    ts.SymbolFlags.FunctionScopedVariable;
  return (resolved.flags & valueFlags) !== 0;
}
