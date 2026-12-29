import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { bufferToHex, hexToBytes } from '@angular-helpers/core/utils';
import { createHmacSigner } from '@angular-helpers/worker-http/crypto';
import type { HmacSigner } from '@angular-helpers/worker-http/crypto';
import { WorkerHttpDemoLogService } from '../shared/log.service';
import { createAsyncAction } from '../../shared/demo-async-action';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { DemoStatusBannerComponent } from '../../shared/demo-status-banner.component';
import { WORKER_HTTP_SNIPPETS } from '../worker-http.snippets';

@Component({
  selector: 'app-worker-http-hmac-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent, DemoStatusBannerComponent],
  template: `
    <app-demo-card [demo]="demo" cardClass="svc-card h-full">
      <ng-container demo-badges>
        <span class="badge badge-secondary font-black">HMAC-SHA256</span>
      </ng-container>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
        <button
          type="button"
          (click)="initAndSign()"
          [disabled]="hmacAction.isPending()"
          class="btn btn-primary"
        >
          Sign Payload
        </button>
        <button
          type="button"
          (click)="verify()"
          [disabled]="!signature().trim() || hmacAction.isPending()"
          class="btn btn-secondary"
        >
          Verify Signature
        </button>
      </div>

      <div class="space-y-4 mt-auto">
        @if (hmacAction.error(); as errorMessage) {
          <app-demo-status-banner
            tone="error"
            title="HMAC operation failed"
            [message]="errorMessage"
            [dismissible]="true"
            testId="hmac-error-banner"
            (dismiss)="dismissError()"
          />
        }

        @if (hasSignedPair()) {
          <div class="space-y-3">
            <div class="space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <label
                  for="hmac-payload-input"
                  class="text-secondary font-black uppercase tracking-widest text-[9px]"
                >
                  Signed Payload
                </label>
                <button
                  type="button"
                  (click)="tamperPayload()"
                  class="btn btn-xs btn-ghost text-warning font-bold"
                  data-testid="hmac-tamper-payload"
                >
                  Tamper Payload
                </button>
              </div>
              <input
                id="hmac-payload-input"
                type="text"
                [value]="signedPayload()"
                (input)="onPayloadInput($event)"
                class="demo-input w-full font-mono text-xs"
                data-testid="hmac-payload-input"
              />
            </div>

            <div class="space-y-1.5">
              <label
                for="hmac-signature-input"
                class="block text-secondary font-black uppercase tracking-widest text-[9px]"
              >
                Signature
              </label>
              <textarea
                id="hmac-signature-input"
                rows="2"
                [value]="signature()"
                (input)="onSignatureInput($event)"
                class="demo-input w-full font-mono text-xs break-all"
                data-testid="hmac-signature-input"
              ></textarea>
            </div>
          </div>
        }

        @if (verified() !== null) {
          <div
            class="feedback font-black text-sm"
            [class.feedback-success]="verified()"
            [class.feedback-error]="!verified()"
            role="status"
            data-testid="hmac-verify-feedback"
          >
            @if (verified()) {
              <span>✅ Valid Signature</span>
            } @else {
              <span>❌ Invalid Signature</span>
            }
          </div>
        }
      </div>
    </app-demo-card>
  `,
  host: { class: 'demo-surface' },
})
export class HmacCardComponent {
  protected readonly demo = WORKER_HTTP_SNIPPETS.hmac;
  private readonly log = inject(WorkerHttpDemoLogService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly signedPayload = signal<string>('');
  protected readonly signature = signal<string>('');
  protected readonly verified = signal<boolean | null>(null);
  protected readonly hmacAction = createAsyncAction<void>();

  private signer: HmacSigner | null = null;
  private originalSignatureHex = '';
  private originalSignatureBuffer: ArrayBuffer | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.hmacAction.cancel();
    });
  }

  protected hasSignedPair(): boolean {
    return this.signedPayload().length > 0 || this.signature().length > 0;
  }

  onPayloadInput(event: Event): void {
    const target = event.target as HTMLInputElement | null;
    this.signedPayload.set(target?.value ?? '');
    this.verified.set(null);
  }

  onSignatureInput(event: Event): void {
    const target = event.target as HTMLTextAreaElement | null;
    this.signature.set(target?.value ?? '');
    this.verified.set(null);
  }

  tamperPayload(): void {
    if (!this.signedPayload()) {
      return;
    }
    this.signedPayload.update((current) => `${current}:tampered`);
    this.verified.set(null);
  }

  dismissError(): void {
    this.hmacAction.reset();
  }

  async initAndSign(): Promise<void> {
    this.verified.set(null);
    await this.hmacAction.run(async () => {
      const keyMaterial = new TextEncoder().encode('demo-secret-key-for-hmac-256');
      this.signer = await createHmacSigner({ keyMaterial, algorithm: 'SHA-256' });
      const payload = `GET:/api/users:${Date.now()}`;
      const signatureBuffer = await this.signer.sign(payload);
      const hex = bufferToHex(signatureBuffer);
      this.originalSignatureBuffer = signatureBuffer;
      this.originalSignatureHex = hex;
      this.signedPayload.set(payload);
      this.signature.set(hex);
      this.log.log('HMAC', `Signed payload (${hex.substring(0, 16)}...)`, 'success');
    });

    if (this.hmacAction.isError()) {
      this.originalSignatureBuffer = null;
      this.originalSignatureHex = '';
      this.signedPayload.set('');
      this.signature.set('');
      this.verified.set(null);
      this.log.log('HMAC', `Error: ${this.hmacAction.error()}`, 'error');
    }
  }

  async verify(): Promise<void> {
    const currentSignature = this.signature().trim();
    if (!this.signer || !currentSignature) {
      await this.hmacAction.run(async () => {
        throw new Error('Sign a payload first before verifying.');
      });
      this.log.log('HMAC', 'Sign first before verifying', 'error');
      return;
    }

    await this.hmacAction.run(async () => {
      const signatureBuffer = this.resolveSignatureBuffer(currentSignature);
      if (!signatureBuffer) {
        this.verified.set(false);
        this.log.log('HMAC', 'Verification: INVALID (malformed hex signature)', 'error');
        return;
      }

      const valid = await this.signer!.verify(this.signedPayload(), signatureBuffer);
      this.verified.set(valid);
      this.log.log(
        'HMAC',
        `Verification: ${valid ? 'VALID' : 'INVALID'}`,
        valid ? 'success' : 'error',
      );
    });

    if (this.hmacAction.isError()) {
      this.verified.set(null);
      this.log.log('HMAC', `Verify error: ${this.hmacAction.error()}`, 'error');
    }
  }

  private resolveSignatureBuffer(hexSignature: string): ArrayBuffer | null {
    if (hexSignature === this.originalSignatureHex && this.originalSignatureBuffer) {
      return this.originalSignatureBuffer;
    }
    try {
      return hexToBytes(hexSignature).buffer;
    } catch {
      return null;
    }
  }
}
