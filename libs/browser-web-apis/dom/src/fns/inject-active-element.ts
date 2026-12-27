import { DOCUMENT, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';

import { injectEventListener } from './inject-event-listener';

/**
 * Configuration options for `injectActiveElement`.
 */
export interface ActiveElementOptions extends InjectorOptions {
  /**
   * Traverse open shadow roots (`activeElement.shadowRoot?.activeElement`) to resolve
   * the deepest focused element. Defaults to `true`.
   */
  deep?: boolean;
}

function getActiveElement(doc: Document | null | undefined, deep: boolean): Element | null {
  let active: Element | null = doc?.activeElement ?? null;
  if (deep) {
    while (active?.shadowRoot?.activeElement) {
      active = active.shadowRoot.activeElement;
    }
  }
  return active;
}

/**
 * Tracks the currently focused DOM element reactively via `DOCUMENT` `focusin` and `focusout` events.
 * Optionally traverses open shadow roots (`deep: true` by default).
 *
 * SSR-safe: returns a readonly signal with `null` on the server without attaching listeners.
 */
export function injectActiveElement(options?: ActiveElementOptions): Signal<Element | null> {
  return assertInjector(injectActiveElement, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const doc = inject(DOCUMENT);
    const isBrowser = isPlatformBrowser(platformId);
    const deep = options?.deep ?? true;

    const activeElement = signal<Element | null>(isBrowser ? getActiveElement(doc, deep) : null);

    if (isBrowser && doc) {
      const handleFocusIn = (): void => {
        activeElement.set(getActiveElement(doc, deep));
      };

      const handleFocusOut = (event: FocusEvent): void => {
        if (event.relatedTarget !== null) {
          return;
        }
        activeElement.set(getActiveElement(doc, deep));
      };

      injectEventListener(doc, 'focusin', handleFocusIn, { passive: true });
      injectEventListener(doc, 'focusout', handleFocusOut, { passive: true });
    }

    return activeElement.asReadonly();
  });
}
