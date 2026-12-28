import { DestroyRef, DOCUMENT, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions, NAVIGATOR } from '@angular-helpers/core';
import { legacyCopyText } from '../utils/legacy-clipboard';

export interface ClipboardOptions extends InjectorOptions {
  /** Duration in milliseconds before `copied` automatically resets to `false`. Defaults to `1500`. */
  copiedDuring?: number;
  /** Fall back to `document.execCommand('copy')` when `navigator.clipboard` is unavailable. Defaults to `false`. */
  legacy?: boolean;
  /** Listen to `copy` and `cut` events on `DOCUMENT` to keep `text` in sync. Defaults to `false`. */
  read?: boolean;
}

export interface ClipboardRef {
  /** Last text successfully read from or written to the clipboard, or `null`. */
  readonly text: Signal<string | null>;
  /** Last error message from a read/write attempt, or `null`. */
  readonly error: Signal<string | null>;
  /** True when a read/write is in flight. */
  readonly busy: Signal<boolean>;
  /** True right after `writeText` succeeds, automatically resetting after `copiedDuring` ms. */
  readonly copied: Signal<boolean>;
  /** True when the Clipboard API (or legacy fallback in a browser) is available in the current environment. */
  readonly isSupported: Signal<boolean>;
  writeText(value: string): Promise<boolean>;
  readText(): Promise<string | null>;
}

const DEFAULT_COPIED_DURING = 1500;

export function injectClipboard(options?: ClipboardOptions): ClipboardRef {
  return assertInjector(injectClipboard, options?.injector, () => {
    const destroyRef = inject(DestroyRef);
    const platformId = inject(PLATFORM_ID);
    const nav = inject(NAVIGATOR);
    const doc = inject(DOCUMENT);
    const isBrowser = isPlatformBrowser(platformId);

    const copiedDuring = options?.copiedDuring ?? DEFAULT_COPIED_DURING;
    const legacy = options?.legacy ?? false;
    const read = options?.read ?? false;

    const hasClipboardApi = (): boolean => isBrowser && Boolean(nav && nav.clipboard);
    const supported = signal<boolean>(isBrowser && (Boolean(nav && nav.clipboard) || legacy));
    const text = signal<string | null>(null);
    const error = signal<string | null>(null);
    const busy = signal<boolean>(false);
    const copied = signal<boolean>(false);
    let disposed = false;
    let resetTimer: ReturnType<typeof setTimeout> | null = null;

    const clearResetTimer = (): void => {
      if (resetTimer !== null) {
        clearTimeout(resetTimer);
        resetTimer = null;
      }
    };

    const scheduleCopiedReset = (): void => {
      clearResetTimer();
      copied.set(true);
      resetTimer = setTimeout(
        () => {
          resetTimer = null;
          if (!disposed) {
            copied.set(false);
          }
        },
        Math.max(0, copiedDuring),
      );
    };

    const onCopyOrCut = (): void => {
      if (disposed) return;
      if (hasClipboardApi()) {
        void nav.clipboard
          .readText()
          .then((value) => {
            if (!disposed) {
              text.set(value);
            }
          })
          .catch(() => {
            if (!disposed) {
              const selected = doc?.getSelection?.()?.toString();
              if (selected !== undefined) {
                text.set(selected);
              }
            }
          });
      } else {
        const selected = doc?.getSelection?.()?.toString() ?? '';
        text.set(selected);
      }
    };

    if (isBrowser && read && doc) {
      doc.addEventListener('copy', onCopyOrCut);
      doc.addEventListener('cut', onCopyOrCut);
    }

    destroyRef.onDestroy(() => {
      disposed = true;
      clearResetTimer();
      if (isBrowser && read && doc) {
        doc.removeEventListener('copy', onCopyOrCut);
        doc.removeEventListener('cut', onCopyOrCut);
      }
    });

    const writeText = async (value: string): Promise<boolean> => {
      if (!supported() || disposed) {
        error.set('Clipboard API not supported');
        return false;
      }
      busy.set(true);
      try {
        if (hasClipboardApi()) {
          await nav.clipboard.writeText(value);
        } else if (legacy) {
          const ok = legacyCopyText(doc, value);
          if (!ok) {
            if (!disposed) {
              error.set('Legacy clipboard copy failed');
            }
            return false;
          }
        } else {
          if (!disposed) {
            error.set('Clipboard API not supported');
          }
          return false;
        }

        if (!disposed) {
          text.set(value);
          error.set(null);
          scheduleCopiedReset();
        }
        return true;
      } catch (err) {
        if (!disposed) error.set(err instanceof Error ? err.message : 'writeText failed');
        return false;
      } finally {
        if (!disposed) busy.set(false);
      }
    };

    const readText = async (): Promise<string | null> => {
      if (!hasClipboardApi() || disposed) {
        error.set('Clipboard API not supported');
        return null;
      }
      busy.set(true);
      try {
        const value = await nav.clipboard.readText();
        if (!disposed) {
          text.set(value);
          error.set(null);
        }
        return value;
      } catch (err) {
        if (!disposed) error.set(err instanceof Error ? err.message : 'readText failed');
        return null;
      } finally {
        if (!disposed) busy.set(false);
      }
    };

    return {
      text: text.asReadonly(),
      error: error.asReadonly(),
      busy: busy.asReadonly(),
      copied: copied.asReadonly(),
      isSupported: supported.asReadonly(),
      writeText,
      readText,
    };
  });
}
