import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import {
  type BrowserWebApiFeature,
  type BrowserWebApisConfig,
  provideBarcodeDetector,
  provideBattery,
  provideBroadcastChannel,
  provideBrowserWebApis,
  provideCamera,
  provideClipboard,
  provideCommunicationApis,
  provideCompression,
  provideCredentialManagement,
  provideDeviceMotion,
  provideDeviceOrientation,
  provideEyeDropper,
  provideFileSystemAccess,
  provideFullscreen,
  provideGamepad,
  provideGeolocation,
  provideIdleDetector,
  provideIntersectionObserver,
  provideLocationApis,
  provideMediaApis,
  provideMediaDevices,
  provideMediaRecorder,
  provideMutationObserver,
  provideNetworkInformation,
  provideNotifications,
  providePageVisibility,
  providePerformanceObserver,
  providePermissions,
  provideResizeObserver,
  provideScreenOrientation,
  provideScreenWakeLock,
  provideServerSentEvents,
  provideSpeechRecognition,
  provideSpeechSynthesis,
  provideStorageApis,
  provideStorageManager,
  provideVibration,
  provideWebAudio,
  provideWebBluetooth,
  provideWebHid,
  provideWebLocks,
  provideWebSerial,
  provideWebShare,
  provideWebSocket,
  provideWebStorage,
  provideWebTransport,
  provideWebWorker,
  WEB_TRANSPORT_SUPPORTED,
  WEB_TRANSPORT_TOKEN,
  withBarcodeDetector,
  withBattery,
  withBroadcastChannel,
  withCamera,
  withClipboard,
  withCommunicationApis,
  withCompression,
  withCredentialManagement,
  withDeviceMotion,
  withDeviceOrientation,
  withEyeDropper,
  withFileSystemAccess,
  withFullscreen,
  withGamepad,
  withGeolocation,
  withIdleDetector,
  withIntersectionObserver,
  withLocationApis,
  withMediaApis,
  withMediaDevices,
  withMediaRecorder,
  withMutationObserver,
  withNetworkInformation,
  withNotifications,
  withPageVisibility,
  withPerformanceObserver,
  withPermissions,
  withResizeObserver,
  withScreenOrientation,
  withScreenWakeLock,
  withServerSentEvents,
  withSpeechRecognition,
  withSpeechSynthesis,
  withStorageApis,
  withStorageManager,
  withVibration,
  withWebAudio,
  withWebBluetooth,
  withWebHid,
  withWebLocks,
  withWebSerial,
  withWebShare,
  withWebSocket,
  withWebStorage,
  withWebTransport,
  withWebWorker,
} from './providers';
import { BarcodeDetectorService } from './public-api';
import { BatteryService } from './public-api';
import { BroadcastChannelService } from './public-api';
import { CameraService } from './public-api';
import { ClipboardService } from './public-api';
import { CompressionService } from './public-api';
import { CredentialManagementService } from './public-api';
import { DeviceMotionService } from './public-api';
import { DeviceOrientationService } from './public-api';
import { EyeDropperService } from './public-api';
import { FileSystemAccessService } from './public-api';
import { FullscreenService } from './public-api';
import { GamepadService } from './public-api';
import { GeolocationService } from './public-api';
import { IdleDetectorService } from './public-api';
import { IntersectionObserverService } from './public-api';
import { MediaDevicesService } from './public-api';
import { MediaRecorderService } from './public-api';
import { MutationObserverService } from './public-api';
import { NetworkInformationService } from './public-api';
import { NotificationService } from './public-api';
import { PageVisibilityService } from './public-api';
import { PerformanceObserverService } from './public-api';
import { PermissionsService } from './public-api';
import { ResizeObserverService } from './public-api';
import { ScreenOrientationService } from './public-api';
import { ScreenWakeLockService } from './public-api';
import { ServerSentEventsService } from './public-api';
import { SpeechRecognitionService } from './public-api';
import { SpeechSynthesisService } from './public-api';
import { StorageManagerService } from './public-api';
import { VibrationService } from './public-api';
import { WebAudioService } from './public-api';
import { WebBluetoothService } from './public-api';
import { WebHidService } from './public-api';
import { WebLocksService } from './public-api';
import { WebSerialService } from './public-api';
import { WebShareService } from './public-api';
import { WebSocketService } from './public-api';
import { WebStorageService } from './public-api';
import { WebTransportService } from './public-api';
import { WebWorkerService } from './public-api';

type EnvironmentProvidersLike = {
  ɵproviders: unknown[];
};

function extractProviders(config?: BrowserWebApisConfig): unknown[] {
  return (provideBrowserWebApis(config) as unknown as EnvironmentProvidersLike).ɵproviders;
}

function hasProvider(providers: unknown[], service: unknown): boolean {
  return providers.some(
    (p: any) =>
      p === service ||
      p?.provide === service ||
      (Array.isArray(p?.ɵproviders) && hasProvider(p.ɵproviders, service)),
  );
}

describe('Browser Web APIs Providers', () => {
  describe('provideBrowserWebApis', () => {
    it('always provides PermissionsService by default', () => {
      const providers = extractProviders();
      expect(hasProvider(providers, PermissionsService)).toBe(true);
    });

    it('provides PermissionsService and composition-configured services', () => {
      const providers = extractProviders({
        services: [provideCamera(), provideGeolocation()],
      });

      expect(hasProvider(providers, PermissionsService)).toBe(true);
      expect(hasProvider(providers, CameraService)).toBe(true);
      expect(hasProvider(providers, GeolocationService)).toBe(true);
      expect(hasProvider(providers, BatteryService)).toBe(false);
    });

    it('does not provide optional services when not specified in services array', () => {
      const providers = extractProviders({
        services: [provideBattery(), provideWebStorage()],
      });

      expect(hasProvider(providers, PermissionsService)).toBe(true);
      expect(hasProvider(providers, BatteryService)).toBe(true);
      expect(hasProvider(providers, WebStorageService)).toBe(true);
      expect(hasProvider(providers, CameraService)).toBe(false);
      expect(hasProvider(providers, GeolocationService)).toBe(false);
    });
  });

  describe('Individual providers', () => {
    const singleCases: [string, () => unknown, unknown][] = [
      ['providePermissions', providePermissions, PermissionsService],
      ['provideCamera', provideCamera, CameraService],
      ['provideGeolocation', provideGeolocation, GeolocationService],
      ['provideNotifications', provideNotifications, NotificationService],
      ['provideClipboard', provideClipboard, ClipboardService],
      ['provideMediaDevices', provideMediaDevices, MediaDevicesService],
      ['provideScreenWakeLock', provideScreenWakeLock, ScreenWakeLockService],
      ['provideFileSystemAccess', provideFileSystemAccess, FileSystemAccessService],
      ['provideMediaRecorder', provideMediaRecorder, MediaRecorderService],
      ['provideBattery', provideBattery, BatteryService],
      ['provideWebShare', provideWebShare, WebShareService],
      ['provideWebStorage', provideWebStorage, WebStorageService],
      ['provideWebSocket', provideWebSocket, WebSocketService],
      ['provideWebWorker', provideWebWorker, WebWorkerService],
      ['provideIntersectionObserver', provideIntersectionObserver, IntersectionObserverService],
      ['provideResizeObserver', provideResizeObserver, ResizeObserverService],
      ['providePageVisibility', providePageVisibility, PageVisibilityService],
      ['provideBroadcastChannel', provideBroadcastChannel, BroadcastChannelService],
      ['provideNetworkInformation', provideNetworkInformation, NetworkInformationService],
      ['provideScreenOrientation', provideScreenOrientation, ScreenOrientationService],
      ['provideFullscreen', provideFullscreen, FullscreenService],
      ['provideServerSentEvents', provideServerSentEvents, ServerSentEventsService],
      ['provideVibration', provideVibration, VibrationService],
      ['provideSpeechSynthesis', provideSpeechSynthesis, SpeechSynthesisService],
      ['provideSpeechRecognition', provideSpeechRecognition, SpeechRecognitionService],
      ['provideMutationObserver', provideMutationObserver, MutationObserverService],
      ['providePerformanceObserver', providePerformanceObserver, PerformanceObserverService],
      ['provideWebAudio', provideWebAudio, WebAudioService],
      ['provideGamepad', provideGamepad, GamepadService],
      ['provideWebLocks', provideWebLocks, WebLocksService],
      ['provideStorageManager', provideStorageManager, StorageManagerService],
      ['provideCompression', provideCompression, CompressionService],
      ['provideEyeDropper', provideEyeDropper, EyeDropperService],
      ['provideIdleDetector', provideIdleDetector, IdleDetectorService],
      ['provideBarcodeDetector', provideBarcodeDetector, BarcodeDetectorService],
      ['provideCredentialManagement', provideCredentialManagement, CredentialManagementService],
      ['provideDeviceOrientation', provideDeviceOrientation, DeviceOrientationService],
      ['provideDeviceMotion', provideDeviceMotion, DeviceMotionService],
      ['provideWebBluetooth', provideWebBluetooth, WebBluetoothService],
      ['provideWebSerial', provideWebSerial, WebSerialService],
      ['provideWebHid', provideWebHid, WebHidService],
    ];

    it.each(singleCases)('%s returns provider containing %s', (_name, factory, expectedService) => {
      const ep = factory() as unknown as EnvironmentProvidersLike;
      expect(hasProvider(ep.ɵproviders, expectedService)).toBe(true);
    });

    it('provideWebTransport provides WebTransportService and associated tokens are defined', () => {
      const ep = provideWebTransport() as unknown as EnvironmentProvidersLike;
      expect(hasProvider(ep.ɵproviders, WebTransportService)).toBe(true);
      expect(WEB_TRANSPORT_SUPPORTED).toBeDefined();
      expect(WEB_TRANSPORT_TOKEN).toBeDefined();
    });
  });

  describe('Combo providers', () => {
    it('provideMediaApis includes Camera, MediaDevices and Permissions', () => {
      const ep = provideMediaApis() as unknown as EnvironmentProvidersLike;
      expect(hasProvider(ep.ɵproviders, CameraService)).toBe(true);
      expect(hasProvider(ep.ɵproviders, MediaDevicesService)).toBe(true);
      expect(hasProvider(ep.ɵproviders, PermissionsService)).toBe(true);
    });

    it('provideLocationApis includes Geolocation and Permissions', () => {
      const ep = provideLocationApis() as unknown as EnvironmentProvidersLike;
      expect(hasProvider(ep.ɵproviders, GeolocationService)).toBe(true);
      expect(hasProvider(ep.ɵproviders, PermissionsService)).toBe(true);
    });

    it('provideStorageApis includes WebStorage, Clipboard and Permissions', () => {
      const ep = provideStorageApis() as unknown as EnvironmentProvidersLike;
      expect(hasProvider(ep.ɵproviders, WebStorageService)).toBe(true);
      expect(hasProvider(ep.ɵproviders, ClipboardService)).toBe(true);
      expect(hasProvider(ep.ɵproviders, PermissionsService)).toBe(true);
    });

    it('provideCommunicationApis includes WebSocket, Notification, WebShare and Permissions', () => {
      const ep = provideCommunicationApis() as unknown as EnvironmentProvidersLike;
      expect(hasProvider(ep.ɵproviders, WebSocketService)).toBe(true);
      expect(hasProvider(ep.ɵproviders, NotificationService)).toBe(true);
      expect(hasProvider(ep.ɵproviders, WebShareService)).toBe(true);
      expect(hasProvider(ep.ɵproviders, PermissionsService)).toBe(true);
    });
  });

  describe('Variadic feature providers (provideBrowserWebApis(...features))', () => {
    it('registers no providers and omits PermissionsService when called with no arguments', () => {
      const ep = provideBrowserWebApis() as unknown as EnvironmentProvidersLike;
      expect(ep.ɵproviders).toHaveLength(0);
      expect(hasProvider(ep.ɵproviders, PermissionsService)).toBe(false);
    });

    it('registers only selected services and omits PermissionsService by default', () => {
      const ep = provideBrowserWebApis(
        withWebSocket(),
        withBroadcastChannel(),
      ) as unknown as EnvironmentProvidersLike;

      expect(hasProvider(ep.ɵproviders, WebSocketService)).toBe(true);
      expect(hasProvider(ep.ɵproviders, BroadcastChannelService)).toBe(true);
      expect(hasProvider(ep.ɵproviders, PermissionsService)).toBe(false);
      expect(hasProvider(ep.ɵproviders, CameraService)).toBe(false);
    });

    it('registers PermissionsService when withPermissions() is explicitly passed', () => {
      const ep = provideBrowserWebApis(
        withPermissions(),
        withWebSocket(),
      ) as unknown as EnvironmentProvidersLike;

      expect(hasProvider(ep.ɵproviders, PermissionsService)).toBe(true);
      expect(hasProvider(ep.ɵproviders, WebSocketService)).toBe(true);
    });

    const singleFeatureCases: [string, () => BrowserWebApiFeature, unknown][] = [
      ['withPermissions', withPermissions, PermissionsService],
      ['withCamera', withCamera, CameraService],
      ['withGeolocation', withGeolocation, GeolocationService],
      ['withNotifications', withNotifications, NotificationService],
      ['withClipboard', withClipboard, ClipboardService],
      ['withMediaDevices', withMediaDevices, MediaDevicesService],
      ['withScreenWakeLock', withScreenWakeLock, ScreenWakeLockService],
      ['withFileSystemAccess', withFileSystemAccess, FileSystemAccessService],
      ['withMediaRecorder', withMediaRecorder, MediaRecorderService],
      ['withBattery', withBattery, BatteryService],
      ['withWebShare', withWebShare, WebShareService],
      ['withWebStorage', withWebStorage, WebStorageService],
      ['withWebSocket', withWebSocket, WebSocketService],
      ['withWebTransport', withWebTransport, WebTransportService],
      ['withWebWorker', withWebWorker, WebWorkerService],
      ['withIntersectionObserver', withIntersectionObserver, IntersectionObserverService],
      ['withResizeObserver', withResizeObserver, ResizeObserverService],
      ['withPageVisibility', withPageVisibility, PageVisibilityService],
      ['withBroadcastChannel', withBroadcastChannel, BroadcastChannelService],
      ['withNetworkInformation', withNetworkInformation, NetworkInformationService],
      ['withScreenOrientation', withScreenOrientation, ScreenOrientationService],
      ['withFullscreen', withFullscreen, FullscreenService],
      ['withServerSentEvents', withServerSentEvents, ServerSentEventsService],
      ['withVibration', withVibration, VibrationService],
      ['withSpeechSynthesis', withSpeechSynthesis, SpeechSynthesisService],
      ['withSpeechRecognition', withSpeechRecognition, SpeechRecognitionService],
      ['withMutationObserver', withMutationObserver, MutationObserverService],
      ['withPerformanceObserver', withPerformanceObserver, PerformanceObserverService],
      ['withWebAudio', withWebAudio, WebAudioService],
      ['withGamepad', withGamepad, GamepadService],
      ['withWebLocks', withWebLocks, WebLocksService],
      ['withStorageManager', withStorageManager, StorageManagerService],
      ['withCompression', withCompression, CompressionService],
      ['withEyeDropper', withEyeDropper, EyeDropperService],
      ['withIdleDetector', withIdleDetector, IdleDetectorService],
      ['withBarcodeDetector', withBarcodeDetector, BarcodeDetectorService],
      ['withCredentialManagement', withCredentialManagement, CredentialManagementService],
      ['withDeviceOrientation', withDeviceOrientation, DeviceOrientationService],
      ['withDeviceMotion', withDeviceMotion, DeviceMotionService],
      ['withWebBluetooth', withWebBluetooth, WebBluetoothService],
      ['withWebSerial', withWebSerial, WebSerialService],
      ['withWebHid', withWebHid, WebHidService],
    ];

    it.each(singleFeatureCases)('%s registers %s', (_name, factory, expectedService) => {
      const feature = factory();
      expect(feature.kind).toBeTruthy();
      const ep = provideBrowserWebApis(feature) as unknown as EnvironmentProvidersLike;
      expect(hasProvider(ep.ɵproviders, expectedService)).toBe(true);
    });

    it('combo features register their expected services including PermissionsService', () => {
      const media = provideBrowserWebApis(withMediaApis()) as unknown as EnvironmentProvidersLike;
      expect(hasProvider(media.ɵproviders, PermissionsService)).toBe(true);
      expect(hasProvider(media.ɵproviders, CameraService)).toBe(true);
      expect(hasProvider(media.ɵproviders, MediaDevicesService)).toBe(true);

      const location = provideBrowserWebApis(
        withLocationApis(),
      ) as unknown as EnvironmentProvidersLike;
      expect(hasProvider(location.ɵproviders, PermissionsService)).toBe(true);
      expect(hasProvider(location.ɵproviders, GeolocationService)).toBe(true);

      const storage = provideBrowserWebApis(
        withStorageApis(),
      ) as unknown as EnvironmentProvidersLike;
      expect(hasProvider(storage.ɵproviders, PermissionsService)).toBe(true);
      expect(hasProvider(storage.ɵproviders, ClipboardService)).toBe(true);
      expect(hasProvider(storage.ɵproviders, WebStorageService)).toBe(true);

      const comm = provideBrowserWebApis(
        withCommunicationApis(),
      ) as unknown as EnvironmentProvidersLike;
      expect(hasProvider(comm.ɵproviders, PermissionsService)).toBe(true);
      expect(hasProvider(comm.ɵproviders, NotificationService)).toBe(true);
      expect(hasProvider(comm.ɵproviders, WebShareService)).toBe(true);
      expect(hasProvider(comm.ɵproviders, WebSocketService)).toBe(true);
    });
  });
});
