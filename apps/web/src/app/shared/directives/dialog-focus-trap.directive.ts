import { isPlatformBrowser } from '@angular/common';
import {
  DOCUMENT,
  Directive,
  ElementRef,
  PLATFORM_ID,
  effect,
  inject,
  input,
  untracked,
} from '@angular/core';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

const inertRefCounts = new WeakMap<HTMLElement, number>();

@Directive({
  selector: '[appDialogFocusTrap]',
  host: {
    '(document:keydown)': 'onKeydown($event)',
  },
})
export class DialogFocusTrapDirective {
  readonly active = input<boolean, boolean | ''>(true, {
    alias: 'appDialogFocusTrap',
    transform: (value) => value !== false,
  });

  readonly inertSelector = input<string>('[data-app-shell]');
  readonly restoreFocus = input<boolean>(true);

  private readonly elementRef = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly document = inject(DOCUMENT);
  private readonly platformId = inject(PLATFORM_ID);

  constructor() {
    effect((onCleanup) => {
      if (!this.active() || !isPlatformBrowser(this.platformId)) {
        return;
      }

      const previousFocus = this.document.activeElement as HTMLElement | null;
      const container = this.elementRef.nativeElement;
      const selector = this.inertSelector();
      const target = selector ? this.document.querySelector<HTMLElement>(selector) : null;
      const inertTargets = this.resolveInertTargets(container, target);

      for (const el of inertTargets) {
        const count = inertRefCounts.get(el) ?? 0;
        inertRefCounts.set(el, count + 1);
        el.setAttribute('inert', '');
        if ('inert' in el) {
          el.inert = true;
        }
      }

      onCleanup(() => {
        for (const el of inertTargets) {
          const remaining = Math.max(0, (inertRefCounts.get(el) ?? 1) - 1);
          if (remaining === 0) {
            inertRefCounts.delete(el);
            el.removeAttribute('inert');
            if ('inert' in el) {
              el.inert = false;
            }
          } else {
            inertRefCounts.set(el, remaining);
          }
        }

        if (!untracked(() => this.restoreFocus()) || !previousFocus) {
          return;
        }

        const currentActive = this.document.activeElement as HTMLElement | null;
        const activeDialog = currentActive?.closest<HTMLElement>('[role="dialog"]');
        if (activeDialog && activeDialog.isConnected && !activeDialog.contains(container)) {
          return;
        }

        if (this.isElementFocusable(previousFocus)) {
          previousFocus.focus();
        }
      });
    });
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (!this.active() || event.key !== 'Tab' || !isPlatformBrowser(this.platformId)) {
      return;
    }

    const container = this.elementRef.nativeElement;
    const focusable = this.getFocusableElements(container);
    if (focusable.length === 0) {
      event.preventDefault();
      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const activeElement = this.document.activeElement as HTMLElement | null;

    if (event.shiftKey) {
      if (!activeElement || activeElement === first || !container.contains(activeElement)) {
        event.preventDefault();
        last.focus();
      }
    } else if (!activeElement || activeElement === last || !container.contains(activeElement)) {
      event.preventDefault();
      first.focus();
    }
  }

  private resolveInertTargets(container: HTMLElement, target: HTMLElement | null): HTMLElement[] {
    if (!target || target === container) {
      return [];
    }

    if (!target.contains(container)) {
      return [target];
    }

    const targets: HTMLElement[] = [];
    let current: HTMLElement | null = container;
    while (current && current !== target) {
      const parent: HTMLElement | null = current.parentElement;
      if (!parent) {
        break;
      }
      for (const sibling of Array.from(parent.children)) {
        if (
          sibling !== current &&
          sibling instanceof HTMLElement &&
          !sibling.hasAttribute('data-dialog-backdrop')
        ) {
          targets.push(sibling);
        }
      }
      current = parent;
    }
    return targets;
  }

  private isElementFocusable(el: HTMLElement): boolean {
    if (!el.isConnected || el === this.document.body || typeof el.focus !== 'function') {
      return false;
    }
    if (!this.isVisibleAndEnabled(el)) {
      return false;
    }
    return el.matches(FOCUSABLE_SELECTOR) || el.hasAttribute('tabindex') || el.tabIndex >= 0;
  }

  private getFocusableElements(container: HTMLElement): HTMLElement[] {
    const candidates = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
    return candidates.filter((el) => this.isVisibleAndEnabled(el));
  }

  private isVisibleAndEnabled(el: HTMLElement): boolean {
    if (el.hasAttribute('disabled') || el.hasAttribute('hidden')) {
      return false;
    }
    if (el.closest('[hidden], [inert]')) {
      return false;
    }
    const view = this.document.defaultView;
    if (view) {
      const style = view.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') {
        return false;
      }
    }
    return true;
  }
}
