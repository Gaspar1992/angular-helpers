import type { Rule, SchematicContext, Tree } from '@angular-devkit/schematics';
import {
  parseSourceFile,
  relocateNamedImports,
  visitTypeScriptFiles,
} from '../../../../../scripts/schematics/migration-utils';

const SOURCE_MODULE = '@angular-helpers/testing';

const RELOCATED_EXPORTS: Readonly<Record<string, string>> = {
  provideMockRouter: '@angular-helpers/testing/router',
  MockRouterOptions: '@angular-helpers/testing/router',
  MockActivatedRoute: '@angular-helpers/testing/router',
  MockActivatedRouteOptions: '@angular-helpers/testing/router',
  provideMockActivatedRoute: '@angular-helpers/testing/router',
};

/**
 * Migration schematic for `@angular-helpers/testing@22.5.0`.
 *
 * Relocates router mock exports (`provideMockRouter`, `MockRouterOptions`,
 * `MockActivatedRoute`, `MockActivatedRouteOptions`, `provideMockActivatedRoute`)
 * from `@angular-helpers/testing` to `@angular-helpers/testing/router`.
 */
export function migrate(): Rule {
  return (tree: Tree, context: SchematicContext) => {
    let updatedFiles = 0;

    visitTypeScriptFiles(tree, (filePath, content) => {
      if (!content.includes(SOURCE_MODULE)) {
        return;
      }

      const sourceFile = parseSourceFile(filePath, content);
      const result = relocateNamedImports(sourceFile, SOURCE_MODULE, RELOCATED_EXPORTS);

      if (result.changed && result.content !== content) {
        tree.overwrite(filePath, result.content);
        updatedFiles++;
        context.logger.info(
          `Updated imports in ${filePath} (${result.relocatedSymbols.join(', ')})`,
        );
      }
    });

    if (updatedFiles > 0) {
      context.logger.info(
        `✓ Migrated @angular-helpers/testing@22.5.0 router-mock imports in ${updatedFiles} file(s).`,
      );
    }

    return tree;
  };
}
