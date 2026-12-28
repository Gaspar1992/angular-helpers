// Clipboard, storage, notification & system services
export { ClipboardService, type ClipboardWriteOptions } from './services/clipboard.service';
export { WebShareService } from './services/web-share.service';
export { NotificationService } from './services/notification.service';
export { FullscreenService } from './services/fullscreen.service';
export {
  VibrationService,
  type VibrationPattern,
  type VibrationPreset,
} from './services/vibration.service';
export {
  FileSystemAccessService,
  type FileOpenOptions,
  type FileSaveOptions,
} from './services/file-system-access.service';
export {
  StorageManagerService,
  type StorageQuotaEstimate,
} from './services/storage-manager.service';
export {
  WebStorageService,
  type StorageOptions,
  type StorageEvent,
  type StorageNamespace,
} from './services/web-storage.service';
export { WebLocksService } from './services/web-locks.service';
export { CompressionService, type CompressionFormat } from './services/compression.service';

// Directives
export { CopyButtonDirective } from './directives/copy-button.directive';
export {
  VibrateFeedbackDirective,
  type VibrateFeedbackType,
} from './directives/vibrate-feedback.directive';
export { FullscreenFocusDirective } from './directives/fullscreen-focus.directive';

// Signal inject* functions
export { injectClipboard, type ClipboardOptions, type ClipboardRef } from './fns/inject-clipboard';
export { injectWebShare, type WebShareRef, type WebShareResult } from './fns/inject-web-share';
export { injectNotifications, type NotificationsRef } from './fns/inject-notifications';
export { injectFullscreen, type FullscreenRef } from './fns/inject-fullscreen';

// Providers
export { provideClipboard } from './providers/clipboard';
export { provideWebShare } from './providers/web-share';
export { provideNotifications } from './providers/notifications';
export { provideFullscreen } from './providers/fullscreen';
export { provideVibration } from './providers/vibration';
export { provideFileSystemAccess } from './providers/file-system-access';
export { provideStorageManager } from './providers/storage-manager';
export { provideWebStorage } from './providers/web-storage';
export { provideWebLocks } from './providers/web-locks';
export { provideCompression } from './providers/compression';
