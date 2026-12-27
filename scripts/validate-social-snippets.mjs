#!/usr/bin/env node
/**
 * TypeScript Snippet Validator for Social Content & Package READMEs
 *
 * Extracts fenced `ts` / `typescript` blocks from LinkedIn drafts, all blog
 * posts, spotlight code cards, and published `libs/<pkg>/README.md` files,
 * then type-checks them against the workspace `tsconfig.json` path mappings using
 * the TypeScript compiler API.
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  NodeJSFileSystem,
  NgtscProgram,
  createCompilerHost,
  setFileSystem,
} from '@angular/compiler-cli';
import ts from 'typescript';

export const DEFAULT_BLOG_MIN_PUBLISHED_AT = null;

export const DEFAULT_ROOT_READMES = Object.freeze(['README.md', 'README.es.md']);

let ngFileSystemInitialized = false;

function ensureNgFileSystem() {
  if (!ngFileSystemInitialized) {
    setFileSystem(new NodeJSFileSystem());
    ngFileSystemInitialized = true;
  }
}

export const DEFAULT_PUBLISHED_PACKAGES = Object.freeze([
  'core',
  'browser-web-apis',
  'security',
  'storage',
  'worker-http',
  'openlayers',
  'yjs',
  'testing',
  'schematics',
]);

const VIRTUAL_DIR_NAME = '__social_snippets__';

const AMBIENT_STUBS = `
import type { Signal, Type } from '@angular/core';
import type { LayerFactory } from '@angular-helpers/openlayers/layers';
import type * as Y from 'yjs';

declare global {
  const count: Signal<number>;
  const search: Signal<string>;
  const yMap: Y.Map<unknown>;
  const createCustomLayer: LayerFactory;
  const MyComponent: Type<unknown>;
  const App: Type<unknown>;
  const AppComponent: Type<unknown>;
  const CityCardComponent: Type<unknown>;
  const telemetry: {
    warn(message: string, ...args: unknown[]): void;
    error(message: string, ...args: unknown[]): void;
  };
  const runtimeSecret: string;
  const runtimeConfig: {
    storagePassphrase: string;
  };
  function it(name: string, fn: () => void | Promise<void>): void;
  function expect(value: unknown): {
    toBeTruthy(): void;
    toHaveBeenCalledWith(...args: unknown[]): void;
  };
}

export {};
`;

const PROFILE_CARD_STUB = `
import type { InputSignal, OutputEmitterRef } from '@angular/core';

export declare class ProfileCardComponent {
  readonly name: InputSignal<string>;
  readonly role: InputSignal<string>;
  readonly saved: OutputEmitterRef<string>;
}
`;

const TS_FENCE_REGEX = /```(?:typescript|ts)\r?\n([\s\S]*?)```/gi;

function extractPublishedAt(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return null;

  let fallbackDate = null;
  for (const line of match[1].split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith('publishedAt:')) {
      const rawValue = trimmed.slice('publishedAt:'.length).trim();
      return rawValue.replace(/^['"]|['"]$/g, '');
    }
    if (fallbackDate === null && trimmed.startsWith('date:')) {
      const rawValue = trimmed.slice('date:'.length).trim();
      fallbackDate = rawValue.replace(/^['"]|['"]$/g, '');
    }
  }
  return fallbackDate;
}

/**
 * Extracts fenced `ts` / `typescript` snippets referencing `@angular-helpers/`
 * from a Markdown document.
 */
export function extractTsSnippetsFromMarkdown(content, sourcePath) {
  const snippets = [];
  let blockIndex = 0;

  for (const match of content.matchAll(TS_FENCE_REGEX)) {
    blockIndex += 1;
    const code = match[1] ?? '';
    if (!code.includes('@angular-helpers/')) {
      continue;
    }
    snippets.push({
      sourcePath,
      index: blockIndex,
      code,
    });
  }

  return snippets;
}

function collectMarkdownFilesRecursive(dirPath, files = []) {
  if (!fs.existsSync(dirPath)) return files;

  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      collectMarkdownFilesRecursive(fullPath, files);
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      files.push(fullPath);
    }
  }
  return files;
}

/**
 * Collects TypeScript snippets from LinkedIn draft markdown files under `rootDir`.
 */
export function collectLinkedInSnippets(rootDir = path.resolve('docs/social/linkedin')) {
  const mdFiles = collectMarkdownFilesRecursive(rootDir).sort();
  const snippets = [];

  for (const filePath of mdFiles) {
    const content = fs.readFileSync(filePath, 'utf8');
    snippets.push(...extractTsSnippetsFromMarkdown(content, filePath));
  }

  return snippets;
}

/**
 * Collects TypeScript snippets from blog posts (optionally filtered to posts
 * published on or after `minPublishedAt`).
 */
export function collectBlogSnippets({
  blogDir = path.resolve('apps/web/public/content/blog'),
  minPublishedAt = DEFAULT_BLOG_MIN_PUBLISHED_AT,
} = {}) {
  if (!fs.existsSync(blogDir)) return [];

  const mdFiles = fs
    .readdirSync(blogDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => path.join(blogDir, entry.name))
    .sort();

  const snippets = [];
  for (const filePath of mdFiles) {
    const content = fs.readFileSync(filePath, 'utf8');
    if (minPublishedAt) {
      const publishedAt = extractPublishedAt(content);
      if (!publishedAt || publishedAt < minPublishedAt) {
        continue;
      }
    }
    snippets.push(...extractTsSnippetsFromMarkdown(content, filePath));
  }

  return snippets;
}

/**
 * Converts spotlight card definitions into snippet descriptors.
 */
export function collectCardSnippets(
  cards,
  sourcePath = path.resolve('scripts/generate-social-code-cards.mjs'),
) {
  return cards
    .filter((card) => !card.language || card.language === 'typescript' || card.language === 'ts')
    .map((card, idx) => ({
      sourcePath: `${sourcePath}#${card.slug}`,
      index: idx + 1,
      code: card.code,
    }));
}

/**
 * Collects TypeScript snippets from root repository READMEs (`README.md`, `README.es.md`).
 */
export function collectRootReadmeSnippets({
  repoRoot = process.cwd(),
  files = DEFAULT_ROOT_READMES,
} = {}) {
  const snippets = [];
  for (const fileName of files) {
    const readmePath = path.resolve(repoRoot, fileName);
    if (!fs.existsSync(readmePath)) continue;

    const content = fs.readFileSync(readmePath, 'utf8');
    snippets.push(...extractTsSnippetsFromMarkdown(content, readmePath));
  }

  return snippets;
}

/**
 * Collects TypeScript snippets from published package READMEs (`libs/<pkg>/README.md`).
 */
export function collectPackageReadmeSnippets({
  libsDir = path.resolve('libs'),
  packages = DEFAULT_PUBLISHED_PACKAGES,
} = {}) {
  if (!fs.existsSync(libsDir)) return [];

  const snippets = [];
  for (const pkg of packages) {
    const readmePath = path.join(libsDir, pkg, 'README.md');
    if (!fs.existsSync(readmePath)) continue;

    const content = fs.readFileSync(readmePath, 'utf8');
    snippets.push(...extractTsSnippetsFromMarkdown(content, readmePath));
  }

  return snippets;
}

function loadCompilerOptions(repoRoot, tsconfigPath, { verbatimModuleSyntax } = {}) {
  const readResult = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
  if (readResult.error) {
    const msg = ts.flattenDiagnosticMessageText(readResult.error.messageText, '\n');
    throw new Error(`Failed to read ${tsconfigPath}: ${msg}`);
  }

  const parsed = ts.parseJsonConfigFileContent(
    readResult.config,
    ts.sys,
    path.dirname(tsconfigPath),
  );

  const angularOptions = readResult.config?.angularCompilerOptions ?? {};

  return {
    ...parsed.options,
    ...angularOptions,
    noEmit: true,
    skipLibCheck: true,
    strict: true,
    strictTemplates: angularOptions.strictTemplates ?? true,
    verbatimModuleSyntax:
      verbatimModuleSyntax !== undefined
        ? verbatimModuleSyntax
        : parsed.options.verbatimModuleSyntax,
    rootDir: undefined,
    composite: false,
    incremental: false,
    pathsBasePath: repoRoot,
  };
}

function formatDiagnosticCode(code) {
  if (typeof code === 'number' && code <= -990000 && code >= -999999) {
    return `NG${Math.abs(code) - 990000}`;
  }
  return `TS${code}`;
}

function formatDiagnosticError(diagnostic, snippet, repoRoot) {
  const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ');
  let location = '';
  if (diagnostic.file && diagnostic.start !== undefined) {
    const { line, character } = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);
    location = `, line ${line + 1}:${character + 1}`;
  }

  const displayPath = path.isAbsolute(snippet.sourcePath)
    ? path.relative(repoRoot, snippet.sourcePath)
    : snippet.sourcePath;

  return `${displayPath} (snippet #${snippet.index}${location}): ${formatDiagnosticCode(diagnostic.code)} ${message}`;
}

function createVirtualHost(baseHost, virtualDir, virtualFiles) {
  return {
    ...baseHost,
    directoryExists(dirName) {
      if (path.resolve(dirName) === virtualDir) return true;
      return baseHost.directoryExists ? baseHost.directoryExists(dirName) : true;
    },
    fileExists(fileName) {
      const normalized = path.resolve(fileName);
      if (virtualFiles.has(normalized)) return true;
      return baseHost.fileExists(fileName);
    },
    readFile(fileName) {
      const normalized = path.resolve(fileName);
      if (virtualFiles.has(normalized)) return virtualFiles.get(normalized);
      return baseHost.readFile(fileName);
    },
    getSourceFile(fileName, languageVersion, onError, shouldCreateNewSourceFile) {
      const normalized = path.resolve(fileName);
      if (virtualFiles.has(normalized)) {
        return ts.createSourceFile(fileName, virtualFiles.get(normalized), languageVersion, true);
      }
      return baseHost.getSourceFile(fileName, languageVersion, onError, shouldCreateNewSourceFile);
    },
  };
}

/**
 * Type-checks extracted TypeScript snippets in a single in-memory program
 * using the workspace `tsconfig.json` path mappings. By default, runs Angular's
 * `@angular/compiler-cli` (`ngc`) with `verbatimModuleSyntax: true` and
 * `strictTemplates: true` preserved from `tsconfig.json`.
 */
export function typeCheckSnippets(
  snippets,
  {
    repoRoot = process.cwd(),
    tsconfigPath = path.resolve(repoRoot, 'tsconfig.json'),
    useAngularCompiler = true,
    verbatimModuleSyntax,
  } = {},
) {
  if (!snippets || snippets.length === 0) {
    return { valid: true, errors: [], checkedSnippets: 0 };
  }

  const compilerOptions = loadCompilerOptions(repoRoot, tsconfigPath, { verbatimModuleSyntax });
  const virtualDir = path.join(repoRoot, VIRTUAL_DIR_NAME);
  const stubsPath = path.join(virtualDir, 'ambient-stubs.d.ts');
  const profileCardPath = path.join(virtualDir, 'profile-card.component.ts');

  const virtualFiles = new Map();
  virtualFiles.set(stubsPath, AMBIENT_STUBS);
  virtualFiles.set(profileCardPath, PROFILE_CARD_STUB);

  const snippetByVirtualPath = new Map();
  const rootNames = [stubsPath];

  for (let i = 0; i < snippets.length; i += 1) {
    const snippet = snippets[i];
    const virtualPath = path.join(virtualDir, `snippet-${i + 1}.ts`);
    const hasModuleSyntax = /^\s*(?:import|export)\b/m.test(snippet.code);
    const sourceText = hasModuleSyntax ? snippet.code : `${snippet.code}\nexport {};\n`;

    virtualFiles.set(virtualPath, sourceText);
    snippetByVirtualPath.set(virtualPath, snippet);
    rootNames.push(virtualPath);
  }

  const errors = [];

  if (useAngularCompiler) {
    ensureNgFileSystem();
    const baseHost = createCompilerHost({ options: compilerOptions });
    const host = createVirtualHost(baseHost, virtualDir, virtualFiles);
    const program = new NgtscProgram(rootNames, compilerOptions, host);
    const diagnostics = [
      ...program.getTsSyntacticDiagnostics(),
      ...program.getTsSemanticDiagnostics(),
      ...program.getNgSemanticDiagnostics(),
      ...program.getNgStructuralDiagnostics(),
    ];

    for (const diagnostic of diagnostics) {
      if (diagnostic.category !== ts.DiagnosticCategory.Error) continue;
      const filePath = diagnostic.file?.fileName ? path.resolve(diagnostic.file.fileName) : null;
      const snippet = filePath ? snippetByVirtualPath.get(filePath) : null;
      if (!snippet) continue;

      errors.push(formatDiagnosticError(diagnostic, snippet, repoRoot));
    }
  } else {
    const baseHost = ts.createCompilerHost(compilerOptions);
    const host = createVirtualHost(baseHost, virtualDir, virtualFiles);
    const program = ts.createProgram(rootNames, compilerOptions, host);

    for (const [virtualPath, snippet] of snippetByVirtualPath.entries()) {
      const sourceFile = program.getSourceFile(virtualPath);
      if (!sourceFile) continue;

      const diagnostics = ts.getPreEmitDiagnostics(program, sourceFile);
      for (const diagnostic of diagnostics) {
        if (diagnostic.category !== ts.DiagnosticCategory.Error) continue;
        errors.push(formatDiagnosticError(diagnostic, snippet, repoRoot));
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    checkedSnippets: snippets.length,
  };
}
