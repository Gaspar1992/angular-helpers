import {
  DestroyRef,
  effect,
  ElementRef,
  inject,
  isSignal,
  NgZone,
  PLATFORM_ID,
  signal,
  type Signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions, WINDOW } from '@angular-helpers/core';

import { type ElementInput } from '../interfaces/common.types';
import { isResizeObserverSupported } from '../utils/resize-observer.utils';
import {
  type BoundingRectSnapshot,
  type ElementBoundingSubscriber,
  getElementBoundingCoordinator,
  rectsEqual,
  snapshotDomRect,
  ZERO_BOUNDING_RECT,
} from './element-bounding-coordinator.internal';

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
  /**
   * Coalesce rapid `scroll`, `resize`, and `ResizeObserver` triggers into at most one
   * `requestAnimationFrame` read/write batch per `Window`. Defaults to `true`.
   * Set to `false` for synchronous updates inside each event tick.
   */
  coalesce?: boolean;
  /**
   * Register shared window listeners, `ResizeObserver`, and animation-frame scheduling outside
   * `NgZone` when `NgZone` is available, re-entering `NgZone` once per flushed frame only when
   * coordinates change. Defaults to `true`.
   */
  runOutsideAngular?: boolean;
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
 * `ResizeObserver` with shared passive window `scroll` and `resize` listeners.
 *
 * By default, window listeners, `ResizeObserver`, and `requestAnimationFrame` batching run
 * outside `NgZone`, reading all dirty elements in one pass per frame and entering `NgZone`
 * at most once when coordinates change. Callers that require synchronous per-event updates
 * can opt out via `{ coalesce: false }` or `{ runOutsideAngular: false }`.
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
    const isBrowser = isPlatformBrowser(platformId) && !!win;
    const ngZone = isBrowser ? inject(NgZone, { optional: true }) : null;

    const reset = options?.reset ?? true;
    const windowResize = options?.windowResize ?? true;
    const windowScroll = options?.windowScroll ?? true;
    const immediate = options?.immediate ?? true;
    const coalesce = options?.coalesce !== false;
    const runOutsideAngular = options?.runOutsideAngular !== false;

    const x = signal(0);
    const y = signal(0);
    const top = signal(0);
    const right = signal(0);
    const bottom = signal(0);
    const left = signal(0);
    const width = signal(0);
    const height = signal(0);

    let lastRect: BoundingRectSnapshot = ZERO_BOUNDING_RECT;

    const applyRect = (next: BoundingRectSnapshot): void => {
      lastRect = next;
      x.set(next.x);
      y.set(next.y);
      top.set(next.top);
      right.set(next.right);
      bottom.set(next.bottom);
      left.set(next.left);
      width.set(next.width);
      height.set(next.height);
    };

    const readIfChanged = (): BoundingRectSnapshot | null => {
      const el = resolveElement(target);
      if (!el) {
        if (reset && !rectsEqual(lastRect, ZERO_BOUNDING_RECT)) {
          return ZERO_BOUNDING_RECT;
        }
        return null;
      }

      const next = snapshotDomRect(el.getBoundingClientRect());
      if (rectsEqual(lastRect, next)) {
        return null;
      }
      return next;
    };

    const update = (): void => {
      if (!isBrowser) {
        return;
      }

      const next = readIfChanged();
      if (next !== null) {
        applyRect(next);
      }
    };

    if (isBrowser) {
      const coordinator = getElementBoundingCoordinator(win);
      const subscriber: ElementBoundingSubscriber = {
        windowScroll,
        windowResize,
        coalesce,
        runOutsideAngular,
        ngZone,
        readIfChanged,
        apply: applyRect,
      };

      const unsubscribe = coordinator.subscribe(subscriber);
      destroyRef.onDestroy(unsubscribe);

      const observeElement = (el: Element): (() => void) => {
        if (!isResizeObserverSupported()) {
          return () => {};
        }

        const observerOutsideZone = runOutsideAngular && ngZone !== null;
        const onResizeEntry = (): void => {
          if (coalesce) {
            coordinator.schedule(subscriber);
          } else {
            coordinator.flushSubscriber(subscriber, observerOutsideZone);
          }
        };

        let ro: ResizeObserver;
        if (observerOutsideZone) {
          ro = ngZone.runOutsideAngular(() => {
            const observer = new ResizeObserver(onResizeEntry);
            observer.observe(el);
            return observer;
          });
        } else {
          ro = new ResizeObserver(onResizeEntry);
          ro.observe(el);
        }

        return () => {
          ro.unobserve(el);
          ro.disconnect();
        };
      };

      if (isSignal(target)) {
        effect((onCleanup) => {
          const el = resolveElement(target);
          if (!el) {
            if (reset && !rectsEqual(lastRect, ZERO_BOUNDING_RECT)) {
              applyRect(ZERO_BOUNDING_RECT);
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
