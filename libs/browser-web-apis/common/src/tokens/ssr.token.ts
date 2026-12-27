import { PLATFORM_ID, inject, signal, type WritableSignal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
export { WINDOW, NAVIGATOR } from '@angular-helpers/core';

/**
 * Returns `true` when executing in a browser platform context, `false` in SSR.
 * Must be called in an injection context.
 */
export function injectIsBrowser(): boolean {
  return isPlatformBrowser(inject(PLATFORM_ID));
}

/**
 * Creates a WritableSignal that safely initializes a browser-only API.
 * In a browser environment, it evaluates `browserValueFn()`.
 * In an SSR environment, it returns `ssrFallbackValue` without executing browser APIs.
 *
 * Must be called in an injection context (e.g., class property initializer or constructor).
 *
 * @param browserValueFn A function that returns the initial value using browser APIs.
 * @param ssrFallbackValue The fallback value to use during Server-Side Rendering.
 */
export function createBrowserSignal<T>(
  browserValueFn: () => T,
  ssrFallbackValue: T,
): WritableSignal<T> {
  if (injectIsBrowser()) {
    return signal<T>(browserValueFn());
  }

  return signal<T>(ssrFallbackValue);
}
