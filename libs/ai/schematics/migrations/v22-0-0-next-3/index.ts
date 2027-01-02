import type { Rule, SchematicContext, Tree } from '@angular-devkit/schematics';
import * as ts from 'typescript';
import {
  applyTextEdits,
  createTodoCommentEdit,
  findImportDeclarations,
  getImportedLocalNames,
  getLineAndColumn,
  parseSourceFile,
  relocateNamedImports,
  type TextEdit,
  visitTypeScriptFiles,
} from '../../../../../scripts/schematics/migration-utils';
import { readJson } from '../../../../../scripts/schematics/ng-add-utils';

const PACKAGE_NAME = '@angular-helpers/ai';
const ADK_ENTRY_POINT = '@angular-helpers/ai/adk';
const WEBMCP_ENTRY_POINT = '@angular-helpers/ai/webmcp';
const WEBMCP_MIN_ANGULAR_MAJOR = 22;

const SECONDARY_ENTRY_POINT_EXPORTS: Readonly<Record<string, string>> = {
  withWebMcpBridge: WEBMCP_ENTRY_POINT,
  withTaskPromptFallback: '@angular-helpers/ai/tasks',
  withEmbeddingProvider: '@angular-helpers/ai/rag',
  withEmbeddingProviders: '@angular-helpers/ai/rag',
};

const ADK_SECURITY_TODO_TAG = 'TODO(@angular-helpers/ai)';
const ADK_SECURITY_TODO_MESSAGE =
  'Do not trust client-supplied x-user-id headers in ADK handlers. Derive userId server-side from a verified session or signed JWT in resolveUserId.';

function getAngularCoreMajorVersion(tree: Tree): {
  major: number | null;
  declaredVersion: string | null;
} {
  const pkg = readJson<Record<string, unknown>>(tree, 'package.json');
  if (!pkg) {
    return { major: null, declaredVersion: null };
  }

  const deps = (pkg['dependencies'] as Record<string, string> | undefined) ?? {};
  const devDeps = (pkg['devDependencies'] as Record<string, string> | undefined) ?? {};
  const declaredVersion = deps['@angular/core'] ?? devDeps['@angular/core'] ?? null;
  if (!declaredVersion) {
    return { major: null, declaredVersion: null };
  }

  const majorMatches = [...declaredVersion.trim().matchAll(/(?:^|[\s|^~>=<])(\d+)(?:\.\d+)?/g)]
    .map((match) => Number.parseInt(match[1], 10))
    .filter((num) => !Number.isNaN(num));

  if (majorMatches.length === 0) {
    return { major: null, declaredVersion };
  }

  return { major: Math.min(...majorMatches), declaredVersion };
}

function isXUserIdLiteral(node: ts.Node): boolean {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text.trim().toLowerCase() === 'x-user-id';
  }
  return false;
}

/**
 * Migration schematic for `@angular-helpers/ai@22.0.0-next.3`.
 *
 * - Relocates misplaced secondary entry-point symbols imported from root `@angular-helpers/ai`.
 * - Inspects `provideAi(...)` calls across the workspace and tracks configured features.
 * - Verifies `@angular/core` compatibility when `@angular-helpers/ai/webmcp` is used.
 * - Flags insecure `x-user-id` header usage inside `@angular-helpers/ai/adk` handlers.
 * - Logs concise upgrade guidance for opt-in `22.0.0-next.3` features.
 */
export function migrate(): Rule {
  return (tree: Tree, context: SchematicContext) => {
    const { major: angularMajor, declaredVersion } = getAngularCoreMajorVersion(tree);

    let updatedFiles = 0;
    let provideAiCallCount = 0;
    const configuredFeatures = new Set<string>();
    const webMcpFiles: string[] = [];
    const insecureAdkFindings: Array<{ filePath: string; line: number; column: number }> = [];

    visitTypeScriptFiles(tree, (filePath, originalContent) => {
      const mentionsPackage = originalContent.includes(PACKAGE_NAME);
      const mentionsAdk =
        originalContent.includes(ADK_ENTRY_POINT) ||
        originalContent.includes('createAdkExpressHandler') ||
        originalContent.includes('createAdkWebHandler');

      if (!mentionsPackage && !mentionsAdk) {
        return;
      }

      let content = originalContent;
      let fileChanged = false;

      // 1. Safely relocate any misplaced secondary entry-point imports from root @angular-helpers/ai
      if (mentionsPackage) {
        const initialSourceFile = parseSourceFile(filePath, content);
        const relocated = relocateNamedImports(
          initialSourceFile,
          PACKAGE_NAME,
          SECONDARY_ENTRY_POINT_EXPORTS,
        );
        if (relocated.changed && relocated.content !== content) {
          content = relocated.content;
          fileChanged = true;
          context.logger.info(
            `Updated @angular-helpers/ai secondary entry-point imports in ${filePath} (${relocated.relocatedSymbols.join(', ')})`,
          );
        }
      }

      const sourceFile = parseSourceFile(filePath, content);

      // 2. Check @angular-helpers/ai/webmcp imports
      if (findImportDeclarations(sourceFile, WEBMCP_ENTRY_POINT).length > 0) {
        webMcpFiles.push(filePath);
      }

      // 3. Inspect provideAi(...) calls
      const provideAiLocalNames = getImportedLocalNames(sourceFile, PACKAGE_NAME, 'provideAi');
      if (provideAiLocalNames.size > 0) {
        const inspectProvideAi = (node: ts.Node): void => {
          if (
            ts.isCallExpression(node) &&
            ts.isIdentifier(node.expression) &&
            provideAiLocalNames.has(node.expression.text)
          ) {
            provideAiCallCount += 1;
            for (const arg of node.arguments) {
              if (ts.isCallExpression(arg) && ts.isIdentifier(arg.expression)) {
                configuredFeatures.add(arg.expression.text);
              }
            }
          }
          ts.forEachChild(node, inspectProvideAi);
        };
        inspectProvideAi(sourceFile);
      }

      // 4. Flag insecure x-user-id header usage in ADK handlers
      if (mentionsAdk) {
        const hasAdkImport = findImportDeclarations(sourceFile, ADK_ENTRY_POINT).length > 0;
        if (hasAdkImport) {
          const todoEdits: TextEdit[] = [];
          const visitAdk = (node: ts.Node): void => {
            if (isXUserIdLiteral(node)) {
              const { line, column } = getLineAndColumn(sourceFile, node.getStart(sourceFile));
              insecureAdkFindings.push({ filePath, line, column });
              const todoEdit = createTodoCommentEdit(
                sourceFile,
                node,
                ADK_SECURITY_TODO_TAG,
                ADK_SECURITY_TODO_MESSAGE,
              );
              if (todoEdit) {
                todoEdits.push(todoEdit);
              }
            }
            ts.forEachChild(node, visitAdk);
          };
          visitAdk(sourceFile);

          if (todoEdits.length > 0) {
            const withTodos = applyTextEdits(content, todoEdits);
            if (withTodos !== content) {
              content = withTodos;
              fileChanged = true;
            }
          }
        }
      }

      if (fileChanged && content !== originalContent) {
        tree.overwrite(filePath, content);
        updatedFiles += 1;
      }
    });

    if (
      webMcpFiles.length > 0 &&
      (angularMajor === null || angularMajor < WEBMCP_MIN_ANGULAR_MAJOR)
    ) {
      const versionLabel = declaredVersion ?? 'unknown';
      context.logger.warn(
        `Detected ${WEBMCP_ENTRY_POINT} import(s) in ${webMcpFiles.join(', ')}, but @angular/core is "${versionLabel}". ` +
          `Angular ${WEBMCP_MIN_ANGULAR_MAJOR}+ is required for WebMCP tool bridging; upgrade @angular/core or remove ${WEBMCP_ENTRY_POINT} on Angular 20/21.`,
      );
    }

    for (const finding of insecureAdkFindings) {
      context.logger.warn(
        `Security warning (${finding.filePath}:${finding.line}:${finding.column}): ADK handler references untrusted "x-user-id" header. ` +
          `Resolve userId server-side via resolveUserId from a verified session or signed JWT instead.`,
      );
    }

    context.logger.info(
      `✓ @angular-helpers/ai@22.0.0-next.3 migration check complete: inspected ${provideAiCallCount} provideAi() call(s)` +
        (updatedFiles > 0 ? ` and updated ${updatedFiles} file(s).` : '.'),
    );

    const optInGuidance: string[] = [];
    if (!configuredFeatures.has('withSsrSupport')) {
      optInGuidance.push(
        '  - SSR support: add withSsrSupport() to provideAi() for server-side aiResource() and injectRagRetriever() TransferState hydration.',
      );
    }
    if (!configuredFeatures.has('withEmbeddingProvider')) {
      optInGuidance.push(
        '  - RAG & embeddings: add withEmbeddingProvider() from @angular-helpers/ai/rag (using BFF proxy presets) or run: ng generate @angular-helpers/ai:ai-rag <name>',
      );
    }
    optInGuidance.push(
      '  - IndexedDB chat persistence: pass () => createIndexedDbChatPersistenceAdapter() to withChatPersistence() for larger threads and binary attachments.',
    );
    optInGuidance.push(
      '  - New CLI generators: ng generate @angular-helpers/ai:ai-rag | ai-agent | ai-form <name>',
    );
    if (angularMajor !== null && angularMajor >= WEBMCP_MIN_ANGULAR_MAJOR) {
      optInGuidance.push(
        '  - Angular 22 WebMCP: opt into withWebMcpBridge() from @angular-helpers/ai/webmcp when exposing tools to browser agents.',
      );
    }

    context.logger.info('  22.0.0-next.3 opt-in upgrade guidance:');
    for (const line of optInGuidance) {
      context.logger.info(line);
    }

    return tree;
  };
}
