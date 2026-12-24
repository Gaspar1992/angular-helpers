import type { Provider } from '@angular/core';
import { BarcodeDetectorService } from './services/barcode-detector.service';
import { BatteryService } from './services/battery.service';
import { BroadcastChannelService } from './services/broadcast-channel.service';
import { CameraService } from './services/camera.service';
import { ClipboardService } from './services/clipboard.service';
import { CompressionService } from './services/compression.service';
import { CredentialManagementService } from './services/credential-management.service';
import { DeviceMotionService } from './services/device-motion.service';
import { DeviceOrientationService } from './services/device-orientation.service';
import { EyeDropperService } from './services/eye-dropper.service';
import { FileSystemAccessService } from './services/file-system-access.service';
import { FullscreenService } from './services/fullscreen.service';
import { GamepadService } from './services/gamepad.service';
import { GeolocationService } from './services/geolocation.service';
import { IdleDetectorService } from './services/idle-detector.service';
import { IntersectionObserverService } from './services/intersection-observer.service';
import { MediaDevicesService } from './services/media-devices.service';
import { MediaRecorderService } from './services/media-recorder.service';
import { MutationObserverService } from './services/mutation-observer.service';
import { NetworkInformationService } from './services/network-information.service';
import { NotificationService } from './services/notification.service';
import { PageVisibilityService } from './services/page-visibility.service';
import { PerformanceObserverService } from './services/performance-observer.service';
import { PermissionsService } from './services/permissions.service';
import { ResizeObserverService } from './services/resize-observer.service';
import { ScreenOrientationService } from './services/screen-orientation.service';
import { ScreenWakeLockService } from './services/screen-wake-lock.service';
import { ServerSentEventsService } from './services/server-sent-events.service';
import { SpeechRecognitionService } from './services/speech-recognition.service';
import { SpeechSynthesisService } from './services/speech-synthesis.service';
import { StorageManagerService } from './services/storage-manager.service';
import { VibrationService } from './services/vibration.service';
import { WebAudioService } from './services/web-audio.service';
import { WebBluetoothService } from './services/web-bluetooth.service';
import { WebHidService } from './services/web-hid.service';
import { WebLocksService } from './services/web-locks.service';
import { WebSerialService } from './services/web-serial.service';
import { WebShareService } from './services/web-share.service';
import { WebSocketService } from './services/web-socket.service';
import { WebStorageService } from './services/web-storage.service';
import { WebTransportService } from './services/web-transport.service';
import { WebWorkerService } from './services/web-worker.service';

export type BrowserWebApiFeatureKind =
  | 'permissions'
  | 'camera'
  | 'geolocation'
  | 'notifications'
  | 'clipboard'
  | 'media-devices'
  | 'screen-wake-lock'
  | 'file-system-access'
  | 'media-recorder'
  | 'battery'
  | 'web-share'
  | 'web-storage'
  | 'web-socket'
  | 'web-transport'
  | 'web-worker'
  | 'intersection-observer'
  | 'resize-observer'
  | 'page-visibility'
  | 'broadcast-channel'
  | 'network-information'
  | 'screen-orientation'
  | 'fullscreen'
  | 'server-sent-events'
  | 'vibration'
  | 'speech-synthesis'
  | 'speech-recognition'
  | 'mutation-observer'
  | 'performance-observer'
  | 'web-audio'
  | 'gamepad'
  | 'web-locks'
  | 'storage-manager'
  | 'compression'
  | 'eye-dropper'
  | 'idle-detector'
  | 'barcode-detector'
  | 'credential-management'
  | 'device-orientation'
  | 'device-motion'
  | 'web-bluetooth'
  | 'web-serial'
  | 'web-hid'
  | 'media-apis'
  | 'location-apis'
  | 'storage-apis'
  | 'communication-apis';

export interface BrowserWebApiFeature<
  Kind extends BrowserWebApiFeatureKind = BrowserWebApiFeatureKind,
> {
  readonly kind: Kind;
  readonly providers: Provider[];
}

export function withPermissions(): BrowserWebApiFeature<'permissions'> {
  return { kind: 'permissions', providers: [PermissionsService] };
}

export function withCamera(): BrowserWebApiFeature<'camera'> {
  return { kind: 'camera', providers: [CameraService] };
}

export function withGeolocation(): BrowserWebApiFeature<'geolocation'> {
  return { kind: 'geolocation', providers: [PermissionsService, GeolocationService] };
}

export function withNotifications(): BrowserWebApiFeature<'notifications'> {
  return { kind: 'notifications', providers: [PermissionsService, NotificationService] };
}

export function withClipboard(): BrowserWebApiFeature<'clipboard'> {
  return { kind: 'clipboard', providers: [ClipboardService] };
}

export function withMediaDevices(): BrowserWebApiFeature<'media-devices'> {
  return { kind: 'media-devices', providers: [PermissionsService, MediaDevicesService] };
}

export function withScreenWakeLock(): BrowserWebApiFeature<'screen-wake-lock'> {
  return { kind: 'screen-wake-lock', providers: [PermissionsService, ScreenWakeLockService] };
}

export function withFileSystemAccess(): BrowserWebApiFeature<'file-system-access'> {
  return { kind: 'file-system-access', providers: [PermissionsService, FileSystemAccessService] };
}

export function withMediaRecorder(): BrowserWebApiFeature<'media-recorder'> {
  return { kind: 'media-recorder', providers: [PermissionsService, MediaRecorderService] };
}

export function withBattery(): BrowserWebApiFeature<'battery'> {
  return { kind: 'battery', providers: [BatteryService] };
}

export function withWebShare(): BrowserWebApiFeature<'web-share'> {
  return { kind: 'web-share', providers: [WebShareService] };
}

export function withWebStorage(): BrowserWebApiFeature<'web-storage'> {
  return { kind: 'web-storage', providers: [WebStorageService] };
}

export function withWebSocket(): BrowserWebApiFeature<'web-socket'> {
  return { kind: 'web-socket', providers: [WebSocketService] };
}

export function withWebTransport(): BrowserWebApiFeature<'web-transport'> {
  return { kind: 'web-transport', providers: [WebTransportService] };
}

export function withWebWorker(): BrowserWebApiFeature<'web-worker'> {
  return { kind: 'web-worker', providers: [WebWorkerService] };
}

export function withIntersectionObserver(): BrowserWebApiFeature<'intersection-observer'> {
  return { kind: 'intersection-observer', providers: [IntersectionObserverService] };
}

export function withResizeObserver(): BrowserWebApiFeature<'resize-observer'> {
  return { kind: 'resize-observer', providers: [ResizeObserverService] };
}

export function withPageVisibility(): BrowserWebApiFeature<'page-visibility'> {
  return { kind: 'page-visibility', providers: [PageVisibilityService] };
}

export function withBroadcastChannel(): BrowserWebApiFeature<'broadcast-channel'> {
  return { kind: 'broadcast-channel', providers: [BroadcastChannelService] };
}

export function withNetworkInformation(): BrowserWebApiFeature<'network-information'> {
  return { kind: 'network-information', providers: [NetworkInformationService] };
}

export function withScreenOrientation(): BrowserWebApiFeature<'screen-orientation'> {
  return { kind: 'screen-orientation', providers: [ScreenOrientationService] };
}

export function withFullscreen(): BrowserWebApiFeature<'fullscreen'> {
  return { kind: 'fullscreen', providers: [FullscreenService] };
}

export function withServerSentEvents(): BrowserWebApiFeature<'server-sent-events'> {
  return { kind: 'server-sent-events', providers: [ServerSentEventsService] };
}

export function withVibration(): BrowserWebApiFeature<'vibration'> {
  return { kind: 'vibration', providers: [VibrationService] };
}

export function withSpeechSynthesis(): BrowserWebApiFeature<'speech-synthesis'> {
  return { kind: 'speech-synthesis', providers: [SpeechSynthesisService] };
}

export function withSpeechRecognition(): BrowserWebApiFeature<'speech-recognition'> {
  return { kind: 'speech-recognition', providers: [SpeechRecognitionService] };
}

export function withMutationObserver(): BrowserWebApiFeature<'mutation-observer'> {
  return { kind: 'mutation-observer', providers: [MutationObserverService] };
}

export function withPerformanceObserver(): BrowserWebApiFeature<'performance-observer'> {
  return { kind: 'performance-observer', providers: [PerformanceObserverService] };
}

export function withWebAudio(): BrowserWebApiFeature<'web-audio'> {
  return { kind: 'web-audio', providers: [WebAudioService] };
}

export function withGamepad(): BrowserWebApiFeature<'gamepad'> {
  return { kind: 'gamepad', providers: [GamepadService] };
}

export function withWebLocks(): BrowserWebApiFeature<'web-locks'> {
  return { kind: 'web-locks', providers: [WebLocksService] };
}

export function withStorageManager(): BrowserWebApiFeature<'storage-manager'> {
  return { kind: 'storage-manager', providers: [StorageManagerService] };
}

export function withCompression(): BrowserWebApiFeature<'compression'> {
  return { kind: 'compression', providers: [CompressionService] };
}

export function withEyeDropper(): BrowserWebApiFeature<'eye-dropper'> {
  return { kind: 'eye-dropper', providers: [EyeDropperService, PermissionsService] };
}

export function withIdleDetector(): BrowserWebApiFeature<'idle-detector'> {
  return { kind: 'idle-detector', providers: [IdleDetectorService, PermissionsService] };
}

export function withBarcodeDetector(): BrowserWebApiFeature<'barcode-detector'> {
  return { kind: 'barcode-detector', providers: [BarcodeDetectorService] };
}

export function withCredentialManagement(): BrowserWebApiFeature<'credential-management'> {
  return { kind: 'credential-management', providers: [CredentialManagementService] };
}

export function withDeviceOrientation(): BrowserWebApiFeature<'device-orientation'> {
  return { kind: 'device-orientation', providers: [DeviceOrientationService] };
}

export function withDeviceMotion(): BrowserWebApiFeature<'device-motion'> {
  return { kind: 'device-motion', providers: [DeviceMotionService] };
}

export function withWebBluetooth(): BrowserWebApiFeature<'web-bluetooth'> {
  return { kind: 'web-bluetooth', providers: [WebBluetoothService] };
}

export function withWebSerial(): BrowserWebApiFeature<'web-serial'> {
  return { kind: 'web-serial', providers: [WebSerialService] };
}

export function withWebHid(): BrowserWebApiFeature<'web-hid'> {
  return { kind: 'web-hid', providers: [WebHidService] };
}

export function withMediaApis(): BrowserWebApiFeature<'media-apis'> {
  return {
    kind: 'media-apis',
    providers: [PermissionsService, CameraService, MediaDevicesService],
  };
}

export function withLocationApis(): BrowserWebApiFeature<'location-apis'> {
  return {
    kind: 'location-apis',
    providers: [PermissionsService, GeolocationService],
  };
}

export function withStorageApis(): BrowserWebApiFeature<'storage-apis'> {
  return {
    kind: 'storage-apis',
    providers: [PermissionsService, ClipboardService, WebStorageService],
  };
}

export function withCommunicationApis(): BrowserWebApiFeature<'communication-apis'> {
  return {
    kind: 'communication-apis',
    providers: [PermissionsService, NotificationService, WebShareService, WebSocketService],
  };
}
