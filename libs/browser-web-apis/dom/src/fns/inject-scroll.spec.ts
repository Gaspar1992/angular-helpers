import { TestBed } from '@angular/core/testing';
import {
  createEnvironmentInjector,
  ElementRef,
  EnvironmentInjector,
  NgZone,
  PLATFORM_ID,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { injectScroll } from './inject-scroll';

function createScrollableElement(
  dims: {
    scrollLeft?: number;
    scrollTop?: number;
    scrollWidth?: number;
    scrollHeight?: number;
    clientWidth?: number;
    clientHeight?: number;
  } = {},
  tagName: 'div' | 'svg' = 'div',
): HTMLElement | SVGElement {
  const el =
    tagName === 'svg'
      ? document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      : document.createElement('div');

  let scrollLeft = dims.scrollLeft ?? 0;
  let scrollTop = dims.scrollTop ?? 0;
  let scrollWidth = dims.scrollWidth ?? 1000;
  let scrollHeight = dims.scrollHeight ?? 1000;
  let clientWidth = dims.clientWidth ?? 200;
  let clientHeight = dims.clientHeight ?? 200;

  Object.defineProperties(el, {
    scrollLeft: {
      configurable: true,
      get: () => scrollLeft,
      set: (value: number) => {
        scrollLeft = value;
      },
    },
    scrollTop: {
      configurable: true,
      get: () => scrollTop,
      set: (value: number) => {
        scrollTop = value;
      },
    },
    scrollWidth: {
      configurable: true,
      get: () => scrollWidth,
      set: (value: number) => {
        scrollWidth = value;
      },
    },
    scrollHeight: {
      configurable: true,
      get: () => scrollHeight,
      set: (value: number) => {
        scrollHeight = value;
      },
    },
    clientWidth: {
      configurable: true,
      get: () => clientWidth,
      set: (value: number) => {
        clientWidth = value;
      },
    },
    clientHeight: {
      configurable: true,
      get: () => clientHeight,
      set: (value: number) => {
        clientHeight = value;
      },
    },
  });

  return el;
}

describe('injectScroll', () => {
  let rafCallbacks: Map<number, FrameRequestCallback>;
  let nextRafId: number;
  let rafSpy: ReturnType<typeof vi.fn>;
  let cancelRafSpy: ReturnType<typeof vi.fn>;

  const flushAnimationFrames = (timestamp = 16): void => {
    const callbacks = Array.from(rafCallbacks.entries());
    rafCallbacks.clear();
    for (const [, cb] of callbacks) {
      cb(timestamp);
    }
  };

  beforeEach(() => {
    vi.useFakeTimers();
    rafCallbacks = new Map();
    nextRafId = 1;

    rafSpy = vi.fn((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    });
    cancelRafSpy = vi.fn((id: number) => {
      rafCallbacks.delete(id);
    });

    vi.stubGlobal('requestAnimationFrame', rafSpy);
    vi.stubGlobal('cancelAnimationFrame', cancelRafSpy);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('should throw when called outside an injection context', () => {
    const el = document.createElement('div');
    expect(() => injectScroll(el)).toThrow(/injectScroll/);
  });

  it('should return safe defaults on server platform without touching DOM or rAF', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const el = createScrollableElement();
    const addSpy = vi.spyOn(el, 'addEventListener');

    TestBed.runInInjectionContext(() => {
      const ref = injectScroll(el);

      expect(ref.x()).toBe(0);
      expect(ref.y()).toBe(0);
      expect(ref.isScrolling()).toBe(false);
      expect(ref.arrivedState()).toEqual({ left: true, right: false, top: true, bottom: false });
      expect(ref.directions()).toEqual({ left: false, right: false, top: false, bottom: false });
      expect(ref.isActive()).toBe(false);

      ref.measure();
      ref.scrollTo({ x: 50, y: 100 });
      ref.resume();
      ref.pause();
      ref.stop();

      expect(addSpy).not.toHaveBeenCalled();
      expect(rafSpy).not.toHaveBeenCalled();
    });
  });

  it('should track HTMLElement scroll state, arrivedState, directions, idle stop, and callbacks', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const el = createScrollableElement({
      scrollWidth: 1000,
      scrollHeight: 1000,
      clientWidth: 200,
      clientHeight: 200,
    });
    const addSpy = vi.spyOn(el, 'addEventListener');
    const onScroll = vi.fn();
    const onStop = vi.fn();

    TestBed.runInInjectionContext(() => {
      const ref = injectScroll(new ElementRef(el), {
        idle: 150,
        onScroll,
        onStop,
      });

      expect(addSpy).toHaveBeenCalledWith('scroll', expect.any(Function), { passive: true });
      expect(ref.x()).toBe(0);
      expect(ref.y()).toBe(0);
      expect(ref.arrivedState()).toEqual({ left: true, right: false, top: true, bottom: false });

      // Scroll down and right
      el.scrollLeft = 100;
      el.scrollTop = 300;
      el.dispatchEvent(new Event('scroll'));

      // Coalesced into rAF
      expect(ref.y()).toBe(0);
      expect(rafSpy).toHaveBeenCalledTimes(1);

      flushAnimationFrames();

      expect(ref.x()).toBe(100);
      expect(ref.y()).toBe(300);
      expect(ref.isScrolling()).toBe(true);
      expect(ref.directions()).toEqual({ left: false, right: true, top: false, bottom: true });
      expect(ref.arrivedState()).toEqual({ left: false, right: false, top: false, bottom: false });
      expect(onScroll).toHaveBeenCalledTimes(1);
      expect(onStop).not.toHaveBeenCalled();

      // Scroll to bottom-right edge
      el.scrollLeft = 800;
      el.scrollTop = 800;
      el.dispatchEvent(new Event('scroll'));
      flushAnimationFrames();

      expect(ref.arrivedState()).toEqual({ left: false, right: true, top: false, bottom: true });

      // Scroll back up and left
      el.scrollLeft = 400;
      el.scrollTop = 400;
      el.dispatchEvent(new Event('scroll'));
      flushAnimationFrames();

      expect(ref.directions()).toEqual({ left: true, right: false, top: true, bottom: false });

      // Idle timeout clears isScrolling, resets directions, and fires onStop
      vi.advanceTimersByTime(150);
      expect(ref.isScrolling()).toBe(false);
      expect(ref.directions()).toEqual({ left: false, right: false, top: false, bottom: false });
      expect(onStop).toHaveBeenCalledTimes(1);
    });
  });

  it('should support SVGElement, Window, and Document targets', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const svgEl = createScrollableElement(
      { scrollWidth: 600, scrollHeight: 600, clientWidth: 100, clientHeight: 100 },
      'svg',
    );

    TestBed.runInInjectionContext(() => {
      // SVGElement
      const svgScroll = injectScroll(svgEl, { coalesce: false });
      svgEl.scrollTop = 500;
      svgEl.dispatchEvent(new Event('scroll'));
      expect(svgScroll.y()).toBe(500);
      expect(svgScroll.arrivedState().bottom).toBe(true);

      // Window
      vi.stubGlobal('scrollX', 20);
      vi.stubGlobal('scrollY', 80);
      const winScroll = injectScroll(window, { coalesce: false });
      expect(winScroll.x()).toBe(20);
      expect(winScroll.y()).toBe(80);
      vi.stubGlobal('scrollX', 40);
      vi.stubGlobal('scrollY', 160);
      window.dispatchEvent(new Event('scroll'));
      expect(winScroll.x()).toBe(40);
      expect(winScroll.y()).toBe(160);

      // Document
      const docEl = document.documentElement;
      Object.defineProperties(docEl, {
        scrollLeft: { configurable: true, writable: true, value: 0 },
        scrollTop: { configurable: true, writable: true, value: 0 },
        scrollWidth: { configurable: true, value: 1200 },
        scrollHeight: { configurable: true, value: 1200 },
        clientWidth: { configurable: true, value: 400 },
        clientHeight: { configurable: true, value: 400 },
      });
      const docScroll = injectScroll(document, { coalesce: false });
      docEl.scrollTop = 250;
      document.dispatchEvent(new Event('scroll'));
      expect(docScroll.y()).toBe(250);
    });
  });

  it('should support edge offset thresholds and manual measure()', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const el = createScrollableElement({
      scrollWidth: 1000,
      scrollHeight: 1000,
      clientWidth: 200,
      clientHeight: 200,
    });

    TestBed.runInInjectionContext(() => {
      const ref = injectScroll(el, {
        coalesce: false,
        offset: { top: 50, bottom: 100, left: 30, right: 80 },
      });

      expect(ref.arrivedState().top).toBe(true);
      expect(ref.arrivedState().bottom).toBe(false);

      // Within top offset (50)
      el.scrollTop = 45;
      ref.measure();
      expect(ref.y()).toBe(45);
      expect(ref.arrivedState().top).toBe(true);
      expect(ref.isScrolling()).toBe(false);

      // Past top offset, within bottom offset (1000 - 200 - 100 = 700)
      el.scrollTop = 700;
      ref.measure();
      expect(ref.arrivedState().top).toBe(false);
      expect(ref.arrivedState().bottom).toBe(true);

      // Within right offset (1000 - 200 - 80 = 720)
      el.scrollLeft = 720;
      ref.measure();
      expect(ref.arrivedState().left).toBe(false);
      expect(ref.arrivedState().right).toBe(true);
    });
  });

  it('should support programmatic scrollTo with static and reactive Signal behavior', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const el = createScrollableElement();
    const scrollToSpy = vi.fn();
    Object.defineProperty(el, 'scrollTo', {
      configurable: true,
      value: scrollToSpy,
    });
    const behaviorSig = signal<ScrollBehavior>('smooth');

    TestBed.runInInjectionContext(() => {
      const ref = injectScroll(el, { behavior: behaviorSig });

      ref.scrollTo({ x: 10, y: 200 });
      expect(scrollToSpy).toHaveBeenLastCalledWith({ left: 10, top: 200, behavior: 'smooth' });

      behaviorSig.set('instant');
      ref.scrollTo({ y: 500 });
      expect(scrollToSpy).toHaveBeenLastCalledWith({
        left: undefined,
        top: 500,
        behavior: 'instant',
      });

      // Per-call override
      ref.scrollTo({ x: 0, y: 0, behavior: 'auto' });
      expect(scrollToSpy).toHaveBeenLastCalledWith({ left: 0, top: 0, behavior: 'auto' });
    });
  });

  it('should fall back to scrollLeft/scrollTop assignment when element.scrollTo is unavailable', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const el = createScrollableElement();
    Object.defineProperty(el, 'scrollTo', { configurable: true, value: undefined });

    TestBed.runInInjectionContext(() => {
      const ref = injectScroll(el);
      ref.scrollTo({ x: 75, y: 125 });
      expect(el.scrollLeft).toBe(75);
      expect(el.scrollTop).toBe(125);
    });
  });

  it('should support throttle option with leading and trailing flush', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const el = createScrollableElement();
    const onScroll = vi.fn();

    TestBed.runInInjectionContext(() => {
      const ref = injectScroll(el, { throttle: 100, onScroll });

      // Leading call flushes immediately
      el.scrollTop = 50;
      el.dispatchEvent(new Event('scroll'));
      expect(ref.y()).toBe(50);
      expect(onScroll).toHaveBeenCalledTimes(1);

      // Burst within throttle window
      vi.advanceTimersByTime(30);
      el.scrollTop = 100;
      el.dispatchEvent(new Event('scroll'));
      el.scrollTop = 180;
      el.dispatchEvent(new Event('scroll'));
      expect(ref.y()).toBe(50);
      expect(onScroll).toHaveBeenCalledTimes(1);

      // Trailing flush fires at 100ms
      vi.advanceTimersByTime(70);
      expect(ref.y()).toBe(180);
      expect(onScroll).toHaveBeenCalledTimes(2);
    });
  });

  it('should coalesce rapid scroll bursts outside NgZone and enter NgZone once per frame', () => {
    const runOutsideAngular = vi.fn(<T>(fn: () => T): T => fn());
    const run = vi.fn(<T>(fn: () => T): T => fn());
    const mockZone = { runOutsideAngular, run } as unknown as NgZone;

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: mockZone },
      ],
    });

    const el = createScrollableElement();

    TestBed.runInInjectionContext(() => {
      const ref = injectScroll(el);
      expect(runOutsideAngular).toHaveBeenCalledTimes(1); // passive listener registration

      for (let i = 1; i <= 50; i++) {
        el.scrollTop = i * 10;
        el.dispatchEvent(new Event('scroll'));
      }

      expect(rafSpy).toHaveBeenCalledTimes(1);
      expect(run).not.toHaveBeenCalled();

      flushAnimationFrames();

      expect(run).toHaveBeenCalledTimes(1);
      expect(ref.y()).toBe(500);
    });
  });

  it('should work cleanly in zoneless mode when NgZone is null', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: null },
      ],
    });

    const el = createScrollableElement();

    TestBed.runInInjectionContext(() => {
      const ref = injectScroll(el);
      el.scrollTop = 120;
      el.dispatchEvent(new Event('scroll'));
      flushAnimationFrames();
      expect(ref.y()).toBe(120);
    });
  });

  it('should attach and detach listeners automatically for deferred Signal targets', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const targetSig = signal<HTMLElement | null>(null);
    const el1 = createScrollableElement({ scrollTop: 40 });
    const el2 = createScrollableElement({ scrollTop: 90 });
    const addSpy1 = vi.spyOn(el1, 'addEventListener');
    const removeSpy1 = vi.spyOn(el1, 'removeEventListener');
    const addSpy2 = vi.spyOn(el2, 'addEventListener');
    const removeSpy2 = vi.spyOn(el2, 'removeEventListener');

    TestBed.runInInjectionContext(() => {
      const ref = injectScroll(targetSig, { coalesce: false });
      TestBed.tick();
      expect(ref.y()).toBe(0);

      // Mount el1
      targetSig.set(el1 as HTMLElement);
      TestBed.tick();
      expect(addSpy1).toHaveBeenCalledTimes(1);
      expect(ref.y()).toBe(40);

      el1.scrollTop = 110;
      el1.dispatchEvent(new Event('scroll'));
      expect(ref.y()).toBe(110);

      // Swap to el2
      targetSig.set(el2 as HTMLElement);
      TestBed.tick();
      expect(removeSpy1).toHaveBeenCalledTimes(1);
      expect(addSpy2).toHaveBeenCalledTimes(1);
      expect(ref.y()).toBe(90);

      // Clear target
      targetSig.set(null);
      TestBed.tick();
      expect(removeSpy2).toHaveBeenCalledTimes(1);
    });
  });

  it('should support Pausable controls and clean up listeners, rAF, and timers on destroy', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const el = createScrollableElement();
    const addSpy = vi.spyOn(el, 'addEventListener');
    const removeSpy = vi.spyOn(el, 'removeEventListener');

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);

    const ref = runInInjectionContext(childInjector, () => injectScroll(el, { immediate: false }));

    expect(ref.isActive()).toBe(false);
    expect(addSpy).not.toHaveBeenCalled();

    ref.resume();
    expect(ref.isActive()).toBe(true);
    expect(addSpy).toHaveBeenCalledTimes(1);

    // Queue a pending rAF and pause
    el.scrollTop = 100;
    el.dispatchEvent(new Event('scroll'));
    expect(rafSpy).toHaveBeenCalledTimes(1);

    ref.pause();
    expect(ref.isActive()).toBe(false);
    expect(removeSpy).toHaveBeenCalledTimes(1);
    expect(cancelRafSpy).toHaveBeenCalledWith(1);

    // Resume and queue another rAF, then destroy injector
    ref.resume();
    expect(addSpy).toHaveBeenCalledTimes(2);
    el.scrollTop = 200;
    el.dispatchEvent(new Event('scroll'));

    childInjector.destroy();
    expect(ref.isActive()).toBe(false);
    expect(removeSpy).toHaveBeenCalledTimes(2);
    expect(cancelRafSpy).toHaveBeenCalledTimes(2);
  });

  it('should compute arrivedState correctly for RTL, row-reverse, and column-reverse containers', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const el = createScrollableElement({
      scrollWidth: 1000,
      scrollHeight: 1000,
      clientWidth: 200,
      clientHeight: 200,
      scrollLeft: 0,
      scrollTop: 0,
    });

    vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      direction: 'rtl',
      display: 'flex',
      flexDirection: 'column-reverse',
    } as CSSStyleDeclaration);

    TestBed.runInInjectionContext(() => {
      const ref = injectScroll(el, { coalesce: false });

      // At 0 in RTL + column-reverse: arrived at right and bottom
      expect(ref.arrivedState()).toEqual({ left: false, right: true, top: false, bottom: true });

      // Scroll to negative extremes (-800)
      el.scrollLeft = -800;
      el.scrollTop = -800;
      el.dispatchEvent(new Event('scroll'));

      expect(ref.arrivedState()).toEqual({ left: true, right: false, top: true, bottom: false });
    });
  });

  it('should support scrollTo on Window and Document, null static target, and runOutsideAngular: false', () => {
    const runOutsideAngular = vi.fn(<T>(fn: () => T): T => fn());
    const run = vi.fn(<T>(fn: () => T): T => fn());
    const mockZone = { runOutsideAngular, run } as unknown as NgZone;

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: mockZone },
      ],
    });

    const winScrollTo = vi.fn();
    vi.stubGlobal('scrollTo', winScrollTo);

    TestBed.runInInjectionContext(() => {
      // Null static target is a safe no-op
      const nullRef = injectScroll(null);
      nullRef.measure();
      nullRef.scrollTo({ x: 10, y: 20 });
      expect(nullRef.x()).toBe(0);
      expect(nullRef.y()).toBe(0);

      // Window scrollTo + runOutsideAngular: false
      const winRef = injectScroll(window, { runOutsideAngular: false, coalesce: false });
      winRef.scrollTo({ x: 15, y: 30, behavior: 'smooth' });
      expect(winScrollTo).toHaveBeenCalledWith({ left: 15, top: 30, behavior: 'smooth' });
      expect(runOutsideAngular).not.toHaveBeenCalled();

      // Document scrollTo
      const docScrollTo = vi.fn();
      Object.defineProperty(document.documentElement, 'scrollTo', {
        configurable: true,
        value: docScrollTo,
      });
      const docRef = injectScroll(document, { runOutsideAngular: false });
      docRef.scrollTo({ x: 5, y: 25 });
      expect(docScrollTo).toHaveBeenCalledWith({ left: 5, top: 25, behavior: 'auto' });

      winRef.stop();
      winRef.resume();
      expect(winRef.isActive()).toBe(false);
    });
  });

  it('should skip NgZone.run on unchanged coordinates, fall back when rAF is unavailable, and fall back when window.scrollTo is missing', () => {
    const runOutsideAngular = vi.fn(<T>(fn: () => T): T => fn());
    const run = vi.fn(<T>(fn: () => T): T => fn());
    const mockZone = { runOutsideAngular, run } as unknown as NgZone;

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: mockZone },
      ],
    });

    vi.stubGlobal('requestAnimationFrame', undefined);
    vi.stubGlobal('cancelAnimationFrame', undefined);
    vi.stubGlobal('scrollTo', undefined);

    const el = createScrollableElement({ scrollTop: 0, scrollLeft: 0 });

    TestBed.runInInjectionContext(() => {
      const ref = injectScroll(el);

      // Missing rAF flushes synchronously
      el.scrollTop = 60;
      el.dispatchEvent(new Event('scroll'));
      expect(ref.y()).toBe(60);
      expect(run).toHaveBeenCalledTimes(1);

      // Second scroll at same coordinate clears direction (bottom: true -> false)
      el.dispatchEvent(new Event('scroll'));
      expect(run).toHaveBeenCalledTimes(2);

      // Third scroll at same coordinate has zero state changes and skips NgZone.run
      el.dispatchEvent(new Event('scroll'));
      expect(run).toHaveBeenCalledTimes(2);

      // Window fallback when window.scrollTo is missing
      const docEl = document.documentElement;
      Object.defineProperties(docEl, {
        scrollLeft: { configurable: true, writable: true, value: 0 },
        scrollTop: { configurable: true, writable: true, value: 0 },
      });
      const winRef = injectScroll(window);
      winRef.scrollTo({ x: 12, y: 34 });
      expect(docEl.scrollLeft).toBe(12);
      expect(docEl.scrollTop).toBe(34);
    });
  });

  it('should cache layout orientation per scroll gesture for both coalesce: true and coalesce: false', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const styleSpy = vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      direction: 'ltr',
      display: 'block',
      flexDirection: 'row',
    } as CSSStyleDeclaration);

    const elCoalesced = createScrollableElement();
    const elSync = createScrollableElement();

    TestBed.runInInjectionContext(() => {
      // Default coalesce: true
      const coalescedRef = injectScroll(elCoalesced, { idle: 150 });
      // Initial attach calls getComputedStyle once
      expect(styleSpy).toHaveBeenCalledTimes(1);
      styleSpy.mockClear();

      for (let frame = 1; frame <= 20; frame++) {
        elCoalesced.scrollTop = frame * 20;
        elCoalesced.dispatchEvent(new Event('scroll'));
        flushAnimationFrames(frame * 16);
      }

      expect(coalescedRef.y()).toBe(400);
      expect(coalescedRef.isScrolling()).toBe(true);
      expect(styleSpy).toHaveBeenCalledTimes(1);

      // coalesce: false
      styleSpy.mockClear();
      const syncRef = injectScroll(elSync, { coalesce: false, idle: 150 });
      expect(styleSpy).toHaveBeenCalledTimes(1);
      styleSpy.mockClear();

      for (let frame = 1; frame <= 20; frame++) {
        elSync.scrollTop = frame * 20;
        elSync.dispatchEvent(new Event('scroll'));
      }

      expect(syncRef.y()).toBe(400);
      expect(syncRef.isScrolling()).toBe(true);
      expect(styleSpy).toHaveBeenCalledTimes(1);
    });
  });

  it('should clear cached layout orientation after idle stop and pick up style changes on the next gesture', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    let currentStyle: Partial<CSSStyleDeclaration> = {
      direction: 'ltr',
      display: 'block',
      flexDirection: 'row',
    };
    const styleSpy = vi
      .spyOn(window, 'getComputedStyle')
      .mockImplementation(() => currentStyle as CSSStyleDeclaration);

    const el = createScrollableElement({
      scrollWidth: 1000,
      scrollHeight: 1000,
      clientWidth: 200,
      clientHeight: 200,
      scrollLeft: 0,
      scrollTop: 0,
    });

    TestBed.runInInjectionContext(() => {
      const ref = injectScroll(el, { idle: 100 });
      styleSpy.mockClear();

      // First gesture (LTR)
      el.scrollTop = 100;
      el.dispatchEvent(new Event('scroll'));
      flushAnimationFrames(16);
      el.scrollTop = 200;
      el.dispatchEvent(new Event('scroll'));
      flushAnimationFrames(32);

      expect(styleSpy).toHaveBeenCalledTimes(1);
      expect(ref.arrivedState()).toEqual({ left: true, right: false, top: false, bottom: false });

      // Wait for idle timeout to clear cache
      vi.advanceTimersByTime(100);
      expect(ref.isScrolling()).toBe(false);

      // Update container styles to RTL + column-reverse before the next gesture
      currentStyle = {
        direction: 'rtl',
        display: 'flex',
        flexDirection: 'column-reverse',
      };

      // Second gesture should re-read getComputedStyle once and reflect updated flags
      el.scrollLeft = 0;
      el.scrollTop = 0;
      el.dispatchEvent(new Event('scroll'));
      flushAnimationFrames(148);
      el.scrollLeft = -800;
      el.scrollTop = -800;
      el.dispatchEvent(new Event('scroll'));
      flushAnimationFrames(164);

      expect(styleSpy).toHaveBeenCalledTimes(2);
      expect(ref.arrivedState()).toEqual({ left: true, right: false, top: true, bottom: false });
    });
  });

  it('should immediately refresh layout orientation on measure() even while isScrolling is true', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    let currentStyle: Partial<CSSStyleDeclaration> = {
      direction: 'ltr',
      display: 'block',
      flexDirection: 'row',
    };
    const styleSpy = vi
      .spyOn(window, 'getComputedStyle')
      .mockImplementation(() => currentStyle as CSSStyleDeclaration);

    const el = createScrollableElement({
      scrollWidth: 1000,
      scrollHeight: 1000,
      clientWidth: 200,
      clientHeight: 200,
      scrollLeft: 0,
      scrollTop: 0,
    });

    TestBed.runInInjectionContext(() => {
      const ref = injectScroll(el, { coalesce: false, idle: 200 });
      styleSpy.mockClear();

      // Start scrolling in LTR
      el.scrollTop = 100;
      el.dispatchEvent(new Event('scroll'));
      expect(ref.isScrolling()).toBe(true);
      expect(styleSpy).toHaveBeenCalledTimes(1);
      expect(ref.arrivedState()).toEqual({ left: true, right: false, top: false, bottom: false });

      // Switch to RTL + column-reverse mid-gesture and explicitly call measure()
      currentStyle = {
        direction: 'rtl',
        display: 'flex',
        flexDirection: 'column-reverse',
      };
      el.scrollLeft = 0;
      el.scrollTop = 0;
      ref.measure();

      expect(styleSpy).toHaveBeenCalledTimes(2);
      expect(ref.isScrolling()).toBe(true);
      expect(ref.arrivedState()).toEqual({ left: false, right: true, top: false, bottom: true });

      // Subsequent scroll frame in the same gesture reuses the freshly measured orientation
      el.scrollLeft = -800;
      el.scrollTop = -800;
      el.dispatchEvent(new Event('scroll'));
      expect(styleSpy).toHaveBeenCalledTimes(2);
      expect(ref.arrivedState()).toEqual({ left: true, right: false, top: true, bottom: false });
    });
  });

  it('should invalidate cached layout orientation on Signal target swap, styleElement change, and handle getComputedStyle errors', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const el1 = createScrollableElement({ scrollLeft: 0, scrollTop: 0 });
    const el2 = createScrollableElement({ scrollLeft: 0, scrollTop: 0 });
    const targetSig = signal<HTMLElement | null>(el1 as HTMLElement);

    const styleSpy = vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => {
      if (element === el2) {
        return {
          direction: 'rtl',
          display: 'flex',
          flexDirection: 'row-reverse',
        } as CSSStyleDeclaration;
      }
      return {
        direction: 'ltr',
        display: 'block',
        flexDirection: 'row',
      } as CSSStyleDeclaration;
    });

    TestBed.runInInjectionContext(() => {
      const ref = injectScroll(targetSig, { coalesce: false, idle: 200 });
      TestBed.tick();
      styleSpy.mockClear();

      // Scroll on el1 (LTR)
      el1.scrollLeft = 100;
      el1.dispatchEvent(new Event('scroll'));
      el1.scrollLeft = 200;
      el1.dispatchEvent(new Event('scroll'));
      expect(styleSpy).toHaveBeenCalledTimes(1);
      expect(styleSpy).toHaveBeenCalledWith(el1);

      // Swap reactive target mid-gesture to el2 (RTL + row-reverse)
      targetSig.set(el2 as HTMLElement);
      TestBed.tick();
      // Attach measure reads el2 styles immediately
      expect(ref.arrivedState()).toEqual({ left: false, right: true, top: true, bottom: false });
      expect(styleSpy).toHaveBeenLastCalledWith(el2);

      // Subsequent gesture on el2 calls getComputedStyle once for el2
      styleSpy.mockClear();
      el2.scrollLeft = -800;
      el2.dispatchEvent(new Event('scroll'));
      el2.scrollLeft = -800;
      el2.dispatchEvent(new Event('scroll'));
      expect(styleSpy).toHaveBeenCalledTimes(1);
      expect(styleSpy).toHaveBeenCalledWith(el2);
      expect(ref.arrivedState()).toEqual({ left: true, right: false, top: true, bottom: false });

      // Changing styleElement on the same target (e.g., Document.documentElement swap) invalidates cache
      const mockDocEl1 = createScrollableElement({ scrollLeft: 0, scrollTop: 0 });
      const mockDocEl2 = createScrollableElement({ scrollLeft: 0, scrollTop: 0 });
      const listeners = new Map<string, EventListener>();
      let activeDocEl: Element = mockDocEl1;
      const mockDoc = {
        nodeType: 9,
        get scrollingElement() {
          return activeDocEl;
        },
        get documentElement() {
          return activeDocEl;
        },
        addEventListener: (type: string, listener: EventListener) => {
          listeners.set(type, listener);
        },
        removeEventListener: (type: string) => {
          listeners.delete(type);
        },
      } as unknown as Document;

      styleSpy.mockImplementation((element) => {
        if (element === mockDocEl2) {
          return {
            direction: 'rtl',
            display: 'flex',
            flexDirection: 'column-reverse',
          } as CSSStyleDeclaration;
        }
        return {
          direction: 'ltr',
          display: 'block',
          flexDirection: 'row',
        } as CSSStyleDeclaration;
      });

      const docRef = injectScroll(mockDoc, { coalesce: false, idle: 200 });
      styleSpy.mockClear();

      mockDocEl1.scrollTop = 100;
      listeners.get('scroll')?.(new Event('scroll'));
      expect(styleSpy).toHaveBeenCalledTimes(1);
      expect(styleSpy).toHaveBeenCalledWith(mockDocEl1);

      // Swap underlying documentElement mid-gesture
      activeDocEl = mockDocEl2;
      listeners.get('scroll')?.(new Event('scroll'));
      expect(styleSpy).toHaveBeenCalledTimes(2);
      expect(styleSpy).toHaveBeenLastCalledWith(mockDocEl2);
      expect(docRef.arrivedState()).toEqual({ left: false, right: true, top: false, bottom: true });

      // getComputedStyle error falls back to default LTR non-reversed flags without throwing
      const errEl = createScrollableElement({ scrollLeft: 0, scrollTop: 0 });
      styleSpy.mockImplementation(() => {
        throw new Error('Restricted style access');
      });
      const errRef = injectScroll(errEl, { coalesce: false });
      expect(errRef.arrivedState()).toEqual({ left: true, right: false, top: true, bottom: false });
    });
  });
});
