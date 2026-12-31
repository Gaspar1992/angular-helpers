import { DestroyRef, inject, Injector, NgZone, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import {
  assertInjector,
  createPausable,
  type InjectorOptions,
  type Pausable,
  type PausableOptions,
  WINDOW,
} from '@angular-helpers/core';

import {
  type EventTargetInput,
  type InjectEventListenerOptions,
  injectEventListener,
} from './inject-event-listener';
import { isEditableEventTarget } from './keyboard-utils.internal';

/**
 * Supported keyboard event names for `injectKeyStroke`.
 */
export type KeyStrokeEventName = 'keydown' | 'keyup' | 'keypress';

/**
 * Predicate function evaluated against each `KeyboardEvent`.
 */
export type KeyPredicate = (event: KeyboardEvent) => boolean;

/**
 * Key filter accepted by `injectKeyStroke`: a single `KeyboardEvent.key` string,
 * an array of key strings, a custom predicate function, or `true` to match any key.
 */
export type KeyFilter = string | readonly string[] | KeyPredicate | true;

/**
 * Configuration options for `injectKeyStroke`.
 */
export interface KeyStrokeOptions extends InjectorOptions, PausableOptions {
  /**
   * Keyboard event type to listen for. Defaults to `'keydown'`.
   */
  eventName?: KeyStrokeEventName;
  /**
   * Event target (static target, `ElementRef`, or reactive `Signal` target).
   * Defaults to `WINDOW`.
   */
  target?: EventTargetInput;
  /**
   * Whether the listener is passive. Defaults to `false`.
   */
  passive?: boolean;
  /**
   * Whether the listener runs in the capture phase.
   */
  capture?: boolean;
  /**
   * Ignore repeated keydown events while a key is held down (`event.repeat === true`).
   * Defaults to `false`.
   */
  dedupe?: boolean;
  /**
   * Ignore events originating from editable elements (`INPUT`, `TEXTAREA`, `SELECT`,
   * or `contenteditable` subtrees). Defaults to `false`.
   */
  ignoreInputs?: boolean;
}

/**
 * Lifecycle handle returned by `injectKeyStroke`.
 */
export type KeyStrokeRef = Pausable;

function createKeyPredicate(key: KeyFilter): KeyPredicate {
  if (typeof key === 'function') {
    return key;
  }
  if (key === true) {
    return () => true;
  }
  if (typeof key === 'string') {
    return (event: KeyboardEvent) => event.key === key;
  }
  const allowedKeys = new Set(key);
  return (event: KeyboardEvent) => allowedKeys.has(event.key);
}

/**
 * Listens for matching keyboard events on `window` or a custom target with optional
 * repeat deduplication, editable-element filtering, and `Pausable` lifecycle controls.
 *
 * Built on `injectEventListener` and `createPausable` with automatic `DestroyRef` cleanup.
 * SSR-safe: returns an inert `Pausable` handle on the server without accessing `window` or `document`.
 */
export function injectKeyStroke(
  key: KeyFilter,
  handler: (event: KeyboardEvent) => void,
  options?: KeyStrokeOptions,
): KeyStrokeRef {
  return assertInjector(injectKeyStroke, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const destroyRef = inject(DestroyRef);
    const isBrowser = isPlatformBrowser(platformId);

    if (!isBrowser) {
      return createPausable({
        enabled: false,
        immediate: options?.immediate,
        destroyRef,
        onStart: () => {},
      });
    }

    const injector = inject(Injector);
    const ngZone = inject(NgZone, { optional: true });
    const resolvedTarget: EventTargetInput =
      options?.target !== undefined ? options.target : inject(WINDOW);
    const eventName: KeyStrokeEventName = options?.eventName ?? 'keydown';
    const dedupe = options?.dedupe ?? false;
    const ignoreInputs = options?.ignoreInputs ?? false;
    const predicate = createKeyPredicate(key);

    const listenerOptions: InjectEventListenerOptions = { injector, runOutsideAngular: true };
    if (options?.passive !== undefined) {
      listenerOptions.passive = options.passive;
    }
    if (options?.capture !== undefined) {
      listenerOptions.capture = options.capture;
    }

    const listener = (event: KeyboardEvent): void => {
      if (dedupe && event.repeat) {
        return;
      }
      if (ignoreInputs && isEditableEventTarget(event)) {
        return;
      }
      if (predicate(event)) {
        if (ngZone) {
          ngZone.run(() => handler(event));
        } else {
          handler(event);
        }
      }
    };

    return createPausable({
      enabled: true,
      immediate: options?.immediate,
      destroyRef,
      onStart: () =>
        injectEventListener<KeyboardEvent>(resolvedTarget, eventName, listener, listenerOptions),
    });
  });
}
