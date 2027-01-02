import {
  DestroyRef,
  DOCUMENT,
  ElementRef,
  inject,
  isSignal,
  NgZone,
  PLATFORM_ID,
  signal,
  type Signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import type { ElementInput } from '@angular-helpers/browser-web-apis/common';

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
  /**
   * Attach and run the document `keydown` listener outside `NgZone` via
   * `NgZone.runOutsideAngular()` to avoid triggering change detection on every keystroke.
   * When `Escape` is pressed and `onEscape` is provided, re-enters `NgZone` to invoke it.
   * Defaults to `true`.
   */
  runOutsideAngular?: boolean;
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

const activeTrapStacks = new WeakMap<Document, symbol[]>();

function pushActiveTrap(doc: Document, token: symbol): void {
  let stack = activeTrapStacks.get(doc);
  if (!stack) {
    stack = [];
    activeTrapStacks.set(doc, stack);
  }
  const existingIndex = stack.indexOf(token);
  if (existingIndex !== -1) {
    stack.splice(existingIndex, 1);
  }
  stack.push(token);
}

function removeActiveTrap(doc: Document, token: symbol): void {
  const stack = activeTrapStacks.get(doc);
  if (!stack) {
    return;
  }
  const index = stack.indexOf(token);
  if (index !== -1) {
    stack.splice(index, 1);
  }
  if (stack.length === 0) {
    activeTrapStacks.delete(doc);
  }
}

function isTopActiveTrap(doc: Document, token: symbol): boolean {
  const stack = activeTrapStacks.get(doc);
  return Boolean(stack && stack.length > 0 && stack[stack.length - 1] === token);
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

function isFirstSummaryChild(details: Element, el: Element): boolean {
  const children = details.children;
  for (let i = 0; i < children.length; i++) {
    if (children[i].tagName === 'SUMMARY') {
      return children[i] === el;
    }
  }
  return false;
}

function isHiddenByClosedDetails(el: Element): boolean {
  const parent = el.parentElement;
  if (!parent || parent.tagName !== 'DETAILS' || parent.hasAttribute('open')) {
    return false;
  }
  return el.tagName !== 'SUMMARY' || !isFirstSummaryChild(parent, el);
}

function isSubtreeHiddenCached(
  el: Element,
  root: Element | ShadowRoot,
  win: Window | null,
  hiddenCache: Map<Element, boolean>,
): boolean {
  const cached = hiddenCache.get(el);
  if (cached !== undefined) {
    return cached;
  }

  if (el.hasAttribute('hidden') || el.hasAttribute('inert') || isHiddenByClosedDetails(el)) {
    hiddenCache.set(el, true);
    return true;
  }

  const parent = el.parentElement;
  if (parent && parent !== root && isSubtreeHiddenCached(parent, root, win, hiddenCache)) {
    hiddenCache.set(el, true);
    return true;
  }

  if (win) {
    const style = win.getComputedStyle(el);
    if (style.display === 'none') {
      hiddenCache.set(el, true);
      return true;
    }
  }

  hiddenCache.set(el, false);
  return false;
}

function hasOpaqueBoundaryAncestor(
  el: Element,
  root: Element | ShadowRoot,
  opaqueBoundaries: Set<Element>,
): boolean {
  let parent = el.parentElement;
  while (parent && parent !== root) {
    if (opaqueBoundaries.has(parent)) {
      return true;
    }
    parent = parent.parentElement;
  }
  return false;
}

function isDisabledElement(el: Element): boolean {
  if (typeof el.matches === 'function') {
    try {
      if (el.matches(':disabled')) {
        return true;
      }
    } catch {
      // Fall back to property check for minimal DOM mocks
    }
  }

  return 'disabled' in el && Boolean((el as HTMLButtonElement).disabled);
}

function getParentElementAcrossShadow(el: Element): Element | null {
  if (el.parentElement) {
    return el.parentElement;
  }
  const rootNode = typeof el.getRootNode === 'function' ? el.getRootNode() : null;
  if (rootNode && 'host' in rootNode) {
    return (rootNode as ShadowRoot).host;
  }
  return null;
}

function isEligibleInitialFocus(el: Element, win: Window | null): el is HTMLElement {
  if (!isFocusableElement(el) || !el.isConnected || isDisabledElement(el)) {
    return false;
  }

  if (typeof el.matches === 'function' && !el.matches(FOCUSABLE_SELECTOR)) {
    return false;
  }

  let current: Element | null = el;
  while (current) {
    if (
      current.hasAttribute('hidden') ||
      current.hasAttribute('inert') ||
      isHiddenByClosedDetails(current)
    ) {
      return false;
    }

    if (win) {
      const style = win.getComputedStyle(current);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        style.visibility === 'collapse'
      ) {
        return false;
      }
    }

    current = getParentElementAcrossShadow(current);
  }

  return true;
}

function passesTabbableAttributes(el: Element): el is HTMLElement {
  if (!isFocusableElement(el)) {
    return false;
  }

  if (isDisabledElement(el)) {
    return false;
  }

  if (el.hasAttribute('tabindex')) {
    const tabindex = Number.parseInt(el.getAttribute('tabindex') ?? '', 10);
    if (Number.isNaN(tabindex) || tabindex < 0) {
      return false;
    }
  }

  return true;
}

function isCandidateTabbable(
  el: Element,
  root: Element | ShadowRoot,
  win: Window | null,
  hiddenCache: Map<Element, boolean>,
  opaqueBoundaries?: Set<Element>,
): el is HTMLElement {
  if (!passesTabbableAttributes(el)) {
    return false;
  }

  if (opaqueBoundaries && hasOpaqueBoundaryAncestor(el, root, opaqueBoundaries)) {
    return false;
  }

  const cachedHidden = hiddenCache.get(el);
  if (cachedHidden === true) {
    return false;
  }

  if (el.hasAttribute('hidden') || el.hasAttribute('inert') || isHiddenByClosedDetails(el)) {
    hiddenCache.set(el, true);
    return false;
  }

  const parent = el.parentElement;
  if (parent && parent !== root && isSubtreeHiddenCached(parent, root, win, hiddenCache)) {
    hiddenCache.set(el, true);
    return false;
  }

  if (win) {
    const style = win.getComputedStyle(el);
    if (style.display === 'none') {
      hiddenCache.set(el, true);
      return false;
    }
    hiddenCache.set(el, false);
    if (style.visibility === 'hidden' || style.visibility === 'collapse') {
      return false;
    }
  } else {
    hiddenCache.set(el, false);
  }

  return true;
}

function checkSlottedElement(
  el: Element,
  win: Window | null,
  hiddenCache: Map<Element, boolean>,
): 'hidden' | 'visible' | 'tabbable' {
  if (el.hasAttribute('hidden') || el.hasAttribute('inert')) {
    hiddenCache.set(el, true);
    return 'hidden';
  }

  const style = win ? win.getComputedStyle(el) : null;
  if (style && style.display === 'none') {
    hiddenCache.set(el, true);
    return 'hidden';
  }

  hiddenCache.set(el, false);

  if (
    passesTabbableAttributes(el) &&
    typeof el.matches === 'function' &&
    el.matches(FOCUSABLE_SELECTOR) &&
    (!style || (style.visibility !== 'hidden' && style.visibility !== 'collapse'))
  ) {
    return 'tabbable';
  }

  return 'visible';
}

function isSlotWithAssignedElements(el: Element): el is HTMLSlotElement {
  return el.tagName === 'SLOT' && typeof (el as HTMLSlotElement).assignedElements === 'function';
}

function findBoundaryNodes(root: Element | ShadowRoot, out: Element[]): void {
  const children = root.children;
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (child.shadowRoot || isSlotWithAssignedElements(child)) {
      out.push(child);
      continue;
    }
    if (child.children.length > 0) {
      findBoundaryNodes(child, out);
    }
  }
}

const DOCUMENT_POSITION_FOLLOWING = 4;

function sortInDocumentOrder(elements: Element[]): Element[] {
  if (elements.length <= 1) {
    return elements;
  }
  return elements.sort((a, b) => {
    if (a === b) {
      return 0;
    }
    return a.compareDocumentPosition(b) & DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  });
}

function collectFocusableElements(
  root: Element | ShadowRoot,
  win: Window | null,
  result: HTMLElement[],
  visited: Set<Element>,
  hiddenCache: Map<Element, boolean>,
): void {
  const candidates = sortInDocumentOrder(Array.from(root.querySelectorAll(FOCUSABLE_SELECTOR)));
  const boundaryNodes: Element[] = [];
  findBoundaryNodes(root, boundaryNodes);

  if (boundaryNodes.length === 0) {
    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      if (visited.has(el)) {
        continue;
      }
      visited.add(el);
      if (isCandidateTabbable(el, root, win, hiddenCache)) {
        result.push(el);
      }
    }
    return;
  }

  const opaqueBoundaries = new Set<Element>(boundaryNodes);
  let ci = 0;
  let bi = 0;

  while (ci < candidates.length || bi < boundaryNodes.length) {
    const cand = ci < candidates.length ? candidates[ci] : null;
    const bound = bi < boundaryNodes.length ? boundaryNodes[bi] : null;

    const processCandidate =
      cand !== null &&
      (bound === null ||
        cand === bound ||
        Boolean(cand.compareDocumentPosition(bound) & DOCUMENT_POSITION_FOLLOWING));

    if (processCandidate) {
      ci++;
      if (!visited.has(cand)) {
        visited.add(cand);
        if (isCandidateTabbable(cand, root, win, hiddenCache, opaqueBoundaries)) {
          result.push(cand);
        }
      }
      continue;
    }

    bi++;
    if (!bound) {
      continue;
    }
    visited.add(bound);
    if (isSubtreeHiddenCached(bound, root, win, hiddenCache)) {
      continue;
    }

    if (isSlotWithAssignedElements(bound)) {
      const assigned = bound.assignedElements({ flatten: true });
      for (const slotted of assigned) {
        if (visited.has(slotted)) {
          continue;
        }
        visited.add(slotted);
        const status = checkSlottedElement(slotted, win, hiddenCache);
        if (status === 'hidden') {
          continue;
        }
        if (status === 'tabbable') {
          result.push(slotted as HTMLElement);
        }
        collectFocusableElements(slotted.shadowRoot ?? slotted, win, result, visited, hiddenCache);
      }
    } else if (bound.shadowRoot) {
      collectFocusableElements(bound.shadowRoot, win, result, visited, hiddenCache);
    }
  }
}

function isNamedRadioInput(el: HTMLElement): el is HTMLInputElement {
  return (
    el.tagName === 'INPUT' &&
    (el as HTMLInputElement).type === 'radio' &&
    (el as HTMLInputElement).name.length > 0
  );
}

function collapseRadioGroups(elements: HTMLElement[], doc: Document): HTMLElement[] {
  let groupsByRoot: Map<
    Node | null,
    Map<HTMLFormElement | null, Map<string, HTMLInputElement[]>>
  > | null = null;

  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (!isNamedRadioInput(el)) {
      continue;
    }

    if (!groupsByRoot) {
      groupsByRoot = new Map();
    }

    const rootNode = typeof el.getRootNode === 'function' ? el.getRootNode() : null;
    let groupsByForm = groupsByRoot.get(rootNode);
    if (!groupsByForm) {
      groupsByForm = new Map();
      groupsByRoot.set(rootNode, groupsByForm);
    }

    const form = el.form ?? null;
    let groupsByName = groupsByForm.get(form);
    if (!groupsByName) {
      groupsByName = new Map();
      groupsByForm.set(form, groupsByName);
    }

    let group = groupsByName.get(el.name);
    if (!group) {
      group = [];
      groupsByName.set(el.name, group);
    }

    group.push(el);
  }

  if (!groupsByRoot) {
    return elements;
  }

  const active = getDeepActiveElement(doc);
  const keptRadios = new Set<HTMLElement>();

  for (const groupsByForm of groupsByRoot.values()) {
    for (const groupsByName of groupsByForm.values()) {
      for (const group of groupsByName.values()) {
        const checked = group.find((radio) => radio.checked);
        if (checked) {
          keptRadios.add(checked);
        } else if (active && group.includes(active as HTMLInputElement)) {
          keptRadios.add(active as HTMLInputElement);
        } else {
          keptRadios.add(group[0]);
        }
      }
    }
  }

  return elements.filter((el) => !isNamedRadioInput(el) || keptRadios.has(el));
}

function getFocusableElements(container: Element, doc: Document): HTMLElement[] {
  const win = doc.defaultView;
  const hiddenCache = new Map<Element, boolean>();
  if (isSubtreeHidden(container, win)) {
    hiddenCache.set(container, true);
    return [];
  }
  hiddenCache.set(container, false);
  const result: HTMLElement[] = [];
  const visited = new Set<Element>();
  collectFocusableElements(container.shadowRoot ?? container, win, result, visited, hiddenCache);
  return collapseRadioGroups(result, doc);
}

function findInShadowRoots(root: Element | ShadowRoot, selector: string): Element | null {
  const children = root.children;
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (child.shadowRoot) {
      const found = querySelectorDeep(child.shadowRoot, selector);
      if (found) {
        return found;
      }
    }
    if (child.children.length > 0) {
      const nested = findInShadowRoots(child, selector);
      if (nested) {
        return nested;
      }
    }
  }
  return null;
}

function querySelectorDeep(root: Element | ShadowRoot, selector: string): Element | null {
  const direct = root.querySelector(selector);
  if (direct) {
    return direct;
  }
  return findInShadowRoots(root, selector);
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
    const ngZone = inject(NgZone, { optional: true });
    const autoFocus = options?.autoFocus ?? true;
    const restoreFocus = options?.restoreFocus ?? true;
    const runOutsideAngular = options?.runOutsideAngular !== false;

    const runOutside = (fn: () => void): void => {
      if (runOutsideAngular && ngZone) {
        ngZone.runOutsideAngular(fn);
      } else {
        fn();
      }
    };

    const runInside = (fn: () => void): void => {
      if (runOutsideAngular && ngZone) {
        ngZone.run(fn);
      } else {
        fn();
      }
    };

    const trapToken = Symbol('focusTrap');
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

        if (candidate && isEligibleInitialFocus(candidate, doc.defaultView)) {
          candidate.focus();
          return;
        }
      }

      focusFirst();
    };

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (!isActive() || !isTopActiveTrap(doc, trapToken)) {
        return;
      }

      if (event.key === 'Escape') {
        const onEscape = options?.onEscape;
        if (onEscape) {
          runInside(() => onEscape(event));
        }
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

      pushActiveTrap(doc, trapToken);
      runOutside(() => {
        doc.addEventListener('keydown', handleKeyDown);
      });
      isActive.set(true);

      if (autoFocus) {
        focusInitial();
      }
    };

    const deactivate = (): void => {
      if (!isActive()) {
        return;
      }

      removeActiveTrap(doc, trapToken);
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
