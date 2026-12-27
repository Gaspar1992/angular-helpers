import { Injectable } from '@angular/core';
import { BrowserApiBaseService } from './base/browser-api-base.service';
import type { BrowserCapabilityId } from './browser-capability.service';
import type { BrowserPermissions } from '../interfaces/permissions.interface';

@Injectable()
export class PermissionsService extends BrowserApiBaseService implements BrowserPermissions {
  protected override getApiName(): string {
    return 'permissions';
  }

  /** Queries the browser Permissions API for the current PermissionStatus of the given descriptor. */
  async query(descriptor: PermissionDescriptor): Promise<PermissionStatus> {
    if (!this.isSupported()) {
      throw this.createError(
        'Permissions API not supported in this environment',
        undefined,
        'NOT_SUPPORTED',
      );
    }

    try {
      return await this.navigator.permissions.query(descriptor);
    } catch (error) {
      // Firefox does not support querying 'camera', 'microphone', or 'speaker' via
      // the Permissions API and throws a TypeError. Return a synthetic 'prompt' status
      // so callers fall through to the native getUserMedia / requestPermission flow.
      if (error instanceof TypeError) {
        return { state: 'prompt', onchange: null } as unknown as PermissionStatus;
      }
      this.logError(`Error querying permission for ${descriptor.name}:`, error);
      throw error;
    }
  }

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'permissions';
  }
}
