import type { Rule } from '@angular-devkit/schematics';
import { createImportRelocationMigration } from '../../../../../scripts/schematics/migration-utils';

const SOURCE_MODULE = '@angular-helpers/browser-web-apis/clipboard';

const RELOCATED_EXPORTS: Readonly<Record<string, string>> = {
  // Storage & file APIs (12 symbols)
  FileSystemAccessService: '@angular-helpers/browser-web-apis/storage',
  FileOpenOptions: '@angular-helpers/browser-web-apis/storage',
  FileSaveOptions: '@angular-helpers/browser-web-apis/storage',
  StorageManagerService: '@angular-helpers/browser-web-apis/storage',
  StorageQuotaEstimate: '@angular-helpers/browser-web-apis/storage',
  WebStorageService: '@angular-helpers/browser-web-apis/storage',
  StorageOptions: '@angular-helpers/browser-web-apis/storage',
  StorageEvent: '@angular-helpers/browser-web-apis/storage',
  StorageNamespace: '@angular-helpers/browser-web-apis/storage',
  provideFileSystemAccess: '@angular-helpers/browser-web-apis/storage',
  provideStorageManager: '@angular-helpers/browser-web-apis/storage',
  provideWebStorage: '@angular-helpers/browser-web-apis/storage',

  // System, UI, notification & concurrency APIs (25 symbols)
  WebShareService: '@angular-helpers/browser-web-apis/system',
  NotificationService: '@angular-helpers/browser-web-apis/system',
  FullscreenService: '@angular-helpers/browser-web-apis/system',
  VibrationService: '@angular-helpers/browser-web-apis/system',
  VibrationPattern: '@angular-helpers/browser-web-apis/system',
  VibrationPreset: '@angular-helpers/browser-web-apis/system',
  WebLocksService: '@angular-helpers/browser-web-apis/system',
  CompressionService: '@angular-helpers/browser-web-apis/system',
  CompressionFormat: '@angular-helpers/browser-web-apis/system',
  VibrateFeedbackDirective: '@angular-helpers/browser-web-apis/system',
  VibrateFeedbackType: '@angular-helpers/browser-web-apis/system',
  FullscreenFocusDirective: '@angular-helpers/browser-web-apis/system',
  injectWebShare: '@angular-helpers/browser-web-apis/system',
  WebShareRef: '@angular-helpers/browser-web-apis/system',
  WebShareResult: '@angular-helpers/browser-web-apis/system',
  injectNotifications: '@angular-helpers/browser-web-apis/system',
  NotificationsRef: '@angular-helpers/browser-web-apis/system',
  injectFullscreen: '@angular-helpers/browser-web-apis/system',
  FullscreenRef: '@angular-helpers/browser-web-apis/system',
  provideWebShare: '@angular-helpers/browser-web-apis/system',
  provideNotifications: '@angular-helpers/browser-web-apis/system',
  provideFullscreen: '@angular-helpers/browser-web-apis/system',
  provideVibration: '@angular-helpers/browser-web-apis/system',
  provideWebLocks: '@angular-helpers/browser-web-apis/system',
  provideCompression: '@angular-helpers/browser-web-apis/system',
};

/**
 * Migration schematic for `@angular-helpers/browser-web-apis@22.13.0`.
 *
 * Relocates deprecated storage and system re-exports from `@angular-helpers/browser-web-apis/clipboard`
 * to `@angular-helpers/browser-web-apis/storage` and `@angular-helpers/browser-web-apis/system`.
 */
export function migrate(): Rule {
  return createImportRelocationMigration({
    sourceModule: SOURCE_MODULE,
    relocatedExports: RELOCATED_EXPORTS,
    summaryLabel: '@angular-helpers/browser-web-apis@22.13.0 storage/system entry-point imports',
  });
}
