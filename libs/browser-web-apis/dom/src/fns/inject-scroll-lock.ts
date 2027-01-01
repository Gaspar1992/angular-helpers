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

interface ScrollLockEntry {
  count: number;
  originalOverflow: string;
  originalPaddingRight: string;
}

const lockRegistry = new WeakMap<HTMLElement, ScrollLockEntry>();

/**
 * Configuration options for `injectScrollLock`.
 */
export interface ScrollLockOptions extends InjectorOptions {
  /**
   * Compensate for the vertical scrollbar width via `padding-right` when locking
   * `document.documentElement` or `document.body` to prevent horizontal layout shift.
   * Defaults to `true`.
   */
  compensateScrollbar?: boolean;
}

/**
 * Reactive handle returned by `injectScrollLock`.
 */
export interface ScrollLockRef {
  /**
   * Whether this scroll lock instance is currently holding a lock.
   */
  readonly isLocked: Signal<boolean>;
  /**
   * Acquire a scroll lock on the target element (idempotent per instance).
   */
  readonly lock: () => void;
  /**
   * Release this instance's scroll lock. Original inline styles are restored
   * only when the last active lock on the target element is released.
   */
  readonly unlock: () => void;
  /**
   * Toggle between locked and unlocked states.
   */
  readonly toggle: () => void;
}

function isStyleableElement(el: Element | null | undefined): el is HTMLElement {
  return Boolean(el && 'style' in el);
}

function resolveElement(input: ElementInput | null | undefined): Element | null {
  const raw = isSignal(input) ? input() : input;
  if (!raw) {
    return null;
  }
  return raw instanceof ElementRef ? raw.nativeElement : raw;
}

/**
 * Locks scrolling on a target element (defaulting to `document.documentElement`)
 * with WeakMap-based reference counting for nested overlays, scrollbar width
 * compensation to avoid layout shift, and automatic cleanup on `DestroyRef`.
 *
 * SSR-safe: returns a no-op handle on the server without touching `document` styles.
 */
export function injectScrollLock(
  target?: ElementInput | null,
  options?: ScrollLockOptions,
): ScrollLockRef {
  return assertInjector(injectScrollLock, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const isLocked = signal(false);

    if (!isPlatformBrowser(platformId)) {
      return {
        isLocked: isLocked.asReadonly(),
        lock: () => {},
        unlock: () => {},
        toggle: () => {},
      };
    }

    const doc = inject(DOCUMENT);
    const destroyRef = inject(DestroyRef);
    const compensateScrollbar = options?.compensateScrollbar ?? true;
    const hasExplicitTarget = target !== undefined && target !== null;

    let lockedTarget: HTMLElement | null = null;

    const resolveTarget = (): HTMLElement | null => {
      const el = hasExplicitTarget ? resolveElement(target) : doc.documentElement;
      return isStyleableElement(el) ? el : null;
    };

    const lock = (): void => {
      if (lockedTarget !== null) {
        return;
      }

      const el = resolveTarget();
      if (!el) {
        return;
      }

      const existing = lockRegistry.get(el);
      if (existing) {
        existing.count += 1;
      } else {
        const originalOverflow = el.style.overflow;
        const originalPaddingRight = el.style.paddingRight;

        if (compensateScrollbar && (el === doc.documentElement || el === doc.body)) {
          const win = doc.defaultView;
          const scrollbarWidth = win
            ? Math.max(0, win.innerWidth - doc.documentElement.clientWidth)
            : 0;

          if (scrollbarWidth > 0 && win) {
            const computedPaddingRight =
              Number.parseFloat(win.getComputedStyle(el).paddingRight) || 0;
            el.style.paddingRight = `${computedPaddingRight + scrollbarWidth}px`;
          }
        }

        el.style.overflow = 'hidden';

        lockRegistry.set(el, {
          count: 1,
          originalOverflow,
          originalPaddingRight,
        });
      }

      lockedTarget = el;
      isLocked.set(true);
    };

    const unlock = (): void => {
      if (lockedTarget === null) {
        return;
      }

      const el = lockedTarget;
      lockedTarget = null;
      isLocked.set(false);

      const entry = lockRegistry.get(el);
      if (!entry) {
        return;
      }

      entry.count -= 1;
      if (entry.count <= 0) {
        lockRegistry.delete(el);
        el.style.overflow = entry.originalOverflow;
        el.style.paddingRight = entry.originalPaddingRight;
      }
    };

    const toggle = (): void => {
      if (isLocked()) {
        unlock();
      } else {
        lock();
      }
    };

    destroyRef.onDestroy(unlock);

    return {
      isLocked: isLocked.asReadonly(),
      lock,
      unlock,
      toggle,
    };
  });
}
