import {
  type CreateEffectOptions,
  effect,
  type EffectCleanupRegisterFn,
  type EffectRef,
  runInInjectionContext,
  untracked,
} from '@angular/core';
import { injectPlatform } from '../utils/platform';
import { assertInjector } from './assert-injector';

/**
 * Extracts the resolved value tuple from a tuple of Angular signals or getter functions.
 */
export type ExplicitEffectValues<Deps extends readonly (() => unknown)[]> = {
  -readonly [K in keyof Deps]: Deps[K] extends () => infer Value ? Value : never;
};

/**
 * Configuration options for `explicitEffect`.
 */
export interface ExplicitEffectOptions extends CreateEffectOptions {
  /**
   * When `true`, skips invoking the callback on the initial effect run while still
   * registering reactive tracking for all dependencies. Defaults to `false`.
   */
  defer?: boolean;
  /**
   * When `true`, skips effect creation and returns a no-op `EffectRef` on non-browser
   * platforms (SSR). Defaults to `false`.
   */
  browserOnly?: boolean;
}

/**
 * Creates an Angular `effect()` that explicitly tracks a typed tuple of signals or getter
 * functions and executes `fn` inside `untracked()`.
 *
 * Only reads performed when evaluating `deps` establish reactive dependencies; any signal
 * reads inside `fn` are untracked and will not re-trigger the effect.
 *
 * Runs on both browser and server (SSR) platforms by default. Pass `{ browserOnly: true }`
 * to return a no-op `EffectRef` on non-browser platforms, or `{ defer: true }` to skip the
 * initial callback invocation.
 */
export function explicitEffect<const Deps extends readonly (() => unknown)[]>(
  deps: Deps,
  fn: (values: ExplicitEffectValues<Deps>, onCleanup: EffectCleanupRegisterFn) => void,
  options?: ExplicitEffectOptions,
): EffectRef {
  const { defer = false, browserOnly = false, ...effectOptions } = options ?? {};
  const injector = assertInjector(explicitEffect, effectOptions.injector);
  const platform = runInInjectionContext(injector, () => injectPlatform());

  if (browserOnly && !platform.isBrowser) {
    return { destroy: () => {} };
  }

  let isInitialRun = true;

  return effect(
    (onCleanup) => {
      const values = deps.map((dep) => dep()) as ExplicitEffectValues<Deps>;
      if (defer && isInitialRun) {
        isInitialRun = false;
        return;
      }
      isInitialRun = false;
      untracked(() => fn(values, onCleanup));
    },
    { ...effectOptions, injector },
  );
}
