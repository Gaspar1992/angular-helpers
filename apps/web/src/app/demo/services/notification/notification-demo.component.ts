import { Component, inject, signal } from '@angular/core';
import { NotificationService } from '@angular-helpers/browser-web-apis';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';

@Component({
  selector: 'app-notification-demo',
  providers: [NotificationService],
  imports: [DemoCardComponent],
  styleUrls: ['../demo.styles.css'],
  template: `
    <app-demo-card [demo]="demo" cardClass="svc-card">
      <ng-container demo-badges>
        @if (supported) {
          <span class="badge badge-success font-black">supported</span>
        } @else {
          <span class="badge badge-error font-black">unsupported</span>
        }
        <span
          class="badge font-black uppercase tracking-widest text-[9px]"
          [class.badge-success]="permission() === 'granted'"
          [class.badge-warning]="permission() === 'default'"
          [class.badge-error]="permission() === 'denied'"
        >
          {{ permission() }}
        </span>
      </ng-container>

      <div class="svc-controls">
        <button
          class="btn btn-secondary font-black"
          (click)="requestPermission()"
          [disabled]="permission() === 'granted' || !supported"
        >
          Request Permission
        </button>
        <button
          class="btn btn-primary font-black"
          (click)="show()"
          [disabled]="permission() !== 'granted'"
        >
          Push Notification
        </button>
      </div>

      @if (permission() === 'default') {
        <div class="feedback feedback-info mt-8">
          <span class="text-2xl">ℹ️</span>
          <span>Please allow notifications in your browser to test this demo.</span>
        </div>
      }
    </app-demo-card>
  `,
})
export class NotificationDemoComponent {
  readonly demo = BROWSER_API_SNIPPETS['notification'];
  private readonly svc = inject(NotificationService);

  readonly supported = this.svc.isSupported();
  readonly permission = signal<NotificationPermission>('default');

  constructor() {
    if (this.supported) {
      this.permission.set(this.svc.permission);
    }
  }

  async requestPermission(): Promise<void> {
    const p = await this.svc.requestNotificationPermission();
    this.permission.set(p);
  }

  show(): void {
    this.svc.showNotification('Angular Helpers', {
      body: 'Premium technical utilities for elite developers.',
      icon: 'icon.png',
    });
  }
}
