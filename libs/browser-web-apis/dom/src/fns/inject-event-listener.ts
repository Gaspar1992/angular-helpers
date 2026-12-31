import {
  DestroyRef,
  effect,
  ElementRef,
  inject,
  isSignal,
  NgZone,
  PLATFORM_ID,
  type EffectRef,
  type Signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';

import { type ElementInput } from '@angular-helpers/browser-web-apis/common';

/**
 * Options for `injectEventListener`, combining native `AddEventListenerOptions`
 * with Angular's `InjectorOptions`.
 */
export interface InjectEventListenerOptions extends AddEventListenerOptions, InjectorOptions {
  /**
   * Attach the DOM event listener outside `NgZone` via `NgZone.runOutsideAngular()`
   * when `NgZone` is available. Defaults to `false`.
   */
  runOutsideAngular?: boolean;
}

/**
 * Cleanup function returned by `injectEventListener` to manually remove the listener early.
 */
export type EventListenerCleanup = () => void;

/**
 * Accepted event target input for `injectEventListener`.
 */
export type EventTargetInput<T extends EventTarget = EventTarget> =
  | T
  | ElementRef<T extends Element ? T : Element>
  | Signal<T | ElementRef<T extends Element ? T : Element> | null | undefined>
  | null
  | undefined;

type RawEventTarget = EventTarget | ElementRef<Element> | null | undefined;
type AnyEventTargetInput =
  | RawEventTarget
  | ElementInput
  | Signal<EventTarget | ElementRef<Element> | null | undefined>;

/**
 * Attaches a typed DOM event listener to a `Window`, `Document`, `Element`, `ElementRef`,
 * `EventTarget`, or reactive `Signal` target with automatic `DestroyRef` cleanup.
 *
 * Returns an idempotent cleanup function so callers can stop listening early.
 * SSR-safe: returns a no-op cleanup function on the server without attaching listeners.
 */
export function injectEventListener<K extends keyof WindowEventMap>(
  target: Window | Signal<Window | null | undefined>,
  event: K,
  listener: (event: WindowEventMap[K]) => void,
  options?: InjectEventListenerOptions,
): EventListenerCleanup;
export function injectEventListener<K extends keyof DocumentEventMap>(
  target: Document | Signal<Document | null | undefined>,
  event: K,
  listener: (event: DocumentEventMap[K]) => void,
  options?: InjectEventListenerOptions,
): EventListenerCleanup;
export function injectEventListener<K extends keyof HTMLElementEventMap>(
  target:
    | HTMLElement
    | ElementRef<HTMLElement>
    | Signal<HTMLElement | ElementRef<HTMLElement> | null | undefined>,
  event: K,
  listener: (event: HTMLElementEventMap[K]) => void,
  options?: InjectEventListenerOptions,
): EventListenerCleanup;
export function injectEventListener<K extends keyof SVGElementEventMap>(
  target:
    | SVGElement
    | ElementRef<SVGElement>
    | Signal<SVGElement | ElementRef<SVGElement> | null | undefined>,
  event: K,
  listener: (event: SVGElementEventMap[K]) => void,
  options?: InjectEventListenerOptions,
): EventListenerCleanup;
export function injectEventListener<K extends keyof HTMLElementEventMap>(
  target: ElementInput | null | undefined,
  event: K,
  listener: (event: HTMLElementEventMap[K]) => void,
  options?: InjectEventListenerOptions,
): EventListenerCleanup;
export function injectEventListener<E extends Event = Event>(
  target: AnyEventTargetInput,
  event: string,
  listener: (event: E) => void,
  options?: InjectEventListenerOptions,
): EventListenerCleanup;
export function injectEventListener(
  target: AnyEventTargetInput,
  event: string,
  listener: (event: never) => void,
  options?: InjectEventListenerOptions,
): EventListenerCleanup {
  const { injector, runOutsideAngular = false, ...restOptions } = options ?? {};
  const listenerOptions: AddEventListenerOptions | undefined =
    Object.keys(restOptions).length > 0 ? restOptions : undefined;

  return assertInjector(injectEventListener, injector, () => {
    const platformId = inject(PLATFORM_ID);
    if (!isPlatformBrowser(platformId)) {
      return () => {};
    }

    const destroyRef = inject(DestroyRef);
    const ngZone = inject(NgZone, { optional: true });
    const eventListener = listener as unknown as EventListener;

    let stopped = false;
    let activeCleanup: (() => void) | null = null;
    let effectRef: EffectRef | null = null;

    const cleanupActive = (): void => {
      activeCleanup?.();
      activeCleanup = null;
    };

    const attach = (rawTarget: RawEventTarget): void => {
      if (!rawTarget) {
        return;
      }

      const resolved: EventTarget | null | undefined =
        rawTarget instanceof ElementRef ? rawTarget.nativeElement : rawTarget;

      if (!resolved || typeof resolved.addEventListener !== 'function') {
        return;
      }

      const registerListener = (): void => {
        if (listenerOptions) {
          resolved.addEventListener(event, eventListener, listenerOptions);
        } else {
          resolved.addEventListener(event, eventListener);
        }
      };

      if (runOutsideAngular && ngZone) {
        ngZone.runOutsideAngular(registerListener);
      } else {
        registerListener();
      }

      activeCleanup = () => {
        if (listenerOptions) {
          resolved.removeEventListener(event, eventListener, listenerOptions);
        } else {
          resolved.removeEventListener(event, eventListener);
        }
      };
    };

    if (isSignal(target)) {
      effectRef = effect((onCleanup) => {
        if (stopped) {
          return;
        }
        cleanupActive();
        attach(target());
        onCleanup(() => {
          cleanupActive();
        });
      });
    } else {
      attach(target);
    }

    const stop: EventListenerCleanup = () => {
      if (stopped) {
        return;
      }
      stopped = true;
      cleanupActive();
      effectRef?.destroy();
      effectRef = null;
    };

    destroyRef.onDestroy(stop);

    return stop;
  });
}
