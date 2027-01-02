import { InjectionToken } from '@angular/core';

/**
 * Optional override for triggering a full document reload (primarily for unit tests).
 */
export const PAGE_RELOAD_FN = new InjectionToken<() => void>('PAGE_RELOAD_FN');

export function reloadDocument(doc: Document, customReload?: (() => void) | null): void {
  if (customReload) {
    customReload();
    return;
  }
  doc.defaultView?.location.reload();
}
