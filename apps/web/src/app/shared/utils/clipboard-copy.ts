import { DestroyRef, computed, inject, signal, type Signal } from '@angular/core';
import { injectClipboard, LiveAnnouncerService } from '@angular-helpers/browser-web-apis';

const DEFAULT_RESET_MS = 2000;
const DEFAULT_COPY_KEY = '__default__';

export interface ClipboardCopyOptions {
  readonly resetMs?: number | (() => number);
  readonly legacy?: boolean;
}

export interface ClipboardCopyRequest {
  readonly text: string;
  readonly key?: string;
  readonly successAnnouncement?: string | null;
  readonly failureAnnouncement?: string | null;
  readonly onSuccess?: () => void;
}

export interface ClipboardCopyState {
  readonly copied: Signal<boolean>;
  readonly copyFailed: Signal<boolean>;
  readonly copiedKey: Signal<string | null>;
  readonly failedKey: Signal<string | null>;
  copy(request: ClipboardCopyRequest): Promise<boolean>;
  reset(): void;
}

/**
 * Injection-context helper that manages clipboard copy state, keyed or boolean feedback,
 * timeout resets, live-region announcements, clipboard support checks, and destroy cleanup.
 */
export function injectClipboardCopy(options: ClipboardCopyOptions = {}): ClipboardCopyState {
  const clipboard = options.legacy ? injectClipboard({ legacy: true }) : injectClipboard();
  const liveAnnouncer = inject(LiveAnnouncerService);
  const destroyRef = inject(DestroyRef);

  const copiedKey = signal<string | null>(null);
  const failedKey = signal<string | null>(null);
  const copied = computed(() => copiedKey() !== null);
  const copyFailed = computed(() => failedKey() !== null);

  let copyResetTimer: ReturnType<typeof setTimeout> | null = null;
  let failureResetTimer: ReturnType<typeof setTimeout> | null = null;
  let isDestroyed = false;

  const resolveResetMs = (): number => {
    const raw =
      typeof options.resetMs === 'function'
        ? options.resetMs()
        : (options.resetMs ?? DEFAULT_RESET_MS);
    return Math.max(0, raw);
  };

  const clearCopyResetTimer = (): void => {
    if (copyResetTimer !== null) {
      clearTimeout(copyResetTimer);
      copyResetTimer = null;
    }
  };

  const clearFailureResetTimer = (): void => {
    if (failureResetTimer !== null) {
      clearTimeout(failureResetTimer);
      failureResetTimer = null;
    }
  };

  const reset = (): void => {
    clearCopyResetTimer();
    clearFailureResetTimer();
    copiedKey.set(null);
    failedKey.set(null);
  };

  destroyRef.onDestroy(() => {
    isDestroyed = true;
    clearCopyResetTimer();
    clearFailureResetTimer();
  });

  const copy = async (request: ClipboardCopyRequest): Promise<boolean> => {
    if (isDestroyed) {
      return false;
    }
    if (typeof clipboard.isSupported === 'function' && !clipboard.isSupported()) {
      return false;
    }

    let ok = false;
    try {
      ok = await clipboard.writeText(request.text);
    } catch {
      ok = false;
    }

    if (isDestroyed) {
      return false;
    }

    const key = request.key ?? DEFAULT_COPY_KEY;

    if (ok) {
      clearFailureResetTimer();
      failedKey.set(null);
      clearCopyResetTimer();
      copiedKey.set(key);

      request.onSuccess?.();

      if (request.successAnnouncement) {
        liveAnnouncer.announce(request.successAnnouncement);
      }

      copyResetTimer = setTimeout(() => {
        copyResetTimer = null;
        if (!isDestroyed) {
          copiedKey.set(null);
        }
      }, resolveResetMs());

      return true;
    }

    clearCopyResetTimer();
    copiedKey.set(null);
    clearFailureResetTimer();
    failedKey.set(key);

    if (request.failureAnnouncement) {
      liveAnnouncer.announce(request.failureAnnouncement);
    }

    failureResetTimer = setTimeout(() => {
      failureResetTimer = null;
      if (!isDestroyed) {
        failedKey.set(null);
      }
    }, resolveResetMs());

    return false;
  };

  return {
    copied,
    copyFailed,
    copiedKey: copiedKey.asReadonly(),
    failedKey: failedKey.asReadonly(),
    copy,
    reset,
  };
}
