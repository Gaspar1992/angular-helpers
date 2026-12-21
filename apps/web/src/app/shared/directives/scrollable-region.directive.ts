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
 * Makes horizontally overflowing containers keyboard-scrollable (WCAG 2.2 SC 2.1.1)
 * by conditionally applying `tabindex="0"`, `role="region"`, and a unique `aria-label`
 * only when `scrollWidth > clientWidth`.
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

  constructor() {
    this.registry.register(this);
    this.destroyRef.onDestroy(() => this.registry.unregister(this));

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
