import { Component, inject } from '@angular/core';
import { VibrationService } from '@angular-helpers/browser-web-apis';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';

@Component({
  selector: 'app-vibration-demo',
  providers: [VibrationService],
  imports: [DemoCardComponent],
  styleUrls: ['../demo.styles.css'],
  template: `
    <app-demo-card [demo]="demo">
      <ng-container demo-badges>
        @if (supported) {
          <span class="badge badge-success font-black">supported</span>
        } @else {
          <span class="badge badge-warning font-black">mobile only</span>
        }
      </ng-container>
      <p class="svc-desc">
        Trigger haptic feedback patterns. Essential for improving mobile UX through physical tactile
        responses.
      </p>
      <div class="svc-controls">
        <button
          type="button"
          class="btn btn-secondary font-black"
          (click)="svc.success()"
          [disabled]="!supported"
        >
          Success
        </button>
        <button
          type="button"
          class="btn btn-secondary font-black"
          (click)="svc.error()"
          [disabled]="!supported"
        >
          Error
        </button>
        <button
          type="button"
          class="btn btn-secondary font-black"
          (click)="svc.notification()"
          [disabled]="!supported"
        >
          Notification
        </button>
        <button
          type="button"
          class="btn btn-secondary font-black"
          (click)="svc.doubleTap()"
          [disabled]="!supported"
        >
          Double tap
        </button>
      </div>
      @if (!supported) {
        <p class="text-xs text-text-muted italic mt-6 ml-2 font-medium">
          Vibration API is not available on this device/browser.
        </p>
      }
    </app-demo-card>
  `,
})
export class VibrationDemoComponent {
  protected readonly demo = BROWSER_API_SNIPPETS['vibration'];
  protected readonly svc = inject(VibrationService);
  readonly supported = this.svc.isSupported();
}
