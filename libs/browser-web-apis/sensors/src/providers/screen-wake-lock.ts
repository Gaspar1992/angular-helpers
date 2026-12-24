import { makeEnvironmentProviders, type EnvironmentProviders } from '@angular/core';
import { PermissionsService } from '@angular-helpers/browser-web-apis/common';
import { ScreenWakeLockService } from '../services/screen-wake-lock.service';

export function provideScreenWakeLock(): EnvironmentProviders {
  return makeEnvironmentProviders([PermissionsService, ScreenWakeLockService]);
}
