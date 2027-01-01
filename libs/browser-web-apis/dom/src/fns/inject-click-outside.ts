import { DOCUMENT, ElementRef, inject, isSignal, NgZone, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';

import type { ElementInput } from '@angular-helpers/browser-web-apis/common';
import { type EventListenerCleanup, injectEventListener } from './inject-event-listener';

/**
 * Accepted entry in `ClickOutsideOptions.ignore`: an element, `ElementRef`, `Signal`, or CSS selector.
 */
export type ClickOutsideIgnoreTarget = ElementInput | string;

/**
 * Configuration options for `injectClickOutside`.
 */
export interface ClickOutsideOptions extends InjectorOptions {
  /**
   * Elements, `ElementRef`s, `Signal`s, or CSS selectors whose clicks should be ignored.
   */
  ignore?: readonly ClickOutsideIgnoreTarget[];
  /**
   * Whether to listen in the capture phase. Defaults to `true`.
   */
  capture?: boolean;
  /**
   * Document event name to listen for. Defaults to `'click'`.
   */
  event?: 'click' | 'pointerdown' | 'mousedown';
}

function resolveElement(input: ElementInput | null | undefined): Element | null {
  const raw = isSignal(input) ? input() : input;
  if (!raw) {
    return null;
  }
  return raw instanceof ElementRef ? raw.nativeElement : raw;
}

function isInsideElement(
  el: Element,
  eventTarget: EventTarget | null,
  path: EventTarget[],
): boolean {
  if (el === eventTarget || path.includes(el)) {
    return true;
  }
  return eventTarget instanceof Node && el.contains(eventTarget);
}

function matchesSelector(
  selector: string,
  eventTarget: EventTarget | null,
  path: EventTarget[],
): boolean {
  if (path.length > 0) {
    for (const pathTarget of path) {
      if (
        pathTarget instanceof Element &&
        typeof pathTarget.matches === 'function' &&
        pathTarget.matches(selector)
      ) {
        return true;
      }
    }
    return false;
  }

  const targetElement =
    eventTarget instanceof Element
      ? eventTarget
      : eventTarget instanceof Node
        ? eventTarget.parentElement
        : null;
  return Boolean(
    targetElement && typeof targetElement.closest === 'function' && targetElement.closest(selector),
  );
}

/**
 * Detects clicks outside a target element (supports static elements, `ElementRef`, `Signal`s,
 * ignored elements/selectors, and Shadow DOM via `composedPath()`).
 *
 * Returns a cleanup function to stop listening early and cleans up automatically on destroy.
 * SSR-safe: returns a no-op cleanup function on the server.
 */
export function injectClickOutside(
  target: ElementInput,
  handler: (event: MouseEvent | PointerEvent) => void,
  options?: ClickOutsideOptions,
): EventListenerCleanup {
  return assertInjector(injectClickOutside, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    if (!isPlatformBrowser(platformId)) {
      return () => {};
    }

    const doc = inject(DOCUMENT);
    const ngZone = inject(NgZone, { optional: true });
    const eventName = options?.event ?? 'click';
    const capture = options?.capture ?? true;
    const ignore = options?.ignore;

    const isIgnored = (eventTarget: EventTarget | null, path: EventTarget[]): boolean => {
      if (!ignore || ignore.length === 0) {
        return false;
      }

      for (const item of ignore) {
        if (typeof item === 'string') {
          if (!item) {
            continue;
          }
          if (matchesSelector(item, eventTarget, path)) {
            return true;
          }
        } else {
          const ignoredEl = resolveElement(item);
          if (ignoredEl && isInsideElement(ignoredEl, eventTarget, path)) {
            return true;
          }
        }
      }

      return false;
    };

    const listener = (event: MouseEvent | PointerEvent): void => {
      const el = resolveElement(target);
      if (!el) {
        return;
      }

      const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
      if (isInsideElement(el, event.target, path)) {
        return;
      }

      if (isIgnored(event.target, path)) {
        return;
      }

      if (ngZone) {
        ngZone.run(() => handler(event));
      } else {
        handler(event);
      }
    };

    return injectEventListener(doc, eventName, listener, {
      capture,
      runOutsideAngular: true,
    });
  });
}
