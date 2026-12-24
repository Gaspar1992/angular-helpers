import { makeEnvironmentProviders, type EnvironmentProviders } from '@angular/core';
import { PermissionsService, providePermissions } from '@angular-helpers/browser-web-apis/common';
import {
  provideIntersectionObserver,
  provideResizeObserver,
  provideMutationObserver,
  providePerformanceObserver,
} from '@angular-helpers/browser-web-apis/observers';
import {
  provideGeolocation,
  provideBattery,
  provideDeviceOrientation,
  provideDeviceMotion,
  provideGamepad,
  provideNetworkInformation,
  provideScreenOrientation,
  provideScreenWakeLock,
  providePageVisibility,
} from '@angular-helpers/browser-web-apis/sensors';
import {
  provideCamera,
  provideMediaDevices,
  provideMediaRecorder,
  provideWebAudio,
  provideSpeechSynthesis,
  provideSpeechRecognition,
} from '@angular-helpers/browser-web-apis/media';
import {
  provideClipboard,
  provideWebShare,
  provideNotifications,
  provideFullscreen,
  provideVibration,
  provideFileSystemAccess,
  provideStorageManager,
  provideWebStorage,
  provideWebLocks,
  provideCompression,
} from '@angular-helpers/browser-web-apis/clipboard';
import {
  provideWebSocket,
  provideWebTransport,
  WEB_TRANSPORT_SUPPORTED,
  WEB_TRANSPORT_TOKEN,
  provideServerSentEvents,
  provideBroadcastChannel,
  provideWebWorker,
} from '@angular-helpers/browser-web-apis/realtime';
import {
  provideWebBluetooth,
  provideWebSerial,
  provideWebHid,
} from '@angular-helpers/browser-web-apis/hardware';
import {
  provideEyeDropper,
  provideIdleDetector,
  provideBarcodeDetector,
  provideCredentialManagement,
} from '@angular-helpers/browser-web-apis/experimental';

export {
  providePermissions,
  provideCamera,
  provideGeolocation,
  provideNotifications,
  provideClipboard,
  provideMediaDevices,
  provideScreenWakeLock,
  provideFileSystemAccess,
  provideMediaRecorder,
  provideBattery,
  provideWebShare,
  provideWebStorage,
  provideWebSocket,
  provideWebTransport,
  WEB_TRANSPORT_SUPPORTED,
  WEB_TRANSPORT_TOKEN,
  provideWebWorker,
  provideIntersectionObserver,
  provideResizeObserver,
  providePageVisibility,
  provideBroadcastChannel,
  provideNetworkInformation,
  provideScreenOrientation,
  provideFullscreen,
  provideServerSentEvents,
  provideVibration,
  provideSpeechSynthesis,
  provideSpeechRecognition,
  provideMutationObserver,
  providePerformanceObserver,
  provideWebAudio,
  provideGamepad,
  provideWebLocks,
  provideStorageManager,
  provideCompression,
  provideEyeDropper,
  provideIdleDetector,
  provideBarcodeDetector,
  provideCredentialManagement,
  provideDeviceOrientation,
  provideDeviceMotion,
  provideWebBluetooth,
  provideWebSerial,
  provideWebHid,
};
export {
  provideMediaApis,
  provideLocationApis,
  provideStorageApis,
  provideCommunicationApis,
} from './providers/combos';

/**
 * Composition-first config: pass an array of `provide*()` calls and we merge them
 * into a single `EnvironmentProviders`.
 *
 * ```ts
 * provideBrowserWebApis({
 *   services: [provideCamera(), provideClipboard(), provideMediaApis()],
 * })
 * ```
 */
export interface BrowserWebApisConfig {
  services?: EnvironmentProviders[];
}

export function provideBrowserWebApis(config: BrowserWebApisConfig = {}): EnvironmentProviders {
  const { services = [] } = config;

  return makeEnvironmentProviders([PermissionsService, ...services]);
}
