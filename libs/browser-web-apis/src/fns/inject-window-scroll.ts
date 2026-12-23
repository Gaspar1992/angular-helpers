import { DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import {
  assertInjector,
  createPausable,
  type InjectorOptions,
  type Pausable,
  type PausableOptions,
  WINDOW,
} from '@angular-helpers/core';

export interface ScrollPosition {
  x: number;
  y: number;
}

export interface WindowScrollOptions extends InjectorOptions, PausableOptions {
  /** When `true`, returns a `WindowScrollRef` with `Pausable` controls instead of a plain `Signal<ScrollPosition>`. */
  controls?: boolean;
}

export interface WindowScrollRef extends Pausable {
  /** Readonly signal reflecting the current window scroll coordinates. */
  readonly value: Signal<ScrollPosition>;
}

/**
 * Tracks window scroll coordinates reactively with a passive scroll listener.
 * SSR-safe: returns zeros on the server.
 */
export function injectWindowScroll(
  options: WindowScrollOptions & { controls: true },
): WindowScrollRef;
export function injectWindowScroll(
  options?: WindowScrollOptions & { controls?: false },
): Signal<ScrollPosition>;
export function injectWindowScroll(
  options?: WindowScrollOptions,
): Signal<ScrollPosition> | WindowScrollRef {
  return assertInjector(injectWindowScroll, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const win = inject(WINDOW);
    const destroyRef = inject(DestroyRef);
    const isBrowser = isPlatformBrowser(platformId);

    const initialVal: ScrollPosition = {
      x: 0,
      y: 0,
    };

    const pos = signal<ScrollPosition>(initialVal);
    const supported = isBrowser && !!win && typeof win.addEventListener === 'function';

    const getScrollPosition = (): ScrollPosition => ({
      x: win!.scrollX !== undefined ? win!.scrollX : win!.pageXOffset,
      y: win!.scrollY !== undefined ? win!.scrollY : win!.pageYOffset,
    });

    const listener = (): void => {
      pos.set(getScrollPosition());
    };

    const controller = createPausable({
      enabled: supported,
      immediate: options?.immediate ?? true,
      destroyRef,
      onStart: () => {
        pos.set(getScrollPosition());
        win!.addEventListener('scroll', listener, { passive: true });
        return () => {
          win!.removeEventListener('scroll', listener);
        };
      },
    });

    const value = pos.asReadonly();

    if (options?.controls) {
      return {
        value,
        isActive: controller.isActive,
        pause: controller.pause,
        resume: controller.resume,
        stop: controller.stop,
      };
    }

    return value;
  });
}
