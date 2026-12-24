import { isPlatformBrowser } from '@angular/common';
import { DOCUMENT, Directive, ElementRef, PLATFORM_ID, inject, input, output } from '@angular/core';

export type RovingFocusOrientation = 'horizontal' | 'vertical' | 'both';

@Directive({
  selector: '[appRovingFocus]',
  host: {
    '(keydown)': 'onKeydown($event)',
  },
})
export class RovingFocusDirective {
  readonly orientation = input<RovingFocusOrientation, RovingFocusOrientation | ''>('horizontal', {
    alias: 'appRovingFocus',
    transform: (value) => (value === 'vertical' || value === 'both' ? value : 'horizontal'),
  });

  readonly itemSelector = input<string>('[role="tab"], [role="menuitem"]');
  readonly manageTabindex = input<boolean>(false);
  readonly activeIndexChange = output<number>();

  private readonly elementRef = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly document = inject(DOCUMENT);
  private readonly platformId = inject(PLATFORM_ID);

  focusFirst(): void {
    this.focusItem(0);
  }

  focusItem(index: number): void {
    if (!isPlatformBrowser(this.platformId)) return;
    const items = this.getItems();
    if (!items.length) return;
    const clampedIndex = Math.max(0, Math.min(index, items.length - 1));
    if (this.manageTabindex()) {
      this.syncTabindex(items, clampedIndex);
    }
    items[clampedIndex].focus();
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (!isPlatformBrowser(this.platformId)) return;

    const items = this.getItems();
    if (!items.length) return;

    const orientation = this.orientation();
    const isNext =
      (orientation !== 'vertical' && event.key === 'ArrowRight') ||
      (orientation !== 'horizontal' && event.key === 'ArrowDown');
    const isPrev =
      (orientation !== 'vertical' && event.key === 'ArrowLeft') ||
      (orientation !== 'horizontal' && event.key === 'ArrowUp');

    if (!isNext && !isPrev && event.key !== 'Home' && event.key !== 'End') {
      return;
    }

    const activeEl = this.document.activeElement as HTMLElement | null;
    let currentIndex = items.findIndex((item) => item === activeEl || item.contains(activeEl));
    if (currentIndex === -1) {
      currentIndex = items.findIndex((item) => item.getAttribute('tabindex') === '0');
    }
    if (currentIndex === -1) {
      currentIndex = 0;
    }

    let nextIndex = currentIndex;
    if (isNext) {
      nextIndex = (currentIndex + 1) % items.length;
    } else if (isPrev) {
      nextIndex = (currentIndex - 1 + items.length) % items.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = items.length - 1;
    }

    event.preventDefault();
    if (this.manageTabindex()) {
      this.syncTabindex(items, nextIndex);
    }
    items[nextIndex].focus();
    this.activeIndexChange.emit(nextIndex);
  }

  private getItems(): HTMLElement[] {
    const candidates = Array.from(
      this.elementRef.nativeElement.querySelectorAll<HTMLElement>(this.itemSelector()),
    );
    return candidates.filter(
      (el) =>
        !el.hasAttribute('disabled') &&
        el.getAttribute('aria-disabled') !== 'true' &&
        !el.hasAttribute('hidden'),
    );
  }

  private syncTabindex(items: HTMLElement[], activeIndex: number): void {
    for (let i = 0; i < items.length; i++) {
      items[i].setAttribute('tabindex', i === activeIndex ? '0' : '-1');
    }
  }
}
