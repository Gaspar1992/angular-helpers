import { makeEnvironmentProviders, type EnvironmentProviders } from '@angular/core';
import { PermissionsService } from './services/permissions.service';
import type { BrowserWebApiFeature } from './features';

export * from './features';

export { providePermissions } from './providers/permissions';
export { provideCamera } from './providers/camera';
export { provideGeolocation } from './providers/geolocation';
export { provideNotifications } from './providers/notifications';
export { provideClipboard } from './providers/clipboard';
export { provideMediaDevices } from './providers/media-devices';
export { provideScreenWakeLock } from './providers/screen-wake-lock';
export { provideFileSystemAccess } from './providers/file-system-access';
export { provideMediaRecorder } from './providers/media-recorder';
export { provideBattery } from './providers/battery';
export { provideWebShare } from './providers/web-share';
export { provideWebStorage } from './providers/web-storage';
export { provideWebSocket } from './providers/web-socket';
export {
  provideWebTransport,
  WEB_TRANSPORT_SUPPORTED,
  WEB_TRANSPORT_TOKEN,
} from './providers/web-transport';
export { provideWebWorker } from './providers/web-worker';
export { provideIntersectionObserver } from './providers/intersection-observer';
export { provideResizeObserver } from './providers/resize-observer';
export { providePageVisibility } from './providers/page-visibility';
export { provideBroadcastChannel } from './providers/broadcast-channel';
export { provideNetworkInformation } from './providers/network-information';
export { provideScreenOrientation } from './providers/screen-orientation';
export { provideFullscreen } from './providers/fullscreen';
export { provideServerSentEvents } from './providers/server-sent-events';
export { provideVibration } from './providers/vibration';
export { provideSpeechSynthesis } from './providers/speech-synthesis';
export { provideSpeechRecognition } from './providers/speech-recognition';
export { provideMutationObserver } from './providers/mutation-observer';
export { providePerformanceObserver } from './providers/performance-observer';
export { provideWebAudio } from './providers/web-audio';
export { provideGamepad } from './providers/gamepad';
export { provideWebLocks } from './providers/web-locks';
export { provideStorageManager } from './providers/storage-manager';
export { provideCompression } from './providers/compression';
export { provideEyeDropper } from './providers/eye-dropper';
export { provideIdleDetector } from './providers/idle-detector';
export { provideBarcodeDetector } from './providers/barcode-detector';
export { provideCredentialManagement } from './providers/credential-management';
export { provideDeviceOrientation } from './providers/device-orientation';
export { provideDeviceMotion } from './providers/device-motion';
export { provideWebBluetooth } from './providers/web-bluetooth';
export { provideWebSerial } from './providers/web-serial';
export { provideWebHid } from './providers/web-hid';
export {
  provideMediaApis,
  provideLocationApis,
  provideStorageApis,
  provideCommunicationApis,
} from './providers/combos';

/**
 * Legacy composition config: pass an array of `provide*()` calls and merge them
 * into a single `EnvironmentProviders`.
 *
 * @deprecated Use variadic `with*()` feature functions instead:
 * ```ts
 * provideBrowserWebApis(withWebSocket(), withBroadcastChannel())
 * ```
 */
export interface BrowserWebApisConfig {
  services?: EnvironmentProviders[];
}

function isBrowserWebApiFeature(value: unknown): value is BrowserWebApiFeature {
  return (
    typeof value === 'object' &&
    value !== null &&
    'kind' in value &&
    'providers' in value &&
    Array.isArray((value as BrowserWebApiFeature).providers)
  );
}

/**
 * Configures `@angular-helpers/browser-web-apis` using tree-shakable `with*()` feature functions.
 *
 * Only the selected feature providers are registered (`PermissionsService` is not registered
 * unless `withPermissions()` or a permission-requiring feature/combo is passed).
 *
 * @example
 * ```ts
 * provideBrowserWebApis(withWebSocket(), withBroadcastChannel())
 * ```
 */
export function provideBrowserWebApis(...features: BrowserWebApiFeature[]): EnvironmentProviders;
/**
 * Legacy configuration overload. Registers `PermissionsService` along with any `services`.
 *
 * @deprecated Pass variadic `with*()` feature functions instead, e.g.
 * `provideBrowserWebApis(withWebSocket(), withBroadcastChannel())`.
 */
export function provideBrowserWebApis(config?: BrowserWebApisConfig): EnvironmentProviders;
export function provideBrowserWebApis(
  ...args: (BrowserWebApiFeature | BrowserWebApisConfig | undefined)[]
): EnvironmentProviders {
  if (args.length === 0) {
    return makeEnvironmentProviders([]);
  }

  if (args.length === 1 && !isBrowserWebApiFeature(args[0])) {
    const config = (args[0] as BrowserWebApisConfig | undefined) ?? {};
    const { services = [] } = config;
    return makeEnvironmentProviders([PermissionsService, ...services]);
  }

  const features = args.filter((arg): arg is BrowserWebApiFeature => isBrowserWebApiFeature(arg));
  return makeEnvironmentProviders(features.flatMap((feature) => feature.providers));
}
