import { makeEnvironmentProviders, type EnvironmentProviders } from '@angular/core';
import { IdleDetectorService } from '../services/idle-detector.service';
import { PermissionsService } from '@angular-helpers/browser-web-apis/common';

export function provideIdleDetector(): EnvironmentProviders {
  return makeEnvironmentProviders([IdleDetectorService, PermissionsService]);
}
