import { ChangeDetectionStrategy, Component, type OnDestroy, inject, signal } from '@angular/core';
import { UpperCasePipe } from '@angular/common';
import { Subscription } from 'rxjs';
import { IdleDetectorService } from '@angular-helpers/browser-web-apis';
import { ApiSupportBannerComponent } from '../../shared/api-support-banner.component';
import { type NormalizedApiError, normalizeApiError } from '../../shared/api-error-normalizer';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';

@Component({
  selector: 'app-idle-detector-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [IdleDetectorService],
  imports: [DemoCardComponent, UpperCasePipe, ApiSupportBannerComponent],
  host: { class: 'demo-surface' },
  template: `
    <app-demo-card [demo]="demo">
      <app-api-support-banner
        [embedded]="true"
        apiName="IdleDetector API"
        icon="💤"
        titleId="idle-title"
        description="Detect user inactivity or lock states. Only available in secure contexts and supported browsers."
        [supported]="supported"
        permissionName="idle-detection"
        mdnUrl="https://developer.mozilla.org/en-US/docs/Web/API/Idle_Detection_API"
        unsupportedMessage="IdleDetector requires a secure context and Chromium 94+."
        [error]="error()"
        (retry)="start()"
        (resetError)="resetError()"
      >
        @if (watching()) {
          <span apiHeaderBadges class="badge badge-primary animate-pulse font-black">WATCHING</span>
        }

        <div apiControls class="svc-controls mb-8">
          <button
            type="button"
            class="btn btn-primary font-black"
            (click)="start()"
            [disabled]="watching() || !supported"
          >
            Start Detection
          </button>
          <button
            type="button"
            class="btn btn-danger font-black"
            (click)="stop()"
            [disabled]="!watching()"
          >
            Stop
          </button>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-8">
          <div class="svc-result flex flex-col items-center justify-center py-10">
            <span class="text-[10px] font-black uppercase tracking-[0.2em] text-text-muted mb-4"
              >User Status</span
            >
            <span
              class="text-3xl font-black tracking-tighter"
              [class.text-success]="userState() === 'active'"
              [class.text-warning]="userState() === 'idle'"
            >
              {{ userState() || 'UNKNOWN' | uppercase }}
            </span>
            <div class="mt-6 flex gap-2">
              <span
                class="w-2 h-2 rounded-full"
                [class.bg-success]="userState() === 'active'"
                [class.bg-warning]="userState() === 'idle'"
              ></span>
              <span class="w-2 h-2 rounded-full opacity-20 bg-white"></span>
              <span class="w-2 h-2 rounded-full opacity-20 bg-white"></span>
            </div>
          </div>

          <div class="svc-result flex flex-col items-center justify-center py-10">
            <span class="text-[10px] font-black uppercase tracking-[0.2em] text-text-muted mb-4"
              >Screen Status</span
            >
            <span
              class="text-3xl font-black tracking-tighter"
              [class.text-success]="screenState() === 'unlocked'"
              [class.text-error]="screenState() === 'locked'"
            >
              {{ screenState() || 'UNKNOWN' | uppercase }}
            </span>
            <div class="mt-6 flex gap-2">
              <span
                class="w-2 h-2 rounded-full"
                [class.bg-success]="screenState() === 'unlocked'"
                [class.bg-error]="screenState() === 'locked'"
              ></span>
              <span class="w-2 h-2 rounded-full opacity-20 bg-white"></span>
              <span class="w-2 h-2 rounded-full opacity-20 bg-white"></span>
            </div>
          </div>
        </div>
      </app-api-support-banner>
    </app-demo-card>
  `,
})
export class IdleDetectorDemoComponent implements OnDestroy {
  protected readonly demo = BROWSER_API_SNIPPETS['idle-detector'];
  private readonly svc = inject(IdleDetectorService);
  private sub: Subscription | null = null;

  readonly supported = this.svc.isSupported();
  readonly watching = signal(false);
  readonly userState = signal<string | null>(null);
  readonly screenState = signal<string | null>(null);
  readonly error = signal<NormalizedApiError | null>(null);

  async start(): Promise<void> {
    if (!this.supported) return;
    this.error.set(null);
    try {
      await this.svc.requestPermission();
      this.sub?.unsubscribe();
      this.sub = this.svc.watch({ threshold: 60000 }).subscribe({
        next: (state) => {
          this.userState.set(state.userState);
          this.screenState.set(state.screenState);
        },
        error: (err: unknown) => {
          this.watching.set(false);
          this.error.set(normalizeApiError(err, 'Idle Detection'));
        },
      });
      this.watching.set(true);
    } catch (err) {
      this.watching.set(false);
      this.error.set(normalizeApiError(err, 'Idle Detection'));
    }
  }

  stop(): void {
    this.sub?.unsubscribe();
    this.sub = null;
    this.watching.set(false);
    this.userState.set(null);
    this.screenState.set(null);
  }

  resetError(): void {
    this.error.set(null);
  }

  ngOnDestroy(): void {
    this.stop();
  }
}
