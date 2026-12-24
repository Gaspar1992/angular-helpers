import { Component, inject, signal } from '@angular/core';
import { WebCryptoService } from '@angular-helpers/security';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { SECURITY_SNIPPETS } from '../security.snippets';
import { SecurityDemoLogService } from '../shared/security-demo-log.service';

@Component({
  selector: 'app-security-web-crypto-card',
  imports: [DemoCardComponent],
  host: { class: 'demo-surface block' },
  template: `
    <app-demo-card [demo]="demo" cardClass="svc-card">
      <ng-container demo-badges>
        <span class="badge badge-outline border-secondary/30 text-secondary font-bold"
          >Native Crypto</span
        >
      </ng-container>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <button type="button" (click)="hashData()" class="btn btn-primary">SHA-256</button>
        <button type="button" (click)="generateHmac()" class="btn btn-secondary">HMAC</button>
        <button type="button" (click)="encryptAes()" class="btn btn-secondary">AES-GCM</button>
      </div>

      <div class="mt-8 space-y-4">
        @if (hashResult()) {
          <div class="svc-result animate-in slide-in-from-bottom-2 duration-300">
            <span class="kv-key block mb-2">SHA-256 Result</span>
            <code class="text-xs font-mono text-primary break-all font-bold tracking-tight">{{
              hashResult()
            }}</code>
          </div>
        }
        @if (hmacSignature()) {
          <div class="svc-result animate-in slide-in-from-bottom-2 duration-300">
            <span class="kv-key block mb-2">HMAC Signature</span>
            <code class="text-xs font-mono text-secondary break-all font-bold tracking-tight">{{
              hmacSignature()
            }}</code>
          </div>
        }
        @if (encryptedData()) {
          <div class="svc-result animate-in slide-in-from-bottom-2 duration-300">
            <span class="kv-key block mb-2">AES Ciphertext</span>
            <code class="text-xs font-mono text-accent break-all font-bold tracking-tight">{{
              encryptedData()
            }}</code>
          </div>
        }
      </div>
    </app-demo-card>
  `,
})
export class WebCryptoCardComponent {
  protected readonly demo = SECURITY_SNIPPETS.webCrypto;
  private readonly cryptoService = inject(WebCryptoService);
  private readonly logService = inject(SecurityDemoLogService, { optional: true });

  readonly hashResult = signal<string | null>(null);
  readonly hmacSignature = signal<string | null>(null);
  readonly encryptedData = signal<string | null>(null);
  private aesKey: CryptoKey | null = null;
  private hmacKey: CryptoKey | null = null;

  async hashData(): Promise<void> {
    const input = 'Sensitive project data';
    const hash = await this.cryptoService.hash(input);
    this.hashResult.set(hash);
    this.logService?.log('WebCrypto', 'SHA-256 hash generated successfully.', 'success');
  }

  async generateHmac(): Promise<void> {
    if (!this.hmacKey) {
      this.hmacKey = await this.cryptoService.generateHmacKey();
    }
    const signature = await this.cryptoService.sign(this.hmacKey, 'Message to authenticate');
    this.hmacSignature.set(signature);
    this.logService?.log('WebCrypto', 'HMAC-SHA-256 signature generated.', 'success');
  }

  async encryptAes(): Promise<void> {
    if (!this.aesKey) {
      this.aesKey = await this.cryptoService.generateAesKey();
    }
    const result = await this.cryptoService.encryptAes(this.aesKey, 'Ultra secret payload');
    const hex = Array.from(new Uint8Array(result.ciphertext))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    this.encryptedData.set(hex);
    this.logService?.log('WebCrypto', 'Data encrypted using AES-256-GCM.', 'success');
  }
}
