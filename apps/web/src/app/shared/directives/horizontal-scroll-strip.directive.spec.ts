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
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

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
    expect(directive.hasOverflow()).toBe(true);
    expect(directive.canScrollLeft()).toBe(false);
    expect(directive.canScrollRight()).toBe(true);

    // Within 1px of start edge -> canScrollLeft stays false
    stripEl.scrollLeft = 1;
    stripEl.dispatchEvent(new Event('scroll'));
    expect(directive.canScrollLeft()).toBe(false);
    expect(directive.canScrollRight()).toBe(true);

    // Mid-scroll -> both edges active
    stripEl.scrollLeft = 120;
    stripEl.dispatchEvent(new Event('scroll'));
    expect(directive.canScrollLeft()).toBe(true);
    expect(directive.canScrollRight()).toBe(true);

    // Within 1px of end edge (299.5 + 300 >= 600 - 1) -> canScrollRight becomes false
    stripEl.scrollLeft = 299.5;
    stripEl.dispatchEvent(new Event('scroll'));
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

  it('emits scrollStateChange whenever refresh evaluates state', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const stripEl = fixture.nativeElement.querySelector('div') as HTMLElement;
    const directive = fixture.componentInstance.directive();
    fixture.componentInstance.stateHistory.length = 0;

    mockHorizontalScrollMetrics(stripEl, { clientWidth: 250, scrollWidth: 700, scrollLeft: 50 });
    directive.refresh();

    expect(fixture.componentInstance.stateHistory).toEqual([
      { hasOverflow: true, canScrollLeft: true, canScrollRight: true },
    ]);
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
