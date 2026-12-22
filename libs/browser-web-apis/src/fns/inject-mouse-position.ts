import { DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions, WINDOW } from '@angular-helpers/core';

export interface MousePosition {
  x: number;
  y: number;
  clientX: number;
  clientY: number;
  pageX: number;
  pageY: number;
  screenX: number;
  screenY: number;
}

/**
 * Tracks mouse pointer coordinates reactively with a passive listener.
 * SSR-safe: returns zeros for all coordinates on the server.
 */
export function injectMousePosition(options?: InjectorOptions): Signal<MousePosition> {
  return assertInjector(injectMousePosition, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const win = inject(WINDOW);
    const isBrowser = isPlatformBrowser(platformId);

    const initialVal: MousePosition = {
      x: 0,
      y: 0,
      clientX: 0,
      clientY: 0,
      pageX: 0,
      pageY: 0,
      screenX: 0,
      screenY: 0,
    };

    const pos = signal<MousePosition>(initialVal);

    if (isBrowser && win && typeof win.addEventListener === 'function') {
      const listener = (event: MouseEvent) => {
        pos.set({
          x: event.clientX,
          y: event.clientY,
          clientX: event.clientX,
          clientY: event.clientY,
          pageX: event.pageX,
          pageY: event.pageY,
          screenX: event.screenX,
          screenY: event.screenY,
        });
      };

      win.addEventListener('mousemove', listener, { passive: true });

      const destroyRef = inject(DestroyRef);
      destroyRef.onDestroy(() => {
        win.removeEventListener('mousemove', listener);
      });
    }

    return pos.asReadonly();
  });
}
