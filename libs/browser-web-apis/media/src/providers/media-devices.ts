import { makeEnvironmentProviders, type EnvironmentProviders } from '@angular/core';
import { PermissionsService } from '@angular-helpers/browser-web-apis/common';
import { MediaDevicesService } from '../services/media-devices.service';

export function provideMediaDevices(): EnvironmentProviders {
  return makeEnvironmentProviders([PermissionsService, MediaDevicesService]);
}
