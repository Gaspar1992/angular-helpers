import type { Rule, SchematicContext, Tree } from '@angular-devkit/schematics';
import * as ts from 'typescript';

const DEFAULT_IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  '.angular',
  '.nx',
  'coverage',
  '.git',
]);

export interface TextEdit {
  start: number;
  end: number;
  replacement: string;
}

export interface RelocateImportsResult {
  content: string;
  changed: boolean;
  relocatedSymbols: string[];
}

export interface ImportRelocationMigrationOptions {
  sourceModule: string;
  relocatedExports: Readonly<Record<string, string>>;
  summaryLabel: string;
}

export interface TypedReceivers {
  variables: Set<string>;
  properties: Set<string>;
}

interface SpecifierDescriptor {
  exportedName: string;
  localName: string;
  isTypeOnly: boolean;
}

/**
 * Visits every TypeScript source file (`.ts`, excluding `.d.ts`) in the schematic Tree,
 * skipping build artifacts and dependency directories.
 */
export function visitTypeScriptFiles(
  tree: Tree,
  visitor: (filePath: string, content: string) => void,
): void {
  const visitDir = (dirPath: string): void => {
    const dir = tree.getDir(dirPath);
    for (const fileName of dir.subfiles) {
      if (!fileName.endsWith('.ts') || fileName.endsWith('.d.ts')) {
        continue;
      }
      const filePath = dirPath === '/' ? `/${fileName}` : `${dirPath}/${fileName}`;
      const buffer = tree.read(filePath);
      if (!buffer) {
        continue;
      }
      visitor(filePath, buffer.toString('utf8'));
    }

    for (const subDir of dir.subdirs) {
      if (DEFAULT_IGNORED_DIRS.has(subDir)) {
        continue;
      }
      const subDirPath = dirPath === '/' ? `/${subDir}` : `${dirPath}/${subDir}`;
      visitDir(subDirPath);
    }
  };

  visitDir('/');
}

/**
 * Parses TypeScript source code into an AST SourceFile.
 */
export function parseSourceFile(filePath: string, content: string): ts.SourceFile {
  return ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

/**
 * Applies a list of non-overlapping text edits to source content.
 * Edits are sorted in reverse offset order so earlier positions remain valid.
 */
export function applyTextEdits(content: string, edits: readonly TextEdit[]): string {
  if (edits.length === 0) {
    return content;
  }

  const sorted = [...edits].sort((a, b) => b.start - a.start || b.end - a.end);
  let result = content;
  let lastStart = Number.POSITIVE_INFINITY;

  for (const edit of sorted) {
    if (edit.end > lastStart) {
      // Skip overlapping edit to avoid corrupting output
      continue;
    }
    result = result.slice(0, edit.start) + edit.replacement + result.slice(edit.end);
    lastStart = edit.start;
  }

  return result;
}

/**
 * Returns 1-based line and column numbers for a character offset in a SourceFile.
 */
export function getLineAndColumn(
  sourceFile: ts.SourceFile,
  pos: number,
): { line: number; column: number } {
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(pos);
  return { line: line + 1, column: character + 1 };
}

/**
 * Returns all static `import` declarations targeting the given module specifier.
 */
export function findImportDeclarations(
  sourceFile: ts.SourceFile,
  moduleSpecifier: string,
): ts.ImportDeclaration[] {
  const matches: ts.ImportDeclaration[] = [];
  for (const stmt of sourceFile.statements) {
    if (
      ts.isImportDeclaration(stmt) &&
      ts.isStringLiteral(stmt.moduleSpecifier) &&
      stmt.moduleSpecifier.text === moduleSpecifier
    ) {
      matches.push(stmt);
    }
  }
  return matches;
}

/**
 * Returns all local identifier names bound to `exportedName` imported from `moduleSpecifier`.
 * Handles both direct imports (`import { Foo }`) and aliased imports (`import { Foo as Bar }`).
 */
export function getImportedLocalNames(
  sourceFile: ts.SourceFile,
  moduleSpecifier: string,
  exportedName: string,
): Set<string> {
  const names = new Set<string>();
  for (const decl of findImportDeclarations(sourceFile, moduleSpecifier)) {
    const namedBindings = decl.importClause?.namedBindings;
    if (!namedBindings || !ts.isNamedImports(namedBindings)) {
      continue;
    }
    for (const spec of namedBindings.elements) {
      const original = spec.propertyName ? spec.propertyName.text : spec.name.text;
      if (original === exportedName) {
        names.add(spec.name.text);
      }
    }
  }
  return names;
}

function formatSpecifier(spec: SpecifierDescriptor, declarationIsTypeOnly: boolean): string {
  const typePrefix = !declarationIsTypeOnly && spec.isTypeOnly ? 'type ' : '';
  const namePart =
    spec.exportedName === spec.localName
      ? spec.localName
      : `${spec.exportedName} as ${spec.localName}`;
  return `${typePrefix}${namePart}`;
}

function formatImportDeclaration(
  moduleSpecifier: string,
  specifiers: readonly SpecifierDescriptor[],
  quote: string,
  semi: string,
  declarationIsTypeOnly: boolean,
): string {
  const typeKeyword = declarationIsTypeOnly ? 'type ' : '';
  const formatted = specifiers.map((s) => formatSpecifier(s, declarationIsTypeOnly)).join(', ');
  return `import ${typeKeyword}{ ${formatted} } from ${quote}${moduleSpecifier}${quote}${semi}`;
}

function getQuoteAndSemi(
  decl: ts.ImportDeclaration,
  sourceFile: ts.SourceFile,
): { quote: string; semi: string } {
  const rawModule = decl.moduleSpecifier.getText(sourceFile);
  const quote = rawModule.startsWith('"') ? '"' : "'";
  const rawDecl = decl.getText(sourceFile).trimEnd();
  const semi = rawDecl.endsWith(';') ? ';' : '';
  return { quote, semi };
}

function extractSpecifiers(decl: ts.ImportDeclaration): SpecifierDescriptor[] {
  const namedBindings = decl.importClause?.namedBindings;
  if (!namedBindings || !ts.isNamedImports(namedBindings)) {
    return [];
  }
  const declTypeOnly = decl.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword;
  return namedBindings.elements.map((el) => ({
    exportedName: el.propertyName ? el.propertyName.text : el.name.text,
    localName: el.name.text,
    isTypeOnly: declTypeOnly || el.isTypeOnly,
  }));
}

function specifierKey(spec: SpecifierDescriptor): string {
  return `${spec.exportedName}:${spec.localName}`;
}

/**
 * Relocates named imports from `fromModule` to target secondary entry points according to
 * `symbolToTarget`. Preserves aliases, `type` modifiers, quote style, and merges into
 * existing target imports idempotently.
 */
export function relocateNamedImports(
  sourceFile: ts.SourceFile,
  fromModule: string,
  symbolToTarget: Readonly<Record<string, string>>,
): RelocateImportsResult {
  const sourceImports = findImportDeclarations(sourceFile, fromModule);
  if (sourceImports.length === 0) {
    return { content: sourceFile.getFullText(), changed: false, relocatedSymbols: [] };
  }

  const edits: TextEdit[] = [];
  const relocatedSymbols: string[] = [];
  // Track specifiers to merge into existing target imports in the same file
  const pendingMerges = new Map<ts.ImportDeclaration, SpecifierDescriptor[]>();
  const existingTargetImports = new Map<string, ts.ImportDeclaration>();

  for (const stmt of sourceFile.statements) {
    if (
      ts.isImportDeclaration(stmt) &&
      ts.isStringLiteral(stmt.moduleSpecifier) &&
      stmt.importClause?.namedBindings &&
      ts.isNamedImports(stmt.importClause.namedBindings)
    ) {
      const mod = stmt.moduleSpecifier.text;
      if (mod !== fromModule && !existingTargetImports.has(mod)) {
        existingTargetImports.set(mod, stmt);
      }
    }
  }

  const fullText = sourceFile.getFullText();

  for (const decl of sourceImports) {
    const namedBindings = decl.importClause?.namedBindings;
    if (!namedBindings || !ts.isNamedImports(namedBindings)) {
      continue;
    }

    const declTypeOnly = decl.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword;
    const { quote, semi } = getQuoteAndSemi(decl, sourceFile);
    const specs = extractSpecifiers(decl);

    const remaining: SpecifierDescriptor[] = [];
    const newImportsByTarget = new Map<string, SpecifierDescriptor[]>();

    for (const spec of specs) {
      const targetModule = symbolToTarget[spec.exportedName];
      if (!targetModule) {
        remaining.push(spec);
        continue;
      }

      relocatedSymbols.push(spec.exportedName);
      const existingTarget = existingTargetImports.get(targetModule);
      if (existingTarget) {
        const list = pendingMerges.get(existingTarget) ?? [];
        list.push(spec);
        pendingMerges.set(existingTarget, list);
      } else {
        const list = newImportsByTarget.get(targetModule) ?? [];
        list.push(spec);
        newImportsByTarget.set(targetModule, list);
      }
    }

    if (remaining.length === specs.length) {
      continue;
    }

    const replacementLines: string[] = [];
    if (remaining.length > 0) {
      const keepTypeOnly = declTypeOnly && remaining.every((s) => s.isTypeOnly);
      replacementLines.push(
        formatImportDeclaration(fromModule, remaining, quote, semi, keepTypeOnly),
      );
    }

    for (const [targetModule, movedSpecs] of newImportsByTarget.entries()) {
      const allTypeOnly = movedSpecs.every((s) => s.isTypeOnly);
      replacementLines.push(
        formatImportDeclaration(targetModule, movedSpecs, quote, semi, declTypeOnly && allTypeOnly),
      );
    }

    const start = decl.getStart(sourceFile);
    let end = decl.getEnd();

    if (replacementLines.length === 0) {
      // Remove the entire line including trailing newline
      if (fullText[end] === '\r' && fullText[end + 1] === '\n') {
        end += 2;
      } else if (fullText[end] === '\n') {
        end += 1;
      }
    }

    edits.push({
      start,
      end,
      replacement: replacementLines.join('\n'),
    });
  }

  for (const [targetDecl, addedSpecs] of pendingMerges.entries()) {
    const existingSpecs = extractSpecifiers(targetDecl);
    const existingKeys = new Set(existingSpecs.map(specifierKey));
    const merged = [...existingSpecs];

    for (const spec of addedSpecs) {
      const key = specifierKey(spec);
      if (!existingKeys.has(key)) {
        merged.push(spec);
        existingKeys.add(key);
      } else {
        // If existing is type-only and new is value import, upgrade to value import
        const idx = merged.findIndex((s) => specifierKey(s) === key);
        if (idx !== -1 && merged[idx].isTypeOnly && !spec.isTypeOnly) {
          merged[idx] = { ...merged[idx], isTypeOnly: false };
        }
      }
    }

    const { quote, semi } = getQuoteAndSemi(targetDecl, sourceFile);
    const targetModule = (targetDecl.moduleSpecifier as ts.StringLiteral).text;
    const declTypeOnly = targetDecl.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword;
    const keepDeclTypeOnly = declTypeOnly && merged.every((s) => s.isTypeOnly);

    edits.push({
      start: targetDecl.getStart(sourceFile),
      end: targetDecl.getEnd(),
      replacement: formatImportDeclaration(targetModule, merged, quote, semi, keepDeclTypeOnly),
    });
  }

  if (edits.length === 0) {
    return { content: fullText, changed: false, relocatedSymbols: [] };
  }

  return {
    content: applyTextEdits(fullText, edits),
    changed: true,
    relocatedSymbols,
  };
}

/**
 * Creates a migration schematic `Rule` that relocates named imports from `sourceModule`
 * to target secondary entry points defined in `relocatedExports`.
 */
export function createImportRelocationMigration(options: ImportRelocationMigrationOptions): Rule {
  const { sourceModule, relocatedExports, summaryLabel } = options;

  return (tree: Tree, context: SchematicContext) => {
    let updatedFiles = 0;

    visitTypeScriptFiles(tree, (filePath, content) => {
      if (!content.includes(sourceModule)) {
        return;
      }

      const sourceFile = parseSourceFile(filePath, content);
      const result = relocateNamedImports(sourceFile, sourceModule, relocatedExports);

      if (result.changed && result.content !== content) {
        tree.overwrite(filePath, result.content);
        updatedFiles++;
        context.logger.info(
          `Updated imports in ${filePath} (${result.relocatedSymbols.join(', ')})`,
        );
      }
    });

    if (updatedFiles > 0) {
      context.logger.info(`✓ Migrated ${summaryLabel} in ${updatedFiles} file(s).`);
    }

    return tree;
  };
}

function isInjectCallOfClass(
  expr: ts.Expression | undefined,
  classNames: ReadonlySet<string>,
): boolean {
  if (!expr || !ts.isCallExpression(expr)) {
    return false;
  }
  const callee = expr.expression;
  const isInject =
    (ts.isIdentifier(callee) && callee.text === 'inject') ||
    (ts.isPropertyAccessExpression(callee) && callee.name.text === 'inject');
  if (!isInject || expr.arguments.length === 0) {
    return false;
  }
  const firstArg = expr.arguments[0];
  return ts.isIdentifier(firstArg) && classNames.has(firstArg.text);
}

function isTypeRefToClass(
  typeNode: ts.TypeNode | undefined,
  classNames: ReadonlySet<string>,
): boolean {
  if (!typeNode) {
    return false;
  }
  if (ts.isTypeReferenceNode(typeNode) && ts.isIdentifier(typeNode.typeName)) {
    return classNames.has(typeNode.typeName.text);
  }
  return false;
}

/**
 * Collects variable names and class property names statically proven to hold instances
 * of any class in `classNames` (via `inject(ClassName)` or explicit type annotation).
 */
export function collectTypedReceivers(
  sourceFile: ts.SourceFile,
  classNames: ReadonlySet<string>,
): TypedReceivers {
  const variables = new Set<string>();
  const properties = new Set<string>();

  if (classNames.size === 0) {
    return { variables, properties };
  }

  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      if (
        isTypeRefToClass(node.type, classNames) ||
        isInjectCallOfClass(node.initializer, classNames)
      ) {
        variables.add(node.name.text);
      }
    } else if (ts.isPropertyDeclaration(node) && ts.isIdentifier(node.name)) {
      if (
        isTypeRefToClass(node.type, classNames) ||
        isInjectCallOfClass(node.initializer, classNames)
      ) {
        properties.add(node.name.text);
      }
    } else if (ts.isParameter(node) && ts.isIdentifier(node.name)) {
      if (isTypeRefToClass(node.type, classNames)) {
        const hasParamPropModifier =
          node.modifiers?.some(
            (m) =>
              m.kind === ts.SyntaxKind.PrivateKeyword ||
              m.kind === ts.SyntaxKind.ProtectedKeyword ||
              m.kind === ts.SyntaxKind.PublicKeyword ||
              m.kind === ts.SyntaxKind.ReadonlyKeyword,
          ) ?? false;
        if (hasParamPropModifier) {
          properties.add(node.name.text);
        }
        variables.add(node.name.text);
      }
    }

    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return { variables, properties };
}

/**
 * Returns true if `expr` is statically proven to evaluate to an instance of `classNames`.
 */
export function isProvenReceiver(
  expr: ts.Expression,
  classNames: ReadonlySet<string>,
  receivers: TypedReceivers,
): boolean {
  if (ts.isIdentifier(expr)) {
    return receivers.variables.has(expr.text);
  }
  if (ts.isPropertyAccessExpression(expr) && expr.expression.kind === ts.SyntaxKind.ThisKeyword) {
    return receivers.properties.has(expr.name.text);
  }
  if (isInjectCallOfClass(expr, classNames)) {
    return true;
  }
  return false;
}

/**
 * Creates a TextEdit that renames the method name of a `receiver.oldMethod(...)` call
 * to `newMethodPath` (e.g. `local.set`), preserving receiver, optional chaining, type args,
 * and call arguments.
 */
export function createMethodRenameEdit(
  sourceFile: ts.SourceFile,
  callExpr: ts.CallExpression,
  newMethodPath: string,
): TextEdit | null {
  if (!ts.isPropertyAccessExpression(callExpr.expression)) {
    return null;
  }
  const methodIdent = callExpr.expression.name;
  return {
    start: methodIdent.getStart(sourceFile),
    end: methodIdent.getEnd(),
    replacement: newMethodPath,
  };
}

function findEnclosingStatement(node: ts.Node): ts.Node {
  let current: ts.Node = node;
  while (current.parent && !ts.isSourceFile(current.parent)) {
    if (
      ts.isStatement(current) &&
      (ts.isBlock(current.parent) ||
        ts.isSourceFile(current.parent) ||
        ts.isCaseClause(current.parent) ||
        ts.isDefaultClause(current.parent))
    ) {
      return current;
    }
    if (ts.isClassElement(current)) {
      return current;
    }
    current = current.parent;
  }
  return current;
}

/**
 * Creates an idempotent TextEdit that inserts a single indented `// <todoTag>: <message>`
 * comment immediately before the statement enclosing `node`.
 * Returns `null` if the comment tag is already present in the statement's leading trivia
 * or on the preceding line.
 */
export function createTodoCommentEdit(
  sourceFile: ts.SourceFile,
  node: ts.Node,
  todoTag: string,
  message: string,
): TextEdit | null {
  const target = findEnclosingStatement(node);
  const fullText = sourceFile.getFullText();
  const stmtStart = target.getStart(sourceFile);
  const leadingTrivia = fullText.slice(target.getFullStart(), stmtStart);

  if (leadingTrivia.includes(todoTag)) {
    return null;
  }

  // Find the start of the line containing stmtStart
  const lineStart = fullText.lastIndexOf('\n', stmtStart - 1) + 1;
  const linePrefix = fullText.slice(lineStart, stmtStart);
  const indentMatch = linePrefix.match(/^[\t ]*/);
  const indent = indentMatch ? indentMatch[0] : '';

  // Also check the immediately preceding line in case trivia wasn't attached
  if (lineStart > 0) {
    const prevLineEnd = lineStart - 1;
    const prevLineStart = fullText.lastIndexOf('\n', prevLineEnd - 1) + 1;
    const prevLine = fullText.slice(prevLineStart, prevLineEnd);
    if (prevLine.includes(todoTag)) {
      return null;
    }
  }

  return {
    start: lineStart,
    end: lineStart,
    replacement: `${indent}// ${todoTag}: ${message}\n`,
  };
}
