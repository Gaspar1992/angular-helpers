import { isPlatformBrowser } from '@angular/common';
import {
  DestroyRef,
  Directive,
  ElementRef,
  PLATFORM_ID,
  afterRenderEffect,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';

/**
 * Makes horizontally overflowing containers keyboard-scrollable (WCAG 2.2 SC 2.1.1)
 * by conditionally applying `tabindex="0"`, `role="region"`, and `aria-label` only
 * when `scrollWidth > clientWidth`.
 */
@Directive({
  selector: '[appScrollableRegion]',
  host: {
    '[attr.tabindex]': 'isOverflowing() ? 0 : null',
    '[attr.role]': 'isOverflowing() || alwaysRegion() ? "region" : null',
    '[attr.aria-label]': 'isOverflowing() || alwaysRegion() ? effectiveLabel() : null',
  },
})
export class ScrollableRegionDirective {
  readonly label = input<string>('Scrollable content', { alias: 'appScrollableRegion' });
  readonly alwaysRegion = input<boolean>(false);

  protected readonly isOverflowing = signal(false);
  protected readonly effectiveLabel = computed(() => {
    const trimmed = this.label().trim();
    return trimmed.length > 0 ? trimmed : 'Scrollable content';
  });

  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    afterRenderEffect(() => {
      this.updateOverflow();
    });

    if (isPlatformBrowser(this.platformId) && typeof ResizeObserver !== 'undefined') {
      const element = this.el.nativeElement;
      const observer = new ResizeObserver(() => {
        this.updateOverflow();
      });
      observer.observe(element);
      this.destroyRef.onDestroy(() => observer.disconnect());
    }
  }

  private updateOverflow(): void {
    const element = this.el.nativeElement;
    this.isOverflowing.set(element.scrollWidth > element.clientWidth + 1);
  }
}
