import { DestroyRef, DOCUMENT, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions, NAVIGATOR } from '@angular-helpers/core';

interface WakeLockSentinelLike extends EventTarget {
  released: boolean;
  type: 'screen';
  release(): Promise<void>;
}

interface WakeLockNavigator {
  wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
}

export interface WakeLockRef {
  readonly active: Signal<boolean>;
  readonly error: Signal<string | null>;
  readonly isSupported: Signal<boolean>;
  request(): Promise<boolean>;
  release(): Promise<void>;
}

export function injectWakeLock(options?: InjectorOptions): WakeLockRef {
  return assertInjector(injectWakeLock, options?.injector, () => {
    const destroyRef = inject(DestroyRef);
    const platformId = inject(PLATFORM_ID);
    const nav = inject(NAVIGATOR) as unknown as WakeLockNavigator;

    const isBrowser = isPlatformBrowser(platformId);
    const doc = isBrowser ? inject(DOCUMENT, { optional: true }) : null;
    const supported = signal<boolean>(isBrowser && Boolean(nav && 'wakeLock' in nav));
    const active = signal<boolean>(false);
    const error = signal<string | null>(null);
    let sentinel: WakeLockSentinelLike | null = null;
    let disposed = false;
    let shouldReacquire = false;
    let pendingRequest: Promise<boolean> | null = null;

    const onRelease = (): void => {
      if (sentinel) {
        sentinel.removeEventListener('release', onRelease);
      }
      if (!disposed) active.set(false);
      sentinel = null;
    };

    const request = async (): Promise<boolean> => {
      if (disposed) return false;
      if (!supported()) {
        error.set('Screen Wake Lock API not supported');
        return false;
      }
      if (sentinel && !sentinel.released) return true;

      shouldReacquire = true;

      if (doc?.visibilityState === 'hidden') {
        error.set(null);
        return false;
      }

      if (pendingRequest) return pendingRequest;

      pendingRequest = (async (): Promise<boolean> => {
        try {
          const acquiredSentinel = await nav.wakeLock!.request('screen');
          if (disposed || !shouldReacquire) {
            if (!acquiredSentinel.released) {
              try {
                await acquiredSentinel.release();
              } catch {
                // Sentinel may already be released
              }
            }
            return false;
          }
          if (acquiredSentinel.released) {
            active.set(false);
            return false;
          }
          sentinel = acquiredSentinel;
          sentinel.addEventListener('release', onRelease);
          active.set(true);
          error.set(null);
          return true;
        } catch (err) {
          if (!disposed) error.set(err instanceof Error ? err.message : 'wakeLock.request failed');
          return false;
        } finally {
          pendingRequest = null;
        }
      })();

      return pendingRequest;
    };

    const release = async (): Promise<void> => {
      shouldReacquire = false;
      if (!sentinel || sentinel.released) return;
      try {
        await sentinel.release();
      } finally {
        onRelease();
      }
    };

    const onVisibilityChange = (): void => {
      if (
        !disposed &&
        shouldReacquire &&
        doc?.visibilityState === 'visible' &&
        (!sentinel || sentinel.released)
      ) {
        void request();
      }
    };

    if (isBrowser) {
      doc?.addEventListener('visibilitychange', onVisibilityChange);
      destroyRef.onDestroy(() => {
        disposed = true;
        shouldReacquire = false;
        doc?.removeEventListener('visibilitychange', onVisibilityChange);
        if (sentinel) {
          sentinel.removeEventListener('release', onRelease);
          if (!sentinel.released) {
            void sentinel.release();
          }
        }
        sentinel = null;
      });
    } else {
      destroyRef.onDestroy(() => {
        disposed = true;
        shouldReacquire = false;
        sentinel = null;
      });
    }

    return {
      active: active.asReadonly(),
      error: error.asReadonly(),
      isSupported: supported.asReadonly(),
      request,
      release,
    };
  });
}
