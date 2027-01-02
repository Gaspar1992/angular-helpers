import type { Signal } from '@angular/core';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { injectMediaQuery } from './inject-media-query';

/**
 * Configuration options for `injectForcedColors`.
 */
export interface ForcedColorsOptions extends InjectorOptions {
  /**
   * Default forced-colors state returned during SSR or when `matchMedia` is unavailable.
   * Defaults to `false`.
   */
  defaultValue?: boolean;
}

/**
 * Tracks user `forced-colors: active` preference reactively via media query.
 * SSR-safe: returns `options.defaultValue` (or `false`) on the server.
 * Layers on top of `injectMediaQuery`.
 */
export function injectForcedColors(options?: ForcedColorsOptions): Signal<boolean> {
  return assertInjector(injectForcedColors, options?.injector, () =>
    injectMediaQuery('(forced-colors: active)', options),
  );
}
