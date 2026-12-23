import { type Signal } from '@angular/core';
import { assertInjector } from '@angular-helpers/core';
import {
  createSharedWindowSignal,
  type SharedWindowEventOptions,
  type SharedWindowEventRef,
} from './shared-window-signal.internal';

export interface ScrollPosition {
  x: number;
  y: number;
}

export type WindowScrollOptions = SharedWindowEventOptions;

export type WindowScrollRef = SharedWindowEventRef<ScrollPosition>;

function readScrollPosition(win: Window): ScrollPosition {
  return {
    x: win.scrollX !== undefined ? win.scrollX : (win.pageXOffset ?? 0),
    y: win.scrollY !== undefined ? win.scrollY : (win.pageYOffset ?? 0),
  };
}

/**
 * Tracks window scroll coordinates reactively with a shared passive `scroll` listener per `Window`.
 *
 * By default, the window listener and `requestAnimationFrame` scheduling run outside `NgZone`
 * and coalesce rapid scroll bursts to at most one signal update per display frame (re-entering
 * `NgZone` once per flushed frame when `NgZone` is present). Callers that require synchronous
 * updates inside each raw event tick can opt out via `{ coalesce: false }` or `{ runOutsideAngular: false }`.
 * Pass `{ controls: true }` to receive a `WindowScrollRef` with `Pausable` lifecycle controls.
 *
 * SSR-safe: returns zeros on the server without accessing `window`.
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
    const config = {
      eventName: 'scroll' as const,
      getServerInitialValue: () => ({ x: 0, y: 0 }),
      getBrowserInitialValue: readScrollPosition,
      createSnapshotter: (win: Window) => ({
        captureEvent: () => {
          // Scroll offsets are read once per flushed animation frame in resolveIfChanged.
        },
        resolveIfChanged: (previous: ScrollPosition): ScrollPosition | null => {
          const x = win.scrollX !== undefined ? win.scrollX : (win.pageXOffset ?? 0);
          const y = win.scrollY !== undefined ? win.scrollY : (win.pageYOffset ?? 0);
          if (x === previous.x && y === previous.y) {
            return null;
          }
          return { x, y };
        },
      }),
    };

    if (options?.controls) {
      return createSharedWindowSignal(config, { ...options, controls: true });
    }
    return createSharedWindowSignal(
      config,
      options as (SharedWindowEventOptions & { controls?: false }) | undefined,
    );
  });
}
