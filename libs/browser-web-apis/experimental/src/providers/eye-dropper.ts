import { makeEnvironmentProviders, type EnvironmentProviders } from '@angular/core';
import { EyeDropperService } from '../services/eye-dropper.service';
import { PermissionsService } from '@angular-helpers/browser-web-apis/common';

export function provideEyeDropper(): EnvironmentProviders {
  return makeEnvironmentProviders([EyeDropperService, PermissionsService]);
}
