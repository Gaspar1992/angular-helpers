// Clipboard APIs
export { ClipboardService, type ClipboardWriteOptions } from './services/clipboard.service';
export { CopyButtonDirective } from './directives/copy-button.directive';
export { injectClipboard, type ClipboardOptions, type ClipboardRef } from './fns/inject-clipboard';
export { provideClipboard } from './providers/clipboard';

// ---------------------------------------------------------------------------
// Deprecated re-exports kept for v22 backwards compatibility (removed in v23).
// Import storage & file APIs from `@angular-helpers/browser-web-apis/storage`
// and system/UI/notification/concurrency APIs from `@angular-helpers/browser-web-apis/system`.
// ---------------------------------------------------------------------------

export {
  /** @deprecated Import from `@angular-helpers/browser-web-apis/storage` (or prefer `injectFileSystemAccess()`). Will be removed in v23. */
  FileSystemAccessService,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/storage`. Will be removed in v23. */
  type FileOpenOptions,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/storage`. Will be removed in v23. */
  type FileSaveOptions,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/storage` (or prefer `injectStorageManager()`). Will be removed in v23. */
  StorageManagerService,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/storage`. Will be removed in v23. */
  type StorageQuotaEstimate,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/storage` (or prefer `injectWebStorage()`). Will be removed in v23. */
  WebStorageService,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/storage`. Will be removed in v23. */
  type StorageOptions,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/storage`. Will be removed in v23. */
  type StorageEvent,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/storage`. Will be removed in v23. */
  type StorageNamespace,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/storage`. Will be removed in v23. */
  provideFileSystemAccess,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/storage`. Will be removed in v23. */
  provideStorageManager,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/storage`. Will be removed in v23. */
  provideWebStorage,
} from '@angular-helpers/browser-web-apis/storage';

export {
  /** @deprecated Import from `@angular-helpers/browser-web-apis/system` (or prefer `injectWebShare()`). Will be removed in v23. */
  WebShareService,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/system` (or prefer `injectNotifications()`). Will be removed in v23. */
  NotificationService,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/system` (or prefer `injectFullscreen()`). Will be removed in v23. */
  FullscreenService,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/system` (or prefer `injectVibration()`). Will be removed in v23. */
  VibrationService,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/system`. Will be removed in v23. */
  type VibrationPattern,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/system`. Will be removed in v23. */
  type VibrationPreset,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/system` (or prefer `injectWebLocks()`). Will be removed in v23. */
  WebLocksService,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/system` (or prefer `injectCompression()`). Will be removed in v23. */
  CompressionService,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/system`. Will be removed in v23. */
  type CompressionFormat,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/system`. Will be removed in v23. */
  VibrateFeedbackDirective,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/system`. Will be removed in v23. */
  type VibrateFeedbackType,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/system`. Will be removed in v23. */
  FullscreenFocusDirective,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/system`. Will be removed in v23. */
  injectWebShare,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/system`. Will be removed in v23. */
  type WebShareRef,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/system`. Will be removed in v23. */
  type WebShareResult,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/system`. Will be removed in v23. */
  injectNotifications,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/system`. Will be removed in v23. */
  type NotificationsRef,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/system`. Will be removed in v23. */
  injectFullscreen,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/system`. Will be removed in v23. */
  type FullscreenRef,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/system`. Will be removed in v23. */
  provideWebShare,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/system`. Will be removed in v23. */
  provideNotifications,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/system`. Will be removed in v23. */
  provideFullscreen,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/system`. Will be removed in v23. */
  provideVibration,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/system`. Will be removed in v23. */
  provideWebLocks,
  /** @deprecated Import from `@angular-helpers/browser-web-apis/system`. Will be removed in v23. */
  provideCompression,
} from '@angular-helpers/browser-web-apis/system';
