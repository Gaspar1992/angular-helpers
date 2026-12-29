import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import { type CopyStatus, SensitiveClipboardService } from '@angular-helpers/security';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { SECURITY_SNIPPETS } from '../../security/security.snippets';
import { SecurityDemoLogService } from '../../security/shared/security-demo-log.service';

type ClipboardDemoStatus = 'idle' | 'copying' | 'cancelled' | CopyStatus;

const CLIPBOARD_STATUS_CLASSES: Record<ClipboardDemoStatus, string> = {
  idle: 'text-base-content',
  copying: 'text-info',
  copied: 'text-success',
  cleared: 'text-success',
  changed: 'text-warning',
  'read-denied': 'text-warning',
  cancelled: 'text-warning',
  error: 'text-error',
};

@Component({
  selector: 'app-security-sensitive-clipboard-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, DemoCardComponent],
  host: { class: 'demo-surface block' },
  template: `
    <app-demo-card [demo]="demo" cardClass="svc-card" data-testid="clipboard-card">
      <ng-container demo-badges>
        <span class="badge badge-outline border-success/30 text-success font-bold">auto-clear</span>
      </ng-container>

      <div class="space-y-6">
        <div class="space-y-2">
          <label for="clipboard-secret-input">Secret Value</label>
          <input
            id="clipboard-secret-input"
            type="text"
            [(ngModel)]="clipboardInput"
            placeholder="Enter password to copy..."
            class="demo-input w-full font-mono"
            data-testid="clipboard-input"
          />
        </div>

        <div class="flex flex-wrap gap-4">
          <button
            type="button"
            class="btn btn-primary font-black flex-1 shadow-lg"
            (click)="copySensitive(3000)"
            [disabled]="!clipboardInput() || clipboardStatus() === 'copying'"
            data-testid="clipboard-copy-3s"
          >
            Copy (3s Delay)
          </button>
          <button
            type="button"
            class="btn btn-secondary font-bold flex-1"
            (click)="cancelClipboard()"
            [disabled]="!clipboardClearPending()"
            data-testid="clipboard-cancel"
          >
            Abort Clear
          </button>
        </div>
      </div>

      <div class="mt-8 svc-result flex items-center justify-between">
        <span class="kv-key">Status</span>
        <span
          class="text-xs font-mono font-black uppercase tracking-widest"
          [class]="clipboardStatusClass()"
          data-testid="clipboard-status"
          >{{ clipboardStatusLabel() }}</span
        >
      </div>
    </app-demo-card>
  `,
})
export class SensitiveClipboardCardComponent {
  protected readonly demo = SECURITY_SNIPPETS.sensitiveClipboard;
  private readonly sensitiveClipboard = inject(SensitiveClipboardService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly logService = inject(SecurityDemoLogService, { optional: true });

  readonly clipboardInput = signal('');
  readonly clipboardStatus = signal<ClipboardDemoStatus>('idle');
  readonly clipboardClearPending = signal(false);
  private readonly clipboardClearDelayMs = signal(3000);
  private clipboardSub: Subscription | null = null;

  readonly clipboardStatusClass = computed(() => CLIPBOARD_STATUS_CLASSES[this.clipboardStatus()]);
  readonly clipboardStatusLabel = computed(() => {
    const status = this.clipboardStatus();
    if (status === 'copied' && this.clipboardClearPending()) {
      return `copied — clearing in ${this.clipboardClearDelayMs()}ms`;
    }
    return status;
  });

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.clipboardSub?.unsubscribe();
      this.clipboardSub = null;
    });
  }

  copySensitive(clearAfterMs: number): void {
    const value = this.clipboardInput();
    if (!value) return;

    this.clipboardSub?.unsubscribe();
    this.clipboardSub = null;
    this.clipboardClearDelayMs.set(clearAfterMs);
    this.clipboardClearPending.set(false);
    this.clipboardStatus.set('copying');

    const sub = this.sensitiveClipboard.copy$(value, { clearAfterMs }).subscribe({
      next: (status) => {
        this.clipboardStatus.set(status);
        if (status === 'copied') {
          this.clipboardClearPending.set(clearAfterMs > 0);
          this.logService?.log('Clipboard', `copied, auto-clear ${clearAfterMs}ms`, 'success', {
            maxEntries: 25,
            isoTime: true,
          });
        } else {
          this.clipboardClearPending.set(false);
          const logType = status === 'cleared' ? 'success' : status === 'error' ? 'error' : 'info';
          this.logService?.log('Clipboard', `status: ${status}`, logType, {
            maxEntries: 25,
            isoTime: true,
          });
        }
      },
      error: (err: unknown) => {
        this.clipboardSub = null;
        this.clipboardClearPending.set(false);
        this.clipboardStatus.set('error');
        this.logService?.log(
          'Clipboard',
          `error: ${err instanceof Error ? err.message : String(err)}`,
          'error',
          { maxEntries: 25, isoTime: true },
        );
      },
      complete: () => {
        this.clipboardSub = null;
        this.clipboardClearPending.set(false);
      },
    });

    if (!sub.closed) {
      this.clipboardSub = sub;
    }
  }

  cancelClipboard(): void {
    if (!this.clipboardClearPending()) return;
    this.clipboardSub?.unsubscribe();
    this.clipboardSub = null;
    this.clipboardClearPending.set(false);
    this.clipboardStatus.set('cancelled');
    this.logService?.log('Clipboard', 'pending clear cancelled', 'info', {
      maxEntries: 25,
      isoTime: true,
    });
  }
}
