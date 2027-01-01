import {
  DestroyRef,
  DOCUMENT,
  ElementRef,
  inject,
  isSignal,
  PLATFORM_ID,
  signal,
  type Signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { type ElementInput } from '@angular-helpers/browser-web-apis/common';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  'audio[controls]',
  'video[controls]',
  '[contenteditable]:not([contenteditable="false"])',
  'details > summary:first-of-type',
  '[tabindex]',
].join(',');

/**
 * Configuration options for `injectFocusTrap`.
 */
export interface FocusTrapOptions extends InjectorOptions {
  /**
   * Automatically move focus into the trap container when `activate()` is called.
   * Defaults to `true`.
   */
  autoFocus?: boolean;
  /**
   * Restore focus to the previously focused element when `deactivate()` is called
   * or when the injection context is destroyed. Defaults to `true`.
   */
  restoreFocus?: boolean;
  /**
   * Specific element (CSS selector, `Element`, `ElementRef`, or `Signal`) to focus
   * first when `activate()` runs with `autoFocus: true`. Falls back to the first
   * focusable element inside the container if not found.
   */
  initialFocus?: string | ElementInput;
  /**
   * Optional callback invoked when the user presses `Escape` while the trap is active.
   */
  onEscape?: (event: KeyboardEvent) => void;
}

/**
 * Reactive handle returned by `injectFocusTrap`.
 */
export interface FocusTrapRef {
  /**
   * Whether the focus trap is currently active.
   */
  readonly isActive: Signal<boolean>;
  /**
   * Activate the focus trap, attach keyboard listeners, and optionally move focus inside.
   */
  readonly activate: () => void;
  /**
   * Deactivate the focus trap, detach keyboard listeners, and optionally restore prior focus.
   */
  readonly deactivate: () => void;
  /**
   * Focus the first visible focusable element inside the trap container,
   * or the container itself with `tabindex="-1"` when no focusable children exist.
   */
  readonly focusFirst: () => void;
}

function resolveElement(input: ElementInput | null | undefined): Element | null {
  const raw = isSignal(input) ? input() : input;
  if (!raw) {
    return null;
  }
  return raw instanceof ElementRef ? raw.nativeElement : raw;
}

function isFocusableElement(el: Element): el is HTMLElement {
  return typeof (el as HTMLElement).focus === 'function';
}

function getDeepActiveElement(doc: Document | null | undefined): Element | null {
  let active: Element | null = doc?.activeElement ?? null;
  while (active?.shadowRoot?.activeElement) {
    active = active.shadowRoot.activeElement;
  }
  return active;
}

function isSubtreeHidden(el: Element, win: Window | null): boolean {
  if (el.hasAttribute('hidden') || el.hasAttribute('inert')) {
    return true;
  }
  if (win) {
    const style = win.getComputedStyle(el);
    if (style.display === 'none') {
      return true;
    }
  }
  return false;
}

function isElementTabbable(el: Element, win: Window | null): el is HTMLElement {
  if (!isFocusableElement(el)) {
    return false;
  }

  if (typeof el.matches !== 'function' || !el.matches(FOCUSABLE_SELECTOR)) {
    return false;
  }

  if ('disabled' in el && Boolean((el as HTMLButtonElement).disabled)) {
    return false;
  }

  if (el.hasAttribute('tabindex')) {
    const tabindex = Number.parseInt(el.getAttribute('tabindex') ?? '', 10);
    if (Number.isNaN(tabindex) || tabindex < 0) {
      return false;
    }
  }

  if (win) {
    const style = win.getComputedStyle(el);
    if (style.visibility === 'hidden' || style.visibility === 'collapse') {
      return false;
    }
  }

  return true;
}

function collectFocusableElements(
  root: Element | ShadowRoot,
  win: Window | null,
  result: HTMLElement[],
  visited: Set<Element>,
): void {
  const children = root.children;
  const isClosedDetails =
    root instanceof Element && root.tagName === 'DETAILS' && !root.hasAttribute('open');
  let sawSummary = false;

  for (let i = 0; i < children.length; i++) {
    const el = children[i];
    if (visited.has(el)) {
      continue;
    }

    if (isClosedDetails) {
      if (el.tagName === 'SUMMARY' && !sawSummary) {
        sawSummary = true;
      } else {
        continue;
      }
    }

    visited.add(el);

    if (isSubtreeHidden(el, win)) {
      continue;
    }

    if (isElementTabbable(el, win)) {
      result.push(el);
    }

    if (el.tagName === 'SLOT' && typeof (el as HTMLSlotElement).assignedElements === 'function') {
      const assigned = (el as HTMLSlotElement).assignedElements({ flatten: true });
      for (const slotted of assigned) {
        if (visited.has(slotted) || isSubtreeHidden(slotted, win)) {
          continue;
        }
        visited.add(slotted);
        if (isElementTabbable(slotted, win)) {
          result.push(slotted);
        }
        if (slotted.shadowRoot) {
          collectFocusableElements(slotted.shadowRoot, win, result, visited);
        } else {
          collectFocusableElements(slotted, win, result, visited);
        }
      }
    } else if (el.shadowRoot) {
      collectFocusableElements(el.shadowRoot, win, result, visited);
    } else {
      collectFocusableElements(el, win, result, visited);
    }
  }
}

function getFocusableElements(container: Element, doc: Document): HTMLElement[] {
  const win = doc.defaultView;
  if (isSubtreeHidden(container, win)) {
    return [];
  }
  const result: HTMLElement[] = [];
  const visited = new Set<Element>();
  if (container.shadowRoot) {
    collectFocusableElements(container.shadowRoot, win, result, visited);
  } else {
    collectFocusableElements(container, win, result, visited);
  }
  return result;
}

function querySelectorDeep(root: Element | ShadowRoot, selector: string): Element | null {
  const direct = root.querySelector(selector);
  if (direct) {
    return direct;
  }

  const children = root.children;
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (child.shadowRoot) {
      const found = querySelectorDeep(child.shadowRoot, selector);
      if (found) {
        return found;
      }
    }
    const nested = querySelectorDeep(child, selector);
    if (nested) {
      return nested;
    }
  }

  return null;
}

/**
 * Traps keyboard focus (`Tab` and `Shift+Tab`) inside a target container element,
 * with open shadow root traversal, optional `Escape` handling, and automatic focus restoration.
 *
 * Satisfies WCAG 2.2 criteria 2.1.1 (Keyboard), 2.1.2 (No Keyboard Trap), and 2.4.3 (Focus Order).
 * SSR-safe: returns a no-op handle on the server without touching the DOM or attaching listeners.
 */
export function injectFocusTrap(target: ElementInput, options?: FocusTrapOptions): FocusTrapRef {
  return assertInjector(injectFocusTrap, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const isActive = signal(false);

    if (!isPlatformBrowser(platformId)) {
      return {
        isActive: isActive.asReadonly(),
        activate: () => {},
        deactivate: () => {},
        focusFirst: () => {},
      };
    }

    const doc = inject(DOCUMENT);
    const destroyRef = inject(DestroyRef);
    const autoFocus = options?.autoFocus ?? true;
    const restoreFocus = options?.restoreFocus ?? true;

    let previouslyFocusedElement: HTMLElement | null = null;
    let addedTabindexContainer: Element | null = null;

    const cleanupContainerTabindex = (): void => {
      if (addedTabindexContainer) {
        addedTabindexContainer.removeAttribute('tabindex');
        addedTabindexContainer = null;
      }
    };

    const focusContainerFallback = (container: Element): void => {
      if (!isFocusableElement(container)) {
        return;
      }
      if (!container.hasAttribute('tabindex')) {
        cleanupContainerTabindex();
        container.setAttribute('tabindex', '-1');
        addedTabindexContainer = container;
      }
      container.focus();
    };

    const focusFirst = (): void => {
      const container = resolveElement(target);
      if (!container) {
        return;
      }

      const focusable = getFocusableElements(container, doc);
      if (focusable.length > 0) {
        focusable[0].focus();
        return;
      }

      focusContainerFallback(container);
    };

    const focusInitial = (): void => {
      const container = resolveElement(target);
      if (!container) {
        return;
      }

      const initialFocus = options?.initialFocus;
      if (initialFocus !== undefined) {
        const candidate =
          typeof initialFocus === 'string'
            ? initialFocus.length > 0
              ? querySelectorDeep(container.shadowRoot ?? container, initialFocus)
              : null
            : resolveElement(initialFocus);

        if (
          candidate &&
          isFocusableElement(candidate) &&
          !isSubtreeHidden(candidate, doc.defaultView)
        ) {
          candidate.focus();
          return;
        }
      }

      focusFirst();
    };

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (!isActive()) {
        return;
      }

      if (event.key === 'Escape') {
        options?.onEscape?.(event);
        return;
      }

      if (event.key !== 'Tab') {
        return;
      }

      const container = resolveElement(target);
      if (!container) {
        return;
      }

      const focusable = getFocusableElements(container, doc);
      if (focusable.length === 0) {
        event.preventDefault();
        focusContainerFallback(container);
        return;
      }

      const active = getDeepActiveElement(doc);
      const currentIndex = active ? focusable.indexOf(active as HTMLElement) : -1;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (event.shiftKey) {
        if (currentIndex <= 0) {
          event.preventDefault();
          last.focus();
        }
      } else if (currentIndex === -1 || currentIndex === focusable.length - 1) {
        event.preventDefault();
        first.focus();
      }
    };

    const activate = (): void => {
      if (isActive()) {
        return;
      }

      const activeEl = getDeepActiveElement(doc);
      previouslyFocusedElement = activeEl && isFocusableElement(activeEl) ? activeEl : null;

      doc.addEventListener('keydown', handleKeyDown);
      isActive.set(true);

      if (autoFocus) {
        focusInitial();
      }
    };

    const deactivate = (): void => {
      if (!isActive()) {
        return;
      }

      doc.removeEventListener('keydown', handleKeyDown);
      isActive.set(false);
      cleanupContainerTabindex();

      const elementToRestore = previouslyFocusedElement;
      previouslyFocusedElement = null;

      if (restoreFocus && elementToRestore && elementToRestore.isConnected) {
        elementToRestore.focus();
      }
    };

    destroyRef.onDestroy(deactivate);

    return {
      isActive: isActive.asReadonly(),
      activate,
      deactivate,
      focusFirst,
    };
  });
}
