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
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import type { ElementInput } from '@angular-helpers/browser-web-apis/common';

/**
 * Configuration options for `injectFocusWithin`.
 */
export interface FocusWithinOptions extends InjectorOptions {
  /**
   * Register `focusin` and `focusout` listeners outside `NgZone` when available,
   * re-entering `NgZone` only when the focus-within boolean changes. Defaults to `true`.
   */
  runOutsideAngular?: boolean;
}

function resolveElement(input: ElementInput | null | undefined): Element | null {
  const raw = isSignal(input) ? input() : input;
  if (!raw) {
    return null;
  }
  return raw instanceof ElementRef ? raw.nativeElement : raw;
}

function getDeepActiveElement(doc: Document | null | undefined): Element | null {
  let active: Element | null = doc?.activeElement ?? null;
  while (active?.shadowRoot?.activeElement) {
    active = active.shadowRoot.activeElement;
  }
  return active;
}

function isNodeWithinContainer(container: Element, node: Node | null): boolean {
  let current: Node | null = node;
  while (current) {
    if (current === container) {
      return true;
    }
    if (current.parentNode) {
      current = current.parentNode;
    } else if ('host' in current && (current as ShadowRoot).host) {
      current = (current as ShadowRoot).host;
    } else {
      return false;
    }
  }
  return false;
}

/**
 * Tracks whether DOM focus currently resides inside a target container element
 * (including across open shadow DOM boundaries).
 *
 * SSR-safe: returns a readonly `Signal<boolean>` initialized to `false` on the server
 * without attaching listeners.
 */
export function injectFocusWithin(
  target: ElementInput,
  options?: FocusWithinOptions,
): Signal<boolean> {
  return assertInjector(injectFocusWithin, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const isFocusedWithin = signal<boolean>(false);

    if (!isPlatformBrowser(platformId)) {
      return isFocusedWithin.asReadonly();
    }

    const doc = inject(DOCUMENT);
    const destroyRef = inject(DestroyRef);
    const injector = inject(Injector);
    const ngZone = inject(NgZone, { optional: true });
    const runOutsideAngular = options?.runOutsideAngular !== false;

    const runOutside = (fn: () => void): void => {
      if (runOutsideAngular && ngZone) {
        ngZone.runOutsideAngular(fn);
      } else {
        fn();
      }
    };

    const setFocused = (next: boolean): void => {
      if (isFocusedWithin() === next) {
        return;
      }
      if (runOutsideAngular && ngZone) {
        ngZone.run(() => isFocusedWithin.set(next));
      } else {
        isFocusedWithin.set(next);
      }
    };

    let attachedContainer: Element | null = null;

    const handleFocusIn = (): void => {
      setFocused(true);
    };

    const handleFocusOut = (event: FocusEvent): void => {
      const container = attachedContainer;
      if (!container) {
        setFocused(false);
        return;
      }
      const nextTarget = event.relatedTarget as Node | null;
      if (nextTarget && isNodeWithinContainer(container, nextTarget)) {
        return;
      }
      setFocused(false);
    };

    const detach = (): void => {
      if (attachedContainer) {
        attachedContainer.removeEventListener('focusin', handleFocusIn);
        attachedContainer.removeEventListener('focusout', handleFocusOut as EventListener);
        attachedContainer = null;
      }
    };

    const attach = (container: Element | null): void => {
      if (container === attachedContainer) {
        return;
      }
      detach();
      if (!container) {
        isFocusedWithin.set(false);
        return;
      }

      attachedContainer = container;
      isFocusedWithin.set(isNodeWithinContainer(container, getDeepActiveElement(doc)));

      runOutside(() => {
        container.addEventListener('focusin', handleFocusIn, { passive: true });
        container.addEventListener('focusout', handleFocusOut as EventListener, { passive: true });
      });
    };

    attach(untracked(() => resolveElement(target)));

    const effectRef = isSignal(target)
      ? effect(
          () => {
            attach(resolveElement(target));
          },
          { injector },
        )
      : null;

    destroyRef.onDestroy(() => {
      effectRef?.destroy();
      detach();
    });

    return isFocusedWithin.asReadonly();
  });
}
