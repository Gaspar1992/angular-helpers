import {
  assertInInjectionContext,
  DestroyRef,
  effect,
  type EffectRef,
  inject,
  Injector,
  runInInjectionContext,
  type Signal,
  untracked,
} from '@angular/core';
import { ɵregisterCallInjectorCleanup } from '../utils/call-injector-cleanup';
import { injectPlatform } from '../utils/platform';

export interface SignalMethodOptions {
  /** Optional injector used when called outside an injection context. */
  injector?: Injector;
  /** When `true`, skips execution on non-browser platforms (SSR). Defaults to `false`. */
  browserOnly?: boolean;
}

export interface SignalMethodCallOptions {
  /** Optional injector scoped to a single reactive signal invocation. */
  injector?: Injector;
}

export interface SignalMethodRef {
  /** Stops tracking the signal or computation function passed to this invocation. */
  destroy(): void;
}

export type SignalMethod<Input> = ((
  ...args: Input extends void
    ? [input?: Input | Signal<Input> | (() => Input), options?: SignalMethodCallOptions]
    : [input: Input | Signal<Input> | (() => Input), options?: SignalMethodCallOptions]
) => SignalMethodRef) & {
  /** Destroys all active reactive effects created by this signalMethod. */
  destroy(): void;
};

/**
 * Creates a typed side-effect runner that accepts a plain value, a `Signal<Input>`, or a
 * computation getter function `() => Input`. When invoked with a signal or getter function,
 * an Angular `effect()` tracks changes automatically and cleans up when the owning `DestroyRef`
 * is destroyed or when `destroy()` is called.
 *
 * Runs on both browser and server (SSR) platforms by default. Pass `{ browserOnly: true }`
 * to skip effect scheduling and side effects when not running in a browser platform.
 */
export function signalMethod<Input>(
  processingFn: (input: Input) => void,
  options?: SignalMethodOptions,
): SignalMethod<Input> {
  const providedInjector = options?.injector;
  const browserOnly = options?.browserOnly ?? false;
  if (!providedInjector) {
    assertInInjectionContext(signalMethod);
  }

  const executeInContext = <R>(fn: () => R): R => {
    if (providedInjector) {
      return runInInjectionContext(providedInjector, fn);
    }
    return fn();
  };

  const platform = executeInContext(() => injectPlatform());
  const defaultInjector = providedInjector ?? inject(Injector);
  const destroyRef = executeInContext(() => inject(DestroyRef));

  const activeEffects = new Map<EffectRef, () => void>();
  let isDestroyed = false;

  const destroyAll = (): void => {
    isDestroyed = true;
    for (const cleanup of Array.from(activeEffects.values())) {
      cleanup();
    }
    activeEffects.clear();
  };

  destroyRef.onDestroy(destroyAll);

  const runner = (
    input?: Input | Signal<Input> | (() => Input),
    callOptions?: SignalMethodCallOptions,
  ): SignalMethodRef => {
    if (isDestroyed || (browserOnly && !platform.isBrowser)) {
      return { destroy: () => {} };
    }

    if (typeof input === 'function') {
      const callInjector = callOptions?.injector ?? defaultInjector;
      const getter = input as () => Input;
      let cleanedUp = false;
      let unregisterCallDestroy: (() => void) | undefined;

      const effectRef = effect(
        () => {
          const value = getter();
          untracked(() => processingFn(value));
        },
        { injector: callInjector },
      );

      const cleanup = (): void => {
        if (cleanedUp) {
          return;
        }
        cleanedUp = true;
        activeEffects.delete(effectRef);
        const unregister = unregisterCallDestroy;
        unregisterCallDestroy = undefined;
        unregister?.();
        effectRef.destroy();
      };

      activeEffects.set(effectRef, cleanup);
      unregisterCallDestroy = ɵregisterCallInjectorCleanup(
        callOptions?.injector,
        defaultInjector,
        cleanup,
      );

      return { destroy: cleanup };
    }

    untracked(() => processingFn(input as Input));
    return { destroy: () => {} };
  };

  return Object.assign(runner, { destroy: destroyAll }) as SignalMethod<Input>;
}
