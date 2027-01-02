// Internal accessibility helpers shared by OlPopupService and OlPopupComponent.

/** Default accessible dialog label when neither `ariaLabel` nor `ariaLabelledBy` is provided. */
export const DEFAULT_POPUP_ARIA_LABEL = 'Map popup';

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface DialogAttributeOptions {
  readonly ariaLabel?: string;
  readonly ariaLabelledBy?: string | null;
}

/**
 * Applies WCAG 2.2 dialog semantics (`role="dialog"`, `tabindex="-1"`, and an accessible name
 * via `aria-labelledby` or `aria-label`) to a popup container element.
 */
export function applyDialogAttributes(
  element: HTMLElement,
  options: DialogAttributeOptions = {},
): void {
  element.setAttribute('role', 'dialog');
  element.setAttribute('tabindex', '-1');

  if (options.ariaLabelledBy) {
    element.setAttribute('aria-labelledby', options.ariaLabelledBy);
    element.removeAttribute('aria-label');
  } else {
    element.removeAttribute('aria-labelledby');
    element.setAttribute('aria-label', options.ariaLabel ?? DEFAULT_POPUP_ARIA_LABEL);
  }
}

/**
 * Moves keyboard focus to the first focusable descendant inside `container`,
 * falling back to `container` itself (which carries `tabindex="-1"`).
 */
export function focusPopupElement(container: HTMLElement): void {
  const focusTarget = container.querySelector<HTMLElement>(FOCUSABLE_SELECTOR) ?? container;
  if (typeof focusTarget.focus === 'function') {
    focusTarget.focus();
  }
}

/**
 * Restores keyboard focus to `previous` when it is still connected to the DOM
 * and focus currently resides inside `container` or fell back to the document body.
 */
export function restoreFocusElement(
  previous: HTMLElement | null,
  container: HTMLElement,
  doc: Document | null,
): void {
  if (!previous || !previous.isConnected || !doc) return;
  const active = doc.activeElement;
  const focusInsidePopup = active !== null && container.contains(active);
  const focusOnDocumentFallback =
    active === null || active === doc.body || active === doc.documentElement;
  if (focusInsidePopup || focusOnDocumentFallback) {
    previous.focus();
  }
}
