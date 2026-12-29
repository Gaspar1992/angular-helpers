import type { Rule, SchematicContext, Tree } from '@angular-devkit/schematics';
import * as ts from 'typescript';
import {
  applyTextEdits,
  findImportDeclarations,
  getImportedLocalNames,
  parseSourceFile,
  type TextEdit,
  visitTypeScriptFiles,
} from '../../../../../scripts/schematics/migration-utils';

const PACKAGE_NAME = '@angular-helpers/security';
const LEGACY_FN = 'provideSecurity';
const REPLACEMENT_FN = 'provideSecurityConfig';

function collectSecurityConfigVarNames(
  sourceFile: ts.SourceFile,
  configTypeNames: ReadonlySet<string>,
): Set<string> {
  const names = new Set<string>();
  if (configTypeNames.size === 0) {
    return names;
  }

  const visit = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.type &&
      ts.isTypeReferenceNode(node.type) &&
      ts.isIdentifier(node.type.typeName) &&
      configTypeNames.has(node.type.typeName.text)
    ) {
      names.add(node.name.text);
    }
    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return names;
}

function isLegacyConfigArgument(
  arg: ts.Expression,
  securityConfigVars: ReadonlySet<string>,
): boolean {
  if (ts.isObjectLiteralExpression(arg)) {
    return true;
  }
  if (ts.isParenthesizedExpression(arg)) {
    return isLegacyConfigArgument(arg.expression, securityConfigVars);
  }
  if (ts.isAsExpression(arg) || ts.isSatisfiesExpression(arg)) {
    return isLegacyConfigArgument(arg.expression, securityConfigVars);
  }
  if (ts.isIdentifier(arg) && securityConfigVars.has(arg.text)) {
    return true;
  }
  return false;
}

/**
 * Migration schematic for `@angular-helpers/security@22.12.0`.
 *
 * Rewrites legacy `provideSecurity(config)` calls passing a `SecurityConfig` object literal
 * (or variable typed as `SecurityConfig`) to `provideSecurityConfig(config)` and updates
 * `@angular-helpers/security` imports without altering feature-based `provideSecurity(...features)` calls.
 */
export function migrate(): Rule {
  return (tree: Tree, context: SchematicContext) => {
    let updatedFiles = 0;

    visitTypeScriptFiles(tree, (filePath, content) => {
      if (!content.includes(PACKAGE_NAME) || !content.includes(LEGACY_FN)) {
        return;
      }

      const sourceFile = parseSourceFile(filePath, content);
      const provideSecurityLocalNames = getImportedLocalNames(sourceFile, PACKAGE_NAME, LEGACY_FN);
      if (provideSecurityLocalNames.size === 0) {
        return;
      }

      const securityConfigTypeNames = getImportedLocalNames(
        sourceFile,
        PACKAGE_NAME,
        'SecurityConfig',
      );
      const securityConfigVars = collectSecurityConfigVarNames(sourceFile, securityConfigTypeNames);
      const existingConfigFnNames = getImportedLocalNames(sourceFile, PACKAGE_NAME, REPLACEMENT_FN);
      const targetLocalName =
        existingConfigFnNames.size > 0 ? [...existingConfigFnNames][0] : REPLACEMENT_FN;

      const edits: TextEdit[] = [];
      let rewrittenCalls = 0;
      let remainingFeatureCalls = 0;

      const visit = (node: ts.Node): void => {
        if (
          ts.isCallExpression(node) &&
          ts.isIdentifier(node.expression) &&
          provideSecurityLocalNames.has(node.expression.text)
        ) {
          if (
            node.arguments.length === 1 &&
            isLegacyConfigArgument(node.arguments[0], securityConfigVars)
          ) {
            edits.push({
              start: node.expression.getStart(sourceFile),
              end: node.expression.getEnd(),
              replacement: targetLocalName,
            });
            rewrittenCalls++;
          } else {
            remainingFeatureCalls++;
          }
        }
        ts.forEachChild(node, visit);
      };

      visit(sourceFile);

      if (rewrittenCalls === 0) {
        return;
      }

      // Update the import declaration(s) from @angular-helpers/security
      const securityImports = findImportDeclarations(sourceFile, PACKAGE_NAME);
      let addedReplacementImport = existingConfigFnNames.size > 0;

      for (const decl of securityImports) {
        const namedBindings = decl.importClause?.namedBindings;
        if (!namedBindings || !ts.isNamedImports(namedBindings)) {
          continue;
        }

        const hasLegacyImport = namedBindings.elements.some((el) => {
          const exported = el.propertyName ? el.propertyName.text : el.name.text;
          return exported === LEGACY_FN;
        });

        if (!hasLegacyImport) {
          continue;
        }

        const nextSpecifiers: string[] = [];
        for (const el of namedBindings.elements) {
          const exported = el.propertyName ? el.propertyName.text : el.name.text;
          if (exported === LEGACY_FN) {
            if (remainingFeatureCalls > 0) {
              nextSpecifiers.push(el.getText(sourceFile));
            }
            if (!addedReplacementImport) {
              nextSpecifiers.push(REPLACEMENT_FN);
              addedReplacementImport = true;
            }
          } else {
            nextSpecifiers.push(el.getText(sourceFile));
          }
        }

        const rawModule = decl.moduleSpecifier.getText(sourceFile);
        const rawDecl = decl.getText(sourceFile).trimEnd();
        const semi = rawDecl.endsWith(';') ? ';' : '';
        const typePrefix =
          decl.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword ? 'type ' : '';

        edits.push({
          start: decl.getStart(sourceFile),
          end: decl.getEnd(),
          replacement: `import ${typePrefix}{ ${nextSpecifiers.join(', ')} } from ${rawModule}${semi}`,
        });
      }

      const updated = applyTextEdits(content, edits);
      if (updated !== content) {
        tree.overwrite(filePath, updated);
        updatedFiles++;
        context.logger.info(
          `Rewrote ${rewrittenCalls} provideSecurity() call(s) to provideSecurityConfig() in ${filePath}`,
        );
      }
    });

    if (updatedFiles > 0) {
      context.logger.info(
        `✓ Migrated @angular-helpers/security@22.12.0 provideSecurity() calls in ${updatedFiles} file(s).`,
      );
    }

    return tree;
  };
}
