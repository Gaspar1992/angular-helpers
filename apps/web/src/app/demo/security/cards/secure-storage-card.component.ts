import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SecureStorageService } from '@angular-helpers/security';
import { extractErrorMessage } from '../../shared/demo-async-action';
import { DemoCardComponent } from '../../shared/demo-card.component';
import {
  DemoStatusBannerComponent,
  type DemoBannerTone,
} from '../../shared/demo-status-banner.component';
import { SECURITY_SNIPPETS } from '../security.snippets';
import { SecurityDemoLogService } from '../shared/security-demo-log.service';

interface StorageStatus {
  readonly tone: DemoBannerTone;
  readonly title: string;
  readonly message: string;
}

@Component({
  selector: 'app-security-secure-storage-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, DemoCardComponent, DemoStatusBannerComponent],
  host: { class: 'demo-surface block' },
  template: `
    <app-demo-card [demo]="demo" cardClass="svc-card">
      <ng-container demo-badges>
        <span class="badge badge-outline border-accent/30 text-accent font-bold">AES-GCM</span>
      </ng-container>

      <div class="space-y-6">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div class="space-y-2">
            <label for="sec-storage-key">Storage Key</label>
            <input
              id="sec-storage-key"
              type="text"
              [(ngModel)]="storageKey"
              placeholder="Key"
              class="demo-input w-full font-mono"
            />
          </div>
          <div class="space-y-2">
            <label for="sec-storage-value">Value (JSON)</label>
            <input
              id="sec-storage-value"
              type="text"
              [(ngModel)]="storageValue"
              placeholder="Value (JSON)"
              class="demo-input w-full font-mono"
            />
          </div>
        </div>
        <div class="flex flex-wrap gap-4">
          <button type="button" (click)="storeData()" class="btn btn-primary flex-1">
            Save Secure
          </button>
          <button type="button" (click)="retrieveData()" class="btn btn-secondary flex-1">
            Load &amp; Decrypt
          </button>
        </div>
        <div class="flex flex-col sm:flex-row sm:items-end gap-4 pt-2">
          <div class="space-y-2 flex-1">
            <label for="sec-storage-passphrase">Encryption Passphrase (PBKDF2)</label>
            <input
              id="sec-storage-passphrase"
              type="password"
              [(ngModel)]="passphraseInput"
              placeholder="Enter passphrase to derive key..."
              class="demo-input w-full font-mono"
              data-testid="secure-storage-passphrase-input"
            />
          </div>
          <button
            type="button"
            (click)="initWithPassphrase()"
            class="btn btn-ghost border border-base-content/10"
            data-testid="secure-storage-init-passphrase"
          >
            Init with Passphrase
          </button>
        </div>
        <div class="flex gap-4">
          <button
            type="button"
            (click)="clearStorage()"
            class="btn btn-ghost text-error border border-error/10 hover:bg-error/10 flex-1"
          >
            Clear All
          </button>
        </div>
        @if (storageStatus(); as status) {
          <app-demo-status-banner
            [tone]="status.tone"
            [title]="status.title"
            [message]="status.message"
            [dismissible]="true"
            testId="secure-storage-status-banner"
            (dismiss)="storageStatus.set(null)"
          />
        }
      </div>
    </app-demo-card>
  `,
})
export class SecureStorageCardComponent {
  protected readonly demo = SECURITY_SNIPPETS.secureStorage;
  private readonly storageService = inject(SecureStorageService);
  private readonly logService = inject(SecurityDemoLogService, { optional: true });

  readonly storageKey = signal('user_preferences');
  readonly storageValue = signal('{"theme": "dark", "notifications": true}');
  readonly passphraseInput = signal('');
  readonly storageStatus = signal<StorageStatus | null>(null);
  readonly storageResult = computed(() => this.storageStatus()?.message ?? null);

  async storeData(): Promise<void> {
    let parsedValue: unknown;
    try {
      parsedValue = JSON.parse(this.storageValue());
    } catch (error: unknown) {
      const detail = extractErrorMessage(error, 'Input is not valid JSON.');
      this.storageStatus.set({
        tone: 'error',
        title: 'Invalid JSON value',
        message: `JSON parse error: ${detail}`,
      });
      this.logService?.log('Storage', `Failed to store: Invalid JSON format (${detail})`, 'error');
      return;
    }

    try {
      await this.storageService.set(this.storageKey(), parsedValue);
      this.storageStatus.set({
        tone: 'success',
        title: 'Value encrypted and stored',
        message: `Stored encrypted value for key: ${this.storageKey()}`,
      });
      this.logService?.log('Storage', `Encrypted and saved key: ${this.storageKey()}`, 'success');
    } catch (error: unknown) {
      const message = extractErrorMessage(error, 'Failed to encrypt and store value.');
      this.storageStatus.set({
        tone: 'error',
        title: 'Storage write failed',
        message,
      });
      this.logService?.log(
        'Storage',
        `Failed to store key ${this.storageKey()}: ${message}`,
        'error',
      );
    }
  }

  async retrieveData(): Promise<void> {
    try {
      const data = await this.storageService.get<unknown>(this.storageKey());
      if (data !== null) {
        this.storageStatus.set({
          tone: 'success',
          title: 'Value decrypted',
          message: `Retrieved: ${JSON.stringify(data)}`,
        });
        this.logService?.log(
          'Storage',
          `Successfully decrypted data for: ${this.storageKey()}`,
          'success',
        );
      } else {
        this.storageStatus.set({
          tone: 'warning',
          title: 'Key not found',
          message: `Key not found or decryption failed for: ${this.storageKey()}`,
        });
        this.logService?.log(
          'Storage',
          `Failed to retrieve or decrypt: ${this.storageKey()}`,
          'error',
        );
      }
    } catch (error: unknown) {
      const message = extractErrorMessage(error, 'Failed to retrieve and decrypt value.');
      this.storageStatus.set({
        tone: 'error',
        title: 'Decryption failed',
        message,
      });
      this.logService?.log(
        'Storage',
        `Failed to retrieve key ${this.storageKey()}: ${message}`,
        'error',
      );
    }
  }

  async initWithPassphrase(): Promise<void> {
    const passphrase = this.passphraseInput().trim();
    if (!passphrase) {
      this.storageStatus.set({
        tone: 'warning',
        title: 'Passphrase required',
        message: 'Enter a passphrase before initializing PBKDF2 key derivation.',
      });
      return;
    }

    try {
      await this.storageService.initWithPassphrase(passphrase);
      this.passphraseInput.set('');
      this.storageStatus.set({
        tone: 'success',
        title: 'Passphrase initialized',
        message: 'Storage initialized with PBKDF2 derived key.',
      });
      this.logService?.log('Storage', 'Derived stable encryption key from passphrase.', 'success');
    } catch (error: unknown) {
      const message = extractErrorMessage(error, 'Failed to initialize storage with passphrase.');
      this.storageStatus.set({
        tone: 'error',
        title: 'Passphrase initialization failed',
        message,
      });
      this.logService?.log('Storage', `Passphrase initialization failed: ${message}`, 'error');
    }
  }

  clearStorage(): void {
    this.storageService.clear();
    this.storageStatus.set({
      tone: 'info',
      title: 'Storage cleared',
      message: 'Storage cleared. All encrypted entries have been removed.',
    });
    this.logService?.log('Storage', 'All encrypted storage entries removed.', 'info');
  }
}
