import { assertInInjectionContext, inject, Injector, runInInjectionContext } from '@angular/core';

/**
 * Common options interface for helpers that accept an optional explicit Angular `Injector`.
 */
export interface InjectorOptions {
  /**
   * Optional Angular `Injector` to run DI lookups, effects, and resource creation inside
   * when invoked outside an injection context (e.g. in `ngOnInit` or an event handler).
   */
  injector?: Injector;
}

/**
 * Asserts that an Angular injection context is available — either via an explicit `injector`
 * or the active injection context — and returns the resolved `Injector`.
 *
 * When `injector` is omitted or nullish, calls `assertInInjectionContext(fn)` so any thrown
 * error still names `fn`.
 */
export function assertInjector(fn: Function, injector?: Injector | null): Injector;
/**
 * Asserts that an Angular injection context is available and executes `runner` inside the
 * resolved `Injector` via `runInInjectionContext`, returning its result.
 */
export function assertInjector<T>(
  fn: Function,
  injector: Injector | undefined | null,
  runner: () => T,
): T;
export function assertInjector<T>(
  fn: Function,
  injector?: Injector | null,
  runner?: () => T,
): Injector | T {
  if (!injector) {
    assertInInjectionContext(fn);
  }
  const assertedInjector = injector ?? inject(Injector);

  if (!runner) {
    return assertedInjector;
  }

  return runInInjectionContext(assertedInjector, runner);
}
