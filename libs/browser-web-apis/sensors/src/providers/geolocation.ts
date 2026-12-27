import { makeEnvironmentProviders, type EnvironmentProviders } from '@angular/core';
import { PermissionsService } from '@angular-helpers/browser-web-apis/common';
import { GeolocationService } from '../services/geolocation.service';

export function provideGeolocation(): EnvironmentProviders {
  return makeEnvironmentProviders([PermissionsService, GeolocationService]);
}
