import { DestroyRef, inject, signal, type Signal } from '@angular/core';
import { type Subscription } from 'rxjs';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import {
  SensitiveClipboardService,
  type CopyStatus,
  type SensitiveCopyOptions,
} from '../services/sensitive-clipboard.service';

export type SensitiveClipboardStatus = 'idle' | CopyStatus;

export interface SensitiveClipboardRef {
  /** Current lifecycle status of the most recent copy/clear operation. */
  readonly status: Signal<SensitiveClipboardStatus>;
  /** `true` when the Async Clipboard API is available in the current environment. */
  readonly isSupported: Signal<boolean>;
  /** `true` while a clipboard write or clear operation is actively in flight. */
  readonly busy: Signal<boolean>;
  /**
   * Copies sensitive text to the clipboard and schedules automatic verified clearing.
   * Resolves to `true` once copied, or `false` when unsupported or writing fails.
   */
  copy: (text: string, options?: SensitiveCopyOptions) => Promise<boolean>;
  /** Cancels any pending auto-clear timer without modifying the clipboard. */
  cancelPendingClear: () => void;
  /** Forcefully clears the clipboard and cancels any pending auto-clear timer. */
  clear: () => Promise<void>;
}

/**
 * Signal-first injection primitive for {@link SensitiveClipboardService}.
 *
 * Uses the provided {@link SensitiveClipboardService} when registered via
 * `provideSecurity(withSensitiveClipboard())`, or creates a scoped fallback instance
 * in the current injection context. Pending auto-clear timers are automatically
 * cancelled when the owning injector is destroyed.
 */
export function injectSensitiveClipboard(options?: InjectorOptions): SensitiveClipboardRef {
  return assertInjector(injectSensitiveClipboard, options?.injector, () => {
    const service =
      inject(SensitiveClipboardService, { optional: true }) ?? new SensitiveClipboardService();
    const destroyRef = inject(DestroyRef);

    const status = signal<SensitiveClipboardStatus>('idle');
    const isSupported = signal<boolean>(service.isSupported());
    const busy = signal<boolean>(false);

    let disposed = false;
    let activeSubscription: Subscription | null = null;
    let resolvePendingCopy: ((copied: boolean) => void) | null = null;

    const cleanupActiveCopy = (): void => {
      if (activeSubscription) {
        activeSubscription.unsubscribe();
        activeSubscription = null;
      }
      if (resolvePendingCopy) {
        const resolve = resolvePendingCopy;
        resolvePendingCopy = null;
        resolve(false);
      }
    };

    destroyRef.onDestroy(() => {
      disposed = true;
      cleanupActiveCopy();
    });

    const copy = (text: string, copyOptions?: SensitiveCopyOptions): Promise<boolean> => {
      cleanupActiveCopy();

      if (disposed || !service.isSupported()) {
        if (!disposed) {
          status.set('error');
        }
        return Promise.resolve(false);
      }

      busy.set(true);

      return new Promise<boolean>((resolve) => {
        let settled = false;
        const settle = (value: boolean): void => {
          if (settled) return;
          settled = true;
          if (resolvePendingCopy === settle) {
            resolvePendingCopy = null;
          }
          resolve(value);
        };
        resolvePendingCopy = settle;

        activeSubscription = service.copy$(text, copyOptions).subscribe({
          next: (nextStatus) => {
            if (disposed) return;
            status.set(nextStatus);
            if (nextStatus === 'copied') {
              busy.set(false);
              settle(true);
            } else if (nextStatus === 'error') {
              busy.set(false);
              settle(false);
            }
          },
          error: () => {
            if (!disposed) {
              status.set('error');
              busy.set(false);
            }
            activeSubscription = null;
            settle(false);
          },
          complete: () => {
            if (!disposed) {
              busy.set(false);
            }
            activeSubscription = null;
            settle(false);
          },
        });
      });
    };

    const cancelPendingClear = (): void => {
      cleanupActiveCopy();
      service.cancelPendingClear();
      if (!disposed) {
        busy.set(false);
      }
    };

    const clear = async (): Promise<void> => {
      cleanupActiveCopy();
      if (disposed || !service.isSupported()) {
        return;
      }
      busy.set(true);
      try {
        await service.clear();
        if (!disposed) {
          status.set('cleared');
        }
      } finally {
        if (!disposed) {
          busy.set(false);
        }
      }
    };

    return {
      status: status.asReadonly(),
      isSupported: isSupported.asReadonly(),
      busy: busy.asReadonly(),
      copy,
      cancelPendingClear,
      clear,
    };
  });
}
