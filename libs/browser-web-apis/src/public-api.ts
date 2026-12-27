// Browser Web APIs Services
export { PermissionsService } from './services/permissions.service';
export { CameraService } from './services/camera.service';
export { GeolocationService } from './services/geolocation.service';
export { MediaDevicesService } from './services/media-devices.service';
export { NotificationService } from './services/notification.service';
export { ClipboardService } from './services/clipboard.service';
export {
  BrowserCapabilityService,
  type BrowserCapabilityId,
} from './services/browser-capability.service';
export { BatteryService } from './services/battery.service';
export { WebShareService } from './services/web-share.service';
export {
  WebStorageService,
  type StorageOptions,
  type StorageEvent,
  type StorageNamespace,
} from './services/web-storage.service';
export {
  WebSocketService,
  type WebSocketMessage,
  type WebSocketStatusV2,
  type WebSocketClientConfig,
  WebSocketClient,
} from './services/web-socket.service';
export { type WebSocketState, type WebSocketRequestOptions } from './clients/web-socket.client';
export {
  WebTransportService,
  type WebTransportState,
  type WebTransportOptions,
  type WebTransportCloseInfo,
  type WebTransportHash,
  type WebTransportBidirectionalStream,
} from './services/web-transport.service';
export {
  WebWorkerService,
  type WorkerMessage,
  type WorkerStatus,
  type WorkerTask,
  type WorkerRequestOptions,
} from './services/web-worker.service';

// Tier 1 — New services
export {
  IntersectionObserverService,
  type IntersectionObserverOptions,
} from './services/intersection-observer.service';
export {
  ResizeObserverService,
  type ResizeObserverOptions,
  type ElementSize,
} from './services/resize-observer.service';
export { PageVisibilityService, type VisibilityState } from './services/page-visibility.service';
export { BroadcastChannelService } from './services/broadcast-channel.service';
export {
  NetworkInformationService,
  type NetworkInformation,
  type ConnectionType,
  type EffectiveConnectionType,
} from './services/network-information.service';
export {
  ScreenWakeLockService,
  type WakeLockType,
  type WakeLockStatus,
} from './services/screen-wake-lock.service';
export {
  ScreenOrientationService,
  type OrientationType,
  type OrientationLockType,
  type OrientationInfo,
} from './services/screen-orientation.service';
export { FullscreenService } from './services/fullscreen.service';
export {
  FileSystemAccessService,
  type FileOpenOptions,
  type FileSaveOptions,
} from './services/file-system-access.service';
export {
  MediaRecorderService,
  type RecordingState,
  type RecordingOptions,
  type RecordingResult,
} from './services/media-recorder.service';
export {
  ServerSentEventsService,
  type SSEConnectionState,
  type SSEMessage,
  type SSEConfig,
} from './services/server-sent-events.service';
export {
  VibrationService,
  type VibrationPattern,
  type VibrationPreset,
} from './services/vibration.service';
export {
  SpeechSynthesisService,
  type SpeechState,
  type SpeechOptions,
} from './services/speech-synthesis.service';
export {
  SpeechRecognitionService,
  type SpeechRecognitionResult,
  type SpeechRecognitionEvent,
  type SpeechRecognitionConfig,
} from './services/speech-recognition.service';
export { VoiceInputDirective } from './directives/voice-input.directive';

// Tier 2 — New services
export {
  MutationObserverService,
  type MutationObserverOptions,
} from './services/mutation-observer.service';
export {
  PerformanceObserverService,
  type PerformanceEntryType,
  type PerformanceObserverConfig,
} from './services/performance-observer.service';
export {
  WebAudioService,
  type AudioContextState,
  type AudioAnalyserData,
} from './services/web-audio.service';
export { GamepadService, type GamepadState } from './services/gamepad.service';
export { EyeDropperService, type EyeDropperResult } from './services/eye-dropper.service';
export {
  IdleDetectorService,
  type IdleState,
  type IdleDetectorOptions,
  type UserIdleState,
  type ScreenIdleState,
} from './services/idle-detector.service';

// New web platform services
export { WebLocksService } from './services/web-locks.service';
export {
  StorageManagerService,
  type StorageQuotaEstimate,
} from './services/storage-manager.service';
export { CompressionService, type CompressionFormat } from './services/compression.service';
export {
  BarcodeDetectorService,
  type DetectedBarcode,
  type BarcodeFormat,
} from './services/barcode-detector.service';
export {
  CredentialManagementService,
  type PasswordCredentialData,
  type PublicKeyCredentialOptions,
  type CredentialResult,
} from './services/credential-management.service';
export { DeviceOrientationService } from './services/device-orientation.service';
export { DeviceMotionService } from './services/device-motion.service';
export {
  WebBluetoothService,
  type BluetoothServiceUUID,
  type BluetoothCharacteristicUUID,
  type BluetoothDescriptorUUID,
  type BluetoothManufacturerDataFilter,
  type BluetoothServiceDataFilter,
  type BluetoothLEScanFilterInit,
  type BluetoothRequestDeviceOptions,
  type BluetoothCharacteristicProperties,
  type BluetoothRemoteGATTDescriptor,
  type BluetoothRemoteGATTCharacteristic,
  type BluetoothRemoteGATTService,
  type BluetoothRemoteGATTServer,
  type BluetoothDevice,
} from './services/web-bluetooth.service';
export {
  WebSerialService,
  type SerialPortFilter,
  type SerialPortRequestOptions,
  type ParityType,
  type FlowControlType,
  type SerialOptions,
  type SerialPortInfo,
  type SerialPort,
  type SerialConnectionEvent,
} from './services/web-serial.service';
export {
  WebHidService,
  type HIDDeviceFilter,
  type HIDDeviceRequestOptions,
  type HIDReportItem,
  type HIDReportInfo,
  type HIDCollectionInfo,
  type HIDInputReportEvent,
  type HIDConnectionEvent,
  type HIDDevice,
} from './services/web-hid.service';

// Tokens
export {
  BROWSER_API_LOGGER,
  BROWSER_API_LOG_LEVEL,
  provideBrowserApiLogLevel,
  type BrowserApiLogger,
  type BrowserApiLogLevel,
} from './tokens/logger.token';
export {
  BROWSER_API_EXPERIMENTAL_SILENT,
  warnExperimental,
  type ExperimentalWarnContext,
} from './tokens/experimental.token';
export { WINDOW, NAVIGATOR, createBrowserSignal, injectIsBrowser } from './tokens/ssr.token';

// Base classes
export { BrowserApiBaseService } from './services/base/browser-api-base.service';
export { ConnectionRegistryBaseService } from './services/base/connection-registry-base.service';

// Interfaces and Types
export * from './interfaces/permissions.interface';
export * from './interfaces/media.interface';
export * from './interfaces/geolocation.interface';
export * from './interfaces/battery.interface';
export * from './interfaces/common.types';

// Signal Fn primitives
export { injectPageVisibility, type PageVisibilityRef } from './fns/inject-page-visibility';
export { injectResizeObserver, type ResizeRef } from './fns/inject-resize-observer';
export {
  injectIntersectionObserver,
  type IntersectionRef,
} from './fns/inject-intersection-observer';
export {
  injectNetworkInformation,
  type NetworkInformationRef,
} from './fns/inject-network-information';
export {
  injectNetworkInformationResource,
  type NetworkInformationResourceRef,
} from './fns/inject-network-information-resource';
export {
  injectScreenOrientation,
  type ScreenOrientationRef,
} from './fns/inject-screen-orientation';
export { injectMutationObserver, type MutationRef } from './fns/inject-mutation-observer';
export {
  injectPerformanceObserver,
  type PerformanceObserverOptions,
  type PerformanceObserverRef,
} from './fns/inject-performance-observer';
export { injectGamepad, type GamepadRef } from './fns/inject-gamepad';
export { injectClipboard, type ClipboardRef } from './fns/inject-clipboard';
export {
  injectGeolocation,
  type GeolocationRef,
  type GeolocationOptions,
} from './fns/inject-geolocation';
export {
  injectGeolocationResource,
  type GeolocationResourceRef,
  type GeolocationResourceOptions,
} from './fns/inject-geolocation-resource';
export { injectBattery, type BatteryRef, type BatteryInfo } from './fns/inject-battery';
export { injectBatteryResource, type BatteryResourceRef } from './fns/inject-battery-resource';
export { injectWakeLock, type WakeLockRef } from './fns/inject-wake-lock';
export { injectEyeDropper, type EyeDropperRef } from './fns/inject-eye-dropper';
export { injectIdleDetector, type IdleDetectorRef } from './fns/inject-idle-detector';
export { injectBarcodeDetector, type BarcodeDetectorRef } from './fns/inject-barcode-detector';
export {
  injectSpeechRecognition,
  type SpeechRecognitionRef,
} from './fns/inject-speech-recognition';
export { injectSpeechSynthesis, type SpeechSynthesisRef } from './fns/inject-speech-synthesis';
export {
  injectBroadcastChannel,
  type BroadcastChannelOptions,
  type BroadcastChannelRef,
} from './fns/inject-broadcast-channel';
export {
  injectServerSentEvents,
  type ServerSentEventsOptions,
  type ServerSentEventsRef,
} from './fns/inject-server-sent-events';
export { injectWebSocket, type WebSocketOptions, type WebSocketRef } from './fns/inject-web-socket';
export {
  injectDeviceOrientation,
  type DeviceOrientationRef,
} from './fns/inject-device-orientation';
export { injectDeviceMotion, type DeviceMotionRef } from './fns/inject-device-motion';
export {
  type DeviceSensorConfig,
  type DeviceOrientationData,
  type DeviceMotionData,
} from './utils/device-orientation.utils';
export {
  injectWebTransportResource,
  injectWebTransport,
  type WebTransportResourceRef,
  type WebTransportResourceOptions,
  type WebTransportSessionInfo,
  type WebTransportStatus,
} from './fns/inject-web-transport-resource';
export { injectBluetooth, type BluetoothRef } from './fns/inject-bluetooth';
export { injectSerial, type SerialRef } from './fns/inject-serial';
export { injectHid, type HidRef } from './fns/inject-hid';

// Utils and Guards
export * from './utils/browser-support.util';
export * from './guards/permission.guard';

// New High-Level Accessibility Directives and Helpers
export {
  LiveAnnouncerService,
  type LiveAnnouncerPoliteness,
} from '@angular-helpers/browser-web-apis/a11y';
export {
  VibrateFeedbackDirective,
  type VibrateFeedbackType,
} from './directives/vibrate-feedback.directive';
export { FullscreenFocusDirective } from './directives/fullscreen-focus.directive';
export { CopyButtonDirective } from './directives/copy-button.directive';
export { injectIdleBatterySaver, type IdleBatterySaverRef } from './fns/inject-idle-battery-saver';

// Providers
export {
  injectMediaQuery,
  type MediaQueryOptions,
  type MediaQueryRef,
} from './fns/inject-media-query';
export {
  BREAKPOINTS_TAILWIND,
  BREAKPOINTS_BOOTSTRAP,
  BREAKPOINTS_MATERIAL,
} from './fns/breakpoints.presets';
export {
  injectBreakpoints,
  type BreakpointsOptions,
  type BreakpointsRef,
  type BreakpointsStrategy,
  type BreakpointUnit,
  type BreakpointValue,
  type BreakpointsMap,
  type ReservedBreakpointKey,
} from './fns/inject-breakpoints';
export {
  injectPreferredColorScheme,
  type PreferredColorSchemeOptions,
} from './fns/inject-preferred-color-scheme';
export { injectReducedMotion, type ReducedMotionOptions } from './fns/inject-reduced-motion';
export {
  injectDocumentTitle,
  type DocumentTitleOptions,
  type DocumentTitleRef,
} from './fns/inject-document-title';
export {
  injectMousePosition,
  type MousePosition,
  type MousePositionOptions,
  type MousePositionRef,
} from './fns/inject-mouse-position';
export {
  injectWindowScroll,
  type ScrollPosition,
  type WindowScrollOptions,
  type WindowScrollRef,
} from './fns/inject-window-scroll';
export {
  injectEventListener,
  type InjectEventListenerOptions,
  type EventListenerCleanup,
  type EventTargetInput,
} from './fns/inject-event-listener';
export {
  injectKeyStroke,
  type KeyStrokeEventName,
  type KeyPredicate,
  type KeyFilter,
  type KeyStrokeOptions,
  type KeyStrokeRef,
} from './fns/inject-key-stroke';
export {
  injectMagicKeys,
  type MagicKeysOptions,
  type MagicKeysBase,
  type MagicKeysRef,
} from './fns/inject-magic-keys';
export {
  injectKeyModifier,
  type KeyModifier,
  type KeyModifierEventName,
  type KeyModifierOptions,
  type KeyModifierRef,
} from './fns/inject-key-modifier';
export {
  injectClickOutside,
  type ClickOutsideOptions,
  type ClickOutsideIgnoreTarget,
} from './fns/inject-click-outside';
export {
  injectWindowSize,
  type WindowSizeOptions,
  type WindowSizeRef,
} from './fns/inject-window-size';
export {
  injectElementBounding,
  type ElementBoundingOptions,
  type ElementBoundingRef,
} from './fns/inject-element-bounding';
export { injectActiveElement, type ActiveElementOptions } from './fns/inject-active-element';
export {
  injectPermissionState,
  type PermissionStateOptions,
  type PermissionStateRef,
} from './fns/inject-permission-state';
export { injectFullscreen, type FullscreenRef } from './fns/inject-fullscreen';
export { injectNotifications, type NotificationsRef } from './fns/inject-notifications';
export { injectWebShare, type WebShareRef, type WebShareResult } from './fns/inject-web-share';

export * from './providers';

// Version
export const version = '22.11.0';
