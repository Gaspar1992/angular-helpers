import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import {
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
});
