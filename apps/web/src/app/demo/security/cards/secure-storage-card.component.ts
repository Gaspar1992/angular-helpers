import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SecureStorageService } from '@angular-helpers/security';
import { DemoCardComponent } from '../../shared/demo-card.component';
import {
  DemoStatusBannerComponent,
  type DemoBannerTone,
} from '../../shared/demo-status-banner.component';
import { SECURITY_SNIPPETS } from '../security.snippets';
import { SecurityDemoLogService } from '../shared/security-demo-log.service';

@Component({
  selector: 'app-security-secure-storage-card',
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
        <div class="flex gap-4">
          <button
            type="button"
            (click)="initWithPassphrase()"
            class="btn btn-ghost border border-base-content/10 flex-1"
          >
            Init with Pass
          </button>
          <button
            type="button"
            (click)="clearStorage()"
            class="btn btn-ghost text-error border border-error/10 hover:bg-error/10 flex-1"
          >
            Clear All
          </button>
        </div>
        <app-demo-status-banner
          [tone]="storageStatus()?.tone ?? 'info'"
          [message]="storageStatus()?.message ?? ''"
          testId="secure-storage-status-banner"
        />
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
  readonly storageStatus = signal<{ tone: DemoBannerTone; message: string } | null>(null);
  readonly storageResult = computed(() => this.storageStatus()?.message ?? null);

  async storeData(): Promise<void> {
    try {
      const value: unknown = JSON.parse(this.storageValue());
      await this.storageService.set(this.storageKey(), value);
      this.storageStatus.set({
        tone: 'success',
        message: `Stored encrypted value for key: ${this.storageKey()}`,
      });
      this.logService?.log('Storage', `Encrypted and saved key: ${this.storageKey()}`, 'success');
    } catch {
      this.storageStatus.set({
        tone: 'error',
        message: 'Invalid JSON value',
      });
      this.logService?.log('Storage', 'Failed to store: Invalid JSON format', 'error');
    }
  }

  async retrieveData(): Promise<void> {
    const data = await this.storageService.get<unknown>(this.storageKey());
    if (data !== null) {
      this.storageStatus.set({
        tone: 'success',
        message: `Retrieved: ${JSON.stringify(data)}`,
      });
      this.logService?.log(
        'Storage',
        `Successfully decrypted data for: ${this.storageKey()}`,
        'success',
      );
    } else {
      this.storageStatus.set({
        tone: 'error',
        message: 'Key not found or decryption failed',
      });
      this.logService?.log(
        'Storage',
        `Failed to retrieve or decrypt: ${this.storageKey()}`,
        'error',
      );
    }
  }

  async initWithPassphrase(): Promise<void> {
    const pass = prompt('Enter a passphrase for storage encryption:');
    if (pass) {
      await this.storageService.initWithPassphrase(pass);
      this.storageStatus.set({
        tone: 'success',
        message: 'Storage initialized with PBKDF2 derived key',
      });
      this.logService?.log('Storage', 'Derived stable encryption key from passphrase.', 'success');
    }
  }

  clearStorage(): void {
    this.storageService.clear();
    this.storageStatus.set({
      tone: 'success',
      message: 'Storage cleared',
    });
    this.logService?.log('Storage', 'All encrypted storage entries removed.', 'info');
  }
}
