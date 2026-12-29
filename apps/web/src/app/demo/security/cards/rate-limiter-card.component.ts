import { ChangeDetectionStrategy, Component, inject, signal, type Signal } from '@angular/core';
import { RateLimitExceededError, RateLimiterService } from '@angular-helpers/security';
import { extractErrorMessage } from '../../shared/demo-async-action';
import { DemoCardComponent } from '../../shared/demo-card.component';
import {
  DemoStatusBannerComponent,
  type DemoBannerTone,
} from '../../shared/demo-status-banner.component';
import { SECURITY_SNIPPETS } from '../security.snippets';
import { SecurityDemoLogService } from '../shared/security-demo-log.service';

const DEMO_LIMIT_KEY = 'demo-limit';

interface RateLimitBanner {
  readonly tone: DemoBannerTone;
  readonly title: string;
  readonly message: string;
}

@Component({
  selector: 'app-security-rate-limiter-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent, DemoStatusBannerComponent],
  host: { class: 'demo-surface block' },
  template: `
    <app-demo-card [demo]="demo" cardClass="svc-card">
      <ng-container demo-badges>
        <span class="badge badge-outline border-warning/30 text-warning font-bold"
          >Token Bucket</span
        >
      </ng-container>

      <div class="space-y-6">
        <div
          class="flex items-center justify-between p-6 bg-base-content/5 rounded-2xl border border-base-content/5"
        >
          <div>
            <span class="block text-xs text-text-muted font-bold uppercase tracking-wider"
              >Remaining Tokens</span
            >
            <span class="text-3xl font-black text-warning" data-testid="rate-limiter-remaining">{{
              remainingTokens()
            }}</span>
            <span class="text-sm text-text-muted font-medium"> / 10</span>
          </div>
          <div class="text-right">
            <span class="block text-xs text-text-muted font-bold uppercase tracking-wider"
              >Storage</span
            >
            <span class="badge badge-secondary font-black">localStorage</span>
          </div>
        </div>

        <div class="flex gap-4">
          <button
            type="button"
            (click)="consumeToken()"
            class="btn btn-primary flex-1"
            data-testid="rate-limiter-consume"
          >
            Consume 1 Token
          </button>
          <button
            type="button"
            (click)="resetTokens()"
            class="btn btn-secondary"
            data-testid="rate-limiter-reset"
          >
            Reset
          </button>
        </div>

        @if (statusBanner(); as banner) {
          <app-demo-status-banner
            [tone]="banner.tone"
            [title]="banner.title"
            [message]="banner.message"
            [retryLabel]="banner.tone === 'error' ? 'Reset' : ''"
            [dismissible]="true"
            testId="rate-limiter-status-banner"
            (retry)="resetTokens()"
            (dismiss)="statusBanner.set(null)"
          />
        }

        <p class="text-xs text-text-muted text-center font-bold">
          ℹ️ Try mashing the button, then refresh the page! The token count persists.
        </p>
      </div>
    </app-demo-card>
  `,
})
export class RateLimiterCardComponent {
  protected readonly demo = SECURITY_SNIPPETS.rateLimiter;
  private readonly rateLimiterService = inject(RateLimiterService);
  private readonly logService = inject(SecurityDemoLogService, { optional: true });

  readonly remainingTokens: Signal<number>;
  readonly statusBanner = signal<RateLimitBanner | null>(null);

  constructor() {
    this.rateLimiterService.configure(DEMO_LIMIT_KEY, {
      type: 'token-bucket',
      capacity: 10,
      refillPerSecond: 0.5,
      storage: 'local',
    });
    this.remainingTokens = this.rateLimiterService.remaining(DEMO_LIMIT_KEY);
  }

  async consumeToken(): Promise<void> {
    try {
      await this.rateLimiterService.consume(DEMO_LIMIT_KEY);
      this.statusBanner.set(null);
      this.logService?.log('Rate Limiter', 'Token consumed successfully.', 'success');
    } catch (error: unknown) {
      if (error instanceof RateLimitExceededError) {
        const retryMessage = Number.isFinite(error.retryAfterMs)
          ? `Bucket exhausted. Retry after ${(error.retryAfterMs / 1000).toFixed(1)}s (${error.retryAfterMs}ms) or reset the bucket.`
          : 'Bucket exhausted. Reset the bucket to continue.';
        this.statusBanner.set({
          tone: 'error',
          title: 'Rate limit exceeded',
          message: retryMessage,
        });
        this.logService?.log('Rate Limiter', error.message, 'error');
      } else {
        const message = extractErrorMessage(error, 'Rate limit exceeded!');
        this.statusBanner.set({
          tone: 'error',
          title: 'Rate limit error',
          message,
        });
        this.logService?.log('Rate Limiter', message, 'error');
      }
    }
  }

  async resetTokens(): Promise<void> {
    await this.rateLimiterService.reset(DEMO_LIMIT_KEY);
    this.statusBanner.set({
      tone: 'info',
      title: 'Bucket reset',
      message: 'Token bucket refilled to 10 / 10 tokens.',
    });
    this.logService?.log('Rate Limiter', 'Token bucket reset to full capacity.', 'info');
  }
}
