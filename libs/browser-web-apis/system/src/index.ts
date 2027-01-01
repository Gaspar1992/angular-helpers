// UI, system, notification & concurrency services
export { WebShareService } from './services/web-share.service';
export { NotificationService } from './services/notification.service';
export { FullscreenService } from './services/fullscreen.service';
export {
  VibrationService,
  type VibrationPattern,
  type VibrationPreset,
} from './services/vibration.service';
export { WebLocksService } from './services/web-locks.service';
export { CompressionService, type CompressionFormat } from './services/compression.service';

// Directives
export {
  VibrateFeedbackDirective,
  type VibrateFeedbackType,
} from './directives/vibrate-feedback.directive';
export { FullscreenFocusDirective } from './directives/fullscreen-focus.directive';

// Signal inject* functions
export { injectWebShare, type WebShareRef, type WebShareResult } from './fns/inject-web-share';
export { injectNotifications, type NotificationsRef } from './fns/inject-notifications';
export {
  injectFullscreen,
  type FullscreenOptions,
  type FullscreenRef,
} from './fns/inject-fullscreen';
export { injectVibration, type VibrationRef } from './fns/inject-vibration';
export {
  injectWebLocks,
  type WebLocksRef,
  type WebLockHandle,
  type WebLockOptions,
  type WebLockInfo,
  type WebLockManagerSnapshot,
} from './fns/inject-web-locks';
export { injectCompression, type CompressionRef } from './fns/inject-compression';

// Providers
export { provideWebShare } from './providers/web-share';
export { provideNotifications } from './providers/notifications';
export { provideFullscreen } from './providers/fullscreen';
export { provideVibration } from './providers/vibration';
export { provideWebLocks } from './providers/web-locks';
export { provideCompression } from './providers/compression';
