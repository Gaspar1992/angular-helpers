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

export interface MousePositionOptions extends InjectorOptions, PausableOptions {
  /** When `true`, returns a `MousePositionRef` with `Pausable` controls instead of a plain `Signal<MousePosition>`. */
  controls?: boolean;
}

export interface MousePositionRef extends Pausable {
  /** Readonly signal reflecting the latest mouse pointer coordinates. */
  readonly value: Signal<MousePosition>;
}

/**
 * Tracks mouse pointer coordinates reactively with a passive listener.
 * SSR-safe: returns zeros for all coordinates on the server.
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
    const platformId = inject(PLATFORM_ID);
    const win = inject(WINDOW);
    const destroyRef = inject(DestroyRef);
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
    const supported = isBrowser && !!win && typeof win.addEventListener === 'function';

    const listener = (event: MouseEvent): void => {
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

    const controller = createPausable({
      enabled: supported,
      immediate: options?.immediate ?? true,
      destroyRef,
      onStart: () => {
        win!.addEventListener('mousemove', listener, { passive: true });
        return () => {
          win!.removeEventListener('mousemove', listener);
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
