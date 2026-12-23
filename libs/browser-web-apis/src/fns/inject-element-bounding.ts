import {
  DestroyRef,
  effect,
  ElementRef,
  inject,
  isSignal,
  PLATFORM_ID,
  signal,
  type Signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions, WINDOW } from '@angular-helpers/core';

import { type ElementInput } from '../interfaces/common.types';
import { isResizeObserverSupported } from '../utils/resize-observer.utils';
import { injectEventListener } from './inject-event-listener';

/**
 * Configuration options for `injectElementBounding`.
 */
export interface ElementBoundingOptions extends InjectorOptions {
  /**
   * Reset all coordinates to `0` when the target element becomes null/undefined. Defaults to `true`.
   */
  reset?: boolean;
  /**
   * Recalculate bounds on window `resize` events. Defaults to `true`.
   */
  windowResize?: boolean;
  /**
   * Recalculate bounds on window `scroll` events (capture phase). Defaults to `true`.
   */
  windowScroll?: boolean;
  /**
   * Compute bounds immediately when the element is available. Defaults to `true`.
   */
  immediate?: boolean;
}

/**
 * Reactive `DOMRect` signals and manual `update()` trigger returned by `injectElementBounding`.
 */
export interface ElementBoundingRef {
  readonly x: Signal<number>;
  readonly y: Signal<number>;
  readonly top: Signal<number>;
  readonly right: Signal<number>;
  readonly bottom: Signal<number>;
  readonly left: Signal<number>;
  readonly width: Signal<number>;
  readonly height: Signal<number>;
  readonly update: () => void;
}

function resolveElement(input: ElementInput): Element | null {
  const raw = isSignal(input) ? input() : input;
  if (!raw) {
    return null;
  }
  return raw instanceof ElementRef ? raw.nativeElement : raw;
}

/**
 * Tracks reactive `DOMRect` coordinates and dimensions of an element by combining
 * `ResizeObserver` with passive window `scroll` and `resize` listeners.
 *
 * Supports static elements, `ElementRef`, and reactive `Signal` targets.
 * SSR-safe: returns zeros for all coordinates and a no-op `update()` on the server.
 */
export function injectElementBounding(
  target: ElementInput,
  options?: ElementBoundingOptions,
): ElementBoundingRef {
  return assertInjector(injectElementBounding, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const win = inject(WINDOW);
    const destroyRef = inject(DestroyRef);
    const isBrowser = isPlatformBrowser(platformId);

    const reset = options?.reset ?? true;
    const windowResize = options?.windowResize ?? true;
    const windowScroll = options?.windowScroll ?? true;
    const immediate = options?.immediate ?? true;

    const x = signal(0);
    const y = signal(0);
    const top = signal(0);
    const right = signal(0);
    const bottom = signal(0);
    const left = signal(0);
    const width = signal(0);
    const height = signal(0);

    const resetValues = (): void => {
      x.set(0);
      y.set(0);
      top.set(0);
      right.set(0);
      bottom.set(0);
      left.set(0);
      width.set(0);
      height.set(0);
    };

    const update = (): void => {
      if (!isBrowser) {
        return;
      }

      const el = resolveElement(target);
      if (!el) {
        if (reset) {
          resetValues();
        }
        return;
      }

      const rect = el.getBoundingClientRect();
      x.set(rect.x);
      y.set(rect.y);
      top.set(rect.top);
      right.set(rect.right);
      bottom.set(rect.bottom);
      left.set(rect.left);
      width.set(rect.width);
      height.set(rect.height);
    };

    if (isBrowser) {
      if (windowScroll) {
        injectEventListener(win, 'scroll', update, { capture: true, passive: true });
      }
      if (windowResize) {
        injectEventListener(win, 'resize', update, { passive: true });
      }

      const observeElement = (el: Element): (() => void) => {
        if (!isResizeObserverSupported()) {
          return () => {};
        }

        const ro = new ResizeObserver(() => {
          update();
        });
        ro.observe(el);

        return () => {
          ro.unobserve(el);
          ro.disconnect();
        };
      };

      if (isSignal(target)) {
        effect((onCleanup) => {
          const el = resolveElement(target);
          if (!el) {
            if (reset) {
              resetValues();
            }
            return;
          }

          if (immediate) {
            update();
          }

          const cleanupObserver = observeElement(el);
          onCleanup(() => {
            cleanupObserver();
          });
        });
      } else {
        const el = resolveElement(target);
        if (el) {
          if (immediate) {
            update();
          }
          const cleanupObserver = observeElement(el);
          destroyRef.onDestroy(cleanupObserver);
        }
      }
    }

    return {
      x: x.asReadonly(),
      y: y.asReadonly(),
      top: top.asReadonly(),
      right: right.asReadonly(),
      bottom: bottom.asReadonly(),
      left: left.asReadonly(),
      width: width.asReadonly(),
      height: height.asReadonly(),
      update,
    };
  });
}
