import { isPlatformBrowser } from '@angular/common';
import {
  DestroyRef,
  Directive,
  ElementRef,
  PLATFORM_ID,
  afterNextRender,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';

export type HorizontalScrollDirection = 'left' | 'right';

export interface HorizontalScrollState {
  readonly hasOverflow: boolean;
  readonly canScrollLeft: boolean;
  readonly canScrollRight: boolean;
}

export interface ScrollIntoViewOptionsConfig {
  readonly smooth?: boolean;
}

const DEFAULT_OVERFLOW_TOLERANCE_PX = 1;
const MIN_SCROLL_STEP_PX = 120;
const SCROLL_STEP_VIEWPORT_RATIO = 0.7;

/**
 * Tracks horizontal scroll overflow on any scrollable strip element, exposing
 * read-only signals (`hasOverflow`, `canScrollLeft`, `canScrollRight`) and
 * helpers for smooth directional stepping, element scrolling, and manual refreshes.
 *
 * Manages `ResizeObserver`, host `scroll` events, and `requestAnimationFrame`
 * rescheduling internally with SSR-safe guards and automatic `DestroyRef` cleanup.
 */
@Directive({
  selector: '[appHorizontalScroll]',
  exportAs: 'appHorizontalScroll',
  host: {
    '(scroll)': 'onScroll()',
  },
})
export class HorizontalScrollStripDirective {
  /** Pixel tolerance used when determining overflow and scroll edge boundaries. */
  readonly tolerance = input<number>(DEFAULT_OVERFLOW_TOLERANCE_PX);

  /** Emits the latest overflow/edge state whenever `refresh()` evaluates the strip. */
  readonly scrollStateChange = output<HorizontalScrollState>();

  private readonly _hasOverflow = signal(false);
  private readonly _canScrollLeft = signal(false);
  private readonly _canScrollRight = signal(false);

  readonly hasOverflow = this._hasOverflow.asReadonly();
  readonly canScrollLeft = this._canScrollLeft.asReadonly();
  readonly canScrollRight = this._canScrollRight.asReadonly();

  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly destroyRef = inject(DestroyRef);

  private rafId: number | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.cancelScheduledRefresh();
    });

    if (this.isBrowser && typeof ResizeObserver !== 'undefined') {
      const element = this.el.nativeElement;
      const observer = new ResizeObserver(() => {
        this.refresh();
      });
      observer.observe(element);
      this.destroyRef.onDestroy(() => observer.disconnect());
    }

    afterNextRender(() => {
      this.scheduleRefresh();
    });

    effect(() => {
      this.tolerance();
      this.refresh();
    });
  }

  protected onScroll(): void {
    this.refresh();
  }

  /**
   * Re-measures the host element's scroll geometry and updates overflow signals.
   */
  refresh(): void {
    if (!this.isBrowser) return;

    const element = this.el.nativeElement;
    const tolerance = Math.max(0, this.tolerance());
    const { scrollWidth, clientWidth, scrollLeft } = element;

    const overflowing = scrollWidth > clientWidth + tolerance;
    const canLeft = overflowing && scrollLeft > tolerance;
    const canRight = overflowing && scrollLeft + clientWidth < scrollWidth - tolerance;

    this._hasOverflow.set(overflowing);
    this._canScrollLeft.set(canLeft);
    this._canScrollRight.set(canRight);
    this.scrollStateChange.emit({
      hasOverflow: overflowing,
      canScrollLeft: canLeft,
      canScrollRight: canRight,
    });
  }

  /**
   * Scrolls the host element left or right by `Math.max(120, Math.round(clientWidth * 0.7))`,
   * falling back to clamped `scrollLeft` updates when `scrollBy` is unavailable.
   */
  scrollByDirection(direction: HorizontalScrollDirection): void {
    if (!this.isBrowser) return;
    if (direction === 'left' ? !this._canScrollLeft() : !this._canScrollRight()) return;

    const element = this.el.nativeElement;
    const step = Math.max(
      MIN_SCROLL_STEP_PX,
      Math.round(element.clientWidth * SCROLL_STEP_VIEWPORT_RATIO),
    );
    const delta = direction === 'right' ? step : -step;

    if (typeof element.scrollBy === 'function') {
      element.scrollBy({ left: delta, behavior: 'smooth' });
    } else {
      const maxScrollLeft = Math.max(0, element.scrollWidth - element.clientWidth);
      element.scrollLeft = Math.max(0, Math.min(maxScrollLeft, element.scrollLeft + delta));
    }

    this.scheduleRefresh();
  }

  /**
   * Scrolls a child element into view along the horizontal strip and schedules a state refresh.
   */
  scrollElementIntoView(
    element: HTMLElement | null | undefined,
    options?: ScrollIntoViewOptionsConfig,
  ): void {
    if (!this.isBrowser || !element) return;

    if (typeof element.scrollIntoView === 'function') {
      if (options?.smooth) {
        const prefersReducedMotion =
          typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        element.scrollIntoView({
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
          block: 'nearest',
          inline: 'nearest',
        });
      } else {
        element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    }

    this.scheduleRefresh();
  }

  private scheduleRefresh(): void {
    if (!this.isBrowser) return;

    this.refresh();
    this.cancelScheduledRefresh();
    if (typeof requestAnimationFrame === 'function') {
      this.rafId = requestAnimationFrame(() => {
        this.rafId = null;
        this.refresh();
      });
    }
  }

  private cancelScheduledRefresh(): void {
    if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
    }
    this.rafId = null;
  }
}
