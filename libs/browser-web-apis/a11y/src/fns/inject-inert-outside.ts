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
import type { ElementInput } from '@angular-helpers/browser-web-apis/common';

interface InertEntry {
  count: number;
  hadInertAttribute: boolean;
  originalInertValue: string | null;
}

const inertRegistry = new WeakMap<Element, InertEntry>();

const NON_VISUAL_TAGS = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'TEMPLATE']);

/**
 * Configuration options for `injectInertOutside`.
 */
export interface InertOutsideOptions extends InjectorOptions {
  /**
   * Boundary ancestor element at which sibling traversal stops.
   * Defaults to `document.body`.
   */
  root?: ElementInput;
  /**
   * Skip ARIA live regions (`[data-live-announcer]` and `[aria-live]:not([aria-live="off"])`)
   * so screen reader announcements remain audible while background content is inert.
   * Defaults to `true`.
   */
  preserveLiveRegions?: boolean;
}

/**
 * Reactive handle returned by `injectInertOutside`.
 */
export interface InertOutsideRef {
  /**
   * Whether this instance is currently applying `inert` to outside sibling subtrees.
   */
  readonly isActive: Signal<boolean>;
  /**
   * Apply the native `inert` attribute to sibling subtrees outside the target container
   * (idempotent per instance).
   */
  readonly activate: () => void;
  /**
   * Release this instance's inert locks. Original `inert` attribute state is restored
   * only when the last active lock on each element releases.
   */
  readonly deactivate: () => void;
  /**
   * Toggle between active and inactive inert isolation states.
   */
  readonly toggle: () => void;
}

function resolveElement(input: ElementInput | null | undefined): Element | null {
  const raw = isSignal(input) ? input() : input;
  if (!raw) {
    return null;
  }
  return raw instanceof ElementRef ? raw.nativeElement : raw;
}

function isPreservedLiveRegion(el: Element): boolean {
  if (el.hasAttribute('data-live-announcer')) {
    return true;
  }
  const ariaLive = el.getAttribute('aria-live');
  return ariaLive !== null && ariaLive !== 'off';
}

function collectOutsideSiblings(
  container: Element,
  root: Element,
  preserveLiveRegions: boolean,
): Element[] {
  if (container === root || !root.contains(container)) {
    return [];
  }

  const siblings: Element[] = [];
  let current: Element | null = container;

  while (current && current !== root) {
    const parent: Element | null = current.parentElement;
    if (!parent) {
      break;
    }

    const children = parent.children;
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      if (child === current) {
        continue;
      }
      if (NON_VISUAL_TAGS.has(child.tagName)) {
        continue;
      }
      if (preserveLiveRegions && isPreservedLiveRegion(child)) {
        continue;
      }
      siblings.push(child);
    }

    current = parent;
  }

  return siblings;
}

/**
 * Isolates a modal or overlay container by applying the native `inert` attribute to
 * sibling subtrees outside the target container up to `document.body` (or a custom `root`).
 *
 * Uses `WeakMap`-based reference counting so nested overlays coordinate safely and only
 * restore original `inert` attributes when the last lock on an element is released.
 * Automatically releases on `DestroyRef`.
 *
 * SSR-safe: returns a no-op handle on the server without touching the DOM.
 */
export function injectInertOutside(
  target: ElementInput,
  options?: InertOutsideOptions,
): InertOutsideRef {
  return assertInjector(injectInertOutside, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const isActive = signal(false);

    if (!isPlatformBrowser(platformId)) {
      return {
        isActive: isActive.asReadonly(),
        activate: () => {},
        deactivate: () => {},
        toggle: () => {},
      };
    }

    const doc = inject(DOCUMENT);
    const destroyRef = inject(DestroyRef);
    const preserveLiveRegions = options?.preserveLiveRegions ?? true;

    let lockedElements: Element[] = [];

    const activate = (): void => {
      if (isActive()) {
        return;
      }

      const container = resolveElement(target);
      const root = options?.root !== undefined ? resolveElement(options.root) : doc.body;
      if (!container || !root) {
        return;
      }

      const siblings = collectOutsideSiblings(container, root, preserveLiveRegions);
      for (const el of siblings) {
        const existing = inertRegistry.get(el);
        if (existing) {
          existing.count += 1;
        } else {
          const hadInertAttribute = el.hasAttribute('inert');
          const originalInertValue = hadInertAttribute ? el.getAttribute('inert') : null;
          el.setAttribute('inert', '');
          inertRegistry.set(el, {
            count: 1,
            hadInertAttribute,
            originalInertValue,
          });
        }
      }

      lockedElements = siblings;
      isActive.set(true);
    };

    const deactivate = (): void => {
      if (!isActive()) {
        return;
      }

      const toRelease = lockedElements;
      lockedElements = [];
      isActive.set(false);

      for (const el of toRelease) {
        const entry = inertRegistry.get(el);
        if (!entry) {
          continue;
        }

        entry.count -= 1;
        if (entry.count <= 0) {
          inertRegistry.delete(el);
          if (entry.hadInertAttribute) {
            el.setAttribute('inert', entry.originalInertValue ?? '');
          } else {
            el.removeAttribute('inert');
          }
        }
      }
    };

    const toggle = (): void => {
      if (isActive()) {
        deactivate();
      } else {
        activate();
      }
    };

    destroyRef.onDestroy(deactivate);

    return {
      isActive: isActive.asReadonly(),
      activate,
      deactivate,
      toggle,
    };
  });
}
