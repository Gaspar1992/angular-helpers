import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import type { DemoCardConfig } from '../apps/web/src/app/demo/shared/demo-card.component';
import type {
  StackBlitzDemoOptions,
  StackBlitzPayload,
} from '../apps/web/src/app/demo/shared/stackblitz.service';

export type DemoValidationRule =
  | 'source-path'
  | 'package-import'
  | 'component-class'
  | 'template-pipe'
  | 'di-provider'
  | 'peer-dependency'
  | 'worker-file'
  | 'angular-version';

export interface DemoValidationIssue {
  readonly demoId: string;
  readonly rule: DemoValidationRule;
  readonly message: string;
}

export interface DemoValidationOptions {
  readonly repoRoot: string;
  readonly baseAngularDependencies: Readonly<Record<string, string>>;
  readonly buildPayload: (options: StackBlitzDemoOptions) => StackBlitzPayload;
}

const KNOWN_TEMPLATE_PIPES: Readonly<Record<string, string>> = {
  json: 'JsonPipe',
  async: 'AsyncPipe',
  date: 'DatePipe',
  number: 'DecimalPipe',
  percent: 'PercentPipe',
  currency: 'CurrencyPipe',
  slice: 'SlicePipe',
  keyvalue: 'KeyValuePipe',
  titlecase: 'TitleCasePipe',
  uppercase: 'UpperCasePipe',
  lowercase: 'LowerCasePipe',
};

const REQUIRED_PEER_PACKAGES: Readonly<Record<string, readonly string[]>> = {
  '@angular-helpers/openlayers': ['ol'],
  '@angular-helpers/yjs': ['yjs', 'y-indexeddb', 'y-protocols'],
  '@angular-helpers/storage': ['@toon-format/toon'],
  '@angular-helpers/worker-http': ['seroval', '@toon-format/toon', 'web-streams-polyfill'],
};

const BUILTIN_ANGULAR_SCOPES = new Set([
  '@angular/core',
  '@angular/common',
  '@angular/forms',
  '@angular/platform-browser',
  '@angular/router',
  'rxjs',
]);

interface RepoValidatorContext {
  readonly repoRoot: string;
  readonly entryPointMap: Map<string, string>;
  readonly exportCache: Map<string, Set<string>>;
  readonly nonRootServices: Set<string>;
}

function loadTsConfigEntryPoints(repoRoot: string): Map<string, string> {
  const tsconfigPath = path.resolve(repoRoot, 'tsconfig.json');
  const raw = fs.readFileSync(tsconfigPath, 'utf8');
  const parsed = ts.parseConfigFileTextToJson(tsconfigPath, raw);
  const paths = (parsed.config?.compilerOptions?.paths ?? {}) as Record<string, string[]>;
  const map = new Map<string, string>();
  for (const [specifier, targets] of Object.entries(paths)) {
    if (!specifier.startsWith('@angular-helpers/') || specifier.includes('*')) {
      continue;
    }
    const target = targets[0];
    if (target) {
      map.set(specifier, path.resolve(repoRoot, target));
    }
  }
  return map;
}

function resolveRelativeTsFile(fromFile: string, moduleSpecifier: string): string | null {
  const baseDir = path.dirname(fromFile);
  const candidate = path.resolve(baseDir, moduleSpecifier);
  const candidates = [
    candidate,
    `${candidate}.ts`,
    `${candidate}.mts`,
    path.join(candidate, 'index.ts'),
  ];
  for (const file of candidates) {
    if (fs.existsSync(file) && fs.statSync(file).isFile()) {
      return file;
    }
  }
  return null;
}

function collectExportsFromFile(
  filePath: string,
  entryPointMap: Map<string, string>,
  cache: Map<string, Set<string>>,
  visiting: Set<string>,
): Set<string> {
  const cached = cache.get(filePath);
  if (cached) {
    return cached;
  }
  if (visiting.has(filePath) || !fs.existsSync(filePath)) {
    return new Set<string>();
  }
  visiting.add(filePath);

  const exportsSet = new Set<string>();
  const sourceText = fs.readFileSync(filePath, 'utf8');
  const sf = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true);

  const hasExportModifier = (node: ts.Node): boolean =>
    ts.canHaveModifiers(node) &&
    (ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ?? false);

  for (const stmt of sf.statements) {
    if (ts.isExportDeclaration(stmt)) {
      const moduleSpec =
        stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)
          ? stmt.moduleSpecifier.text
          : null;

      if (stmt.exportClause && ts.isNamedExports(stmt.exportClause)) {
        for (const el of stmt.exportClause.elements) {
          exportsSet.add(el.name.text);
        }
      } else if (!stmt.exportClause && moduleSpec) {
        let targetFile: string | null = null;
        if (moduleSpec.startsWith('.')) {
          targetFile = resolveRelativeTsFile(filePath, moduleSpec);
        } else if (entryPointMap.has(moduleSpec)) {
          targetFile = entryPointMap.get(moduleSpec) ?? null;
        }
        if (targetFile) {
          const nested = collectExportsFromFile(targetFile, entryPointMap, cache, visiting);
          for (const sym of nested) {
            exportsSet.add(sym);
          }
        }
      }
      continue;
    }

    if (!hasExportModifier(stmt)) {
      continue;
    }

    if (
      (ts.isFunctionDeclaration(stmt) ||
        ts.isClassDeclaration(stmt) ||
        ts.isInterfaceDeclaration(stmt) ||
        ts.isTypeAliasDeclaration(stmt) ||
        ts.isEnumDeclaration(stmt)) &&
      stmt.name
    ) {
      exportsSet.add(stmt.name.text);
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name)) {
          exportsSet.add(decl.name.text);
        }
      }
    }
  }

  visiting.delete(filePath);
  cache.set(filePath, exportsSet);
  return exportsSet;
}

function collectNonRootServices(repoRoot: string): Set<string> {
  const nonRoot = new Set<string>();
  const libsDir = path.resolve(repoRoot, 'libs');
  if (!fs.existsSync(libsDir)) {
    return nonRoot;
  }

  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === 'dist') {
          continue;
        }
        walk(fullPath);
      } else if (
        entry.isFile() &&
        entry.name.endsWith('.ts') &&
        !entry.name.endsWith('.spec.ts') &&
        !entry.name.endsWith('.bench.ts')
      ) {
        const text = fs.readFileSync(fullPath, 'utf8');
        if (!text.includes('@Injectable')) {
          continue;
        }
        const sf = ts.createSourceFile(fullPath, text, ts.ScriptTarget.Latest, true);
        for (const stmt of sf.statements) {
          if (!ts.isClassDeclaration(stmt) || !stmt.name) {
            continue;
          }
          const decorators = ts.canHaveDecorators(stmt) ? (ts.getDecorators(stmt) ?? []) : [];
          const injectableDec = decorators.find((dec) => {
            if (!ts.isCallExpression(dec.expression)) {
              return false;
            }
            return (
              ts.isIdentifier(dec.expression.expression) &&
              dec.expression.expression.text === 'Injectable'
            );
          });
          if (!injectableDec) {
            continue;
          }
          const decText = injectableDec.getText(sf);
          const isRootProvided = /providedIn\s*:\s*['"`]root['"`]/.test(decText);
          if (!isRootProvided) {
            nonRoot.add(stmt.name.text);
          }
        }
      }
    }
  };

  walk(libsDir);
  return nonRoot;
}

function extractRootPackageName(specifier: string): string {
  const parts = specifier.split('/');
  if (specifier.startsWith('@')) {
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : specifier;
  }
  return parts[0] ?? specifier;
}

function parseMajorMinor(versionRange: string): string | null {
  const match = /(\d+\.\d+)/.exec(versionRange);
  return match ? match[1] : null;
}

function readWorkspaceAngularCoreVersion(repoRoot: string): string | null {
  const workspacePath = path.resolve(repoRoot, 'pnpm-workspace.yaml');
  if (!fs.existsSync(workspacePath)) {
    return null;
  }
  const content = fs.readFileSync(workspacePath, 'utf8');
  const match = /['"]?@angular\/core['"]?\s*:\s*['"]?([^\s'"]+)['"]?/.exec(content);
  return match ? match[1] : null;
}

function extractTemplatePipes(htmlCode: string): Set<string> {
  const pipes = new Set<string>();
  // Match single-bar pipe expressions (excluding || logical OR) inside Angular interpolations or bindings.
  const interpolationRegex = /\{\{([\s\S]*?)\}\}/g;
  const pipeRegex = /(?<!\|)\|(?!\|)\s*([a-zA-Z][a-zA-Z0-9]*)/g;

  for (const match of htmlCode.matchAll(interpolationRegex)) {
    const expr = match[1] ?? '';
    for (const pipeMatch of expr.matchAll(pipeRegex)) {
      const pipeName = pipeMatch[1];
      if (pipeName && KNOWN_TEMPLATE_PIPES[pipeName]) {
        pipes.add(pipeName);
      }
    }
  }
  return pipes;
}

function extractWorkerReferences(
  sourceText: string,
  baseDir: 'src/app' | 'src',
): Array<{ raw: string; expectedFileCandidates: string[] }> {
  const refs: Array<{ raw: string; expectedFileCandidates: string[] }> = [];

  const newUrlRegex =
    /new\s+URL\(\s*['"`]([^'"`]*worker[^'"`]*)['"`]\s*,\s*import\.meta\.url\s*\)/g;
  for (const match of sourceText.matchAll(newUrlRegex)) {
    const raw = match[1];
    if (!raw) continue;
    const normalized = path.posix.normalize(path.posix.join(baseDir, raw));
    const candidates =
      normalized.endsWith('.ts') || normalized.endsWith('.js')
        ? [normalized]
        : [`${normalized}.ts`, `${normalized}.js`];
    refs.push({ raw, expectedFileCandidates: candidates });
  }

  const staticWorkerPathRegex = /['"`](\/workers\/[^'"`]+\.(?:js|mjs|ts))['"`]/g;
  for (const match of sourceText.matchAll(staticWorkerPathRegex)) {
    const raw = match[1];
    if (!raw) continue;
    const trimmed = raw.replace(/^\/+/, '');
    refs.push({
      raw,
      expectedFileCandidates: [`public/${trimmed}`, `src/${trimmed}`, `src/assets/${trimmed}`],
    });
  }

  return refs;
}

function createRepoContext(repoRoot: string): RepoValidatorContext {
  return {
    repoRoot,
    entryPointMap: loadTsConfigEntryPoints(repoRoot),
    exportCache: new Map<string, Set<string>>(),
    nonRootServices: collectNonRootServices(repoRoot),
  };
}

export function validateDemoCard(
  demo: DemoCardConfig,
  context: RepoValidatorContext,
  buildPayload: (options: StackBlitzDemoOptions) => StackBlitzPayload,
): DemoValidationIssue[] {
  const issues: DemoValidationIssue[] = [];

  // Invariant 1: sourcePath resolves to an existing file in the repository.
  const normalizedSourcePath = demo.sourcePath.replace(/^\/+/, '');
  const resolvedSourcePath = path.resolve(context.repoRoot, normalizedSourcePath);
  if (!normalizedSourcePath || !fs.existsSync(resolvedSourcePath)) {
    issues.push({
      demoId: demo.id,
      rule: 'source-path',
      message: `sourcePath "${demo.sourcePath}" does not exist in repository`,
    });
  }

  const sf = ts.createSourceFile(`${demo.id}.ts`, demo.tsCode, ts.ScriptTarget.Latest, true);

  // Collect imports from tsCode
  const importedSymbols = new Map<string, string>(); // local symbol -> module specifier
  const thirdPartyModules = new Set<string>();

  for (const stmt of sf.statements) {
    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) {
      continue;
    }
    const moduleSpec = stmt.moduleSpecifier.text;
    const rootPkg = extractRootPackageName(moduleSpec);

    if (
      !moduleSpec.startsWith('.') &&
      !moduleSpec.startsWith('@angular-helpers/') &&
      !BUILTIN_ANGULAR_SCOPES.has(rootPkg)
    ) {
      thirdPartyModules.add(rootPkg);
    }

    const namedBindings = stmt.importClause?.namedBindings;
    if (namedBindings && ts.isNamedImports(namedBindings)) {
      for (const el of namedBindings.elements) {
        const exportedName = (el.propertyName ?? el.name).text;
        importedSymbols.set(el.name.text, moduleSpec);

        // Invariant 2: Every @angular-helpers/* import exists in the target entry point under libs/.
        if (moduleSpec.startsWith('@angular-helpers/')) {
          const entryFile = context.entryPointMap.get(moduleSpec);
          if (!entryFile) {
            issues.push({
              demoId: demo.id,
              rule: 'package-import',
              message: `Unknown @angular-helpers entry point "${moduleSpec}"`,
            });
          } else {
            const exportsSet = collectExportsFromFile(
              entryFile,
              context.entryPointMap,
              context.exportCache,
              new Set<string>(),
            );
            if (!exportsSet.has(exportedName)) {
              issues.push({
                demoId: demo.id,
                rule: 'package-import',
                message: `Symbol "${exportedName}" is not exported by "${moduleSpec}" (${path.relative(context.repoRoot, entryFile)})`,
              });
            }
          }
        }
      }
    }
  }

  // Also validate @angular-helpers/* imports referenced in demo.providers
  for (const provider of demo.providers ?? []) {
    if (provider.importFrom.startsWith('@angular-helpers/')) {
      const entryFile = context.entryPointMap.get(provider.importFrom);
      if (!entryFile) {
        issues.push({
          demoId: demo.id,
          rule: 'package-import',
          message: `Unknown provider entry point "${provider.importFrom}"`,
        });
      } else {
        const exportsSet = collectExportsFromFile(
          entryFile,
          context.entryPointMap,
          context.exportCache,
          new Set<string>(),
        );
        for (const sym of provider.imports) {
          if (!exportsSet.has(sym)) {
            issues.push({
              demoId: demo.id,
              rule: 'package-import',
              message: `Provider symbol "${sym}" is not exported by "${provider.importFrom}"`,
            });
          }
        }
      }
    }
  }

  // Invariant 3a: tsCode exports a @Component class
  let hasExportedComponent = false;
  const componentDeclaredImports = new Set<string>();

  for (const stmt of sf.statements) {
    if (!ts.isClassDeclaration(stmt) || !stmt.name) {
      continue;
    }
    const isExported =
      ts.canHaveModifiers(stmt) &&
      (ts.getModifiers(stmt)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ?? false);
    if (!isExported) {
      continue;
    }
    const decorators = ts.canHaveDecorators(stmt) ? (ts.getDecorators(stmt) ?? []) : [];
    const componentDec = decorators.find(
      (dec) =>
        ts.isCallExpression(dec.expression) &&
        ts.isIdentifier(dec.expression.expression) &&
        dec.expression.expression.text === 'Component',
    );
    if (!componentDec || !ts.isCallExpression(componentDec.expression)) {
      continue;
    }
    hasExportedComponent = true;

    const arg = componentDec.expression.arguments[0];
    if (arg && ts.isObjectLiteralExpression(arg)) {
      for (const prop of arg.properties) {
        if (
          ts.isPropertyAssignment(prop) &&
          ts.isIdentifier(prop.name) &&
          prop.name.text === 'imports' &&
          ts.isArrayLiteralExpression(prop.initializer)
        ) {
          for (const el of prop.initializer.elements) {
            if (ts.isIdentifier(el)) {
              componentDeclaredImports.add(el.text);
            }
          }
        }
      }
    }
  }

  if (!hasExportedComponent) {
    issues.push({
      demoId: demo.id,
      rule: 'component-class',
      message: 'tsCode must export a @Component-decorated class',
    });
  }

  // Invariant 3b: Template pipes used in htmlCode must be imported and declared in @Component.imports
  const usedPipes = extractTemplatePipes(demo.htmlCode);
  for (const pipeName of usedPipes) {
    const pipeClass = KNOWN_TEMPLATE_PIPES[pipeName];
    if (!pipeClass) continue;
    if (!importedSymbols.has(pipeClass) || !componentDeclaredImports.has(pipeClass)) {
      issues.push({
        demoId: demo.id,
        rule: 'template-pipe',
        message: `Template uses "| ${pipeName}" pipe without importing and declaring "${pipeClass}" in @Component.imports`,
      });
    }
  }

  // Build StackBlitz payload for runtime checks (Invariant 4)
  const payload = buildPayload({
    title: demo.title,
    description: demo.description,
    packageName: demo.packageName,
    tsCode: demo.tsCode,
    htmlCode: demo.htmlCode,
    extraDependencies: demo.extraDependencies,
    providers: demo.providers,
    extraFiles: demo.extraFiles,
  });

  // Invariant 4a: Injected non-root services must have matching providers configured
  const injectedTokens = new Set<string>();
  const visitInjectCalls = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'inject' &&
      node.arguments.length >= 1
    ) {
      const firstArg = node.arguments[0];
      const secondArg = node.arguments[1];
      const isOptional = secondArg ? /optional\s*:\s*true/.test(secondArg.getText(sf)) : false;
      if (ts.isIdentifier(firstArg) && !isOptional) {
        injectedTokens.add(firstArg.text);
      }
    }
    ts.forEachChild(node, visitInjectCalls);
  };
  visitInjectCalls(sf);

  const mainTs = payload.files['src/main.ts'] ?? '';
  const configuredProviders = demo.providers ?? [];

  for (const token of injectedTokens) {
    if (token === 'HttpClient') {
      const hasHttpProvider = configuredProviders.some(
        (p) =>
          p.expression.includes('provideHttpClient') ||
          p.expression.includes('provideWorkerHttpClient'),
      );
      if (!hasHttpProvider) {
        issues.push({
          demoId: demo.id,
          rule: 'di-provider',
          message: `Injects "HttpClient" without declaring provideHttpClient() or provideWorkerHttpClient() in demo.providers`,
        });
      }
      continue;
    }

    const fromModule = importedSymbols.get(token);
    if (fromModule?.startsWith('@angular-helpers/') && context.nonRootServices.has(token)) {
      if (configuredProviders.length === 0 || !mainTs.includes('providers:')) {
        issues.push({
          demoId: demo.id,
          rule: 'di-provider',
          message: `Injects non-root service "${token}" without matching DI provider in demo.providers`,
        });
      }
    }
  }

  // Invariant 4b: Peer dependencies declared in extraDependencies and payload.dependencies
  const rootPkg = extractRootPackageName(demo.packageName);
  const expectedPeers = new Set<string>([
    ...(REQUIRED_PEER_PACKAGES[rootPkg] ?? []),
    ...thirdPartyModules,
  ]);

  for (const peer of expectedPeers) {
    if (!demo.extraDependencies?.[peer]) {
      issues.push({
        demoId: demo.id,
        rule: 'peer-dependency',
        message: `Missing required peer dependency "${peer}" in demo.extraDependencies`,
      });
    } else if (!payload.dependencies[peer]) {
      issues.push({
        demoId: demo.id,
        rule: 'peer-dependency',
        message: `Peer dependency "${peer}" missing from StackBlitz payload.dependencies`,
      });
    }
  }

  // Invariant 4c: Local worker references exist in payload.files
  const workerRefs = [
    ...extractWorkerReferences(demo.tsCode, 'src/app'),
    ...configuredProviders.flatMap((p) => extractWorkerReferences(p.expression, 'src')),
  ];

  for (const ref of workerRefs) {
    const existsInPayload = ref.expectedFileCandidates.some((candidate) =>
      Object.prototype.hasOwnProperty.call(payload.files, candidate),
    );
    if (!existsInPayload) {
      issues.push({
        demoId: demo.id,
        rule: 'worker-file',
        message: `Referenced worker "${ref.raw}" is missing from StackBlitz payload.files (expected one of: ${ref.expectedFileCandidates.join(', ')})`,
      });
    }
  }

  return issues;
}

export function validateDemoRegistry(
  demos: readonly DemoCardConfig[],
  options: DemoValidationOptions,
): DemoValidationIssue[] {
  const issues: DemoValidationIssue[] = [];
  const context = createRepoContext(options.repoRoot);

  // Invariant 5: BASE_ANGULAR_DEPENDENCIES matches @angular/core major.minor in pnpm-workspace.yaml
  const workspaceAngularVersion = readWorkspaceAngularCoreVersion(options.repoRoot);
  const stackBlitzAngularVersion = options.baseAngularDependencies['@angular/core'];
  const workspaceMajorMinor = workspaceAngularVersion
    ? parseMajorMinor(workspaceAngularVersion)
    : null;
  const stackBlitzMajorMinor = stackBlitzAngularVersion
    ? parseMajorMinor(stackBlitzAngularVersion)
    : null;

  if (
    !workspaceMajorMinor ||
    !stackBlitzMajorMinor ||
    workspaceMajorMinor !== stackBlitzMajorMinor
  ) {
    issues.push({
      demoId: 'stackblitz-config',
      rule: 'angular-version',
      message: `BASE_ANGULAR_DEPENDENCIES['@angular/core'] (${stackBlitzAngularVersion ?? 'missing'}) does not match pnpm-workspace.yaml @angular/core major.minor (${workspaceAngularVersion ?? 'missing'})`,
    });
  }

  for (const demo of demos) {
    issues.push(...validateDemoCard(demo, context, options.buildPayload));
  }

  return issues;
}
