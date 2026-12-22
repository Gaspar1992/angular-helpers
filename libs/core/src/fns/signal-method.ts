import {
  assertInInjectionContext,
  DestroyRef,
  effect,
  type EffectRef,
  inject,
  Injector,
  isSignal,
  runInInjectionContext,
  type Signal,
  untracked,
} from '@angular/core';
import { injectPlatform } from '../utils/platform';

export interface SignalMethodOptions {
  /** Optional injector used when called outside an injection context. */
  injector?: Injector;
}

export interface SignalMethodCallOptions {
  /** Optional injector scoped to a single reactive signal invocation. */
  injector?: Injector;
}

export interface SignalMethodRef {
  /** Stops tracking the signal passed to this invocation. */
  destroy(): void;
}

export type SignalMethod<Input> = ((
  ...args: Input extends void
    ? [input?: Input | Signal<Input>, options?: SignalMethodCallOptions]
    : [input: Input | Signal<Input>, options?: SignalMethodCallOptions]
) => SignalMethodRef) & {
  /** Destroys all active reactive effects created by this signalMethod. */
  destroy(): void;
};

/**
 * Creates a typed side-effect runner that accepts either a plain value or a `Signal<Input>`.
 * When invoked with a signal, an Angular `effect()` tracks changes automatically and cleans up
 * when the owning `DestroyRef` is destroyed or when `destroy()` is called.
 *
 * Safe for SSR: skips effect scheduling and side effects when not running in a browser platform.
 */
export function signalMethod<Input>(
  processingFn: (input: Input) => void,
  options?: SignalMethodOptions,
): SignalMethod<Input> {
  const providedInjector = options?.injector;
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

  const activeEffects = new Set<EffectRef>();
  let isDestroyed = false;

  const destroyAll = (): void => {
    isDestroyed = true;
    for (const ref of activeEffects) {
      ref.destroy();
    }
    activeEffects.clear();
  };

  destroyRef.onDestroy(destroyAll);

  const runner = (
    input?: Input | Signal<Input>,
    callOptions?: SignalMethodCallOptions,
  ): SignalMethodRef => {
    if (isDestroyed || !platform.isBrowser) {
      return { destroy: () => {} };
    }

    if (isSignal(input)) {
      const callInjector = callOptions?.injector ?? defaultInjector;
      const effectRef = effect(
        () => {
          const value = input();
          untracked(() => processingFn(value));
        },
        { injector: callInjector },
      );

      activeEffects.add(effectRef);

      return {
        destroy: () => {
          if (activeEffects.delete(effectRef)) {
            effectRef.destroy();
          }
        },
      };
    }

    untracked(() => processingFn(input as Input));
    return { destroy: () => {} };
  };

  return Object.assign(runner, { destroy: destroyAll }) as SignalMethod<Input>;
}
