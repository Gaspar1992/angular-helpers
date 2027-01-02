import { computed, type Signal } from '@angular/core';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { injectMediaQuery } from './inject-media-query';

/**
 * CSS Media Queries Level 5 `prefers-contrast` preference value.
 */
export type PrefersContrastValue = 'no-preference' | 'more' | 'less' | 'custom';

/**
 * Configuration options for `injectPrefersContrast`.
 */
export interface PrefersContrastOptions extends InjectorOptions {
  /**
   * Default contrast preference returned during SSR or when `matchMedia` is unavailable.
   * Defaults to `'no-preference'`.
   */
  defaultValue?: PrefersContrastValue;
}

/**
 * Tracks the user's `prefers-contrast` media query preference reactively
 * (`'no-preference' | 'more' | 'less' | 'custom'`).
 * SSR-safe: returns `options.defaultValue` (or `'no-preference'`) on the server.
 * Layers on top of `injectMediaQuery`.
 */
export function injectPrefersContrast(
  options?: PrefersContrastOptions,
): Signal<PrefersContrastValue> {
  return assertInjector(injectPrefersContrast, options?.injector, () => {
    const defaultValue: PrefersContrastValue = options?.defaultValue ?? 'no-preference';
    const more = injectMediaQuery('(prefers-contrast: more)', {
      defaultValue: defaultValue === 'more',
    });
    const less = injectMediaQuery('(prefers-contrast: less)', {
      defaultValue: defaultValue === 'less',
    });
    const custom = injectMediaQuery('(prefers-contrast: custom)', {
      defaultValue: defaultValue === 'custom',
    });

    return computed<PrefersContrastValue>(() => {
      if (more()) {
        return 'more';
      }
      if (less()) {
        return 'less';
      }
      if (custom()) {
        return 'custom';
      }
      return 'no-preference';
    });
  });
}
