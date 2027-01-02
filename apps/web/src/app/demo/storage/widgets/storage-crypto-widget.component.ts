import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  PLATFORM_ID,
  inject,
  input,
  type OnInit,
  signal,
} from '@angular/core';
import { FormField, form, required } from '@angular/forms/signals';
import { WorkerStorageTransport } from '@angular-helpers/storage/transports';
import { createAsyncAction, extractErrorMessage } from '../../shared/demo-async-action';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { DemoStatusBannerComponent } from '../../shared/demo-status-banner.component';
import { startFpsTracker } from '../storage-fps-tracker';
import { STORAGE_SNIPPETS } from '../storage.snippets';

export interface StorageCryptoRpcEvent {
  readonly type: 'sent' | 'received' | 'error';
  readonly payload: Record<string, unknown>;
  readonly latencyMs?: number;
}

export const STORAGE_DEMO_CRYPTO_OPTIONS = {
  encrypt: true,
  passphrase: 'ah-storage-demo-aes-gcm-key',
} as const;

function formatCiphertextPreview(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length <= 28) {
    return trimmed;
  }
  return `${trimmed.slice(0, 18)}...${trimmed.slice(-6)}`;
}

async function readStoredCiphertextPreview(key: string): Promise<string | null> {
  if (typeof indexedDB === 'undefined') {
    return null;
  }

  let db: IDBDatabase | null = null;
  try {
    db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('ah_db');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    if (!db.objectStoreNames.contains('kv')) {
      return null;
    }

    const rawValue = await new Promise<unknown>((resolve, reject) => {
      const transaction = db!.transaction('kv', 'readonly');
      const store = transaction.objectStore('kv');
      const request = store.get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    return typeof rawValue === 'string' && rawValue.length > 0
      ? formatCiphertextPreview(rawValue)
      : null;
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

export class StorageCryptoState {
  readonly cryptoModel = signal('');
  readonly cryptoForm = form(this.cryptoModel, (p) => {
    required(p);
  });
  readonly isEncrypted = signal<boolean>(false);
  readonly ciphertextPreview = signal<string | null>(null);
  readonly cryptoAction = createAsyncAction<void>();
  readonly pendingCryptoOp = signal<'encrypt' | 'decrypt' | null>(null);
  readonly lastCryptoOp = signal<'encrypt' | 'decrypt' | null>(null);

  constructor(
    private readonly workerTransport: WorkerStorageTransport,
    private readonly onRpcEvent?: (event: StorageCryptoRpcEvent) => void,
  ) {}

  async onEncrypt(): Promise<void> {
    const text = this.cryptoModel();
    if (!text || this.cryptoAction.isPending()) return;

    const start = performance.now();
    const requestId = Math.random().toString(36).substring(2, 9);
    this.pendingCryptoOp.set('encrypt');
    this.lastCryptoOp.set('encrypt');

    this.onRpcEvent?.({
      type: 'sent',
      payload: {
        type: 'write',
        requestId,
        key: 'secure_msg',
        payload: text,
        options: { useToon: false, encrypt: true },
      },
    });

    try {
      await this.cryptoAction.run(async () => {
        try {
          await this.workerTransport.write('secure_msg', text, STORAGE_DEMO_CRYPTO_OPTIONS);
          const latencyMs = Math.round(performance.now() - start);
          const storedPreview = await readStoredCiphertextPreview('secure_msg');
          this.ciphertextPreview.set(
            storedPreview ?? `v2:•••••••••••• (${text.length} chars encrypted)`,
          );
          this.isEncrypted.set(true);
          this.onRpcEvent?.({
            type: 'received',
            latencyMs,
            payload: {
              type: 'response',
              requestId,
              status: 'success',
              encrypted: true,
            },
          });
        } catch (error: unknown) {
          const message = extractErrorMessage(error, 'Worker write runtime error');
          this.onRpcEvent?.({
            type: 'error',
            payload: {
              type: 'error',
              requestId,
              error: message,
            },
          });
          throw new Error(message);
        }
      });
    } finally {
      this.pendingCryptoOp.set(null);
    }
  }

  async onDecrypt(): Promise<void> {
    if (this.cryptoAction.isPending()) return;

    const start = performance.now();
    const requestId = Math.random().toString(36).substring(2, 9);
    this.pendingCryptoOp.set('decrypt');
    this.lastCryptoOp.set('decrypt');

    this.onRpcEvent?.({
      type: 'sent',
      payload: {
        type: 'read',
        requestId,
        key: 'secure_msg',
        options: { encrypt: true },
      },
    });

    try {
      await this.cryptoAction.run(async () => {
        try {
          const result = await this.workerTransport.read('secure_msg', STORAGE_DEMO_CRYPTO_OPTIONS);
          const latencyMs = Math.round(performance.now() - start);
          this.cryptoModel.set(typeof result === 'string' ? result : JSON.stringify(result));
          this.isEncrypted.set(false);
          this.ciphertextPreview.set(null);
          this.onRpcEvent?.({
            type: 'received',
            latencyMs,
            payload: {
              type: 'response',
              requestId,
              status: 'success',
              payload: result,
            },
          });
        } catch (error: unknown) {
          const message = extractErrorMessage(error, 'Worker read runtime error');
          this.onRpcEvent?.({
            type: 'error',
            payload: {
              type: 'error',
              requestId,
              error: message,
            },
          });
          throw new Error(message);
        }
      });
    } finally {
      this.pendingCryptoOp.set(null);
    }
  }

  async retryLastCryptoOp(): Promise<void> {
    if (this.lastCryptoOp() === 'decrypt') {
      await this.onDecrypt();
    } else {
      await this.onEncrypt();
    }
  }
}

@Component({
  selector: 'app-storage-crypto-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormField, DemoCardComponent, DemoStatusBannerComponent],
  host: { class: 'demo-surface block' },
  template: `
    <app-demo-card [demo]="demo">
      <div class="flex flex-col gap-3 flex-1">
        <div>
          <div class="form-control mb-2.5">
            <div class="flex items-center justify-between gap-2 mb-1.5">
              @if (current().isEncrypted()) {
                <span class="label text-xs font-bold text-base-content/80 p-0"
                  >Message to Process</span
                >
                <span
                  class="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success/15 px-2.5 py-0.5 text-[11px] font-semibold text-success"
                  data-testid="crypto-encrypted-badge"
                  role="status"
                  aria-live="polite"
                >
                  <span class="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true"></span>
                  Encrypted (AES-GCM)
                </span>
              } @else {
                <label class="label text-xs font-bold text-base-content/80 p-0" for="crypto-input"
                  >Message to Process</label
                >
              }
            </div>

            @if (current().isEncrypted()) {
              <div
                class="rounded-xl border border-base-content/15 bg-base-200/80 p-3 min-h-20 sm:min-h-24 flex flex-col justify-center gap-1.5"
                data-testid="crypto-ciphertext-preview"
              >
                <div class="flex items-center gap-2 min-w-0">
                  <svg
                    class="h-3.5 w-3.5 shrink-0 text-text-muted"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path
                      d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                  <code class="truncate font-mono text-xs text-base-content">
                    AES-GCM · {{ current().ciphertextPreview() }}
                  </code>
                </div>
                <p class="m-0 text-[11px] text-text-muted">Stored encrypted in IndexedDB</p>
              </div>
            } @else {
              <textarea
                id="crypto-input"
                class="textarea textarea-bordered h-20 sm:h-24 font-mono text-xs sm:text-sm focus:border-border-control-primary w-full"
                placeholder="Type anything to encrypt..."
                [formField]="current().cryptoForm"
              ></textarea>
            }
          </div>

          <div
            class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-base-content/5 border border-base-content/10"
          >
            <div class="flex items-center gap-2 min-w-0">
              <div
                class="w-4 h-4 rounded-full border-2 border-primary/30 border-t-primary animate-spin shrink-0"
                aria-hidden="true"
              ></div>
              <span class="text-xs font-bold text-base-content whitespace-nowrap"
                >Fluency Demonstrator</span
              >
            </div>
            <span
              class="text-[11px] font-mono text-success whitespace-nowrap shrink-0"
              data-testid="crypto-fps-readout"
            >
              <span class="hidden sm:inline">Main thread unblocked (</span
              >{{ effectiveFps() }} FPS<span class="hidden sm:inline">)</span>
            </span>
          </div>
        </div>

        <div class="flex flex-col gap-3">
          @if (current().cryptoAction.isError() && current().cryptoAction.error(); as cryptoErr) {
            <app-demo-status-banner
              tone="error"
              title="Worker Crypto Error"
              [message]="cryptoErr"
              [dismissible]="true"
              retryLabel="Retry"
              [retryDisabled]="current().cryptoAction.isPending()"
              testId="crypto-error-banner"
              (retry)="current().retryLastCryptoOp()"
              (dismiss)="current().cryptoAction.reset()"
            />
          }

          <div class="flex flex-wrap gap-3">
            <button
              type="button"
              class="btn btn-primary"
              data-testid="crypto-encrypt-btn"
              (click)="current().onEncrypt()"
              [disabled]="current().cryptoForm().invalid() || current().cryptoAction.isPending()"
            >
              @if (current().pendingCryptoOp() === 'encrypt') {
                <span
                  class="loading loading-spinner loading-xs motion-reduce:animate-none"
                  aria-hidden="true"
                ></span>
                Encrypting...
              } @else {
                🔐 Encrypt in Worker
              }
            </button>
            <button
              type="button"
              class="btn btn-outline"
              data-testid="crypto-decrypt-btn"
              (click)="current().onDecrypt()"
              [disabled]="!current().isEncrypted() || current().cryptoAction.isPending()"
            >
              @if (current().pendingCryptoOp() === 'decrypt') {
                <span
                  class="loading loading-spinner loading-xs motion-reduce:animate-none"
                  aria-hidden="true"
                ></span>
                Decrypting...
              } @else {
                🔓 Decrypt Message
              }
            </button>
          </div>
        </div>
      </div>
    </app-demo-card>
  `,
})
export class StorageCryptoWidgetComponent implements OnInit {
  protected readonly demo = STORAGE_SNIPPETS.crypto;
  private readonly workerTransport = inject(WorkerStorageTransport);
  private readonly hostEl = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly state = input<StorageCryptoState | undefined>(undefined);
  readonly fps = input<number | undefined>(undefined);

  private readonly measuredFps = signal<number>(60);
  protected readonly effectiveFps = computed(() => this.fps() ?? this.measuredFps());

  private readonly fallbackState = new StorageCryptoState(this.workerTransport);

  private readonly preHydrationMessage = this.isBrowser
    ? (this.hostEl.nativeElement.querySelector<HTMLTextAreaElement>('#crypto-input')?.value ?? '')
    : '';

  constructor() {
    if (this.isBrowser) {
      let stopFpsTracker: (() => void) | null = null;
      this.destroyRef.onDestroy(() => {
        stopFpsTracker?.();
        stopFpsTracker = null;
      });

      effect(() => {
        if (this.fps() === undefined) {
          if (!stopFpsTracker) {
            stopFpsTracker = startFpsTracker((value) => this.measuredFps.set(value));
          }
        } else if (stopFpsTracker) {
          stopFpsTracker();
          stopFpsTracker = null;
        }
      });
    }
  }

  ngOnInit(): void {
    if (this.preHydrationMessage && !this.current().cryptoModel()) {
      this.current().cryptoModel.set(this.preHydrationMessage);
    }
  }

  protected current(): StorageCryptoState {
    return this.state() ?? this.fallbackState;
  }
}
