import { ChangeDetectionStrategy, Component, type OnDestroy, inject, signal } from '@angular/core';
import { ScreenWakeLockService } from '@angular-helpers/browser-web-apis';
import { ApiSupportBannerComponent } from '../../shared/api-support-banner.component';
import { type NormalizedApiError, normalizeApiError } from '../../shared/api-error-normalizer';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';

@Component({
  selector: 'app-screen-wake-lock-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [ScreenWakeLockService],
  imports: [DemoCardComponent, ApiSupportBannerComponent],
  host: { class: 'demo-surface' },
  template: `
    <app-demo-card [demo]="demo">
      <app-api-support-banner
        [embedded]="true"
        apiName="Screen Wake Lock"
        icon="🕯️"
        titleId="wl-title"
        description="Prevent the screen from dimming or locking during important application tasks."
        [supported]="supported"
        permissionName="screen-wake-lock"
        mdnUrl="https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API"
        [error]="error()"
        (retry)="request()"
        (resetError)="resetError()"
      >
        @if (locked()) {
          <span apiHeaderBadges class="badge badge-primary animate-pulse font-black">ACTIVE</span>
        }

        <div apiControls class="svc-controls">
          <button
            type="button"
            class="btn btn-primary font-black"
            (click)="request()"
            [disabled]="locked() || !supported"
          >
            Request Lock
          </button>
          <button
            type="button"
            class="btn btn-secondary font-black"
            (click)="release()"
            [disabled]="!locked()"
          >
            Release Lock
          </button>
        </div>

        <div class="mt-8">
          <div class="svc-result flex items-center justify-between">
            <span class="kv-key">Status</span>
            <span class="font-black text-sm" [class.text-primary]="locked()">
              {{ locked() ? 'WAKE LOCK ACTIVE' : 'INACTIVE' }}
            </span>
          </div>
        </div>
      </app-api-support-banner>
    </app-demo-card>
  `,
})
export class ScreenWakeLockDemoComponent implements OnDestroy {
  protected readonly demo = BROWSER_API_SNIPPETS['screen-wake-lock'];
  private readonly svc = inject(ScreenWakeLockService);

  readonly supported = this.svc.isSupported();
  readonly locked = signal(false);
  readonly error = signal<NormalizedApiError | null>(null);

  async request(): Promise<void> {
    if (!this.supported) return;
    this.error.set(null);
    try {
      await this.svc.request();
      this.locked.set(true);
    } catch (err) {
      this.locked.set(false);
      this.error.set(normalizeApiError(err, 'Screen Wake Lock'));
    }
  }

  async release(): Promise<void> {
    try {
      await this.svc.release();
      this.locked.set(false);
    } catch (err) {
      this.error.set(normalizeApiError(err, 'Screen Wake Lock'));
    }
  }

  resetError(): void {
    this.error.set(null);
  }

  ngOnDestroy(): void {
    void this.release();
  }
}
