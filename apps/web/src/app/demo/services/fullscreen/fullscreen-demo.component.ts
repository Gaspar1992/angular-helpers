import { ChangeDetectionStrategy, Component, type OnDestroy, inject, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { FullscreenService } from '@angular-helpers/browser-web-apis';
import { ApiSupportBannerComponent } from '../../shared/api-support-banner.component';
import { type NormalizedApiError, normalizeApiError } from '../../shared/api-error-normalizer';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';

@Component({
  selector: 'app-fullscreen-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [FullscreenService],
  imports: [DemoCardComponent, ApiSupportBannerComponent],
  host: { class: 'demo-surface' },
  template: `
    <app-demo-card [demo]="demo">
      <app-api-support-banner
        [embedded]="true"
        apiName="Fullscreen API"
        icon="🖥️"
        titleId="fs-title"
        description="Request or exit immersive fullscreen mode for the entire application."
        [supported]="supported"
        mdnUrl="https://developer.mozilla.org/en-US/docs/Web/API/Fullscreen_API"
        [error]="error()"
        (retry)="toggle()"
        (resetError)="resetError()"
      >
        <span apiHeaderBadges class="badge font-black" [class.badge-primary]="isFullscreen()">
          {{ isFullscreen() ? 'FULLSCREEN' : 'WINDOWED' }}
        </span>

        <div apiControls class="svc-controls">
          <button
            type="button"
            class="btn btn-primary font-black"
            (click)="toggle()"
            [disabled]="!supported"
          >
            {{ isFullscreen() ? '↙ Exit Fullscreen' : '↗ Enter Fullscreen' }}
          </button>
        </div>
      </app-api-support-banner>
    </app-demo-card>
  `,
})
export class FullscreenDemoComponent implements OnDestroy {
  protected readonly demo = BROWSER_API_SNIPPETS['fullscreen'];
  private readonly svc = inject(FullscreenService);
  private readonly subs: Subscription[] = [];

  readonly supported = this.svc.isSupported();
  readonly isFullscreen = signal(false);
  readonly error = signal<NormalizedApiError | null>(null);

  constructor() {
    if (this.supported) {
      this.subs.push(
        this.svc.watch().subscribe({
          next: (f) => this.isFullscreen.set(f),
          error: (err: unknown) => this.error.set(normalizeApiError(err, 'Fullscreen')),
        }),
      );
    }
  }

  async toggle(): Promise<void> {
    if (!this.supported) return;
    this.error.set(null);
    try {
      await this.svc.toggle();
    } catch (err) {
      this.error.set(normalizeApiError(err, 'Fullscreen'));
    }
  }

  resetError(): void {
    this.error.set(null);
  }

  ngOnDestroy(): void {
    this.subs.forEach((s) => s.unsubscribe());
  }
}
