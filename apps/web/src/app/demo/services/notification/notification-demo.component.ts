import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NotificationService } from '@angular-helpers/browser-web-apis';
import { ApiSupportBannerComponent } from '../../shared/api-support-banner.component';
import { type NormalizedApiError, normalizeApiError } from '../../shared/api-error-normalizer';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';

@Component({
  selector: 'app-notification-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [NotificationService],
  imports: [DemoCardComponent, ApiSupportBannerComponent],
  host: { class: 'demo-surface' },
  template: `
    <app-demo-card [demo]="demo">
      <app-api-support-banner
        [embedded]="true"
        apiName="Notifications"
        icon="🔔"
        titleId="notif-title"
        description="Display system-level notifications to the user. Requires explicit permission."
        [supported]="supported"
        permissionName="notifications"
        [permissionOverride]="supported ? permission() : null"
        mdnUrl="https://developer.mozilla.org/en-US/docs/Web/API/Notifications_API"
        [error]="error()"
        deniedTitle="Notifications blocked by browser"
        deniedMessage="Update notification permissions in your browser site settings to test this demo."
        [retryLabel]="error() ? 'Retry' : 'Check Again'"
        [showReset]="!!error()"
        (retry)="retry()"
        (resetError)="resetError()"
      >
        <div apiControls class="svc-controls">
          <button
            type="button"
            class="btn btn-secondary font-black"
            (click)="requestPermission()"
            [disabled]="permission() === 'granted' || permission() === 'denied' || !supported"
          >
            Request Permission
          </button>
          <button
            type="button"
            class="btn btn-primary font-black"
            (click)="show()"
            [disabled]="permission() !== 'granted' || !supported"
          >
            Push Notification
          </button>
        </div>

        @if (supported && permission() === 'default' && !error()) {
          <div class="feedback feedback-info mt-8">
            <span class="text-2xl" aria-hidden="true">ℹ️</span>
            <span>Please allow notifications in your browser to test this demo.</span>
          </div>
        }
      </app-api-support-banner>
    </app-demo-card>
  `,
})
export class NotificationDemoComponent {
  protected readonly demo = BROWSER_API_SNIPPETS['notification'];
  private readonly svc = inject(NotificationService);

  readonly supported = this.svc.isSupported();
  readonly permission = signal<NotificationPermission>('default');
  readonly error = signal<NormalizedApiError | null>(null);
  private lastAction: (() => void | Promise<void>) | null = null;

  constructor() {
    if (this.supported) {
      this.permission.set(this.svc.permission);
    }
  }

  async requestPermission(): Promise<void> {
    if (!this.supported || this.permission() === 'denied') return;
    this.lastAction = () => this.requestPermission();
    this.error.set(null);
    try {
      const p = await this.svc.requestNotificationPermission();
      this.permission.set(p);
    } catch (err) {
      this.error.set(normalizeApiError(err, 'Notifications'));
    }
  }

  show(): void {
    if (!this.supported || this.permission() !== 'granted') return;
    this.lastAction = () => this.show();
    this.error.set(null);
    try {
      this.svc.showNotification('Angular Helpers', {
        body: 'Premium technical utilities for elite developers.',
        icon: 'icon.png',
      });
    } catch (err) {
      this.error.set(normalizeApiError(err, 'Notifications'));
    }
  }

  retry(): void {
    if (this.supported) {
      this.permission.set(this.svc.permission);
    }
    if (this.error() && this.lastAction) {
      void this.lastAction();
    } else {
      this.error.set(null);
    }
  }

  resetError(): void {
    this.error.set(null);
  }
}
