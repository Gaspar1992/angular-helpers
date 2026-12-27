import { makeEnvironmentProviders, type EnvironmentProviders } from '@angular/core';
import { PermissionsService } from '@angular-helpers/browser-web-apis/common';
import { MediaRecorderService } from '../services/media-recorder.service';

export function provideMediaRecorder(): EnvironmentProviders {
  return makeEnvironmentProviders([PermissionsService, MediaRecorderService]);
}
