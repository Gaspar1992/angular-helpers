import { Component, computed, inject, signal } from '@angular/core';
import { createHmacSigner } from '@angular-helpers/worker-http/crypto';
import type { HmacSigner } from '@angular-helpers/worker-http/crypto';
import { WorkerHttpDemoLogService } from '../shared/log.service';
import { DemoCardComponent } from '../../shared/demo-card.component';
import {
  DemoStatusBannerComponent,
  type DemoBannerTone,
} from '../../shared/demo-status-banner.component';
import { WORKER_HTTP_SNIPPETS } from '../worker-http.snippets';

@Component({
  selector: 'app-worker-http-hmac-card',
  imports: [DemoCardComponent, DemoStatusBannerComponent],
  template: `
    <app-demo-card [demo]="demo" cardClass="svc-card h-full">
      <ng-container demo-badges>
        <span class="badge badge-secondary font-black">HMAC-SHA256</span>
      </ng-container>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8">
        <button type="button" (click)="initAndSign()" class="btn btn-primary">Sign Payload</button>
        <button
          type="button"
          (click)="verify()"
          [disabled]="!signature()"
          class="btn btn-secondary"
        >
          Verify Signature
        </button>
      </div>

      <div class="space-y-4 mt-auto">
        @if (signature()) {
          <div class="mono-block break-all">
            <div class="text-secondary font-black mb-2 uppercase tracking-widest text-[9px]">
              Signature
            </div>
            {{ signature() }}
          </div>
        }
        <app-demo-status-banner
          [tone]="verificationTone()"
          [message]="verificationMessage()"
          testId="hmac-verification-banner"
        />
      </div>
    </app-demo-card>
  `,
  host: { class: 'demo-surface' },
})
export class HmacCardComponent {
  protected readonly demo = WORKER_HTTP_SNIPPETS.hmac;
  private readonly log = inject(WorkerHttpDemoLogService);

  protected readonly signature = signal<string>('');
  protected readonly verified = signal<boolean | null>(null);
  protected readonly verificationTone = computed<DemoBannerTone>(() =>
    this.verified() === false ? 'error' : 'success',
  );
  protected readonly verificationMessage = computed(() => {
    const isVerified = this.verified();
    if (isVerified === null) return '';
    return isVerified ? 'Valid Signature' : 'Invalid Signature';
  });
  private signer: HmacSigner | null = null;

  async initAndSign(): Promise<void> {
    try {
      const keyMaterial = new TextEncoder().encode('demo-secret-key-for-hmac-256');
      this.signer = await createHmacSigner({ keyMaterial, algorithm: 'SHA-256' });
      const payload = `GET:/api/users:${Date.now()}`;
      const hex = await this.signer.signHex(payload);
      this.signature.set(hex);
      this.verified.set(null);
      this.log.log('HMAC', `Signed payload (${hex.substring(0, 16)}...)`, 'success');
    } catch (err) {
      this.log.log('HMAC', `Error: ${err}`, 'error');
    }
  }

  async verify(): Promise<void> {
    if (!this.signer || !this.signature()) {
      this.log.log('HMAC', 'Sign first before verifying', 'error');
      return;
    }
    try {
      const payload = `GET:/api/users:${Date.now()}`;
      const signatureBuffer = await this.signer.sign(payload);
      const valid = await this.signer.verify(payload, signatureBuffer);
      this.verified.set(valid);
      this.log.log(
        'HMAC',
        `Verification: ${valid ? 'VALID' : 'INVALID'}`,
        valid ? 'success' : 'error',
      );
    } catch (err) {
      this.log.log('HMAC', `Verify error: ${err}`, 'error');
    }
  }
}
