import type { Rule, SchematicContext, Tree } from '@angular-devkit/schematics';
import {
  parseSourceFile,
  relocateNamedImports,
  visitTypeScriptFiles,
} from '../../../../../scripts/schematics/migration-utils';

const SOURCE_MODULE = '@angular-helpers/storage';

const RELOCATED_EXPORTS: Readonly<Record<string, string>> = {
  EntityStore: '@angular-helpers/storage/entity-store',
  injectEntityStore: '@angular-helpers/storage/entity-store',
  OfflineSyncService: '@angular-helpers/storage/offline-sync',
  LocalStorageTransport: '@angular-helpers/storage/transports',
  WebStorageTransport: '@angular-helpers/storage/transports',
  IndexedDBTransport: '@angular-helpers/storage/transports',
  CacheApiTransport: '@angular-helpers/storage/transports',
  WorkerStorageTransport: '@angular-helpers/storage/transports',
};

/**
 * Migration schematic for `@angular-helpers/storage@22.8.0`.
 *
 * Relocates `EntityStore`, `injectEntityStore`, `OfflineSyncService`, and the 5 storage
 * transport classes from `@angular-helpers/storage` to their secondary entry points.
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
        `✓ Migrated @angular-helpers/storage@22.8.0 entry-point imports in ${updatedFiles} file(s).`,
      );
    }

    return tree;
  };
}
