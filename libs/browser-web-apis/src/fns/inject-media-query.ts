import { DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions, WINDOW } from '@angular-helpers/core';

export interface MediaQueryOptions extends InjectorOptions {
  defaultValue?: boolean;
}

/**
 * Evaluates a media query reactively and returns a Readonly Signal<boolean> that updates when changes occur.
 * SSR-safe: returns options.defaultValue (or false) on the server.
 */
export function injectMediaQuery(query: string, options?: MediaQueryOptions): Signal<boolean> {
  return assertInjector(injectMediaQuery, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const win = inject(WINDOW);
    const isBrowser = isPlatformBrowser(platformId);

    const defaultValue = options?.defaultValue ?? false;
    const matches = signal<boolean>(defaultValue);

    if (isBrowser && win && 'matchMedia' in win) {
      const mediaQueryList = win.matchMedia(query);
      matches.set(mediaQueryList.matches);

      const listener = (event: MediaQueryListEvent | MediaQueryList) => {
        matches.set(event.matches);
      };

      // Modern browsers support addEventListener on MediaQueryList
      mediaQueryList.addEventListener('change', listener);

      const destroyRef = inject(DestroyRef);
      destroyRef.onDestroy(() => {
        mediaQueryList.removeEventListener('change', listener);
      });
    }

    return matches.asReadonly();
  });
}
