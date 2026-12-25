import { Component, inject, viewChild } from '@angular/core';
import { DemoHeroComponent } from '../shared/demo-hero.component';
import { DemoDeepLinkService } from '../shared/demo-deep-link.service';
import { SecurityDemoLogService } from '../security/shared/security-demo-log.service';
import { CsrfCardComponent } from './cards/csrf-card.component';
import { HibpCardComponent } from './cards/hibp-card.component';
import { JwtCardComponent } from './cards/jwt-card.component';
import { RateLimiterUtilitiesCardComponent } from './cards/rate-limiter-utilities-card.component';
import { SecurityValidatorsCardComponent } from './cards/security-validators-card.component';
import { SensitiveClipboardCardComponent } from './cards/sensitive-clipboard-card.component';

@Component({
  selector: 'app-security-utilities-demo',
  providers: [SecurityDemoLogService],
  imports: [
    DemoHeroComponent,
    SecurityValidatorsCardComponent,
    JwtCardComponent,
    HibpCardComponent,
    RateLimiterUtilitiesCardComponent,
    CsrfCardComponent,
    SensitiveClipboardCardComponent,
  ],
  host: { class: 'demo-surface' },
  template: `
    <div class="demo-page">
      <app-demo-hero
        icon="🧰"
        eyebrow="@angular-helpers/security/forms"
        title="Security Utilities"
        subtitle="Reactive Forms validators, JWT, HIBP, CSRF, rate limiting, and sensitive clipboard."
        [tags]="[
          { label: 'Validators', tone: 'primary' },
          { label: 'JWT', tone: 'secondary' },
          { label: 'HIBP', tone: 'accent' },
          { label: 'Rate Limiter', tone: 'info' },
          { label: 'CSRF', tone: 'primary' },
          { label: 'Clipboard', tone: 'success' },
        ]"
      />

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <app-security-validators-card />
        <app-security-jwt-card />
        <app-security-hibp-card />
        <app-security-rate-limiter-utilities-card />
        <app-security-csrf-card />
        <app-security-sensitive-clipboard-card />
      </div>

      <!-- Activity log -->
      <section class="svc-card mt-16" data-testid="log-card">
        <div class="svc-card-head">
          <h2 class="svc-card-title">System Event Audit</h2>
          <button
            type="button"
            class="btn btn-secondary btn-xs font-black"
            (click)="clearLogs()"
            data-testid="log-clear"
            [disabled]="logs().length === 0"
          >
            Wipe Logs
          </button>
        </div>

        @if (logs().length) {
          <div class="svc-result no-scrollbar max-h-[400px]">
            <ul class="list-none p-0 m-0 space-y-4">
              @for (log of logs(); track log.id) {
                <li
                  class="text-xs flex gap-4 p-4 rounded-2xl hover:bg-base-content/5 transition-all group border border-transparent hover:border-base-content/5 shadow-sm"
                  [class.text-error]="log.type === 'error'"
                  [class.text-success]="log.type === 'success'"
                  [class.text-base-content/60]="log.type === 'info'"
                >
                  <span class="text-text-muted whitespace-nowrap font-mono tracking-tighter"
                    >[{{ log.time }}]</span
                  >
                  <span class="badge badge-primary font-black px-4 shadow-lg shadow-primary/10"
                    >[{{ log.section }}]</span
                  >
                  <span
                    class="flex-1 italic font-bold tracking-tight group-hover:opacity-100 transition-opacity"
                    >{{ log.message }}</span
                  >
                </li>
              }
            </ul>
          </div>
        } @else {
          <div
            class="py-20 text-center bg-base-content/5 rounded-[2.5rem] border border-dashed border-base-content/10 shadow-inner"
          >
            <p class="text-sm text-text-muted font-black uppercase tracking-[0.3em] italic">
              Audit log empty
            </p>
          </div>
        }
      </section>
    </div>
  `,
})
export class SecurityUtilitiesDemoComponent {
  private readonly logService = inject(SecurityDemoLogService);
  private readonly deepLink = inject(DemoDeepLinkService);
  private readonly validatorsCard = viewChild.required(SecurityValidatorsCardComponent);
  private readonly jwtCard = viewChild.required(JwtCardComponent);
  private readonly hibpCard = viewChild.required(HibpCardComponent);
  private readonly clipboardCard = viewChild.required(SensitiveClipboardCardComponent);

  readonly logs = this.logService.logs;

  constructor() {
    this.deepLink.connect({ section: 'security' });
  }

  get form() {
    return this.validatorsCard().form;
  }

  get jwtInput() {
    return this.jwtCard().jwtInput;
  }

  get hibpInput() {
    return this.hibpCard().hibpInput;
  }

  get clipboardInput() {
    return this.clipboardCard().clipboardInput;
  }

  inspectJwt(): void {
    this.jwtCard().inspectJwt();
  }

  checkHibp(): Promise<void> {
    return this.hibpCard().checkHibp();
  }

  copySensitive(clearAfterMs: number): void {
    this.clipboardCard().copySensitive(clearAfterMs);
  }

  clearLogs(): void {
    this.logService.clear();
  }
}
