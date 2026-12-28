import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { bufferToHex } from '@angular-helpers/core/utils';
import { createAesEncryptor } from '@angular-helpers/worker-http/crypto';
import type { AesEncryptor, EncryptedPayload } from '@angular-helpers/worker-http/crypto';
import { WorkerHttpDemoLogService } from '../shared/log.service';
import { createAsyncAction } from '../../shared/demo-async-action';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { DemoStatusBannerComponent } from '../../shared/demo-status-banner.component';
import { WORKER_HTTP_SNIPPETS } from '../worker-http.snippets';

@Component({
  selector: 'app-worker-http-aes-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent, DemoStatusBannerComponent],
  template: `
    <app-demo-card [demo]="demo" cardClass="svc-card h-full">
      <ng-container demo-badges>
        <span class="badge badge-info font-black">AES-GCM</span>
      </ng-container>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8">
        <button
          type="button"
          (click)="encrypt()"
          [disabled]="aesAction.isPending()"
          class="btn btn-primary"
        >
          Encrypt
        </button>
        <button
          type="button"
          (click)="decrypt()"
          [disabled]="!encryptedHex() || aesAction.isPending()"
          class="btn btn-secondary"
        >
          Decrypt
        </button>
      </div>

      <div class="space-y-4 mt-auto">
        @if (aesAction.error(); as errorMessage) {
          <app-demo-status-banner
            tone="error"
            title="AES operation failed"
            [message]="errorMessage"
            [dismissible]="true"
            testId="aes-error-banner"
            (dismiss)="dismissError()"
          />
        }
        @if (encryptedHex()) {
          <div class="mono-block break-all">
            <div class="text-primary font-black mb-2 uppercase tracking-widest text-[9px]">
              Encrypted Payload
            </div>
            {{ encryptedHex() }}
          </div>
        }
        @if (decryptedText()) {
          <div class="mono-block break-all border border-success/20 bg-success/5">
            <div class="text-success font-black mb-2 uppercase tracking-widest text-[9px]">
              Decrypted Content
            </div>
            <span class="text-success font-bold">{{ decryptedText() }}</span>
          </div>
        }
      </div>
    </app-demo-card>
  `,
  host: { class: 'demo-surface' },
})
export class AesCardComponent {
  protected readonly demo = WORKER_HTTP_SNIPPETS.aes;
  private readonly log = inject(WorkerHttpDemoLogService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly encryptedHex = signal<string>('');
  protected readonly decryptedText = signal<string>('');
  protected readonly aesAction = createAsyncAction<void>();
  private encryptor: AesEncryptor | null = null;
  private lastEncrypted: EncryptedPayload | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.aesAction.cancel();
    });
  }

  dismissError(): void {
    this.aesAction.reset();
  }

  async encrypt(): Promise<void> {
    this.decryptedText.set('');
    await this.aesAction.run(async () => {
      if (!this.encryptor) {
        const keyMaterial = new TextEncoder().encode('32-byte-secret-key-for-aes-256!!');
        this.encryptor = await createAesEncryptor({ keyMaterial, algorithm: 'AES-GCM' });
      }
      const plaintext = 'Sensitive payload: user_id=42&token=abc123';
      const encrypted = await this.encryptor.encrypt(plaintext);
      this.lastEncrypted = encrypted;
      const hex = bufferToHex(encrypted.ciphertext);
      this.encryptedHex.set(hex);
      this.log.log('AES', `Encrypted (${hex.substring(0, 20)}...)`, 'success');
    });

    if (this.aesAction.isError()) {
      this.lastEncrypted = null;
      this.encryptedHex.set('');
      this.decryptedText.set('');
      this.log.log('AES', `Encrypt error: ${this.aesAction.error()}`, 'error');
    }
  }

  async decrypt(): Promise<void> {
    if (!this.encryptor || !this.lastEncrypted) {
      await this.aesAction.run(async () => {
        throw new Error('Encrypt a payload first before decrypting.');
      });
      this.log.log('AES', 'Encrypt first', 'error');
      return;
    }

    this.decryptedText.set('');
    await this.aesAction.run(async () => {
      const decrypted = await this.encryptor!.decrypt(this.lastEncrypted!);
      const text = new TextDecoder().decode(decrypted);
      this.decryptedText.set(text);
      this.log.log('AES', `Decrypted: "${text}"`, 'success');
    });

    if (this.aesAction.isError()) {
      this.decryptedText.set('');
      this.log.log('AES', `Decrypt error: ${this.aesAction.error()}`, 'error');
    }
  }
}
