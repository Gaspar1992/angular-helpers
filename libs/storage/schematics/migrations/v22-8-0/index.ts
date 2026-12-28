import type { Rule } from '@angular-devkit/schematics';
import { createImportRelocationMigration } from '../../../../../scripts/schematics/migration-utils';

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
  return createImportRelocationMigration({
    sourceModule: SOURCE_MODULE,
    relocatedExports: RELOCATED_EXPORTS,
    summaryLabel: '@angular-helpers/storage@22.8.0 entry-point imports',
  });
}
