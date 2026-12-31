import { TestBed } from '@angular/core/testing';
import {
  createEnvironmentInjector,
  EnvironmentInjector,
  NgZone,
  PLATFORM_ID,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { injectInfiniteScroll } from './inject-infinite-scroll';

interface MockScrollContainer {
  el: HTMLDivElement;
  setDims: (
    dims: Partial<{
      scrollLeft: number;
      scrollTop: number;
      scrollWidth: number;
      scrollHeight: number;
      clientWidth: number;
      clientHeight: number;
    }>,
  ) => void;
}

function createMockScrollContainer(
  initial: {
    scrollLeft?: number;
    scrollTop?: number;
    scrollWidth?: number;
    scrollHeight?: number;
    clientWidth?: number;
    clientHeight?: number;
  } = {},
): MockScrollContainer {
  const el = document.createElement('div');
  const state = {
    scrollLeft: initial.scrollLeft ?? 0,
    scrollTop: initial.scrollTop ?? 0,
    scrollWidth: initial.scrollWidth ?? 200,
    scrollHeight: initial.scrollHeight ?? 1000,
    clientWidth: initial.clientWidth ?? 200,
    clientHeight: initial.clientHeight ?? 200,
  };

  Object.defineProperties(el, {
    scrollLeft: {
      configurable: true,
      get: () => state.scrollLeft,
      set: (v: number) => {
        state.scrollLeft = v;
      },
    },
    scrollTop: {
      configurable: true,
      get: () => state.scrollTop,
      set: (v: number) => {
        state.scrollTop = v;
      },
    },
    scrollWidth: { configurable: true, get: () => state.scrollWidth },
    scrollHeight: { configurable: true, get: () => state.scrollHeight },
    clientWidth: { configurable: true, get: () => state.clientWidth },
    clientHeight: { configurable: true, get: () => state.clientHeight },
  });

  return {
    el,
    setDims: (dims) => {
      Object.assign(state, dims);
    },
  };
}

describe('injectInfiniteScroll', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('should throw when called outside an injection context', () => {
    const { el } = createMockScrollContainer();
    expect(() => injectInfiniteScroll(el, () => {})).toThrow(/injectInfiniteScroll/);
  });

  it('should be SSR-safe and never invoke onLoadMore on the server', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const { el } = createMockScrollContainer({ scrollHeight: 100, clientHeight: 200 });
    const onLoadMore = vi.fn();

    TestBed.runInInjectionContext(() => {
      const ref = injectInfiniteScroll(el, onLoadMore);
      TestBed.tick();

      expect(ref.isLoading()).toBe(false);
      expect(ref.isActive()).toBe(false);
      ref.reset();
      expect(onLoadMore).not.toHaveBeenCalled();
    });
  });

  it('should trigger onLoadMore when scrolling within distance of bottom and guard against concurrent loads', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const container = createMockScrollContainer({
      scrollHeight: 1000,
      clientHeight: 200,
      scrollTop: 0,
    });

    let resolveLoad!: () => void;
    const onLoadMore = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveLoad = resolve;
        }),
    );

    TestBed.runInInjectionContext(() => {
      const ref = injectInfiniteScroll(container.el, onLoadMore, {
        distance: 100,
        interval: 50,
        coalesce: false,
      });
      TestBed.tick();

      expect(onLoadMore).not.toHaveBeenCalled();
      expect(ref.isLoading()).toBe(false);

      // Scroll to 650 (still 150px from bottom -> outside 100px distance)
      container.setDims({ scrollTop: 650 });
      container.el.dispatchEvent(new Event('scroll'));
      TestBed.tick();
      expect(onLoadMore).not.toHaveBeenCalled();

      // Scroll to 720 (80px from bottom -> inside 100px distance)
      container.setDims({ scrollTop: 720 });
      container.el.dispatchEvent(new Event('scroll'));
      TestBed.tick();

      expect(onLoadMore).toHaveBeenCalledTimes(1);
      expect(ref.isLoading()).toBe(true);

      // Additional scroll events while loading must NOT trigger overlapping calls
      container.setDims({ scrollTop: 780 });
      container.el.dispatchEvent(new Event('scroll'));
      TestBed.tick();
      expect(onLoadMore).toHaveBeenCalledTimes(1);

      // Resolve async load; interval cooldown (50ms) still keeps isLoading true
      container.setDims({ scrollHeight: 1500 });
      resolveLoad();
    });

    await Promise.resolve();
    await Promise.resolve();

    // Advance past interval cooldown
    await vi.advanceTimersByTimeAsync(50);

    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });

  it('should clear isLoading after both async load and interval cooldown complete', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const container = createMockScrollContainer({
      scrollHeight: 1000,
      clientHeight: 200,
      scrollTop: 0,
    });

    let resolveLoad!: () => void;
    const onLoadMore = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveLoad = resolve;
        }),
    );

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    const ref = runInInjectionContext(childInjector, () =>
      injectInfiniteScroll(container.el, onLoadMore, {
        distance: 50,
        interval: 100,
        coalesce: false,
      }),
    );

    TestBed.tick();
    container.setDims({ scrollTop: 760 });
    container.el.dispatchEvent(new Event('scroll'));
    TestBed.tick();

    expect(ref.isLoading()).toBe(true);
    expect(onLoadMore).toHaveBeenCalledTimes(1);

    container.setDims({ scrollHeight: 1600 });
    resolveLoad();
    await Promise.resolve();
    await Promise.resolve();

    // Still within 100ms interval cooldown
    await vi.advanceTimersByTimeAsync(40);
    expect(ref.isLoading()).toBe(true);

    // Cooldown completes
    await vi.advanceTimersByTimeAsync(60);
    expect(ref.isLoading()).toBe(false);

    childInjector.destroy();
  });

  it('should honor canLoadMore and support reset()', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const container = createMockScrollContainer({
      scrollHeight: 1000,
      clientHeight: 200,
      scrollTop: 800,
    });

    let hasMore = false;
    const onLoadMore = vi.fn(() => {
      container.setDims({ scrollHeight: 1500 });
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    const ref = runInInjectionContext(childInjector, () =>
      injectInfiniteScroll(container.el, onLoadMore, {
        interval: 0,
        coalesce: false,
        canLoadMore: () => hasMore,
      }),
    );

    TestBed.tick();
    expect(onLoadMore).not.toHaveBeenCalled();

    // Enable loading and call reset() (e.g. after filter change)
    hasMore = true;
    ref.reset();
    await vi.runAllTimersAsync();

    expect(onLoadMore).toHaveBeenCalledTimes(1);
    expect(ref.isLoading()).toBe(false);

    childInjector.destroy();
  });

  it('should re-check and continue loading when initial content does not fill the container', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const container = createMockScrollContainer({
      scrollHeight: 100,
      clientHeight: 300,
      scrollTop: 0,
    });

    let pagesLoaded = 0;
    const onLoadMore = vi.fn(async () => {
      pagesLoaded++;
      // Each page adds 120px: 100 -> 220 (still <= 300) -> 340 (> 300, stops)
      container.setDims({ scrollHeight: 100 + pagesLoaded * 120 });
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    runInInjectionContext(childInjector, () =>
      injectInfiniteScroll(container.el, onLoadMore, {
        interval: 20,
        coalesce: false,
      }),
    );

    TestBed.tick();
    expect(onLoadMore).toHaveBeenCalledTimes(1);

    // Finish first load + interval -> triggers re-check because 220 <= 300
    await vi.advanceTimersByTimeAsync(20);
    await Promise.resolve();
    await Promise.resolve();

    expect(onLoadMore).toHaveBeenCalledTimes(2);

    // Finish second load + interval -> 340 > 300, so no third load
    await vi.advanceTimersByTimeAsync(20);
    await Promise.resolve();
    await Promise.resolve();

    expect(onLoadMore).toHaveBeenCalledTimes(2);

    childInjector.destroy();
  });

  it('should clear isLoading when onLoadMore rejects without looping', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const container = createMockScrollContainer({
      scrollHeight: 100,
      clientHeight: 300,
      scrollTop: 0,
    });

    const onLoadMore = vi.fn(() => Promise.reject(new Error('Network failure')));

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    const ref = runInInjectionContext(childInjector, () =>
      injectInfiniteScroll(container.el, onLoadMore, {
        interval: 0,
        coalesce: false,
      }),
    );

    TestBed.tick();
    expect(onLoadMore).toHaveBeenCalledTimes(1);

    await vi.runAllTimersAsync();
    await Promise.resolve();

    expect(ref.isLoading()).toBe(false);
    expect(onLoadMore).toHaveBeenCalledTimes(1);

    childInjector.destroy();
  });

  it('should support top, left, and right directions', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    // Horizontal right direction
    const rightContainer = createMockScrollContainer({
      scrollWidth: 1000,
      clientWidth: 200,
      scrollLeft: 0,
      scrollHeight: 200,
      clientHeight: 200,
    });
    const onLoadRight = vi.fn(() => {
      rightContainer.setDims({ scrollWidth: 1500 });
    });

    // Top direction (e.g. chat history loading older messages)
    const topContainer = createMockScrollContainer({
      scrollHeight: 1000,
      clientHeight: 200,
      scrollTop: 500,
    });
    const onLoadTop = vi.fn(() => {
      topContainer.setDims({ scrollTop: 300 });
    });

    TestBed.runInInjectionContext(() => {
      injectInfiniteScroll(rightContainer.el, onLoadRight, {
        direction: 'right',
        distance: 50,
        interval: 0,
        coalesce: false,
      });

      injectInfiniteScroll(topContainer.el, onLoadTop, {
        direction: 'top',
        distance: 40,
        interval: 0,
        coalesce: false,
      });

      TestBed.tick();
      expect(onLoadRight).not.toHaveBeenCalled();
      expect(onLoadTop).not.toHaveBeenCalled();

      // Scroll right container near right edge (1000 - 200 - 50 = 750)
      rightContainer.setDims({ scrollLeft: 760 });
      rightContainer.el.dispatchEvent(new Event('scroll'));
      TestBed.tick();
      expect(onLoadRight).toHaveBeenCalledTimes(1);

      // Scroll top container near top edge (<= 40)
      topContainer.setDims({ scrollTop: 30 });
      topContainer.el.dispatchEvent(new Event('scroll'));
      TestBed.tick();
      expect(onLoadTop).toHaveBeenCalledTimes(1);
    });
  });

  it('should support deferred Signal targets and Pausable lifecycle controls', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const targetSig = signal<HTMLElement | null>(null);
    const container = createMockScrollContainer({
      scrollHeight: 1000,
      clientHeight: 200,
      scrollTop: 800,
    });
    const onLoadMore = vi.fn(() => {
      container.setDims({ scrollHeight: 1500 });
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    const ref = runInInjectionContext(childInjector, () =>
      injectInfiniteScroll(targetSig, onLoadMore, {
        immediate: false,
        interval: 0,
        coalesce: false,
      }),
    );

    TestBed.tick();
    expect(ref.isActive()).toBe(false);
    expect(onLoadMore).not.toHaveBeenCalled();

    // Mount target while paused -> still does not load
    targetSig.set(container.el);
    TestBed.tick();
    expect(onLoadMore).not.toHaveBeenCalled();

    // Resume -> measures mounted target at bottom and triggers load
    ref.resume();
    TestBed.tick();
    expect(ref.isActive()).toBe(true);
    expect(onLoadMore).toHaveBeenCalledTimes(1);

    await Promise.resolve();
    await Promise.resolve();

    // Pause -> scrolling to bottom again does not trigger load
    ref.pause();
    expect(ref.isActive()).toBe(false);
    container.setDims({ scrollTop: 1300 });
    container.el.dispatchEvent(new Event('scroll'));
    TestBed.tick();
    expect(onLoadMore).toHaveBeenCalledTimes(1);

    ref.stop();
    ref.resume();
    expect(ref.isActive()).toBe(false);

    childInjector.destroy();
  });

  it('should support left direction, synchronous throws in onLoadMore, and NgZone cooldown execution', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const ngZone = TestBed.inject(NgZone);
    const runOutsideAngular = vi.spyOn(ngZone, 'runOutsideAngular');
    const run = vi.spyOn(ngZone, 'run');

    const leftContainer = createMockScrollContainer({
      scrollWidth: 1000,
      clientWidth: 200,
      scrollLeft: 500,
    });
    const onLoadLeft = vi.fn(() => {
      throw new Error('Sync failure');
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    const ref = runInInjectionContext(childInjector, () =>
      injectInfiniteScroll(leftContainer.el, onLoadLeft, {
        direction: 'left',
        distance: 40,
        interval: 50,
        coalesce: false,
      }),
    );

    TestBed.tick();
    expect(onLoadLeft).not.toHaveBeenCalled();

    leftContainer.setDims({ scrollLeft: 20 });
    leftContainer.el.dispatchEvent(new Event('scroll'));
    TestBed.tick();

    expect(onLoadLeft).toHaveBeenCalledTimes(1);
    expect(ref.isLoading()).toBe(true);

    await vi.advanceTimersByTimeAsync(50);
    expect(ref.isLoading()).toBe(false);
    expect(runOutsideAngular).toHaveBeenCalled();
    expect(run).toHaveBeenCalled();

    childInjector.destroy();
  });

  it('should support Window and Document targets in injectInfiniteScroll', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const docEl = document.documentElement;
    Object.defineProperties(docEl, {
      scrollLeft: { configurable: true, writable: true, value: 0 },
      scrollTop: { configurable: true, writable: true, value: 760 },
      scrollWidth: { configurable: true, value: 400 },
      scrollHeight: { configurable: true, value: 1000 },
      clientWidth: { configurable: true, value: 400 },
      clientHeight: { configurable: true, value: 200 },
    });
    vi.stubGlobal('scrollX', 0);
    vi.stubGlobal('scrollY', 760);

    const onWinLoad = vi.fn();
    const onDocLoad = vi.fn();

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    runInInjectionContext(childInjector, () => {
      injectInfiniteScroll(window, onWinLoad, { distance: 50, interval: 0, coalesce: false });
      injectInfiniteScroll(document, onDocLoad, { distance: 50, interval: 0, coalesce: false });
    });

    TestBed.tick();
    expect(onWinLoad).toHaveBeenCalledTimes(1);
    expect(onDocLoad).toHaveBeenCalledTimes(1);

    childInjector.destroy();
    vi.unstubAllGlobals();
  });
});
