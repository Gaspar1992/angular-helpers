import { makeEnvironmentProviders, type EnvironmentProviders } from '@angular/core';
import { PermissionsService } from '@angular-helpers/browser-web-apis/common';
import { FileSystemAccessService } from '../services/file-system-access.service';

export function provideFileSystemAccess(): EnvironmentProviders {
  return makeEnvironmentProviders([PermissionsService, FileSystemAccessService]);
}
