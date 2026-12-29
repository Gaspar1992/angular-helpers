import fs from 'node:fs';
import { isBuiltin } from 'node:module';
import path from 'node:path';
import ts from 'typescript';

const DEFAULT_WORKSPACE_ROOT = path.resolve(import.meta.dirname, '..', '..');

const SCHEMATICS_VERSION_MANIFEST_PACKAGES = [
  ['@angular-helpers/browser-web-apis', 'libs/browser-web-apis/package.json'],
  ['@angular-helpers/core', 'libs/core/package.json'],
];

/**
 * Extracts the bare npm package name from an import or require specifier
 * (handling both scoped `@scope/pkg/subpath` and unscoped `pkg/subpath` forms).
 *
 * @param {string} specifier
 * @returns {string}
 */
export function getPackageName(specifier) {
  if (specifier.startsWith('@')) {
    const parts = specifier.split('/');
    return parts.slice(0, 2).join('/');
  }
  return specifier.split('/')[0];
}

/**
 * Recursively collects all compiled `.cjs` and `.js` files under `dir`.
 *
 * @param {string} dir
 * @param {string[]} [results]
 * @returns {string[]}
 */
export function collectCompiledJsFiles(dir, results = []) {
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectCompiledJsFiles(fullPath, results);
    } else if (entry.name.endsWith('.cjs') || entry.name.endsWith('.js')) {
      results.push(fullPath);
    }
  }
  return results;
}

/**
 * Parses a compiled JS/CJS file with the TypeScript AST and collects all static
 * string-literal-like `require('...')` module specifiers.
 *
 * @param {string} filePath
 * @returns {Set<string>}
 */
export function collectStaticRequireSpecifiers(filePath) {
  const code = fs.readFileSync(filePath, 'utf8');
  const sourceFile = ts.createSourceFile(
    filePath,
    code,
    ts.ScriptTarget.Latest,
    false,
    ts.ScriptKind.JS,
  );
  const specifiers = new Set();

  const walk = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'require' &&
      node.arguments.length > 0 &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      specifiers.add(node.arguments[0].text);
    }
    node.forEachChild(walk);
  };

  sourceFile.forEachChild(walk);
  return specifiers;
}

/**
 * Scans compiled `.cjs`/`.js` files under `dir` for external `require()` calls
 * not declared in `pkgJson.dependencies` or `pkgJson.peerDependencies`.
 *
 * @param {string} dir
 * @param {{ name?: string; dependencies?: Record<string, string>; peerDependencies?: Record<string, string> }} pkgJson
 * @returns {{ compiledFiles: string[]; undeclared: Array<{ dependency: string; files: string[] }> }}
 */
export function findUndeclaredRequires(dir, pkgJson) {
  const compiledFiles = collectCompiledJsFiles(dir);
  const declaredDeps = new Set([
    ...Object.keys(pkgJson.dependencies ?? {}),
    ...Object.keys(pkgJson.peerDependencies ?? {}),
  ]);
  const undeclaredMap = new Map();

  for (const filePath of compiledFiles) {
    const relPath = path.relative(dir, filePath);
    for (const specifier of collectStaticRequireSpecifiers(filePath)) {
      if (
        specifier.startsWith('.') ||
        specifier.startsWith('/') ||
        specifier.startsWith('node:') ||
        isBuiltin(specifier)
      ) {
        continue;
      }
      const depName = getPackageName(specifier);
      if (depName === pkgJson.name) continue;
      if (!declaredDeps.has(depName)) {
        if (!undeclaredMap.has(depName)) {
          undeclaredMap.set(depName, new Set());
        }
        undeclaredMap.get(depName).add(relPath);
      }
    }
  }

  const undeclared = [...undeclaredMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dependency, files]) => ({
      dependency,
      files: [...files].sort(),
    }));

  return { compiledFiles, undeclared };
}

/**
 * Resolves `[packageName, packageJsonPath]` tuples for workspace packages included in
 * `dist/schematics/utils/versions.json`.
 *
 * @param {string} [rootDir]
 * @returns {Array<[string, string]>}
 */
export function getSchematicsVersionManifestSources(rootDir = DEFAULT_WORKSPACE_ROOT) {
  return SCHEMATICS_VERSION_MANIFEST_PACKAGES.map(([pkgName, relPath]) => [
    pkgName,
    path.resolve(rootDir, relPath),
  ]);
}
