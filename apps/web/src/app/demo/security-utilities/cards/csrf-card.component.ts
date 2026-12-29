import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { CsrfService } from '@angular-helpers/security';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { SECURITY_SNIPPETS } from '../../security/security.snippets';
import { SecurityDemoLogService } from '../../security/shared/security-demo-log.service';

@Component({
  selector: 'app-security-csrf-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent],
  host: { class: 'demo-surface block' },
  template: `
    <app-demo-card [demo]="demo" cardClass="svc-card" data-testid="csrf-card">
      <ng-container demo-badges>
        <span class="badge badge-outline border-warning/30 text-warning font-bold"
          >double-submit</span
        >
      </ng-container>

      <div class="flex flex-wrap gap-4 mb-8">
        <button
          type="button"
          class="btn btn-primary font-black flex-1 shadow-lg shadow-primary/20"
          (click)="generateCsrf()"
          data-testid="csrf-generate"
        >
          Generate Token
        </button>
        <button
          type="button"
          class="btn btn-secondary font-bold flex-1"
          (click)="clearCsrf()"
          data-testid="csrf-clear"
        >
          Clear Storage
        </button>
      </div>

      <div class="svc-result">
        <span class="kv-key block mb-3">Double-Submit Token</span>
        <div
          class="font-mono text-[10px] break-all text-base-content/70 leading-relaxed font-bold tracking-tight bg-base-content/5 p-4 rounded-xl shadow-inner border border-base-content/5"
          data-testid="csrf-token"
        >
          {{ csrfToken() || '(no token currently stored)' }}
        </div>
      </div>
    </app-demo-card>
  `,
})
export class CsrfCardComponent {
  protected readonly demo = SECURITY_SNIPPETS.csrf;
  private readonly csrf = inject(CsrfService);
  private readonly logService = inject(SecurityDemoLogService, { optional: true });

  readonly csrfToken = signal<string | null>(null);

  constructor() {
    this.csrfToken.set(this.csrf.getToken());
  }

  generateCsrf(): void {
    const token = this.csrf.generateToken();
    this.csrf.storeToken(token);
    this.csrfToken.set(token);
    this.logService?.log('CSRF', `token stored (${token.length} hex chars)`, 'success', {
      maxEntries: 25,
      isoTime: true,
    });
  }

  clearCsrf(): void {
    this.csrf.clearToken();
    this.csrfToken.set(null);
    this.logService?.log('CSRF', 'token cleared', 'info', { maxEntries: 25, isoTime: true });
  }
}
