import {
  DestroyRef,
  inject,
  Injector,
  NgZone,
  PLATFORM_ID,
  signal,
  type Signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import {
  assertInjector,
  createPausable,
  type InjectorOptions,
  type Pausable,
  type PausableOptions,
  WINDOW,
} from '@angular-helpers/core';

import { type EventTargetInput, injectEventListener } from './inject-event-listener';

/**
 * Standard DOM modifier key names supported by `KeyboardEvent.getModifierState()`
 * and `MouseEvent.getModifierState()`.
 */
export type KeyModifier =
  | 'Alt'
  | 'AltGraph'
  | 'CapsLock'
  | 'Control'
  | 'Fn'
  | 'FnLock'
  | 'Meta'
  | 'NumLock'
  | 'ScrollLock'
  | 'Shift'
  | 'Symbol'
  | 'SymbolLock';

/**
 * Event names that expose `getModifierState()` for `injectKeyModifier`.
 */
export type KeyModifierEventName = 'keydown' | 'keyup' | 'mousedown' | 'mouseup';

/**
 * Configuration options for `injectKeyModifier`.
 */
export interface KeyModifierOptions extends InjectorOptions, PausableOptions {
  /**
   * Initial signal value before any modifier event is received. Defaults to `false`.
   */
  initial?: boolean;
  /**
   * Event target to observe modifier events on. Defaults to `WINDOW`.
   */
  target?: EventTargetInput;
  /**
   * Events used to query `event.getModifierState(modifier)`.
   * Defaults to `['keydown', 'keyup', 'mousedown']` (with `window` `blur` always resetting to `false`).
   */
  events?: readonly KeyModifierEventName[];
  /**
   * When `true`, returns a `KeyModifierRef` with `Pausable` lifecycle controls
   * (`isActive`, `pause`, `resume`, `stop`) instead of a plain `Signal<boolean>`.
   */
  controls?: boolean;
}

/**
 * Lifecycle handle returned by `injectKeyModifier` when `{ controls: true }` is passed.
 */
export interface KeyModifierRef extends Pausable {
  /** Readonly signal reflecting whether the modifier key is currently active. */
  readonly value: Signal<boolean>;
}

const DEFAULT_MODIFIER_EVENTS: readonly KeyModifierEventName[] = ['keydown', 'keyup', 'mousedown'];

/**
 * Tracks the active state of a keyboard modifier key (such as `'Shift'`, `'Control'`,
 * `'Alt'`, `'Meta'`, or `'CapsLock'`) using `getModifierState()` across `keydown`, `keyup`,
 * `mousedown`, and `blur` events.
 *
 * Pass `{ controls: true }` to receive a `KeyModifierRef` with `Pausable` lifecycle controls.
 * SSR-safe: returns an inert `Signal<boolean>` (or inert `KeyModifierRef`) on the server
 * without accessing `window` or `document`.
 */
export function injectKeyModifier(
  modifier: KeyModifier,
  options: KeyModifierOptions & { controls: true },
): KeyModifierRef;
export function injectKeyModifier(
  modifier: KeyModifier,
  options?: KeyModifierOptions & { controls?: false },
): Signal<boolean>;
export function injectKeyModifier(
  modifier: KeyModifier,
  options?: KeyModifierOptions,
): Signal<boolean> | KeyModifierRef {
  return assertInjector(injectKeyModifier, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const destroyRef = inject(DestroyRef);
    const isBrowser = isPlatformBrowser(platformId);
    const initial = options?.initial ?? false;
    const state = signal<boolean>(initial);

    let controller: Pausable;

    if (!isBrowser) {
      controller = createPausable({
        enabled: false,
        immediate: options?.immediate,
        destroyRef,
        onStart: () => {},
      });
    } else {
      const injector = inject(Injector);
      const ngZone = inject(NgZone, { optional: true });
      const win = inject(WINDOW);
      const resolvedTarget: EventTargetInput = options?.target !== undefined ? options.target : win;
      const events = options?.events ?? DEFAULT_MODIFIER_EVENTS;

      const updateState = (next: boolean): void => {
        if (state() === next) {
          return;
        }
        if (ngZone) {
          ngZone.run(() => state.set(next));
        } else {
          state.set(next);
        }
      };

      const onModifierEvent = (event: KeyboardEvent | MouseEvent): void => {
        if (typeof event.getModifierState === 'function') {
          updateState(event.getModifierState(modifier));
        }
      };

      const onBlur = (): void => {
        updateState(false);
      };

      controller = createPausable({
        enabled: true,
        immediate: options?.immediate,
        destroyRef,
        onStart: () => {
          const cleanups: (() => void)[] = [];
          for (const eventName of events) {
            cleanups.push(
              injectEventListener<KeyboardEvent | MouseEvent>(
                resolvedTarget,
                eventName,
                onModifierEvent,
                { injector, passive: true, runOutsideAngular: true },
              ),
            );
          }

          if (win) {
            cleanups.push(
              injectEventListener(win, 'blur', onBlur, {
                injector,
                passive: true,
                runOutsideAngular: true,
              }),
            );
          }

          return () => {
            for (const cleanup of cleanups) {
              cleanup();
            }
          };
        },
      });
    }

    const value = state.asReadonly();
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
