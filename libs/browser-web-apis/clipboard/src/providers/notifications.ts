import { makeEnvironmentProviders, type EnvironmentProviders } from '@angular/core';
import { PermissionsService } from '@angular-helpers/browser-web-apis/common';
import { NotificationService } from '../services/notification.service';

export function provideNotifications(): EnvironmentProviders {
  return makeEnvironmentProviders([PermissionsService, NotificationService]);
}
