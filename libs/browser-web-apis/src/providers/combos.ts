import { makeEnvironmentProviders, type EnvironmentProviders } from '@angular/core';
import { PermissionsService } from '@angular-helpers/browser-web-apis/common';
import { CameraService, MediaDevicesService } from '@angular-helpers/browser-web-apis/media';
import { GeolocationService } from '@angular-helpers/browser-web-apis/sensors';
import {
  ClipboardService,
  WebStorageService,
  NotificationService,
  WebShareService,
} from '@angular-helpers/browser-web-apis/clipboard';
import { WebSocketService } from '@angular-helpers/browser-web-apis/realtime';

export function provideMediaApis(): EnvironmentProviders {
  return makeEnvironmentProviders([PermissionsService, CameraService, MediaDevicesService]);
}

export function provideLocationApis(): EnvironmentProviders {
  return makeEnvironmentProviders([PermissionsService, GeolocationService]);
}

export function provideStorageApis(): EnvironmentProviders {
  return makeEnvironmentProviders([PermissionsService, ClipboardService, WebStorageService]);
}

export function provideCommunicationApis(): EnvironmentProviders {
  return makeEnvironmentProviders([
    PermissionsService,
    NotificationService,
    WebShareService,
    WebSocketService,
  ]);
}
