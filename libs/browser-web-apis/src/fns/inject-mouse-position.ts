import { type Signal } from '@angular/core';
import { assertInjector } from '@angular-helpers/core';
import {
  createSharedWindowSignal,
  type SharedWindowEventOptions,
  type SharedWindowEventRef,
} from './shared-window-signal.internal';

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

export type MousePositionOptions = SharedWindowEventOptions;

export type MousePositionRef = SharedWindowEventRef<MousePosition>;

const INITIAL_MOUSE_POSITION: MousePosition = {
  x: 0,
  y: 0,
  clientX: 0,
  clientY: 0,
  pageX: 0,
  pageY: 0,
  screenX: 0,
  screenY: 0,
};

/**
 * Tracks mouse pointer coordinates reactively with a shared passive `mousemove` listener per `Window`.
 *
 * By default, the window listener and `requestAnimationFrame` scheduling run outside `NgZone`
 * and coalesce rapid pointer bursts to at most one signal update per display frame (re-entering
 * `NgZone` once per flushed frame when `NgZone` is present). Callers that require synchronous
 * updates inside each raw event tick can opt out via `{ coalesce: false }` or `{ runOutsideAngular: false }`.
 * Pass `{ controls: true }` to receive a `MousePositionRef` with `Pausable` lifecycle controls.
 *
 * SSR-safe: returns zeros for all coordinates on the server without accessing `window`.
 */
export function injectMousePosition(
  options: MousePositionOptions & { controls: true },
): MousePositionRef;
export function injectMousePosition(
  options?: MousePositionOptions & { controls?: false },
): Signal<MousePosition>;
export function injectMousePosition(
  options?: MousePositionOptions,
): Signal<MousePosition> | MousePositionRef {
  return assertInjector(injectMousePosition, options?.injector, () => {
    const config = {
      eventName: 'mousemove' as const,
      getServerInitialValue: () => ({ ...INITIAL_MOUSE_POSITION }),
      getBrowserInitialValue: () => ({ ...INITIAL_MOUSE_POSITION }),
      createSnapshotter: () => {
        let clientX = 0;
        let clientY = 0;
        let pageX = 0;
        let pageY = 0;
        let screenX = 0;
        let screenY = 0;
        let hasEvent = false;

        return {
          captureEvent: (event: MouseEvent) => {
            clientX = event.clientX;
            clientY = event.clientY;
            pageX = event.pageX;
            pageY = event.pageY;
            screenX = event.screenX;
            screenY = event.screenY;
            hasEvent = true;
          },
          resolveIfChanged: (previous: MousePosition): MousePosition | null => {
            if (
              !hasEvent ||
              (clientX === previous.clientX &&
                clientY === previous.clientY &&
                pageX === previous.pageX &&
                pageY === previous.pageY &&
                screenX === previous.screenX &&
                screenY === previous.screenY)
            ) {
              return null;
            }

            return {
              x: clientX,
              y: clientY,
              clientX,
              clientY,
              pageX,
              pageY,
              screenX,
              screenY,
            };
          },
        };
      },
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
