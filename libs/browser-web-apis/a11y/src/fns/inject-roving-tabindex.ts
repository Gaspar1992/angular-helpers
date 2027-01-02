import {
  DestroyRef,
  DOCUMENT,
  effect,
  ElementRef,
  inject,
  Injector,
  isSignal,
  NgZone,
  PLATFORM_ID,
  signal,
  untracked,
  type Signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions, type MaybeSignal } from '@angular-helpers/core';
import type { ElementInput } from '@angular-helpers/browser-web-apis/common';

const DEFAULT_ROVING_ITEM_SELECTOR = [
  '[role="menuitem"]',
  '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]',
  '[role="option"]',
  '[role="tab"]',
  '[role="radio"]',
  '[role="gridcell"]',
  '[role="treeitem"]',
  'button',
  'a[href]',
  '[data-roving-item]',
].join(',');

/**
 * Layout orientation supported by `injectRovingTabindex`.
 */
export type RovingTabindexOrientation = 'horizontal' | 'vertical' | 'grid';

/**
 * Reading direction for horizontal arrow key navigation.
 */
export type RovingTabindexDirection = 'ltr' | 'rtl' | 'auto';

/**
 * Configuration options for `injectRovingTabindex`.
 */
export interface RovingTabindexOptions extends InjectorOptions {
  /**
   * Navigation orientation: `'horizontal'` (Left/Right), `'vertical'` (Up/Down),
   * or `'grid'` (Left/Right/Up/Down using `columns`). Defaults to `'horizontal'`.
   */
  orientation?: RovingTabindexOrientation;
  /**
   * Number of columns per row when `orientation` is `'grid'`.
   * Accepts a static number or reactive signal. Defaults to `1`.
   */
  columns?: MaybeSignal<number>;
  /**
   * Whether arrow navigation wraps around from the last enabled item to the first
   * (and vice versa). Defaults to `true`.
   */
  loop?: boolean;
  /**
   * Horizontal text direction. `'auto'` resolves from `dir` attributes or computed style.
   * Defaults to `'auto'`.
   */
  direction?: RovingTabindexDirection;
  /**
   * CSS selector used to discover navigable items inside the container when `items`
   * is not explicitly provided.
   */
  itemSelector?: string;
  /**
   * Explicit list (or signal list, e.g. `viewChildren`) of roving items.
   * When provided, takes precedence over `itemSelector`.
   */
  items?: MaybeSignal<readonly (Element | ElementRef<Element>)[]>;
  /**
   * Initial active item index. Defaults to `0`.
   */
  initialIndex?: number;
  /**
   * Custom predicate to determine whether an item should be skipped during navigation.
   * Defaults to checking `disabled`, `aria-disabled="true"`, `hidden`, and `inert`.
   */
  isItemDisabled?: (item: Element, index: number) => boolean;
  /**
   * Attach and run DOM `keydown` and `focusin` listeners outside `NgZone` when available,
   * re-entering `NgZone` only when the active index changes. Defaults to `true`.
   */
  runOutsideAngular?: boolean;
  /**
   * Optional callback invoked whenever the active item index changes.
   */
  onActiveIndexChange?: (index: number, item: HTMLElement | null) => void;
}

/**
 * Reactive handle returned by `injectRovingTabindex`.
 */
export interface RovingTabindexRef {
  /**
   * Readonly signal holding the currently active item index, or `-1` when no enabled item exists.
   */
  readonly activeIndex: Signal<number>;
  /**
   * Set the active item index, update `tabindex` attributes across items,
   * and optionally move DOM focus to the item.
   */
  readonly setActiveIndex: (index: number, options?: { focus?: boolean }) => void;
  /**
   * Move DOM focus to the currently active item.
   */
  readonly focusActive: () => void;
  /**
   * Move focus and active index to the next enabled item.
   */
  readonly next: () => void;
  /**
   * Move focus and active index to the previous enabled item.
   */
  readonly previous: () => void;
  /**
   * Move focus and active index to the first enabled item.
   */
  readonly first: () => void;
  /**
   * Move focus and active index to the last enabled item.
   */
  readonly last: () => void;
  /**
   * Re-synchronize `tabindex="0"` and `tabindex="-1"` attributes across current items.
   */
  readonly syncTabindex: () => void;
}

function resolveElement(input: ElementInput | null | undefined): Element | null {
  const raw = isSignal(input) ? input() : input;
  if (!raw) {
    return null;
  }
  return raw instanceof ElementRef ? raw.nativeElement : raw;
}

function unwrapElement(item: Element | ElementRef<Element>): Element {
  return item instanceof ElementRef ? item.nativeElement : item;
}

function isFocusableHtmlElement(el: Element): el is HTMLElement {
  return typeof (el as HTMLElement).focus === 'function';
}

function defaultIsItemDisabled(el: Element): boolean {
  if ('disabled' in el && Boolean((el as HTMLButtonElement).disabled)) {
    return true;
  }
  if (el.getAttribute('aria-disabled') === 'true') {
    return true;
  }
  if (el.hasAttribute('hidden') || el.hasAttribute('inert')) {
    return true;
  }
  return false;
}

function resolveDirection(
  container: Element,
  doc: Document,
  option: RovingTabindexDirection,
): 'ltr' | 'rtl' {
  if (option === 'ltr' || option === 'rtl') {
    return option;
  }

  const closestDir = container.closest('[dir]')?.getAttribute('dir')?.toLowerCase();
  if (closestDir === 'rtl') {
    return 'rtl';
  }
  if (closestDir === 'ltr') {
    return 'ltr';
  }

  const win = doc.defaultView;
  if (win) {
    const computedDir = win.getComputedStyle(container).direction;
    if (computedDir === 'rtl') {
      return 'rtl';
    }
  }

  return doc.documentElement?.getAttribute('dir')?.toLowerCase() === 'rtl' ? 'rtl' : 'ltr';
}

/**
 * Manages roving `tabindex` (`0` on the active item, `-1` on inactive items) and keyboard
 * navigation (Arrow keys, `Home`, `End`) across horizontal, vertical, or grid composite widgets
 * such as toolbars, menus, tablists, and grids.
 *
 * Satisfies WCAG 2.2 criteria 2.1.1 (Keyboard) and 2.4.3 (Focus Order).
 * SSR-safe: returns a no-op handle on the server without touching the DOM or attaching listeners.
 */
export function injectRovingTabindex(
  target: ElementInput,
  options?: RovingTabindexOptions,
): RovingTabindexRef {
  return assertInjector(injectRovingTabindex, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const initialIndex = options?.initialIndex ?? 0;
    const activeIndex = signal<number>(initialIndex);

    if (!isPlatformBrowser(platformId)) {
      return {
        activeIndex: activeIndex.asReadonly(),
        setActiveIndex: () => {},
        focusActive: () => {},
        next: () => {},
        previous: () => {},
        first: () => {},
        last: () => {},
        syncTabindex: () => {},
      };
    }

    const doc = inject(DOCUMENT);
    const destroyRef = inject(DestroyRef);
    const injector = inject(Injector);
    const ngZone = inject(NgZone, { optional: true });

    const orientation: RovingTabindexOrientation = options?.orientation ?? 'horizontal';
    const loop = options?.loop ?? true;
    const directionOption: RovingTabindexDirection = options?.direction ?? 'auto';
    const itemSelector = options?.itemSelector ?? DEFAULT_ROVING_ITEM_SELECTOR;
    const isItemDisabled = options?.isItemDisabled ?? defaultIsItemDisabled;
    const runOutsideAngular = options?.runOutsideAngular !== false;
    const onActiveIndexChange = options?.onActiveIndexChange;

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

    const getColumns = (): number => {
      const raw = options?.columns;
      const value = isSignal(raw) ? untracked(() => raw()) : (raw ?? 1);
      return Number.isFinite(value) && value >= 1 ? Math.floor(value) : 1;
    };

    const getItems = (container: Element | null): HTMLElement[] => {
      const itemsOption = options?.items;
      if (itemsOption !== undefined) {
        const list = isSignal(itemsOption) ? untracked(() => itemsOption()) : itemsOption;
        return list.map(unwrapElement).filter(isFocusableHtmlElement);
      }
      if (!container) {
        return [];
      }
      const queryRoot = container.shadowRoot ?? container;
      return Array.from(queryRoot.querySelectorAll(itemSelector)).filter(isFocusableHtmlElement);
    };

    const isEnabled = (items: readonly HTMLElement[], index: number): boolean => {
      if (index < 0 || index >= items.length) {
        return false;
      }
      return !isItemDisabled(items[index], index);
    };

    const findFirstEnabled = (items: readonly HTMLElement[]): number => {
      for (let i = 0; i < items.length; i++) {
        if (isEnabled(items, i)) {
          return i;
        }
      }
      return -1;
    };

    const findLastEnabled = (items: readonly HTMLElement[]): number => {
      for (let i = items.length - 1; i >= 0; i--) {
        if (isEnabled(items, i)) {
          return i;
        }
      }
      return -1;
    };

    const findNextEnabled = (
      items: readonly HTMLElement[],
      fromIndex: number,
      step: number,
    ): number => {
      const len = items.length;
      if (len === 0) {
        return -1;
      }

      if (Math.abs(step) === 1) {
        let candidate = fromIndex;
        for (let i = 0; i < len; i++) {
          candidate += step;
          if (candidate < 0 || candidate >= len) {
            if (!loop) {
              return -1;
            }
            candidate = ((candidate % len) + len) % len;
          }
          if (isEnabled(items, candidate)) {
            return candidate;
          }
        }
        return -1;
      }

      // Multi-step movement (grid vertical navigation)
      let candidate = fromIndex + step;
      if (loop) {
        const visited = new Set<number>([fromIndex]);
        while (!visited.has(((candidate % len) + len) % len)) {
          const wrapped = ((candidate % len) + len) % len;
          visited.add(wrapped);
          if (isEnabled(items, wrapped)) {
            return wrapped;
          }
          candidate += step;
        }
        return -1;
      }

      while (candidate >= 0 && candidate < len) {
        if (isEnabled(items, candidate)) {
          return candidate;
        }
        candidate += step;
      }
      return -1;
    };

    const applyTabindexAttributes = (items: readonly HTMLElement[], active: number): void => {
      for (let i = 0; i < items.length; i++) {
        const targetTabindex = i === active ? '0' : '-1';
        if (items[i].getAttribute('tabindex') !== targetTabindex) {
          items[i].setAttribute('tabindex', targetTabindex);
        }
      }
    };

    const commitIndex = (
      items: readonly HTMLElement[],
      nextIndex: number,
      shouldFocus: boolean,
      notifyZone: boolean,
    ): void => {
      const previous = activeIndex();
      applyTabindexAttributes(items, nextIndex);

      if (nextIndex !== previous) {
        const update = (): void => {
          activeIndex.set(nextIndex);
          onActiveIndexChange?.(nextIndex, nextIndex >= 0 ? (items[nextIndex] ?? null) : null);
        };
        if (notifyZone) {
          runInside(update);
        } else {
          update();
        }
      }

      if (shouldFocus && nextIndex >= 0 && items[nextIndex]) {
        items[nextIndex].focus();
      }
    };

    const syncTabindex = (): void => {
      const container = untracked(() => resolveElement(target));
      const items = getItems(container);
      if (items.length === 0) {
        if (activeIndex() !== -1) {
          activeIndex.set(-1);
        }
        return;
      }

      const current = activeIndex();
      const resolved = isEnabled(items, current) ? current : findFirstEnabled(items);
      applyTabindexAttributes(items, resolved);
      if (resolved !== current) {
        activeIndex.set(resolved);
      }
    };

    const setActiveIndex = (index: number, setOptions?: { focus?: boolean }): void => {
      const container = untracked(() => resolveElement(target));
      const items = getItems(container);
      if (!isEnabled(items, index)) {
        return;
      }
      commitIndex(items, index, setOptions?.focus ?? false, false);
    };

    const focusActive = (): void => {
      const container = untracked(() => resolveElement(target));
      const items = getItems(container);
      const current = activeIndex();
      const resolved = isEnabled(items, current) ? current : findFirstEnabled(items);
      if (resolved >= 0 && items[resolved]) {
        applyTabindexAttributes(items, resolved);
        if (resolved !== current) {
          activeIndex.set(resolved);
        }
        items[resolved].focus();
      }
    };

    const moveByStep = (step: number, fromEvent: boolean): boolean => {
      const container = untracked(() => resolveElement(target));
      const items = getItems(container);
      if (items.length === 0) {
        return false;
      }
      const current = activeIndex();
      const base = isEnabled(items, current) ? current : findFirstEnabled(items);
      if (base === -1) {
        return false;
      }
      const nextIdx = findNextEnabled(items, base, step);
      if (nextIdx === -1) {
        return false;
      }
      commitIndex(items, nextIdx, true, fromEvent);
      return true;
    };

    const next = (): void => {
      moveByStep(1, false);
    };

    const previous = (): void => {
      moveByStep(-1, false);
    };

    const first = (): void => {
      const container = untracked(() => resolveElement(target));
      const items = getItems(container);
      const firstIdx = findFirstEnabled(items);
      if (firstIdx !== -1) {
        commitIndex(items, firstIdx, true, false);
      }
    };

    const last = (): void => {
      const container = untracked(() => resolveElement(target));
      const items = getItems(container);
      const lastIdx = findLastEnabled(items);
      if (lastIdx !== -1) {
        commitIndex(items, lastIdx, true, false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.altKey || event.ctrlKey || event.metaKey) {
        return;
      }

      const container = untracked(() => resolveElement(target));
      if (!container) {
        return;
      }

      const items = getItems(container);
      if (items.length === 0) {
        return;
      }

      const dir = resolveDirection(container, doc, directionOption);
      const horizontalSign = dir === 'rtl' ? -1 : 1;

      let handled = false;
      let targetIdx = -1;

      if (event.key === 'Home') {
        handled = true;
        targetIdx = findFirstEnabled(items);
      } else if (event.key === 'End') {
        handled = true;
        targetIdx = findLastEnabled(items);
      } else if (
        (orientation === 'horizontal' || orientation === 'grid') &&
        (event.key === 'ArrowRight' || event.key === 'ArrowLeft')
      ) {
        handled = true;
        const step = event.key === 'ArrowRight' ? horizontalSign : -horizontalSign;
        const current = activeIndex();
        const base = isEnabled(items, current) ? current : findFirstEnabled(items);
        if (base !== -1) {
          targetIdx = findNextEnabled(items, base, step);
        }
      } else if (
        (orientation === 'vertical' || orientation === 'grid') &&
        (event.key === 'ArrowDown' || event.key === 'ArrowUp')
      ) {
        handled = true;
        const cols = orientation === 'grid' ? getColumns() : 1;
        const step = event.key === 'ArrowDown' ? cols : -cols;
        const current = activeIndex();
        const base = isEnabled(items, current) ? current : findFirstEnabled(items);
        if (base !== -1) {
          targetIdx = findNextEnabled(items, base, step);
        }
      }

      if (!handled) {
        return;
      }

      event.preventDefault();
      if (targetIdx !== -1) {
        commitIndex(items, targetIdx, true, true);
      }
    };

    const handleFocusIn = (event: FocusEvent): void => {
      const container = untracked(() => resolveElement(target));
      if (!container) {
        return;
      }

      const items = getItems(container);
      const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target];
      for (const node of path) {
        const idx = items.indexOf(node as HTMLElement);
        if (idx !== -1 && isEnabled(items, idx)) {
          commitIndex(items, idx, false, true);
          return;
        }
      }
    };

    let attachedElement: EventTarget | null = null;

    const detach = (): void => {
      if (attachedElement) {
        attachedElement.removeEventListener('keydown', handleKeyDown as EventListener);
        attachedElement.removeEventListener('focusin', handleFocusIn as EventListener);
        attachedElement = null;
      }
    };

    const attach = (container: Element | null): void => {
      const listenTarget: EventTarget | null = container
        ? (container.shadowRoot ?? container)
        : null;
      if (listenTarget === attachedElement) {
        syncTabindex();
        return;
      }
      detach();
      if (!listenTarget) {
        return;
      }
      attachedElement = listenTarget;
      runOutside(() => {
        listenTarget.addEventListener('keydown', handleKeyDown as EventListener);
        listenTarget.addEventListener('focusin', handleFocusIn as EventListener);
      });
      syncTabindex();
    };

    attach(untracked(() => resolveElement(target)));

    const effectRef =
      isSignal(target) || isSignal(options?.items)
        ? effect(
            () => {
              const container = resolveElement(target);
              if (isSignal(options?.items)) {
                options.items();
              }
              attach(container);
            },
            { injector },
          )
        : null;

    destroyRef.onDestroy(() => {
      effectRef?.destroy();
      detach();
    });

    return {
      activeIndex: activeIndex.asReadonly(),
      setActiveIndex,
      focusActive,
      next,
      previous,
      first,
      last,
      syncTabindex,
    };
  });
}
