import { type Signal } from '@angular/core';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { injectMediaQuery } from './inject-media-query';

export interface PreferredColorSchemeOptions extends InjectorOptions {
  defaultValue?: boolean;
}

/**
 * Tracks user prefers-color-scheme: dark preference reactively via media query.
 * SSR-safe: returns options.defaultValue (or false) on the server.
 * Layers on top of `injectMediaQuery`.
 */
export function injectPreferredColorScheme(options?: PreferredColorSchemeOptions): Signal<boolean> {
  return assertInjector(injectPreferredColorScheme, options?.injector, () =>
    injectMediaQuery('(prefers-color-scheme: dark)', options),
  );
}
