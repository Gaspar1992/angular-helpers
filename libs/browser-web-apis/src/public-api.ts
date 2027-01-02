// Shared common services, base classes, tokens, interfaces, and utils
export * from '@angular-helpers/browser-web-apis/common';

// Domain secondary entry points (re-exported for backwards compatibility; prefer importing from domain entry points)
export * from '@angular-helpers/browser-web-apis/observers';
export * from '@angular-helpers/browser-web-apis/sensors';
export * from '@angular-helpers/browser-web-apis/media';
export {
  ClipboardService,
  type ClipboardWriteOptions,
  CopyButtonDirective,
  injectClipboard,
  type ClipboardOptions,
  type ClipboardRef,
  provideClipboard,
} from '@angular-helpers/browser-web-apis/clipboard';
export * from '@angular-helpers/browser-web-apis/storage';
export * from '@angular-helpers/browser-web-apis/system';
export * from '@angular-helpers/browser-web-apis/realtime';
export * from '@angular-helpers/browser-web-apis/hardware';
export * from '@angular-helpers/browser-web-apis/dom';

// Experimental APIs previously exported from root (explicit re-exports to avoid type name conflicts with hardware)
export {
  IdleDetectorService,
  type IdleState,
  type IdleDetectorOptions,
  type UserIdleState,
  type ScreenIdleState,
  EyeDropperService,
  type EyeDropperResult,
  BarcodeDetectorService,
  type DetectedBarcode,
  type BarcodeFormat,
  CredentialManagementService,
  type PasswordCredentialData,
  type PublicKeyCredentialOptions,
  type CredentialResult,
  injectEyeDropper,
  type EyeDropperRef,
  injectIdleDetector,
  type IdleDetectorRef,
  injectBarcodeDetector,
  type BarcodeDetectorRef,
  provideEyeDropper,
  provideIdleDetector,
  provideBarcodeDetector,
  provideCredentialManagement,
} from '@angular-helpers/browser-web-apis/experimental';

// Accessibility
export {
  LiveAnnouncerService,
  type LiveAnnouncerPoliteness,
  injectFocusTrap,
  type FocusTrapOptions,
  type FocusTrapRef,
  injectLiveAnnouncer,
  type LiveAnnouncerOptions,
  type LiveAnnouncerRef,
  injectRovingTabindex,
  type RovingTabindexOrientation,
  type RovingTabindexDirection,
  type RovingTabindexOptions,
  type RovingTabindexRef,
  injectFocusModality,
  type FocusModality,
  type FocusModalityOptions,
  type FocusModalityRef,
  injectFocusWithin,
  type FocusWithinOptions,
  injectInertOutside,
  type InertOutsideOptions,
  type InertOutsideRef,
} from '@angular-helpers/browser-web-apis/a11y';

// Root composition & combo providers
export {
  provideBrowserWebApis,
  type BrowserWebApisConfig,
  provideMediaApis,
  provideLocationApis,
  provideStorageApis,
  provideCommunicationApis,
} from './providers';
export * from './features';

// Version
export const version = '22.13.0-next.3';
