import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { provideBrowserWebApis, withIntersectionObserver } from '@angular-helpers/browser-web-apis';
import { ScrollableRegionDirective } from '../../../shared/directives/scrollable-region.directive';
import { IntersectionObserverDemoComponent } from './intersection-observer-demo.component';

describe('IntersectionObserverDemoComponent', () => {
  it('applies ScrollableRegionDirective to #intersectScroll and manages tabindex, role, and aria-label on overflow', () => {
    const observedCallbacks = new Map<Element, ResizeObserverCallback>();
    const originalResizeObserver = globalThis.ResizeObserver;

    class MockResizeObserver {
      constructor(private readonly cb: ResizeObserverCallback) {}
      observe(target: Element): void {
        observedCallbacks.set(target, this.cb);
      }
      unobserve(target: Element): void {
        observedCallbacks.delete(target);
      }
      disconnect(): void {
        observedCallbacks.clear();
      }
    }

    vi.stubGlobal('ResizeObserver', MockResizeObserver);

    try {
      TestBed.configureTestingModule({
        imports: [IntersectionObserverDemoComponent],
        providers: [provideRouter([]), provideBrowserWebApis(withIntersectionObserver())],
      });

      const fixture = TestBed.createComponent(IntersectionObserverDemoComponent);
      fixture.detectChanges();

      const scrollRef = fixture.componentInstance.intersectScrollRef();
      const scrollEl = scrollRef?.nativeElement as HTMLElement | undefined;
      expect(scrollEl).toBeTruthy();

      const directives = fixture.debugElement.queryAll(By.directive(ScrollableRegionDirective));
      expect(directives.length).toBe(1);
      expect(directives[0].nativeElement).toBe(scrollEl);

      let scrollHeight = 160;
      Object.defineProperty(scrollEl!, 'clientHeight', { configurable: true, value: 192 });
      Object.defineProperty(scrollEl!, 'scrollHeight', {
        configurable: true,
        get: () => scrollHeight,
      });
      Object.defineProperty(scrollEl!, 'clientWidth', { configurable: true, value: 400 });
      Object.defineProperty(scrollEl!, 'scrollWidth', { configurable: true, value: 400 });
      scrollEl!.style.overflowY = 'auto';
      scrollEl!.style.overflowX = 'hidden';

      const triggerResize = (overflowing: boolean): void => {
        scrollHeight = overflowing ? 560 : 160;
        const cb = observedCallbacks.get(scrollEl!);
        expect(cb).toBeDefined();
        cb?.([{ target: scrollEl! } as ResizeObserverEntry], {} as ResizeObserver);
        fixture.detectChanges();
      };

      // Non-overflowing state must not attach aria-label to a roleless div or add a tab stop
      triggerResize(false);
      expect(scrollEl!.getAttribute('tabindex')).toBeNull();
      expect(scrollEl!.getAttribute('role')).toBeNull();
      expect(scrollEl!.getAttribute('aria-label')).toBeNull();

      // Overflowing state exposes tabindex="0", role="region", and aria-label="Scrollable area"
      triggerResize(true);
      expect(scrollEl!.getAttribute('tabindex')).toBe('0');
      expect(scrollEl!.getAttribute('role')).toBe('region');
      expect(scrollEl!.getAttribute('aria-label')).toBe('Scrollable area');

      // Returning below overflow threshold removes region attributes
      triggerResize(false);
      expect(scrollEl!.getAttribute('tabindex')).toBeNull();
      expect(scrollEl!.getAttribute('role')).toBeNull();
      expect(scrollEl!.getAttribute('aria-label')).toBeNull();

      fixture.destroy();
    } finally {
      vi.stubGlobal('ResizeObserver', originalResizeObserver);
    }
  });
});
