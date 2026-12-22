import { DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions, WINDOW } from '@angular-helpers/core';

export interface ScrollPosition {
  x: number;
  y: number;
}

/**
 * Tracks window scroll coordinates reactively with a passive scroll listener.
 * SSR-safe: returns zeros on the server.
 */
export function injectWindowScroll(options?: InjectorOptions): Signal<ScrollPosition> {
  return assertInjector(injectWindowScroll, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const win = inject(WINDOW);
    const isBrowser = isPlatformBrowser(platformId);

    const initialVal: ScrollPosition = {
      x: 0,
      y: 0,
    };

    const pos = signal<ScrollPosition>(initialVal);

    if (isBrowser && win && typeof win.addEventListener === 'function') {
      const getScrollPosition = (): ScrollPosition => ({
        x: win.scrollX !== undefined ? win.scrollX : win.pageXOffset,
        y: win.scrollY !== undefined ? win.scrollY : win.pageYOffset,
      });

      pos.set(getScrollPosition());

      const listener = () => {
        pos.set(getScrollPosition());
      };

      win.addEventListener('scroll', listener, { passive: true });

      const destroyRef = inject(DestroyRef);
      destroyRef.onDestroy(() => {
        win.removeEventListener('scroll', listener);
      });
    }

    return pos.asReadonly();
  });
}
