import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { type HibpResult, HibpService } from '@angular-helpers/security';
import { createAsyncAction } from '../../shared/demo-async-action';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { DemoStatusBannerComponent } from '../../shared/demo-status-banner.component';
import { SECURITY_SNIPPETS } from '../../security/security.snippets';
import { SecurityDemoLogService } from '../../security/shared/security-demo-log.service';

@Component({
  selector: 'app-security-hibp-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, FormsModule, DemoCardComponent, DemoStatusBannerComponent],
  host: { class: 'demo-surface block' },
  template: `
    <app-demo-card [demo]="demo" cardClass="svc-card" data-testid="hibp-card">
      <ng-container demo-badges>
        <span class="badge badge-outline border-accent/30 text-accent font-bold">k-anonymity</span>
      </ng-container>

      <div class="space-y-6">
        <div class="space-y-2">
          <label for="hibp-password-input">Password to check</label>
          <input
            id="hibp-password-input"
            type="password"
            autocomplete="current-password"
            [(ngModel)]="hibpInput"
            placeholder="Check your sensitive data..."
            class="demo-input w-full"
            data-testid="hibp-input"
          />
        </div>
        <button
          type="button"
          class="btn btn-accent w-full font-black shadow-xl shadow-accent/10"
          (click)="checkHibp()"
          [disabled]="!hibpInput() || hibpAction.isPending()"
          data-testid="hibp-check"
        >
          @if (hibpAction.isPending()) {
            <span class="spinner"></span>
          }
          Scan for Breaches
        </button>
      </div>

      @if (hibpAction.error(); as hibpError) {
        <app-demo-status-banner
          class="mt-6"
          tone="error"
          title="Breach check failed"
          [message]="hibpError"
          retryLabel="Retry"
          [retryDisabled]="!hibpInput() || hibpAction.isPending()"
          [dismissible]="true"
          testId="hibp-error-banner"
          (retry)="checkHibp()"
          (dismiss)="hibpAction.reset()"
        />
      }

      @if (hibpResult(); as r) {
        <div class="mt-10 svc-result space-y-4" data-testid="hibp-result">
          <div class="flex justify-between items-center">
            <span class="kv-key">Scan Status</span>
            <span
              class="badge font-black px-4"
              [class.badge-error]="r.leaked"
              [class.badge-success]="!r.leaked"
            >
              {{ r.leaked ? 'BREACHED' : 'SAFE' }}
            </span>
          </div>
          @if (r.leaked) {
            <div class="flex justify-between items-center border-t border-base-content/5 pt-4">
              <span class="kv-key text-error/60">Incident Count</span>
              <span class="text-error font-mono font-black text-lg tracking-tighter">{{
                r.count | number
              }}</span>
            </div>
          }
        </div>
      }
    </app-demo-card>
  `,
})
export class HibpCardComponent {
  protected readonly demo = SECURITY_SNIPPETS.hibp;
  private readonly hibp = inject(HibpService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly logService = inject(SecurityDemoLogService, { optional: true });

  readonly hibpInput = signal('');
  readonly hibpAction = createAsyncAction<HibpResult>();
  readonly hibpResult = signal<HibpResult | null>(null);

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.hibpAction.cancel();
    });
  }

  async checkHibp(): Promise<void> {
    const password = this.hibpInput();
    if (!password) return;

    this.hibpResult.set(null);
    const result = await this.hibpAction.run(async (signal) => {
      const response = await this.hibp.isPasswordLeaked(password, { signal });
      if (response.error) {
        throw new Error(this.formatHibpError(response.error));
      }
      return response;
    });

    if (result) {
      this.hibpResult.set(result);
      this.logService?.log('HIBP', `leaked=${result.leaked} count=${result.count}`, 'info', {
        maxEntries: 25,
        isoTime: true,
      });
    } else if (this.hibpAction.isError()) {
      this.logService?.log('HIBP', `error: ${this.hibpAction.error()}`, 'error', {
        maxEntries: 25,
        isoTime: true,
      });
    }
  }

  private formatHibpError(code: NonNullable<HibpResult['error']>): string {
    if (code === 'network') {
      return 'Unable to reach the Have I Been Pwned API. Check your connection and try again.';
    }
    return 'Breach check is unavailable in this browser context (requires Fetch and Web Crypto APIs).';
  }
}
