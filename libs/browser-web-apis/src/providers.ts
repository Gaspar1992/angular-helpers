import { makeEnvironmentProviders, type EnvironmentProviders } from '@angular/core';
import type { BrowserWebApiFeature } from './features';

export * from './features';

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
import { provideClipboard } from '@angular-helpers/browser-web-apis/clipboard';
import {
  provideFileSystemAccess,
  provideStorageManager,
  provideWebStorage,
} from '@angular-helpers/browser-web-apis/storage';
import {
  provideWebShare,
  provideNotifications,
  provideFullscreen,
  provideVibration,
  provideWebLocks,
  provideCompression,
} from '@angular-helpers/browser-web-apis/system';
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
