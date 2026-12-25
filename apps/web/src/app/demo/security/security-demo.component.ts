import { Component, inject, viewChild } from '@angular/core';
import { DemoHeroComponent } from '../shared/demo-hero.component';
import { DemoDeepLinkService } from '../shared/demo-deep-link.service';
import { InputSanitizerCardComponent } from './cards/input-sanitizer-card.component';
import { PasswordStrengthCardComponent } from './cards/password-strength-card.component';
import { RateLimiterCardComponent } from './cards/rate-limiter-card.component';
import { RegexSecurityCardComponent } from './cards/regex-security-card.component';
import { SecureStorageCardComponent } from './cards/secure-storage-card.component';
import { WebAuthnCardComponent } from './cards/web-authn-card.component';
import { WebCryptoCardComponent } from './cards/web-crypto-card.component';
import { SecurityDemoLogService } from './shared/security-demo-log.service';

@Component({
  selector: 'app-security-demo',
  providers: [SecurityDemoLogService],
  imports: [
    DemoHeroComponent,
    RegexSecurityCardComponent,
    WebCryptoCardComponent,
    SecureStorageCardComponent,
    InputSanitizerCardComponent,
    PasswordStrengthCardComponent,
    RateLimiterCardComponent,
    WebAuthnCardComponent,
  ],
  host: { class: 'demo-surface' },
  template: `
    <div class="demo-page">
      <app-demo-hero
        icon="🛡️"
        eyebrow="@angular-helpers/security"
        title="Security Engine"
        subtitle="Reactive defense-in-depth utilities for modern Angular applications."
        [tags]="[
          { label: 'Regex Security', tone: 'primary' },
          { label: 'WebCrypto', tone: 'secondary' },
          { label: 'Secure Storage', tone: 'accent' },
          { label: 'Input Sanitizer', tone: 'info' },
          { label: 'Password Strength', tone: 'success' },
          { label: 'Rate Limiter', tone: 'info' },
          { label: 'WebAuthn', tone: 'success' },
        ]"
      />

      <!-- Demo Cards Grid -->
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <app-security-regex-card />
        <app-security-web-crypto-card />
        <app-security-secure-storage-card />
        <app-security-input-sanitizer-card />
        <app-security-password-strength-card class="lg:col-span-2" />
        <app-security-rate-limiter-card />
        <app-security-web-authn-card />
      </div>

      <!-- Activity Log -->
      <section class="svc-card">
        <div class="svc-card-head">
          <h2 class="svc-card-title">Security Activity Log</h2>
          <button
            type="button"
            (click)="clearLogs()"
            class="btn btn-secondary btn-xs"
            [disabled]="logs().length === 0"
          >
            Clear History
          </button>
        </div>

        @if (logs().length === 0) {
          <div
            class="py-20 text-center bg-base-content/5 rounded-[2.5rem] border border-dashed border-base-content/10 shadow-inner"
          >
            <p class="text-sm text-text-muted font-black uppercase tracking-[0.3em] italic">
              No security events recorded
            </p>
          </div>
        } @else {
          <div class="svc-result space-y-4 max-h-[500px] overflow-y-auto no-scrollbar pt-8">
            @for (log of logs(); track log.id) {
              <div
                class="flex items-center gap-5 p-5 rounded-2xl text-sm transition-all hover:bg-base-content/5 group border border-transparent hover:border-base-content/5"
                [class.text-success]="log.type === 'success'"
                [class.text-error]="log.type === 'error'"
                [class.text-base-content/70]="log.type === 'info'"
              >
                <span
                  class="text-[10px] font-mono text-text-muted whitespace-nowrap tracking-tighter"
                  >{{ log.time }}</span
                >
                <span class="badge badge-primary font-black px-4 min-w-[100px]">{{
                  log.section
                }}</span>
                <span
                  class="flex-1 break-all font-bold italic opacity-90 group-hover:opacity-100 transition-opacity"
                  >{{ log.message }}</span
                >
              </div>
            }
          </div>
        }
      </section>
    </div>
  `,
})
export class SecurityDemoComponent {
  private readonly logService = inject(SecurityDemoLogService);
  private readonly deepLink = inject(DemoDeepLinkService);
  private readonly regexCard = viewChild.required(RegexSecurityCardComponent);
  private readonly webCryptoCard = viewChild.required(WebCryptoCardComponent);

  protected readonly logs = this.logService.logs;

  constructor() {
    this.deepLink.connect({ section: 'security' });
  }

  get regexPattern() {
    return this.regexCard().regexPattern;
  }

  get regexInput() {
    return this.regexCard().regexInput;
  }

  get regexStatus() {
    return this.regexCard().regexStatus;
  }

  get regexResult() {
    return this.regexCard().regexResult;
  }

  get regexTime() {
    return this.regexCard().regexTime;
  }

  testRegex(): Promise<void> {
    return this.regexCard().testRegex();
  }

  get cryptoInput() {
    return this.webCryptoCard().cryptoInput;
  }

  get hasCryptoInput() {
    return this.webCryptoCard().hasCryptoInput;
  }

  get hashResult() {
    return this.webCryptoCard().hashResult;
  }

  get hmacSignature() {
    return this.webCryptoCard().hmacSignature;
  }

  get encryptedData() {
    return this.webCryptoCard().encryptedData;
  }

  hashData(): Promise<void> {
    return this.webCryptoCard().hashData();
  }

  generateHmac(): Promise<void> {
    return this.webCryptoCard().generateHmac();
  }

  encryptAes(): Promise<void> {
    return this.webCryptoCard().encryptAes();
  }

  clearLogs(): void {
    this.logService.clear();
  }
}
