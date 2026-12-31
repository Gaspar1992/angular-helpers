import { Component, PLATFORM_ID, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  HorizontalScrollStripDirective,
  type HorizontalScrollState,
} from './horizontal-scroll-strip.directive';

function mockHorizontalScrollMetrics(
  el: HTMLElement,
  metrics: { clientWidth: number; scrollWidth: number; scrollLeft: number },
): void {
  Object.defineProperty(el, 'clientWidth', {
    configurable: true,
    value: metrics.clientWidth,
  });
  Object.defineProperty(el, 'scrollWidth', {
    configurable: true,
    value: metrics.scrollWidth,
  });
  Object.defineProperty(el, 'scrollLeft', {
    configurable: true,
    writable: true,
    value: metrics.scrollLeft,
  });
}

@Component({
  imports: [HorizontalScrollStripDirective],
  template: `
    <div
      #stripEl
      appHorizontalScroll
      #strip="appHorizontalScroll"
      [tolerance]="tolerance()"
      (scrollStateChange)="onStateChange($event)"
    >
      <button #itemBtn type="button">Item 1</button>
    </div>
  `,
})
class TestHostComponent {
  readonly tolerance = signal(1);
  readonly stateHistory: HorizontalScrollState[] = [];
  readonly directive = viewChild.required<HorizontalScrollStripDirective>('strip');

  onStateChange(state: HorizontalScrollState): void {
    this.stateHistory.push(state);
  }
}

describe('HorizontalScrollStripDirective', () => {
  const originalResizeObserver = globalThis.ResizeObserver;
  const originalRaf = globalThis.requestAnimationFrame;
  const originalCancelRaf = globalThis.cancelAnimationFrame;

  afterEach(() => {
    if (originalResizeObserver === undefined) {
      delete (globalThis as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
    } else {
      globalThis.ResizeObserver = originalResizeObserver;
    }
    globalThis.requestAnimationFrame = originalRaf;
    globalThis.cancelAnimationFrame = originalCancelRaf;
    vi.restoreAllMocks();
  });

  it('computes overflow and edge states using default 1px tolerance and respects custom tolerance', () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    let nextRafId = 0;
    globalThis.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      rafCallbacks.push(cb);
      return ++nextRafId;
    }) as unknown as typeof requestAnimationFrame;
    const flushRaf = (): void => {
      const pending = rafCallbacks.splice(0, rafCallbacks.length);
      for (const cb of pending) cb(16);
    };

    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();
    flushRaf();

    const stripEl = fixture.nativeElement.querySelector('div') as HTMLElement;
    const directive = fixture.componentInstance.directive();

    // Within 1px tolerance -> no overflow
    mockHorizontalScrollMetrics(stripEl, { clientWidth: 300, scrollWidth: 301, scrollLeft: 0 });
    directive.refresh();
    expect(directive.hasOverflow()).toBe(false);
    expect(directive.canScrollLeft()).toBe(false);
    expect(directive.canScrollRight()).toBe(false);

    // Overflowing at start edge
    mockHorizontalScrollMetrics(stripEl, { clientWidth: 300, scrollWidth: 600, scrollLeft: 0 });
    stripEl.dispatchEvent(new Event('scroll'));
    flushRaf();
    expect(directive.hasOverflow()).toBe(true);
    expect(directive.canScrollLeft()).toBe(false);
    expect(directive.canScrollRight()).toBe(true);

    // Within 1px of start edge -> canScrollLeft stays false
    stripEl.scrollLeft = 1;
    stripEl.dispatchEvent(new Event('scroll'));
    flushRaf();
    expect(directive.canScrollLeft()).toBe(false);
    expect(directive.canScrollRight()).toBe(true);

    // Mid-scroll -> both edges active
    stripEl.scrollLeft = 120;
    stripEl.dispatchEvent(new Event('scroll'));
    flushRaf();
    expect(directive.canScrollLeft()).toBe(true);
    expect(directive.canScrollRight()).toBe(true);

    // Within 1px of end edge (299.5 + 300 >= 600 - 1) -> canScrollRight becomes false
    stripEl.scrollLeft = 299.5;
    stripEl.dispatchEvent(new Event('scroll'));
    flushRaf();
    expect(directive.canScrollLeft()).toBe(true);
    expect(directive.canScrollRight()).toBe(false);

    // Custom tolerance override
    stripEl.scrollLeft = 4;
    fixture.componentInstance.tolerance.set(4);
    fixture.detectChanges();
    expect(directive.canScrollLeft()).toBe(false);
    expect(directive.canScrollRight()).toBe(true);

    stripEl.scrollLeft = 5;
    directive.refresh();
    expect(directive.canScrollLeft()).toBe(true);
  });

  it('emits scrollStateChange only when overflow or edge flags transition', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const stripEl = fixture.nativeElement.querySelector('div') as HTMLElement;
    const directive = fixture.componentInstance.directive();
    fixture.componentInstance.stateHistory.length = 0;

    // Transition from non-overflowing to mid-scroll overflowing -> emits once
    mockHorizontalScrollMetrics(stripEl, { clientWidth: 250, scrollWidth: 700, scrollLeft: 50 });
    directive.refresh();

    expect(fixture.componentInstance.stateHistory).toEqual([
      { hasOverflow: true, canScrollLeft: true, canScrollRight: true },
    ]);

    // Repeated refresh with unchanged flags -> 0 additional emissions
    stripEl.scrollLeft = 120;
    directive.refresh();
    directive.refresh();
    expect(fixture.componentInstance.stateHistory).toHaveLength(1);

    // Changing tolerance without flipping any flag -> 0 additional emissions
    fixture.componentInstance.tolerance.set(5);
    fixture.detectChanges();
    expect(fixture.componentInstance.stateHistory).toHaveLength(1);

    // Changing tolerance so scrollLeft <= tolerance flips canScrollLeft -> emits once
    stripEl.scrollLeft = 4;
    directive.refresh();
    expect(fixture.componentInstance.stateHistory).toEqual([
      { hasOverflow: true, canScrollLeft: true, canScrollRight: true },
      { hasOverflow: true, canScrollLeft: false, canScrollRight: true },
    ]);
  });

  it('coalesces 10 consecutive mid-scroll events into at most 1 geometry read and 0 emissions when flags are unchanged', () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    let nextRafId = 0;
    const rafSpy = vi.fn((cb: FrameRequestCallback) => {
      rafCallbacks.push(cb);
      return ++nextRafId;
    });
    globalThis.requestAnimationFrame = rafSpy as unknown as typeof requestAnimationFrame;

    const flushRaf = (): void => {
      const pending = rafCallbacks.splice(0, rafCallbacks.length);
      for (const cb of pending) cb(16);
    };

    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();
    flushRaf();

    const stripEl = fixture.nativeElement.querySelector('div') as HTMLElement;
    const directive = fixture.componentInstance.directive();

    let currentScrollLeft = 100;
    let scrollLeftReads = 0;
    Object.defineProperty(stripEl, 'clientWidth', { configurable: true, value: 300 });
    Object.defineProperty(stripEl, 'scrollWidth', { configurable: true, value: 900 });
    Object.defineProperty(stripEl, 'scrollLeft', {
      configurable: true,
      get: () => {
        scrollLeftReads++;
        return currentScrollLeft;
      },
      set: (value: number) => {
        currentScrollLeft = value;
      },
    });

    // Establish mid-scroll state (hasOverflow: true, canScrollLeft: true, canScrollRight: true)
    directive.refresh();
    expect(directive.hasOverflow()).toBe(true);
    expect(directive.canScrollLeft()).toBe(true);
    expect(directive.canScrollRight()).toBe(true);

    fixture.componentInstance.stateHistory.length = 0;
    scrollLeftReads = 0;
    rafSpy.mockClear();

    // Dispatch 10 consecutive mid-scroll events within a single animation frame
    for (let i = 1; i <= 10; i++) {
      currentScrollLeft = 100 + i * 10;
      stripEl.dispatchEvent(new Event('scroll'));
    }

    // No synchronous reads before rAF executes, and only 1 rAF scheduled
    expect(scrollLeftReads).toBe(0);
    expect(rafSpy).toHaveBeenCalledTimes(1);

    flushRaf();

    // At most 1 geometry read for the entire frame and 0 redundant emissions
    expect(scrollLeftReads).toBe(1);
    expect(fixture.componentInstance.stateHistory).toEqual([]);
  });

  it('emits scrollStateChange exactly once when crossing a scroll edge via rAF-coalesced scroll events', () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    let nextRafId = 0;
    globalThis.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      rafCallbacks.push(cb);
      return ++nextRafId;
    }) as unknown as typeof requestAnimationFrame;

    const flushRaf = (): void => {
      const pending = rafCallbacks.splice(0, rafCallbacks.length);
      for (const cb of pending) cb(16);
    };

    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();
    flushRaf();

    const stripEl = fixture.nativeElement.querySelector('div') as HTMLElement;
    const directive = fixture.componentInstance.directive();

    mockHorizontalScrollMetrics(stripEl, { clientWidth: 300, scrollWidth: 900, scrollLeft: 0 });
    directive.refresh();
    fixture.componentInstance.stateHistory.length = 0;

    // Cross the left edge from scrollLeft = 0 -> 120
    stripEl.scrollLeft = 120;
    stripEl.dispatchEvent(new Event('scroll'));
    flushRaf();

    expect(fixture.componentInstance.stateHistory).toEqual([
      { hasOverflow: true, canScrollLeft: true, canScrollRight: true },
    ]);
  });

  it('registers a passive scroll listener in browser environments and removes it on destroy', () => {
    const addSpy = vi.spyOn(HTMLElement.prototype, 'addEventListener');
    const removeSpy = vi.spyOn(HTMLElement.prototype, 'removeEventListener');

    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const scrollRegistration = addSpy.mock.calls.find(([type]) => type === 'scroll');
    expect(scrollRegistration).toBeTruthy();
    expect(scrollRegistration?.[2]).toEqual({ passive: true });

    const registeredHandler = scrollRegistration?.[1];
    fixture.destroy();

    expect(removeSpy).toHaveBeenCalledWith('scroll', registeredHandler);
  });

  it('scrolls smoothly with scrollBy using 0.7x viewport step with 120px minimum', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const stripEl = fixture.nativeElement.querySelector('div') as HTMLElement;
    const directive = fixture.componentInstance.directive();

    mockHorizontalScrollMetrics(stripEl, { clientWidth: 280, scrollWidth: 640, scrollLeft: 0 });
    const scrollBySpy = vi.fn((options?: ScrollToOptions) => {
      const delta = options?.left ?? 0;
      const maxScroll = stripEl.scrollWidth - stripEl.clientWidth;
      stripEl.scrollLeft = Math.max(0, Math.min(maxScroll, stripEl.scrollLeft + delta));
    });
    stripEl.scrollBy = scrollBySpy as unknown as typeof stripEl.scrollBy;

    // step = max(120, round(280 * 0.7)) = 196
    directive.scrollByDirection('right');
    expect(scrollBySpy).toHaveBeenCalledWith({ left: 196, behavior: 'smooth' });
    expect(stripEl.scrollLeft).toBe(196);
    expect(directive.canScrollLeft()).toBe(true);
    expect(directive.canScrollRight()).toBe(true);

    directive.scrollByDirection('left');
    expect(scrollBySpy).toHaveBeenLastCalledWith({ left: -196, behavior: 'smooth' });
    expect(stripEl.scrollLeft).toBe(0);
    expect(directive.canScrollLeft()).toBe(false);
  });

  it('falls back to clamped scrollLeft updates when scrollBy is unavailable', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const stripEl = fixture.nativeElement.querySelector('div') as HTMLElement;
    const directive = fixture.componentInstance.directive();

    mockHorizontalScrollMetrics(stripEl, { clientWidth: 150, scrollWidth: 320, scrollLeft: 0 });
    Object.defineProperty(stripEl, 'scrollBy', { configurable: true, value: undefined });

    // step = max(120, round(150 * 0.7)) = 120
    directive.scrollByDirection('right');
    expect(stripEl.scrollLeft).toBe(120);
    expect(directive.canScrollLeft()).toBe(true);
    expect(directive.canScrollRight()).toBe(true);

    // Second right click clamps at maxScrollLeft = 170
    directive.scrollByDirection('right');
    expect(stripEl.scrollLeft).toBe(170);
    expect(directive.canScrollRight()).toBe(false);

    // Left twice clamps at 0
    directive.scrollByDirection('left');
    expect(stripEl.scrollLeft).toBe(50);
    directive.scrollByDirection('left');
    expect(stripEl.scrollLeft).toBe(0);
    expect(directive.canScrollLeft()).toBe(false);
  });

  it('scrolls child elements into view with default or reduced-motion-aware smooth behavior', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const itemBtn = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
    const directive = fixture.componentInstance.directive();
    const scrollSpy = vi.fn();
    itemBtn.scrollIntoView = scrollSpy;

    directive.scrollElementIntoView(itemBtn);
    expect(scrollSpy).toHaveBeenLastCalledWith({ block: 'nearest', inline: 'nearest' });

    // Smooth mode when reduced motion is not preferred
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn().mockReturnValue({ matches: false }),
    });
    directive.scrollElementIntoView(itemBtn, { smooth: true });
    expect(scrollSpy).toHaveBeenLastCalledWith({
      behavior: 'smooth',
      block: 'nearest',
      inline: 'nearest',
    });

    // Smooth mode respects prefers-reduced-motion: reduce
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn().mockReturnValue({ matches: true }),
    });
    directive.scrollElementIntoView(itemBtn, { smooth: true });
    expect(scrollSpy).toHaveBeenLastCalledWith({
      behavior: 'auto',
      block: 'nearest',
      inline: 'nearest',
    });

    // Null/undefined target is a safe no-op
    expect(() => directive.scrollElementIntoView(null)).not.toThrow();
    expect(() => directive.scrollElementIntoView(undefined)).not.toThrow();
  });

  it('observes host element with ResizeObserver and cleans up observer and animation frames on destroy', () => {
    let resizeCallback: ResizeObserverCallback | null = null;
    const observeSpy = vi.fn();
    const disconnectSpy = vi.fn();

    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        resizeCallback = cb;
      }
      observe = observeSpy;
      unobserve = vi.fn();
      disconnect = disconnectSpy;
    }

    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;

    let pendingRafId = 0;
    let lastRafCallback: FrameRequestCallback | null = null;
    const rafSpy = vi.fn((cb: FrameRequestCallback) => {
      lastRafCallback = cb;
      return ++pendingRafId;
    });
    const cancelRafSpy = vi.fn();
    globalThis.requestAnimationFrame = rafSpy as unknown as typeof requestAnimationFrame;
    globalThis.cancelAnimationFrame = cancelRafSpy as unknown as typeof cancelAnimationFrame;

    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const stripEl = fixture.nativeElement.querySelector('div') as HTMLElement;
    const directive = fixture.componentInstance.directive();

    expect(observeSpy).toHaveBeenCalledWith(stripEl);

    mockHorizontalScrollMetrics(stripEl, { clientWidth: 200, scrollWidth: 500, scrollLeft: 0 });
    resizeCallback?.([], {} as ResizeObserver);
    expect(directive.hasOverflow()).toBe(true);
    expect(directive.canScrollRight()).toBe(true);

    directive.scrollByDirection('right');
    expect(rafSpy).toHaveBeenCalled();

    // Execute queued rAF callback to confirm post-frame refresh runs cleanly
    stripEl.scrollLeft = 300;
    lastRafCallback?.(16);
    expect(directive.canScrollRight()).toBe(false);

    // Schedule another rAF and verify destroy cancels it
    directive.scrollByDirection('left');
    fixture.destroy();
    expect(disconnectSpy).toHaveBeenCalledTimes(1);
    expect(cancelRafSpy).toHaveBeenCalled();
  });

  it('is SSR-safe when PLATFORM_ID is server and browser globals are absent', () => {
    delete (globalThis as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
    delete (globalThis as { requestAnimationFrame?: typeof requestAnimationFrame })
      .requestAnimationFrame;

    TestBed.configureTestingModule({
      imports: [TestHostComponent],
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const fixture = TestBed.createComponent(TestHostComponent);
    expect(() => fixture.detectChanges()).not.toThrow();

    const stripEl = fixture.nativeElement.querySelector('div') as HTMLElement;
    const itemBtn = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
    const directive = fixture.componentInstance.directive();

    mockHorizontalScrollMetrics(stripEl, { clientWidth: 200, scrollWidth: 600, scrollLeft: 0 });
    expect(() => directive.refresh()).not.toThrow();
    expect(() => directive.scrollByDirection('right')).not.toThrow();
    expect(() => directive.scrollElementIntoView(itemBtn)).not.toThrow();

    expect(directive.hasOverflow()).toBe(false);
    expect(directive.canScrollLeft()).toBe(false);
    expect(directive.canScrollRight()).toBe(false);
    expect(() => fixture.destroy()).not.toThrow();
  });
});
