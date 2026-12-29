import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { VibrationService } from '@angular-helpers/browser-web-apis';
import { ApiSupportBannerComponent } from '../../shared/api-support-banner.component';
import { type NormalizedApiError, normalizeApiError } from '../../shared/api-error-normalizer';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';

type VibrationPattern = 'success' | 'error' | 'notification' | 'doubleTap';

@Component({
  selector: 'app-vibration-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [VibrationService],
  imports: [DemoCardComponent, ApiSupportBannerComponent],
  host: { class: 'demo-surface' },
  template: `
    <app-demo-card [demo]="demo">
      <app-api-support-banner
        [embedded]="true"
        apiName="Vibration API"
        icon="📳"
        titleId="vib-title"
        description="Trigger haptic feedback patterns. Essential for improving mobile UX through physical tactile responses."
        [supported]="supported"
        mdnUrl="https://developer.mozilla.org/en-US/docs/Web/API/Vibration_API"
        unsupportedMessage="Vibration API is not available on this device or browser (typically supported on mobile browsers)."
        [error]="error()"
        (retry)="retry()"
        (resetError)="resetError()"
      >
        <div apiControls class="svc-controls">
          <button
            type="button"
            class="btn btn-secondary font-black"
            (click)="trigger('success')"
            [disabled]="!supported"
          >
            Success
          </button>
          <button
            type="button"
            class="btn btn-secondary font-black"
            (click)="trigger('error')"
            [disabled]="!supported"
          >
            Error
          </button>
          <button
            type="button"
            class="btn btn-secondary font-black"
            (click)="trigger('notification')"
            [disabled]="!supported"
          >
            Notification
          </button>
          <button
            type="button"
            class="btn btn-secondary font-black"
            (click)="trigger('doubleTap')"
            [disabled]="!supported"
          >
            Double tap
          </button>
        </div>
      </app-api-support-banner>
    </app-demo-card>
  `,
})
export class VibrationDemoComponent {
  protected readonly demo = BROWSER_API_SNIPPETS['vibration'];
  protected readonly svc = inject(VibrationService);
  readonly supported = this.svc.isSupported();
  readonly error = signal<NormalizedApiError | null>(null);
  private lastPattern: VibrationPattern = 'success';

  trigger(pattern: VibrationPattern): void {
    if (!this.supported) return;
    this.lastPattern = pattern;
    this.error.set(null);
    try {
      this.svc[pattern]();
    } catch (err) {
      this.error.set(normalizeApiError(err, 'Vibration'));
    }
  }

  retry(): void {
    this.trigger(this.lastPattern);
  }

  resetError(): void {
    this.error.set(null);
  }
}
