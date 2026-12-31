import { Injectable } from '@angular/core';
import { BrowserApiBaseService } from '@angular-helpers/browser-web-apis/common';
import type { BrowserCapabilityId } from '@angular-helpers/browser-web-apis/common';

@Injectable()
export class NotificationService extends BrowserApiBaseService {
  protected override getApiName(): string {
    return 'notifications';
  }

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'notification';
  }

  get permission(): NotificationPermission {
    if (!this.isBrowserEnvironment() || !this.window || !('Notification' in this.window)) {
      return 'default';
    }
    return Notification.permission;
  }

  /** Requests user permission to display desktop notifications and resolves with the resulting NotificationPermission. */
  async requestNotificationPermission(): Promise<NotificationPermission> {
    this.ensureSupported();
    return Notification.requestPermission();
  }

  /** Displays a browser notification with the given title and optional NotificationOptions. */
  async showNotification(title: string, options?: NotificationOptions): Promise<Notification> {
    this.ensureSupported();

    if (Notification.permission !== 'granted') {
      throw this.createError(
        'Notification permission required. Please grant notification access and try again.',
        undefined,
        'PERMISSION_DENIED',
      );
    }

    try {
      return new Notification(title, options);
    } catch (error) {
      this.logError('Error showing notification:', error);
      throw error;
    }
  }
}
