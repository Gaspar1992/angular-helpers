import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { WebCryptoService } from '@angular-helpers/security';
import { extractErrorMessage } from '../../shared/demo-async-action';
import { DemoCardComponent } from '../../shared/demo-card.component';
import {
  DemoStatusBannerComponent,
  type DemoBannerTone,
} from '../../shared/demo-status-banner.component';
import { SECURITY_SNIPPETS } from '../security.snippets';
import { SecurityDemoLogService } from '../shared/security-demo-log.service';

type CryptoOperation = 'hash' | 'hmac' | 'aes';

interface CryptoStatus {
  readonly tone: DemoBannerTone;
  readonly title: string;
  readonly message: string;
}

@Component({
  selector: 'app-security-web-crypto-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, DemoCardComponent, DemoStatusBannerComponent],
  host: { class: 'demo-surface block' },
  template: `
    <app-demo-card [demo]="demo" cardClass="svc-card">
      <ng-container demo-badges>
        <span class="badge badge-outline border-secondary/30 text-secondary font-bold"
          >Native Crypto</span
        >
      </ng-container>

      <div class="space-y-6">
        <div class="space-y-2">
          <label for="sec-crypto-input">Payload to Process</label>
          <input
            id="sec-crypto-input"
            type="text"
            [(ngModel)]="cryptoInput"
            placeholder="Enter text to hash, sign, or encrypt"
            class="demo-input w-full"
          />
          @if (!hasCryptoInput()) {
            <p
              class="text-xs text-warning font-bold m-0"
              role="status"
              data-testid="sec-crypto-empty-hint"
            >
              Enter a non-empty payload above to run SHA-256, HMAC, or AES-GCM.
            </p>
          }
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            (click)="hashData()"
            [disabled]="!hasCryptoInput()"
            class="btn btn-primary"
          >
            SHA-256
          </button>
          <button
            type="button"
            (click)="generateHmac()"
            [disabled]="!hasCryptoInput()"
            class="btn btn-secondary"
          >
            HMAC
          </button>
          <button
            type="button"
            (click)="encryptAes()"
            [disabled]="!hasCryptoInput()"
            class="btn btn-secondary"
          >
            AES-GCM
          </button>
        </div>

        @if (cryptoStatus(); as status) {
          <app-demo-status-banner
            [tone]="status.tone"
            [title]="status.title"
            [message]="status.message"
            retryLabel="Retry"
            [retryDisabled]="!hasCryptoInput()"
            [dismissible]="true"
            testId="web-crypto-status-banner"
            (retry)="retryLastOperation()"
            (dismiss)="dismissStatus()"
          />
        }

        <div class="space-y-4">
          @if (!hashResult() && !hmacSignature() && !encryptedData()) {
            <div
              class="p-6 text-center bg-base-content/5 rounded-2xl border border-dashed border-base-content/10"
              data-testid="sec-crypto-initial-hint"
            >
              <p class="text-xs text-text-muted font-bold m-0">
                Choose SHA-256, HMAC, or AES-GCM above to process your payload with the browser's
                SubtleCrypto API.
              </p>
            </div>
          }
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
      </div>
    </app-demo-card>
  `,
})
export class WebCryptoCardComponent {
  protected readonly demo = SECURITY_SNIPPETS.webCrypto;
  private readonly cryptoService = inject(WebCryptoService);
  private readonly logService = inject(SecurityDemoLogService, { optional: true });

  readonly cryptoInput = signal('Sensitive project data');
  readonly hasCryptoInput = computed(() => this.cryptoInput().trim().length > 0);
  readonly hashResult = signal<string | null>(null);
  readonly hmacSignature = signal<string | null>(null);
  readonly encryptedData = signal<string | null>(null);
  readonly cryptoStatus = signal<CryptoStatus | null>(null);
  readonly lastFailedOperation = signal<CryptoOperation | null>(null);
  private aesKey: CryptoKey | null = null;
  private hmacKey: CryptoKey | null = null;

  async hashData(): Promise<void> {
    if (!this.hasCryptoInput()) {
      return;
    }
    try {
      const input = this.cryptoInput();
      const hash = await this.cryptoService.hash(input);
      this.hashResult.set(hash);
      this.cryptoStatus.set(null);
      this.lastFailedOperation.set(null);
      this.logService?.log('WebCrypto', 'SHA-256 hash generated successfully.', 'success');
    } catch (error: unknown) {
      const message = extractErrorMessage(error, 'Failed to compute SHA-256 hash.');
      this.lastFailedOperation.set('hash');
      this.cryptoStatus.set({
        tone: 'error',
        title: 'SHA-256 hashing failed',
        message,
      });
      this.logService?.log('WebCrypto', `SHA-256 hashing failed: ${message}`, 'error');
    }
  }

  async generateHmac(): Promise<void> {
    if (!this.hasCryptoInput()) {
      return;
    }
    try {
      const key = this.hmacKey ?? (await this.cryptoService.generateHmacKey());
      this.hmacKey = key;
      const signature = await this.cryptoService.sign(key, this.cryptoInput());
      this.hmacSignature.set(signature);
      this.cryptoStatus.set(null);
      this.lastFailedOperation.set(null);
      this.logService?.log('WebCrypto', 'HMAC-SHA-256 signature generated.', 'success');
    } catch (error: unknown) {
      const message = extractErrorMessage(error, 'Failed to generate HMAC signature.');
      this.lastFailedOperation.set('hmac');
      this.cryptoStatus.set({
        tone: 'error',
        title: 'HMAC signing failed',
        message,
      });
      this.logService?.log('WebCrypto', `HMAC signing failed: ${message}`, 'error');
    }
  }

  async encryptAes(): Promise<void> {
    if (!this.hasCryptoInput()) {
      return;
    }
    try {
      const key = this.aesKey ?? (await this.cryptoService.generateAesKey());
      this.aesKey = key;
      const result = await this.cryptoService.encryptAes(key, this.cryptoInput());
      const hex = Array.from(new Uint8Array(result.ciphertext))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      this.encryptedData.set(hex);
      this.cryptoStatus.set(null);
      this.lastFailedOperation.set(null);
      this.logService?.log('WebCrypto', 'Data encrypted using AES-256-GCM.', 'success');
    } catch (error: unknown) {
      const message = extractErrorMessage(error, 'Failed to encrypt data with AES-GCM.');
      this.lastFailedOperation.set('aes');
      this.cryptoStatus.set({
        tone: 'error',
        title: 'AES-GCM encryption failed',
        message,
      });
      this.logService?.log('WebCrypto', `AES-GCM encryption failed: ${message}`, 'error');
    }
  }

  retryLastOperation(): void {
    const operation = this.lastFailedOperation();
    if (!operation || !this.hasCryptoInput()) {
      return;
    }
    if (operation === 'hash') {
      void this.hashData();
    } else if (operation === 'hmac') {
      void this.generateHmac();
    } else {
      void this.encryptAes();
    }
  }

  dismissStatus(): void {
    this.cryptoStatus.set(null);
    this.lastFailedOperation.set(null);
  }
}
