import { Directive, computed, input } from '@angular/core';
import {
  type HorizontalScrollDirection,
  type HorizontalScrollStripDirective,
} from './horizontal-scroll-strip.directive';

/**
 * Focus-preserving scroll button paired with `HorizontalScrollStripDirective`.
 *
 * Uses `aria-disabled="true"` instead of the native `disabled` attribute so
 * keyboard focus stays on the button when a strip reaches either boundary
 * (WCAG 2.2 SC 2.4.3 Focus Order), while guarding click activation so disabled
 * buttons never scroll the strip.
 */
@Directive({
  selector: 'button[appHorizontalScrollButton]',
  host: {
    '[attr.aria-disabled]': 'isDisabled() ? "true" : null',
    '(click)': 'onClick($event)',
  },
})
export class HorizontalScrollButtonDirective {
  /** Target horizontal scroll strip controlled by this button. */
  readonly strip = input.required<HorizontalScrollStripDirective>({
    alias: 'appHorizontalScrollButton',
  });

  /** Direction this button scrolls the strip when activated. */
  readonly direction = input.required<HorizontalScrollDirection>();

  /** Whether the target strip can currently scroll in `direction()`. */
  readonly canScroll = computed(() => {
    const strip = this.strip();
    return this.direction() === 'left' ? strip.canScrollLeft() : strip.canScrollRight();
  });

  /** Whether the button is currently at the boundary and should be `aria-disabled`. */
  readonly isDisabled = computed(() => !this.canScroll());

  protected onClick(event: Event): void {
    if (!this.canScroll()) {
      event.preventDefault();
      return;
    }

    this.strip().scrollByDirection(this.direction());
  }
}
