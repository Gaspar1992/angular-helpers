import { type Signal } from '@angular/core';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { injectMediaQuery } from './inject-media-query';

export interface ReducedMotionOptions extends InjectorOptions {
  defaultValue?: boolean;
}

/**
 * Tracks user prefers-reduced-motion: reduce preference reactively via media query.
 * SSR-safe: returns options.defaultValue (or false) on the server.
 * Layers on top of `injectMediaQuery`.
 */
export function injectReducedMotion(options?: ReducedMotionOptions): Signal<boolean> {
  return assertInjector(injectReducedMotion, options?.injector, () =>
    injectMediaQuery('(prefers-reduced-motion: reduce)', options),
  );
}
