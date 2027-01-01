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
  private readonly platformId = inject(PLATFORM_ID);
  private readonly destroyRef = inject(DestroyRef);

  private readonly instances = signal<readonly ScrollableRegionDirective[]>([]);
  private readonly elementToDirective = new Map<Element, ScrollableRegionDirective>();
  private readonly dirtyDirectives = new Set<ScrollableRegionDirective>();

  private resizeObserver: ResizeObserver | null = null;
  private resizeObserverCtor: typeof ResizeObserver | null = null;
  private pendingFrameId: number | null = null;

  private readonly resolvedLabels = computed<ReadonlyMap<ScrollableRegionDirective, string>>(() => {
    const groups = new Map<string, ScrollableRegionDirective[]>();
    for (const item of this.instances()) {
      if (!item.isActiveRegion()) {
        continue;
      }
      const label = item.baseLabel();
      let group = groups.get(label);
      if (!group) {
        group = [];
        groups.set(label, group);
      }
      group.push(item);
    }

    const labels = new Map<ScrollableRegionDirective, string>();
    for (const [label, group] of groups) {
      if (group.length === 1) {
        labels.set(group[0], label);
      } else {
        for (let i = 0; i < group.length; i++) {
          labels.set(group[i], `${label} ${i + 1}`);
        }
      }
    }
    return labels;
  });

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.disconnectResizeObserver();
      this.cancelPendingFrame();
      this.elementToDirective.clear();
      this.dirtyDirectives.clear();
    });
  }

  register(instance: ScrollableRegionDirective, element: HTMLElement): void {
    this.instances.update((list) => [...list, instance]);

    if (!isPlatformBrowser(this.platformId)) {
      return;
    }

    const observer = this.ensureResizeObserver();
    this.elementToDirective.set(element, instance);
    observer?.observe(element);
  }

  unregister(instance: ScrollableRegionDirective, element: HTMLElement): void {
    this.instances.update((list) => list.filter((item) => item !== instance));

    if (this.dirtyDirectives.delete(instance) && this.dirtyDirectives.size === 0) {
      this.cancelPendingFrame();
    }

    if (!isPlatformBrowser(this.platformId)) {
      return;
    }

    if (this.elementToDirective.get(element) === instance) {
      this.elementToDirective.delete(element);
      this.resizeObserver?.unobserve(element);
    }

    if (this.elementToDirective.size === 0) {
      this.disconnectResizeObserver();
    }
  }

  resolveLabel(instance: ScrollableRegionDirective): string {
    return this.resolvedLabels().get(instance) ?? instance.baseLabel();
  }

  scheduleOverflowUpdate(instance: ScrollableRegionDirective): void {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }
    if (typeof requestAnimationFrame !== 'function') {
      this.measureAndApply([instance]);
      return;
    }

    this.dirtyDirectives.add(instance);
    if (this.pendingFrameId !== null) {
      return;
    }

    this.pendingFrameId = requestAnimationFrame(() => {
      this.pendingFrameId = null;
      this.flushDirtyDirectives();
    });
  }

  private ensureResizeObserver(): ResizeObserver | null {
    const ResizeObserverCtor = typeof ResizeObserver !== 'undefined' ? ResizeObserver : null;
    if (!ResizeObserverCtor) {
      return null;
    }

    if (!this.resizeObserver || this.resizeObserverCtor !== ResizeObserverCtor) {
      this.disconnectResizeObserver();
      this.resizeObserverCtor = ResizeObserverCtor;
      this.resizeObserver = new ResizeObserverCtor((entries) => {
        this.handleResize(entries);
      });
      for (const el of this.elementToDirective.keys()) {
        this.resizeObserver.observe(el);
      }
    }

    return this.resizeObserver;
  }

  private disconnectResizeObserver(): void {
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
      this.resizeObserverCtor = null;
    }
  }

  private cancelPendingFrame(): void {
    if (this.pendingFrameId !== null) {
      if (typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this.pendingFrameId);
      }
      this.pendingFrameId = null;
    }
  }

  private handleResize(entries: readonly ResizeObserverEntry[]): void {
    const targets: ScrollableRegionDirective[] = [];
    if (entries.length === 0) {
      for (const directive of this.elementToDirective.values()) {
        targets.push(directive);
      }
    } else {
      const seen = new Set<ScrollableRegionDirective>();
      for (const entry of entries) {
        const directive = this.elementToDirective.get(entry.target);
        if (directive && !seen.has(directive)) {
          seen.add(directive);
          targets.push(directive);
        }
      }
    }

    this.measureAndApply(targets);
  }

  private flushDirtyDirectives(): void {
    if (this.dirtyDirectives.size === 0) {
      return;
    }
    const batch = Array.from(this.dirtyDirectives);
    this.dirtyDirectives.clear();
    this.measureAndApply(batch);
  }

  private measureAndApply(directives: readonly ScrollableRegionDirective[]): void {
    if (directives.length === 0) {
      return;
    }
    // Phase 1: Complete all layout reads before writing any signals
    const measurements: Array<{ directive: ScrollableRegionDirective; overflowing: boolean }> = [];
    for (const directive of directives) {
      measurements.push({
        directive,
        overflowing: directive.measureOverflow(),
      });
    }
    // Phase 2: Apply all signal writes after reads finish
    for (const { directive, overflowing } of measurements) {
      directive.applyOverflow(overflowing);
    }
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
  protected readonly effectiveLabel = computed(() => this.registry.resolveLabel(this));

  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly destroyRef = inject(DestroyRef);
  private readonly registry = inject(ScrollableRegionRegistry);

  constructor() {
    const element = this.el.nativeElement;
    this.registry.register(this, element);
    this.destroyRef.onDestroy(() => this.registry.unregister(this, element));

    afterRenderEffect({
      earlyRead: () => this.measureOverflow(),
      write: (overflowing) => {
        this.applyOverflow(overflowing());
      },
    });

    if (isPlatformBrowser(this.platformId) && typeof MutationObserver !== 'undefined') {
      const mutationObserver = new MutationObserver(() => {
        this.registry.scheduleOverflowUpdate(this);
      });
      mutationObserver.observe(element, {
        childList: true,
        subtree: true,
        characterData: true,
      });
      this.destroyRef.onDestroy(() => mutationObserver.disconnect());
    }
  }

  measureOverflow(): boolean {
    if (!isPlatformBrowser(this.platformId)) {
      return false;
    }
    const element = this.el.nativeElement;
    const style = typeof getComputedStyle === 'function' ? getComputedStyle(element) : null;
    const overflowX = style?.overflowX || style?.overflow || '';
    const overflowY = style?.overflowY || style?.overflow || '';

    const canScrollX = overflowX !== 'hidden' && overflowX !== 'clip';
    const canScrollY = this.isScrollableAxis(overflowY);
    const overflowsX = canScrollX && element.scrollWidth > element.clientWidth + 1;
    const overflowsY = canScrollY && element.scrollHeight > element.clientHeight + 1;

    return overflowsX || overflowsY;
  }

  applyOverflow(overflowing: boolean): void {
    this.isOverflowing.set(overflowing);
  }

  private isScrollableAxis(overflowValue: string): boolean {
    return overflowValue === 'auto' || overflowValue === 'scroll';
  }
}
