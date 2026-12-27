import { Component, inject } from '@angular/core';
import { RateLimiterService } from '@angular-helpers/security';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { SECURITY_SNIPPETS } from '../security.snippets';
import { SecurityDemoLogService } from '../shared/security-demo-log.service';

@Component({
  selector: 'app-security-rate-limiter-card',
  imports: [DemoCardComponent],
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
            <span class="text-3xl font-black text-warning">{{ remainingTokens() }}</span>
            <span class="text-sm text-text-muted font-medium"> / 10</span>
          </div>
          <div class="text-right">
            <span class="block text-xs text-text-muted font-bold uppercase tracking-wider"
              >Storage</span
            >
            <span class="badge badge-secondary font-black">localStorage</span>
          </div>
        </div>

        <button type="button" (click)="consumeToken()" class="btn btn-primary w-full">
          Consume 1 Token
        </button>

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

  readonly remainingTokens = this.rateLimiterService.remaining('demo-limit');

  constructor() {
    this.rateLimiterService.configure('demo-limit', {
      type: 'token-bucket',
      capacity: 10,
      refillPerSecond: 0.5,
      storage: 'local',
    });
  }

  async consumeToken(): Promise<void> {
    try {
      await this.rateLimiterService.consume('demo-limit');
      this.logService?.log('Rate Limiter', 'Token consumed successfully.', 'success');
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Rate limit exceeded!';
      this.logService?.log('Rate Limiter', message || 'Rate limit exceeded!', 'error');
    }
  }
}
