import { DOCUMENT, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions, WINDOW } from '@angular-helpers/core';

import { injectEventListener } from './inject-event-listener';

/**
 * Configuration options for `injectWindowSize`.
 */
export interface WindowSizeOptions extends InjectorOptions {
  /**
   * Initial / SSR fallback width in pixels. Defaults to `0`.
   */
  initialWidth?: number;
  /**
   * Initial / SSR fallback height in pixels. Defaults to `0`.
   */
  initialHeight?: number;
  /**
   * Whether to also listen to `orientationchange` events. Defaults to `true`.
   */
  listenOrientation?: boolean;
  /**
   * Whether to include scrollbars (`window.innerWidth` / `window.innerHeight`) or exclude them
   * (`document.documentElement.clientWidth` / `clientHeight`). Defaults to `true`.
   */
  includeScrollbar?: boolean;
}

/**
 * Reactive viewport dimensions returned by `injectWindowSize`.
 */
export interface WindowSizeRef {
  readonly width: Signal<number>;
  readonly height: Signal<number>;
}

/**
 * Tracks reactive viewport width and height using passive `WINDOW` event listeners.
 * SSR-safe: returns configured fallback values (default `0`) on the server.
 */
export function injectWindowSize(options?: WindowSizeOptions): WindowSizeRef {
  return assertInjector(injectWindowSize, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const win = inject(WINDOW);
    const doc = inject(DOCUMENT);
    const isBrowser = isPlatformBrowser(platformId);

    const initialWidth = options?.initialWidth ?? 0;
    const initialHeight = options?.initialHeight ?? 0;
    const includeScrollbar = options?.includeScrollbar ?? true;
    const listenOrientation = options?.listenOrientation ?? true;

    const width = signal<number>(initialWidth);
    const height = signal<number>(initialHeight);

    if (isBrowser && win) {
      const update = (): void => {
        if (includeScrollbar) {
          width.set(win.innerWidth ?? initialWidth);
          height.set(win.innerHeight ?? initialHeight);
        } else {
          width.set(doc?.documentElement?.clientWidth ?? win.innerWidth ?? initialWidth);
          height.set(doc?.documentElement?.clientHeight ?? win.innerHeight ?? initialHeight);
        }
      };

      update();

      injectEventListener(win, 'resize', update, { passive: true });
      if (listenOrientation) {
        injectEventListener(win, 'orientationchange', update, { passive: true });
      }
    }

    return {
      width: width.asReadonly(),
      height: height.asReadonly(),
    };
  });
}
