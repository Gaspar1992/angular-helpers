#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { parseBlogFrontmatter } from './lib/blog-frontmatter.mjs';
import { discoverWorkspacePackages } from './lib/workspace-packages.mjs';
import { validatePackumentReadme } from './package-metadata-checks.mjs';

const DEFAULT_ROOT_DIR = path.resolve(import.meta.dirname, '..');
const DEFAULT_REGISTRY_URL = 'https://registry.npmjs.org';
export const DEFAULT_CACHE_DIR = path.join(os.tmpdir(), 'angular-helpers-npm-parity-cache');
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_RETRIES = 4;
const DEFAULT_RETRY_BASE_DELAY_MS = 500;
const DEFAULT_MAX_RETRY_DELAY_MS = 10_000;

/**
 * Resolves the tarball cache directory from CLI arguments (`--cache-dir`),
 * the `NPM_PARITY_CACHE_DIR` environment variable, or `DEFAULT_CACHE_DIR`.
 *
 * @param {{ argv?: string[]; env?: Record<string, string | undefined> }} [options]
 * @returns {string}
 */
export function resolveCacheDir({ argv = process.argv.slice(2), env = process.env } = {}) {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--cache-dir=')) {
      const value = arg.slice('--cache-dir='.length).trim();
      if (value.length > 0) {
        return path.resolve(value);
      }
    } else if (arg === '--cache-dir') {
      const next = argv[i + 1];
      if (typeof next === 'string' && next.trim().length > 0 && !next.startsWith('--')) {
        return path.resolve(next.trim());
      }
    }
  }

  const envDir = env.NPM_PARITY_CACHE_DIR?.trim();
  if (envDir) {
    return path.resolve(envDir);
  }

  return DEFAULT_CACHE_DIR;
}

/**
 * Parses an HTTP `Retry-After` header value (delta-seconds or HTTP-date) into milliseconds.
 *
 * @param {string | null | undefined} headerValue
 * @param {number} [now]
 * @returns {number | null}
 */
export function parseRetryAfterMs(headerValue, now = Date.now()) {
  if (typeof headerValue !== 'string') {
    return null;
  }
  const trimmed = headerValue.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed) * 1000;
  }
  const parsedDate = Date.parse(trimmed);
  if (Number.isFinite(parsedDate)) {
    return Math.max(0, parsedDate - now);
  }
  return null;
}

/**
 * Formats a GitHub Actions `::warning::` workflow command for a skipped network check.
 *
 * @param {string | undefined} warning
 * @returns {string}
 */
export function formatSkippedNetworkWarningAnnotation(warning) {
  const escapedMessage = String(warning ?? 'Transient registry outage')
    .replace(/%/g, '%25')
    .replace(/\r/g, '%0D')
    .replace(/\n/g, '%0A');
  return `::warning title=npm latest parity check skipped::Skipping npm latest parity check due to transient registry outage: ${escapedMessage}`;
}

const TS_LANGS = new Set(['', 'ts', 'typescript', 'js', 'javascript', 'tsx', 'jsx', 'mts', 'mjs']);
const SHELL_LANGS = new Set(['', 'sh', 'bash', 'zsh', 'shell', 'console', 'text', 'txt']);
const NEXT_SCOPE_RE = /(?:@next\b|-next\.\d|\bnext\s+channel\b|\bprerelease\b|\bunreleased\b)/i;

/**
 * Error class representing transient network / registry failures that should
 * degrade cleanly unless `--strict-network` is requested.
 */
export class TransientRegistryError extends Error {
  constructor(message, cause) {
    super(message, { cause });
    this.name = 'TransientRegistryError';
  }
}

/**
 * Extracts fenced code blocks from markdown along with heading context and
 * preceding prose lines so README `@next` sections can be scoped accurately.
 *
 * @param {string} markdown
 * @returns {Array<{ lang: string; code: string; startLine: number; inNextSection: boolean }>}
 */
export function extractFencedCodeBlocks(markdown) {
  const lines = markdown.split(/\r?\n/);
  const blocks = [];
  /** @type {Array<{ level: number; text: string }>} */
  const headingStack = [];
  /** @type {string[]} */
  const recentProse = [];

  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let blockLang = '';
  let blockStartLine = 0;
  /** @type {string[]} */
  let blockLines = [];
  let blockInNextSection = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (!inFence) {
      const headingMatch = /^(#{1,6})\s+(.+)$/.exec(line);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const text = headingMatch[2].trim();
        while (headingStack.length > 0 && headingStack[headingStack.length - 1].level >= level) {
          headingStack.pop();
        }
        headingStack.push({ level, text });
        recentProse.length = 0;
        continue;
      }

      const fenceOpen = /^\s*(`{3,}|~{3,})([^\s`~]*)/.exec(line);
      if (fenceOpen) {
        inFence = true;
        fenceChar = fenceOpen[1][0];
        fenceLen = fenceOpen[1].length;
        blockLang = (fenceOpen[2] || '').trim().toLowerCase();
        blockStartLine = i + 1;
        blockLines = [];

        const headingHasNext = headingStack.some((h) => NEXT_SCOPE_RE.test(h.text));
        const proseHasNext = NEXT_SCOPE_RE.test(recentProse.slice(-6).join('\n'));
        blockInNextSection = headingHasNext || proseHasNext;
        continue;
      }

      if (line.trim().length > 0) {
        recentProse.push(line.trim());
        if (recentProse.length > 10) {
          recentProse.shift();
        }
      }
    } else {
      const closeRe = new RegExp(`^\\s*${fenceChar}{${fenceLen},}\\s*$`);
      if (closeRe.test(line)) {
        blocks.push({
          lang: blockLang,
          code: blockLines.join('\n'),
          startLine: blockStartLine,
          inNextSection: blockInNextSection,
        });
        inFence = false;
        blockLines = [];
        recentProse.length = 0;
      } else {
        blockLines.push(line);
      }
    }
  }

  return blocks;
}

/**
 * Splits a `@angular-helpers/<pkg>[/<subpath>]` module specifier into package name and subpath.
 *
 * @param {string} specifier
 * @returns {{ packageName: string; subpath: string } | null}
 */
export function parseAngularHelpersSpecifier(specifier) {
  const match = /^(@angular-helpers\/[a-z0-9-]+)(?:\/(.+))?$/.exec(specifier.trim());
  if (!match) {
    return null;
  }
  return {
    packageName: match[1],
    subpath: match[2] ? `./${match[2]}` : '.',
  };
}

/**
 * Extracts `@angular-helpers/*` import statements from TypeScript/JavaScript fenced code blocks.
 *
 * @param {string} markdown
 * @param {{ respectNextSections?: boolean }} [options]
 * @returns {Array<{ packageName: string; subpath: string; specifier: string; symbols: string[]; line: number }>}
 */
export function extractCodeBlockImports(markdown, options = {}) {
  const { respectNextSections = false } = options;
  const blocks = extractFencedCodeBlocks(markdown);
  const results = [];

  for (const block of blocks) {
    if (respectNextSections && block.inNextSection) {
      continue;
    }
    if (!TS_LANGS.has(block.lang)) {
      continue;
    }
    if (!block.code.includes('@angular-helpers/')) {
      continue;
    }

    const sf = ts.createSourceFile('snippet.ts', block.code, ts.ScriptTarget.Latest, true);
    for (const stmt of sf.statements) {
      if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) {
        continue;
      }
      const specifier = stmt.moduleSpecifier.text;
      const parsed = parseAngularHelpersSpecifier(specifier);
      if (!parsed) {
        continue;
      }

      const symbols = [];
      const clause = stmt.importClause;
      if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
        for (const el of clause.namedBindings.elements) {
          const importedName = (el.propertyName ?? el.name).text;
          if (importedName) {
            symbols.push(importedName);
          }
        }
      }

      const { line } = sf.getLineAndCharacterOfPosition(stmt.getStart(sf));
      results.push({
        packageName: parsed.packageName,
        subpath: parsed.subpath,
        specifier,
        symbols,
        line: block.startLine + line + 1,
      });
    }
  }

  return results;
}

/**
 * Extracts `ng generate @angular-helpers/<pkg>:<schematic>` commands from fenced code blocks.
 *
 * @param {string} markdown
 * @param {{ respectNextSections?: boolean }} [options]
 * @returns {Array<{ packageName: string; schematic: string; line: number }>}
 */
export function extractSchematicCommands(markdown, options = {}) {
  const { respectNextSections = false } = options;
  const blocks = extractFencedCodeBlocks(markdown);
  const results = [];
  const cmdRe =
    /\b(?:ng\s+(?:generate|g)|schematics)\s+(@angular-helpers\/[a-z0-9-]+)(?:@([^\s:]+))?:([a-z0-9-]+)\b/g;

  for (const block of blocks) {
    if (respectNextSections && block.inNextSection) {
      continue;
    }
    if (!SHELL_LANGS.has(block.lang)) {
      continue;
    }
    const lines = block.code.split(/\r?\n/);
    for (let idx = 0; idx < lines.length; idx++) {
      const lineText = lines[idx];
      for (const match of lineText.matchAll(cmdRe)) {
        const tag = match[2] ?? '';
        if (respectNextSections && NEXT_SCOPE_RE.test(`@${tag}`)) {
          continue;
        }
        results.push({
          packageName: match[1],
          schematic: match[3],
          line: block.startLine + idx + 1,
        });
      }
    }
  }

  return results;
}

/**
 * Resolves a relative `.d.ts` module path inside an extracted npm package directory.
 *
 * @param {string} fromFile
 * @param {string} specifier
 * @returns {string | null}
 */
function resolveRelativeDts(fromFile, specifier) {
  if (!specifier.startsWith('.')) {
    return null;
  }
  const baseDir = path.dirname(fromFile);
  const rawTarget = path.resolve(baseDir, specifier);
  const candidates = [
    rawTarget,
    `${rawTarget}.d.ts`,
    `${rawTarget}.d.mts`,
    rawTarget.replace(/\.m?js$/, '.d.ts'),
    rawTarget.replace(/\.m?js$/, '.d.mts'),
    path.join(rawTarget, 'index.d.ts'),
    path.join(rawTarget, 'index.d.mts'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

/**
 * Extracts all exported symbol names (values and types) from a `.d.ts` entry file,
 * recursively following relative and self-package `export * from '...'` re-exports.
 *
 * @param {string} dtsFilePath
 * @param {{ packageName?: string; subpathDtsMap?: Map<string, string>; visited?: Set<string> }} [context]
 * @returns {Set<string>}
 */
export function extractDtsExports(dtsFilePath, context = {}) {
  const { packageName, subpathDtsMap, visited = new Set() } = context;
  const exports = new Set();
  const absPath = path.resolve(dtsFilePath);
  if (visited.has(absPath) || !fs.existsSync(absPath)) {
    return exports;
  }
  visited.add(absPath);

  const source = fs.readFileSync(absPath, 'utf8');
  const sf = ts.createSourceFile(absPath, source, ts.ScriptTarget.Latest, true);

  for (const stmt of sf.statements) {
    if (ts.isExportDeclaration(stmt)) {
      if (stmt.exportClause) {
        if (ts.isNamedExports(stmt.exportClause)) {
          for (const el of stmt.exportClause.elements) {
            exports.add(el.name.text);
          }
        } else if (ts.isNamespaceExport(stmt.exportClause)) {
          exports.add(stmt.exportClause.name.text);
        }
      } else if (stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)) {
        const modSpec = stmt.moduleSpecifier.text;
        let target = resolveRelativeDts(absPath, modSpec);
        if (!target && packageName && subpathDtsMap) {
          if (modSpec === packageName) {
            target = subpathDtsMap.get('.') ?? null;
          } else if (modSpec.startsWith(`${packageName}/`)) {
            const subKey = `./${modSpec.slice(packageName.length + 1)}`;
            target = subpathDtsMap.get(subKey) ?? null;
          }
        }
        if (target) {
          for (const name of extractDtsExports(target, { packageName, subpathDtsMap, visited })) {
            exports.add(name);
          }
        }
      }
      continue;
    }

    const modifiers = ts.canHaveModifiers(stmt) ? ts.getModifiers(stmt) : undefined;
    const isExported = modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ?? false;
    if (!isExported) {
      continue;
    }

    if (
      ts.isFunctionDeclaration(stmt) ||
      ts.isClassDeclaration(stmt) ||
      ts.isInterfaceDeclaration(stmt) ||
      ts.isTypeAliasDeclaration(stmt) ||
      ts.isEnumDeclaration(stmt) ||
      ts.isModuleDeclaration(stmt)
    ) {
      if (stmt.name && ts.isIdentifier(stmt.name)) {
        exports.add(stmt.name.text);
      }
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name)) {
          exports.add(decl.name.text);
        }
      }
    }
  }

  return exports;
}

/**
 * Inspects an extracted npm package directory (`package/`) to collect its
 * exported subpaths, exported symbol names per subpath, and published schematics.
 *
 * @param {string} packageDir
 * @returns {{
 *   name: string;
 *   version: string;
 *   subpaths: Map<string, Set<string>>;
 *   schematics: Set<string>;
 * }}
 */
export function inspectExtractedPackage(packageDir) {
  const pkgJsonPath = path.join(packageDir, 'package.json');
  const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
  /** @type {Map<string, string>} */
  const subpathDtsMap = new Map();
  /** @type {Map<string, Set<string>>} */
  const subpaths = new Map();

  const rawExports = pkgJson.exports;
  if (rawExports && typeof rawExports === 'object') {
    for (const [subpath, target] of Object.entries(rawExports)) {
      if (subpath === './package.json') {
        continue;
      }
      let typesRel = null;
      if (typeof target === 'string') {
        typesRel = target.endsWith('.d.ts') || target.endsWith('.d.mts') ? target : null;
      } else if (target && typeof target === 'object') {
        typesRel = target.types ?? target.typings ?? null;
      }
      if (!typesRel && subpath === '.') {
        typesRel = pkgJson.types ?? pkgJson.typings ?? null;
      }
      if (typesRel) {
        subpathDtsMap.set(subpath, path.resolve(packageDir, typesRel));
      } else {
        subpaths.set(subpath, new Set());
      }
    }
  } else if (pkgJson.types || pkgJson.typings) {
    subpathDtsMap.set('.', path.resolve(packageDir, pkgJson.types ?? pkgJson.typings));
  }

  for (const [subpath, dtsPath] of subpathDtsMap.entries()) {
    subpaths.set(subpath, extractDtsExports(dtsPath, { packageName: pkgJson.name, subpathDtsMap }));
  }

  const schematics = new Set();
  if (typeof pkgJson.schematics === 'string' && pkgJson.schematics.trim().length > 0) {
    const collectionPath = path.resolve(packageDir, pkgJson.schematics);
    if (fs.existsSync(collectionPath)) {
      const collection = JSON.parse(fs.readFileSync(collectionPath, 'utf8'));
      if (collection.schematics && typeof collection.schematics === 'object') {
        for (const name of Object.keys(collection.schematics)) {
          schematics.add(name);
        }
      }
    }
  }

  return {
    name: pkgJson.name,
    version: pkgJson.version,
    subpaths,
    schematics,
  };
}

/**
 * Performs an HTTP fetch with timeout, exponential backoff, and `Retry-After` support,
 * throwing `TransientRegistryError` on network errors, timeouts, 429, or 5xx responses.
 *
 * @param {string} url
 * @param {{
 *   fetchImpl?: typeof fetch;
 *   timeoutMs?: number;
 *   retries?: number;
 *   baseDelayMs?: number;
 *   maxRetryDelayMs?: number;
 *   headers?: Record<string, string>;
 *   sleep?: (ms: number) => Promise<void>;
 *   now?: () => number;
 * }} [options]
 */
export async function fetchWithRetry(url, options = {}) {
  const {
    fetchImpl = globalThis.fetch,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    retries = DEFAULT_RETRIES,
    baseDelayMs = DEFAULT_RETRY_BASE_DELAY_MS,
    maxRetryDelayMs = DEFAULT_MAX_RETRY_DELAY_MS,
    headers = {},
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now = Date.now,
  } = options;

  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    let retryAfterMs = null;
    try {
      const res = await fetchImpl(url, {
        headers,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 429 || res.status >= 500) {
        const retryAfterHeader =
          typeof res.headers?.get === 'function' ? res.headers.get('retry-after') : null;
        retryAfterMs = parseRetryAfterMs(retryAfterHeader, now());
        lastError = new TransientRegistryError(
          `Registry responded with HTTP ${res.status} for ${url}`,
        );
      } else {
        return res;
      }
    } catch (err) {
      lastError = new TransientRegistryError(
        `Network error fetching ${url}: ${err instanceof Error ? err.message : String(err)}`,
        err,
      );
    }

    if (attempt < retries) {
      const backoffMs = baseDelayMs * 2 ** attempt;
      const delayMs = Math.min(retryAfterMs !== null ? retryAfterMs : backoffMs, maxRetryDelayMs);
      await sleep(delayMs);
    }
  }

  throw lastError;
}

/**
 * Fetches npm `latest` metadata and extracts (with disk caching) the tarball for each workspace package.
 *
 * @param {Array<{ slug: string; name: string }>} packages
 * @param {{
 *   registryUrl?: string;
 *   cacheDir?: string;
 *   fetchImpl?: typeof fetch;
 *   timeoutMs?: number;
 *   retries?: number;
 * }} [options]
 * @returns {Promise<Map<string, ReturnType<typeof inspectExtractedPackage>>>}
 */
export async function fetchPublishedLatestPackages(packages, options = {}) {
  const {
    registryUrl = DEFAULT_REGISTRY_URL,
    cacheDir = DEFAULT_CACHE_DIR,
    fetchImpl = globalThis.fetch,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    retries = DEFAULT_RETRIES,
  } = options;

  fs.mkdirSync(cacheDir, { recursive: true });
  const results = new Map();

  await Promise.all(
    packages.map(async (pkg) => {
      const encodedName = encodeURIComponent(pkg.name);
      const metadataUrl = `${registryUrl.replace(/\/+$/, '')}/${encodedName}`;
      const metaRes = await fetchWithRetry(metadataUrl, {
        fetchImpl,
        timeoutMs,
        retries,
        headers: { accept: 'application/json' },
      });

      if (metaRes.status === 404) {
        return;
      }
      if (!metaRes.ok) {
        throw new TransientRegistryError(
          `Unexpected HTTP ${metaRes.status} fetching metadata for ${pkg.name}`,
        );
      }

      const metadata = await metaRes.json();
      const latestVersion = metadata?.['dist-tags']?.latest;
      if (!latestVersion) {
        return;
      }

      const tarballUrl = metadata?.versions?.[latestVersion]?.dist?.tarball;
      if (!tarballUrl) {
        throw new TransientRegistryError(`Missing tarball URL for ${pkg.name}@${latestVersion}`);
      }

      const pkgCacheDir = path.join(cacheDir, `${pkg.slug}@${latestVersion}`);
      const readyMarker = path.join(pkgCacheDir, '.ready');
      const extractedPkgDir = path.join(pkgCacheDir, 'package');

      if (!fs.existsSync(readyMarker) || !fs.existsSync(extractedPkgDir)) {
        const tgzRes = await fetchWithRetry(tarballUrl, {
          fetchImpl,
          timeoutMs,
          retries,
        });
        if (!tgzRes.ok) {
          throw new TransientRegistryError(
            `Failed to download tarball ${tarballUrl} (HTTP ${tgzRes.status})`,
          );
        }

        const buffer = Buffer.from(await tgzRes.arrayBuffer());
        const tmpDir = fs.mkdtempSync(path.join(cacheDir, `${pkg.slug}-tmp-`));
        const tgzPath = path.join(tmpDir, 'pkg.tgz');
        try {
          fs.writeFileSync(tgzPath, buffer);
          fs.mkdirSync(pkgCacheDir, { recursive: true });
          execFileSync('tar', ['-xzf', tgzPath, '-C', pkgCacheDir], { stdio: 'pipe' });
          fs.writeFileSync(readyMarker, `${latestVersion}\n`, 'utf8');
        } finally {
          fs.rmSync(tmpDir, { recursive: true, force: true });
        }
      }

      results.set(pkg.name, {
        ...inspectExtractedPackage(extractedPkgDir),
        readme: typeof metadata?.readme === 'string' ? metadata.readme : '',
        readmeFilename: typeof metadata?.readmeFilename === 'string' ? metadata.readmeFilename : '',
      });
    }),
  );

  return results;
}

/**
 * Validates a markdown document against the published npm `latest` package surface.
 *
 * @param {{
 *   filePath: string;
 *   markdown: string;
 *   respectNextSections: boolean;
 *   publishedPackages: Map<string, { name: string; version: string; subpaths: Map<string, Set<string>>; schematics: Set<string> }>;
 * }} params
 * @returns {Array<{ file: string; line: number; message: string }>}
 */
export function validateMarkdownAgainstPackages({
  filePath,
  markdown,
  respectNextSections,
  publishedPackages,
}) {
  const issues = [];

  const imports = extractCodeBlockImports(markdown, { respectNextSections });
  for (const imp of imports) {
    const pkg = publishedPackages.get(imp.packageName);
    if (!pkg) {
      issues.push({
        file: filePath,
        line: imp.line,
        message: `Package "${imp.packageName}" is not published on npm latest`,
      });
      continue;
    }

    const exportedSymbols = pkg.subpaths.get(imp.subpath);
    if (!exportedSymbols) {
      const available = [...pkg.subpaths.keys()].sort().join(', ');
      issues.push({
        file: filePath,
        line: imp.line,
        message: `Subpath "${imp.specifier}" is not exported by ${pkg.name}@${pkg.version} on npm latest (available: ${available})`,
      });
      continue;
    }

    for (const symbol of imp.symbols) {
      if (!exportedSymbols.has(symbol)) {
        issues.push({
          file: filePath,
          line: imp.line,
          message: `Export "${symbol}" from "${imp.specifier}" is not present in ${pkg.name}@${pkg.version} on npm latest`,
        });
      }
    }
  }

  const schematics = extractSchematicCommands(markdown, { respectNextSections });
  for (const cmd of schematics) {
    const pkg = publishedPackages.get(cmd.packageName);
    if (!pkg) {
      issues.push({
        file: filePath,
        line: cmd.line,
        message: `Schematic package "${cmd.packageName}" is not published on npm latest`,
      });
      continue;
    }
    if (!pkg.schematics.has(cmd.schematic)) {
      const available = [...pkg.schematics].sort().join(', ') || 'none';
      issues.push({
        file: filePath,
        line: cmd.line,
        message: `Schematic "${cmd.packageName}:${cmd.schematic}" is not published in ${pkg.name}@${pkg.version} on npm latest (available: ${available})`,
      });
    }
  }

  return issues;
}

/**
 * Runs end-to-end npm `latest` parity verification across `stable` blog posts and `libs/<pkg>/README.md`.
 *
 * @param {{
 *   rootDir?: string;
 *   strictNetwork?: boolean;
 *   cacheDir?: string;
 *   publishedPackages?: Map<string, ReturnType<typeof inspectExtractedPackage>>;
 *   fetchPackages?: typeof fetchPublishedLatestPackages;
 * }} [options]
 */
export async function verifyNpmParity(options = {}) {
  const {
    rootDir = DEFAULT_ROOT_DIR,
    strictNetwork = false,
    cacheDir,
    publishedPackages: providedPackages,
    fetchPackages = fetchPublishedLatestPackages,
  } = options;

  const workspace = discoverWorkspacePackages(rootDir);
  let publishedPackages = providedPackages;

  if (!publishedPackages) {
    try {
      publishedPackages =
        cacheDir !== undefined
          ? await fetchPackages(workspace.all, { cacheDir })
          : await fetchPackages(workspace.all);
    } catch (err) {
      if (err instanceof TransientRegistryError && !strictNetwork) {
        return {
          status: 'skipped-network',
          warning: err.message,
          checkedBlogPosts: 0,
          skippedNonStableBlogPosts: 0,
          checkedReadmes: 0,
          issues: [],
          warnings: [],
        };
      }
      throw err;
    }
  }

  const issues = [];
  const warnings = [];
  let checkedBlogPosts = 0;
  let skippedNonStableBlogPosts = 0;
  let checkedReadmes = 0;

  // 1. Validate stable blog posts and guard against stale `channel: 'next'` posts
  const blogDir = path.join(rootDir, 'apps', 'web', 'public', 'content', 'blog');
  if (fs.existsSync(blogDir)) {
    const blogFiles = fs
      .readdirSync(blogDir)
      .filter((name) => name.endsWith('.md'))
      .sort();

    for (const fileName of blogFiles) {
      const fullPath = path.join(blogDir, fileName);
      const relPath = path.relative(rootDir, fullPath).replace(/\\/g, '/');
      const raw = fs.readFileSync(fullPath, 'utf8');
      const fm = parseBlogFrontmatter(raw);

      if (fm.channel === 'experimental') {
        skippedNonStableBlogPosts++;
        continue;
      }

      if (fm.channel === 'next') {
        skippedNonStableBlogPosts++;
        const imports = extractCodeBlockImports(raw, { respectNextSections: false });
        const schematics = extractSchematicCommands(raw, { respectNextSections: false });

        if (imports.length > 0 || schematics.length > 0) {
          const missingAgainstLatest = validateMarkdownAgainstPackages({
            filePath: relPath,
            markdown: raw,
            respectNextSections: false,
            publishedPackages,
          });

          if (missingAgainstLatest.length === 0) {
            const referencedPackages = [
              ...new Set([
                ...imports.map((imp) => imp.packageName),
                ...schematics.map((cmd) => cmd.packageName),
              ]),
            ]
              .sort()
              .map((pkgName) => {
                const published = publishedPackages.get(pkgName);
                return published ? `${pkgName}@${published.version}` : pkgName;
              })
              .join(', ');
            const channelLineIdx = raw.split(/\r?\n/).findIndex((l) => /^\s*channel\s*:/.test(l));
            issues.push({
              file: relPath,
              line: channelLineIdx >= 0 ? channelLineIdx + 1 : 1,
              message: `Blog post has channel: 'next' but all referenced exports/schematics (${referencedPackages}) are already published on npm latest. Promote it to 'stable' by removing channel: 'next' from frontmatter and posts.data.ts.`,
            });
          }
        }
        continue;
      }

      checkedBlogPosts++;
      issues.push(
        ...validateMarkdownAgainstPackages({
          filePath: relPath,
          markdown: raw,
          respectNextSections: false,
          publishedPackages,
        }),
      );
    }
  }

  // 2. Validate package READMEs (respecting explicit @next-scoped sections)
  for (const pkg of workspace.all) {
    const readmePath = path.join(rootDir, 'libs', pkg.slug, 'README.md');
    if (!fs.existsSync(readmePath)) {
      continue;
    }
    checkedReadmes++;
    const relPath = path.relative(rootDir, readmePath).replace(/\\/g, '/');
    const raw = fs.readFileSync(readmePath, 'utf8');
    issues.push(
      ...validateMarkdownAgainstPackages({
        filePath: relPath,
        markdown: raw,
        respectNextSections: true,
        publishedPackages,
      }),
    );
  }

  // 3. Validate published npm `latest` packument README and required discovery links.
  //    Enforce as a hard error when the published `latest` version matches the workspace
  //    package version. When the workspace version differs (for example, a PR bumping
  //    versions to fix an immutable older release or a package still on the `next` channel),
  //    record a non-blocking warning so release-fix PRs are not deadlocked.
  for (const pkg of workspace.all) {
    const published = publishedPackages.get(pkg.name);
    if (!published) {
      continue;
    }

    const packumentValidation = validatePackumentReadme(
      `${published.name}@${published.version}`,
      published,
      { requireReadmeFilename: false },
    );
    const isCurrentWorkspaceVersion = pkg.version === published.version;
    for (const message of packumentValidation.errors) {
      const entry = {
        file: `npm:${published.name}@${published.version}`,
        line: 1,
        message,
      };
      if (isCurrentWorkspaceVersion) {
        issues.push(entry);
      } else {
        warnings.push({
          ...entry,
          message: `${message} (pending release: workspace version is ${pkg.version ?? 'unknown'})`,
        });
      }
    }
  }

  return {
    status: issues.length === 0 ? 'passed' : 'failed',
    checkedBlogPosts,
    skippedNonStableBlogPosts,
    checkedReadmes,
    issues,
    warnings,
  };
}

async function main() {
  const strictNetwork = process.argv.includes('--strict-network');
  const cacheDir = resolveCacheDir({ argv: process.argv.slice(2), env: process.env });
  console.log('📦 Verifying blog posts & package READMEs against npm latest...');

  const result = await verifyNpmParity({ strictNetwork, cacheDir });

  if (result.status === 'skipped-network') {
    if (process.env.GITHUB_ACTIONS === 'true') {
      console.log(formatSkippedNetworkWarningAnnotation(result.warning));
    }
    console.warn(`⚠️  Skipping npm latest parity check due to transient registry outage:`);
    console.warn(`   ${result.warning}`);
    process.exit(0);
  }

  console.log(
    `   Checked ${result.checkedBlogPosts} stable blog posts (skipped ${result.skippedNonStableBlogPosts} next/experimental) and ${result.checkedReadmes} package READMEs.`,
  );

  if (result.warnings.length > 0) {
    console.warn(
      `\n⚠️  Found ${result.warnings.length} non-blocking npm latest packument warning(s):\n`,
    );
    for (const warning of result.warnings) {
      console.warn(`⚠️  ${warning.file}:${warning.line} — ${warning.message}`);
    }
  }

  if (result.issues.length > 0) {
    console.error(`\n❌ Found ${result.issues.length} npm latest parity error(s):\n`);
    for (const issue of result.issues) {
      console.error(`❌ ${issue.file}:${issue.line} — ${issue.message}`);
    }
    process.exit(1);
  }

  console.log('✅ All stable blog posts and package READMEs match published npm latest!');
}

const isDirectExecution =
  process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isDirectExecution) {
  main().catch((err) => {
    console.error('❌ npm parity verification failed:', err);
    process.exit(1);
  });
}
