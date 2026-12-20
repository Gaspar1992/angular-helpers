import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Directive, ElementRef, PLATFORM_ID, effect, inject, input } from '@angular/core';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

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

  private readonly elementRef = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly document = inject(DOCUMENT);
  private readonly platformId = inject(PLATFORM_ID);

  constructor() {
    effect((onCleanup) => {
      if (!this.active() || !isPlatformBrowser(this.platformId)) {
        return;
      }

      const selector = this.inertSelector();
      const target = selector ? this.document.querySelector<HTMLElement>(selector) : null;
      if (!target) {
        return;
      }

      target.setAttribute('inert', '');
      if ('inert' in target) {
        target.inert = true;
      }

      onCleanup(() => {
        target.removeAttribute('inert');
        if ('inert' in target) {
          target.inert = false;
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

  private getFocusableElements(container: HTMLElement): HTMLElement[] {
    const view = this.document.defaultView;
    const candidates = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));

    return candidates.filter((el) => {
      if (el.hasAttribute('disabled') || el.hasAttribute('hidden')) {
        return false;
      }
      if (el.closest('[hidden], [inert]')) {
        return false;
      }
      if (view) {
        const style = view.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') {
          return false;
        }
      }
      return true;
    });
  }
}
