import { isPlatformBrowser } from '@angular/common';
import {
  Component,
  ElementRef,
  PLATFORM_ID,
  inject,
  input,
  type OnInit,
  output,
  signal,
} from '@angular/core';
import { FormField, form, required } from '@angular/forms/signals';
import { WorkerStorageTransport } from '@angular-helpers/storage/transports';
import { createAsyncAction, extractErrorMessage } from '../../shared/demo-async-action';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { DemoStatusBannerComponent } from '../../shared/demo-status-banner.component';
import { STORAGE_SNIPPETS } from '../storage.snippets';

export interface StorageCryptoRpcEvent {
  readonly type: 'sent' | 'received' | 'error';
  readonly payload: Record<string, unknown>;
  readonly latencyMs?: number;
}

export class StorageCryptoState {
  readonly cryptoModel = signal('');
  readonly cryptoForm = form(this.cryptoModel, (p) => {
    required(p);
  });
  readonly isEncrypted = signal<boolean>(false);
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
        options: { useToon: false },
      },
    });

    try {
      await this.cryptoAction.run(async () => {
        try {
          await this.workerTransport.write('secure_msg', text);
          const latencyMs = Math.round(performance.now() - start);
          this.isEncrypted.set(true);
          this.onRpcEvent?.({
            type: 'received',
            latencyMs,
            payload: {
              type: 'response',
              requestId,
              status: 'success',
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
      },
    });

    try {
      await this.cryptoAction.run(async () => {
        try {
          const result = await this.workerTransport.read('secure_msg');
          const latencyMs = Math.round(performance.now() - start);
          this.cryptoModel.set(typeof result === 'string' ? result : JSON.stringify(result));
          this.isEncrypted.set(false);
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
  imports: [FormField, DemoCardComponent, DemoStatusBannerComponent],
  host: { class: 'demo-surface block' },
  template: `
    <app-demo-card [demo]="demo">
      <div class="flex flex-col gap-3 flex-1">
        <div>
          <div class="form-control mb-2.5">
            <label class="label text-xs font-bold text-base-content/80 mb-1" for="crypto-input"
              >Message to Process</label
            >
            <textarea
              id="crypto-input"
              class="textarea textarea-bordered h-20 sm:h-24 font-mono text-xs sm:text-sm focus:border-primary/50 w-full"
              placeholder="Type anything to encrypt..."
              [formField]="current().cryptoForm"
            ></textarea>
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
            <span class="text-[11px] font-mono text-success whitespace-nowrap shrink-0">
              <span class="hidden sm:inline">Main thread unblocked (</span>{{ fps() }} FPS<span
                class="hidden sm:inline"
                >)</span
              >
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
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly state = input<StorageCryptoState | undefined>(undefined);
  readonly fps = input<number>(60);
  readonly rpcEvent = output<StorageCryptoRpcEvent>();

  private readonly fallbackState = new StorageCryptoState(this.workerTransport, (event) =>
    this.rpcEvent.emit(event),
  );

  private readonly preHydrationMessage = this.isBrowser
    ? (this.hostEl.nativeElement.querySelector<HTMLTextAreaElement>('#crypto-input')?.value ?? '')
    : '';

  ngOnInit(): void {
    if (this.preHydrationMessage && !this.current().cryptoModel()) {
      this.current().cryptoModel.set(this.preHydrationMessage);
    }
  }

  protected current(): StorageCryptoState {
    return this.state() ?? this.fallbackState;
  }
}
