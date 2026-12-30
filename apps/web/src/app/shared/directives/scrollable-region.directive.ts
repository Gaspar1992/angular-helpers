import { isPlatformBrowser } from '@angular/common';
import {
  DestroyRef,
  Directive,
  ElementRef,
  Injectable,
  PLATFORM_ID,
  afterRenderEffect,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';

@Injectable({ providedIn: 'root' })
class ScrollableRegionRegistry {
  private readonly instances = signal<readonly ScrollableRegionDirective[]>([]);

  register(instance: ScrollableRegionDirective): void {
    this.instances.update((list) => [...list, instance]);
  }

  unregister(instance: ScrollableRegionDirective): void {
    this.instances.update((list) => list.filter((item) => item !== instance));
  }

  resolveLabel(instance: ScrollableRegionDirective, baseLabel: string): string {
    const matching = this.instances().filter(
      (item) => item.isActiveRegion() && item.baseLabel() === baseLabel,
    );
    if (matching.length <= 1) {
      return baseLabel;
    }
    const index = matching.indexOf(instance);
    return index >= 0 ? `${baseLabel} ${index + 1}` : baseLabel;
  }
}

/**
 * Makes horizontally or vertically overflowing containers keyboard-scrollable (WCAG 2.2 SC 2.1.1)
 * by conditionally applying `tabindex="0"`, `role="region"`, and a unique `aria-label`
 * only when content overflows along a scrollable axis (`overflow-x` or `overflow-y` is `auto` or `scroll`).
 */
@Directive({
  selector: '[appScrollableRegion]',
  host: {
    '[attr.tabindex]': 'isOverflowing() ? 0 : null',
    '[attr.role]': 'isActiveRegion() ? "region" : null',
    '[attr.aria-label]': 'isActiveRegion() ? effectiveLabel() : null',
  },
})
export class ScrollableRegionDirective {
  readonly label = input<string>('Scrollable content', { alias: 'appScrollableRegion' });
  readonly alwaysRegion = input<boolean>(false);

  protected readonly isOverflowing = signal(false);
  readonly isActiveRegion = computed(() => this.isOverflowing() || this.alwaysRegion());
  readonly baseLabel = computed(() => {
    const trimmed = this.label().trim();
    return trimmed.length > 0 ? trimmed : 'Scrollable content';
  });
  protected readonly effectiveLabel = computed(() =>
    this.registry.resolveLabel(this, this.baseLabel()),
  );

  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly destroyRef = inject(DestroyRef);
  private readonly registry = inject(ScrollableRegionRegistry);
  private pendingFrameId: number | null = null;

  constructor() {
    this.registry.register(this);
    this.destroyRef.onDestroy(() => this.registry.unregister(this));

    afterRenderEffect(() => {
      this.updateOverflow();
    });

    if (isPlatformBrowser(this.platformId)) {
      const element = this.el.nativeElement;

      if (typeof ResizeObserver !== 'undefined') {
        const resizeObserver = new ResizeObserver(() => {
          this.updateOverflow();
        });
        resizeObserver.observe(element);
        this.destroyRef.onDestroy(() => resizeObserver.disconnect());
      }

      if (typeof MutationObserver !== 'undefined') {
        const mutationObserver = new MutationObserver(() => {
          this.scheduleOverflowUpdate();
        });
        mutationObserver.observe(element, {
          childList: true,
          subtree: true,
          characterData: true,
        });
        this.destroyRef.onDestroy(() => mutationObserver.disconnect());
      }

      this.destroyRef.onDestroy(() => {
        if (this.pendingFrameId !== null && typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(this.pendingFrameId);
          this.pendingFrameId = null;
        }
      });
    }
  }

  private scheduleOverflowUpdate(): void {
    if (isPlatformBrowser(this.platformId) && typeof requestAnimationFrame === 'function') {
      if (this.pendingFrameId !== null) {
        return;
      }
      this.pendingFrameId = requestAnimationFrame(() => {
        this.pendingFrameId = null;
        this.updateOverflow();
      });
      return;
    }
    this.updateOverflow();
  }

  private updateOverflow(): void {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }
    const element = this.el.nativeElement;
    const style = typeof getComputedStyle === 'function' ? getComputedStyle(element) : null;
    const overflowX = style?.overflowX || style?.overflow || '';
    const overflowY = style?.overflowY || style?.overflow || '';

    const canScrollX = overflowX !== 'hidden' && overflowX !== 'clip';
    const canScrollY = this.isScrollableAxis(overflowY);
    const overflowsX = canScrollX && element.scrollWidth > element.clientWidth + 1;
    const overflowsY = canScrollY && element.scrollHeight > element.clientHeight + 1;

    this.isOverflowing.set(overflowsX || overflowsY);
  }

  private isScrollableAxis(overflowValue: string): boolean {
    return overflowValue === 'auto' || overflowValue === 'scroll';
  }
}
