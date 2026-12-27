import { TestBed } from '@angular/core/testing';
import {
  createEnvironmentInjector,
  ElementRef,
  EnvironmentInjector,
  Injector,
  NgZone,
  PLATFORM_ID,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { WINDOW } from '@angular-helpers/core';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { injectElementBounding } from './inject-element-bounding';

function createDomRect(
  rect: Partial<
    Record<'x' | 'y' | 'top' | 'right' | 'bottom' | 'left' | 'width' | 'height', number>
  >,
): DOMRect {
  const x = rect.x ?? rect.left ?? 0;
  const y = rect.y ?? rect.top ?? 0;
  const width = rect.width ?? 0;
  const height = rect.height ?? 0;
  const top = rect.top ?? y;
  const left = rect.left ?? x;
  const right = rect.right ?? left + width;
  const bottom = rect.bottom ?? top + height;

  return {
    x,
    y,
    top,
    right,
    bottom,
    left,
    width,
    height,
    toJSON: () => ({ x, y, top, right, bottom, left, width, height }),
  };
}

describe('injectElementBounding', () => {
  let roCallbacks: ResizeObserverCallback[];
  let roObserve: ReturnType<typeof vi.fn>;
  let roUnobserve: ReturnType<typeof vi.fn>;
  let roDisconnect: ReturnType<typeof vi.fn>;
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
    roCallbacks = [];
    roObserve = vi.fn();
    roUnobserve = vi.fn();
    roDisconnect = vi.fn();
    rafCallbacks = new Map();
    nextRafId = 1;

    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        roCallbacks.push(cb);
      }
      observe = roObserve;
      unobserve = roUnobserve;
      disconnect = roDisconnect;
    }

    rafSpy = vi.fn((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    });
    cancelRafSpy = vi.fn((id: number) => {
      rafCallbacks.delete(id);
    });

    vi.stubGlobal('ResizeObserver', MockResizeObserver);
    vi.stubGlobal('requestAnimationFrame', rafSpy);
    vi.stubGlobal('cancelAnimationFrame', cancelRafSpy);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('should throw when called outside an injection context', () => {
    const el = document.createElement('div');
    expect(() => injectElementBounding(el)).toThrow(/injectElementBounding/);
  });

  it('should compute initial DOMRect and update on ResizeObserver, window resize, window scroll, and manual update()', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const el = document.createElement('div');
    let currentRect = createDomRect({ x: 10, y: 20, width: 200, height: 100 });
    vi.spyOn(el, 'getBoundingClientRect').mockImplementation(() => currentRect);

    TestBed.runInInjectionContext(() => {
      const ref = injectElementBounding(new ElementRef(el));

      expect(ref.x()).toBe(10);
      expect(ref.y()).toBe(20);
      expect(ref.top()).toBe(20);
      expect(ref.left()).toBe(10);
      expect(ref.right()).toBe(210);
      expect(ref.bottom()).toBe(120);
      expect(ref.width()).toBe(200);
      expect(ref.height()).toBe(100);
      expect(roObserve).toHaveBeenCalledWith(el);

      // Element resize via ResizeObserver (coalesced into next animation frame)
      currentRect = createDomRect({ x: 10, y: 20, width: 320, height: 160 });
      roCallbacks[0]?.([], {} as ResizeObserver);
      expect(ref.width()).toBe(200);
      flushAnimationFrames();
      expect(ref.width()).toBe(320);
      expect(ref.height()).toBe(160);
      expect(ref.right()).toBe(330);
      expect(ref.bottom()).toBe(180);

      // Window scroll (coalesced into next animation frame)
      currentRect = createDomRect({ x: 10, y: 80, width: 320, height: 160 });
      window.dispatchEvent(new Event('scroll'));
      expect(ref.top()).toBe(20);
      flushAnimationFrames();
      expect(ref.top()).toBe(80);
      expect(ref.y()).toBe(80);
      expect(ref.bottom()).toBe(240);

      // Window resize (coalesced into next animation frame)
      currentRect = createDomRect({ x: 50, y: 80, width: 400, height: 160 });
      window.dispatchEvent(new Event('resize'));
      expect(ref.left()).toBe(10);
      flushAnimationFrames();
      expect(ref.left()).toBe(50);
      expect(ref.x()).toBe(50);
      expect(ref.width()).toBe(400);

      // Manual update() remains synchronous
      currentRect = createDomRect({ x: 5, y: 15, width: 100, height: 50 });
      ref.update();
      expect(ref.x()).toBe(5);
      expect(ref.y()).toBe(15);
      expect(ref.width()).toBe(100);
      expect(ref.height()).toBe(50);
    });
  });

  it('should allow disabling windowScroll, windowResize, and immediate calculation', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const addSpy = vi.spyOn(window, 'addEventListener');
    const el = document.createElement('div');
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(
      createDomRect({ x: 30, y: 40, width: 150, height: 75 }),
    );

    const injector = TestBed.inject(Injector);
    const ref = injectElementBounding(el, {
      windowScroll: false,
      windowResize: false,
      immediate: false,
      injector,
    });

    // immediate: false -> stays 0 until update() or ResizeObserver
    expect(ref.width()).toBe(0);
    expect(ref.height()).toBe(0);
    expect(addSpy).not.toHaveBeenCalledWith('scroll', expect.any(Function), expect.anything());
    expect(addSpy).not.toHaveBeenCalledWith('resize', expect.any(Function), expect.anything());

    ref.update();
    expect(ref.width()).toBe(150);
    expect(ref.height()).toBe(75);
  });

  it('should react to Signal element target changes and reset when target becomes null', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const el1 = document.createElement('div');
    vi.spyOn(el1, 'getBoundingClientRect').mockReturnValue(
      createDomRect({ x: 10, y: 10, width: 100, height: 50 }),
    );
    const el2 = document.createElement('div');
    vi.spyOn(el2, 'getBoundingClientRect').mockReturnValue(
      createDomRect({ x: 25, y: 35, width: 250, height: 125 }),
    );

    const elSignal = signal<Element | null>(null);

    TestBed.runInInjectionContext(() => {
      const ref = injectElementBounding(elSignal);
      TestBed.tick();
      expect(ref.width()).toBe(0);

      elSignal.set(el1);
      TestBed.tick();
      expect(ref.width()).toBe(100);
      expect(roObserve).toHaveBeenCalledWith(el1);

      elSignal.set(el2);
      TestBed.tick();
      expect(roUnobserve).toHaveBeenCalledWith(el1);
      expect(roDisconnect).toHaveBeenCalledTimes(1);
      expect(roObserve).toHaveBeenCalledWith(el2);
      expect(ref.width()).toBe(250);
      expect(ref.top()).toBe(35);

      elSignal.set(null);
      TestBed.tick();
      expect(ref.width()).toBe(0);
      expect(ref.top()).toBe(0);
    });
  });

  it('should preserve last coordinates when reset is false and Signal target becomes null', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const el = document.createElement('div');
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(
      createDomRect({ x: 12, y: 24, width: 180, height: 90 }),
    );
    const elSignal = signal<Element | null>(el);

    TestBed.runInInjectionContext(() => {
      const ref = injectElementBounding(elSignal, { reset: false });
      TestBed.tick();
      expect(ref.width()).toBe(180);
      expect(ref.height()).toBe(90);

      elSignal.set(null);
      TestBed.tick();
      expect(ref.width()).toBe(180);
      expect(ref.height()).toBe(90);
    });
  });

  it('should disconnect ResizeObserver and remove window listeners on destroy', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const removeSpy = vi.spyOn(window, 'removeEventListener');
    const childInjector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    const el = document.createElement('div');
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(
      createDomRect({ x: 0, y: 0, width: 100, height: 100 }),
    );

    runInInjectionContext(childInjector, () => {
      injectElementBounding(el);
    });

    expect(roObserve).toHaveBeenCalledWith(el);
    childInjector.destroy();

    expect(roUnobserve).toHaveBeenCalledWith(el);
    expect(roDisconnect).toHaveBeenCalledTimes(1);
    expect(removeSpy).toHaveBeenCalledWith('scroll', expect.any(Function), {
      capture: true,
      passive: true,
    });
    expect(removeSpy).toHaveBeenCalledWith('resize', expect.any(Function), { passive: true });
  });

  it('should return zeros and be a safe no-op during SSR', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const addSpy = vi.spyOn(window, 'addEventListener');
    const el = document.createElement('div');

    TestBed.runInInjectionContext(() => {
      const ref = injectElementBounding(el);
      expect(ref.x()).toBe(0);
      expect(ref.y()).toBe(0);
      expect(ref.top()).toBe(0);
      expect(ref.right()).toBe(0);
      expect(ref.bottom()).toBe(0);
      expect(ref.left()).toBe(0);
      expect(ref.width()).toBe(0);
      expect(ref.height()).toBe(0);
      expect(roObserve).not.toHaveBeenCalled();
      expect(addSpy).not.toHaveBeenCalled();
      expect(rafSpy).not.toHaveBeenCalled();
      expect(() => ref.update()).not.toThrow();
    });
  });

  it('should batch a 50-element scroll burst of 60 nested scroll events into 1 capture listener, <=50 reads, and <=1 NgZone.run', () => {
    const runOutsideAngular = vi.fn(<T>(fn: () => T): T => fn());
    const run = vi.fn(<T>(fn: () => T): T => fn());
    const mockZone = { runOutsideAngular, run } as unknown as NgZone;

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: mockZone },
      ],
    });

    const addSpy = vi.spyOn(window, 'addEventListener');
    const parentInjector = TestBed.inject(EnvironmentInjector);
    const scrollContainer = document.createElement('div');
    document.body.appendChild(scrollContainer);

    let scrollOffset = 0;
    let totalRectReads = 0;

    const childInjectors: EnvironmentInjector[] = [];
    const refs = Array.from({ length: 50 }, (_, index) => {
      const el = document.createElement('div');
      scrollContainer.appendChild(el);
      vi.spyOn(el, 'getBoundingClientRect').mockImplementation(() => {
        totalRectReads++;
        return createDomRect({
          x: 10,
          y: index * 40 - scrollOffset,
          width: 200,
          height: 36,
        });
      });

      const injector = createEnvironmentInjector([], parentInjector);
      childInjectors.push(injector);
      return runInInjectionContext(injector, () => injectElementBounding(el));
    });

    try {
      const scrollAddCalls = addSpy.mock.calls.filter(([eventName]) => eventName === 'scroll');
      expect(scrollAddCalls).toHaveLength(1);
      expect(scrollAddCalls[0][2]).toEqual({ capture: true, passive: true });

      // Reset read counter after initial immediate measurements
      totalRectReads = 0;
      run.mockClear();

      // Dispatch 60 nested scroll events in a single animation frame
      for (let i = 1; i <= 60; i++) {
        scrollOffset = i * 5;
        scrollContainer.dispatchEvent(new Event('scroll'));
      }

      // Before frame flush: no layout reads and no NgZone.run entries
      expect(totalRectReads).toBe(0);
      expect(rafSpy).toHaveBeenCalledTimes(1);
      expect(run).not.toHaveBeenCalled();

      flushAnimationFrames();

      expect(totalRectReads).toBe(50);
      expect(run).toHaveBeenCalledTimes(1);
      expect(refs[0].top()).toBe(-300);
      expect(refs[49].top()).toBe(49 * 40 - 300);
    } finally {
      childInjectors.forEach((injector) => injector.destroy());
      scrollContainer.remove();
    }
  });

  it('should batch a 50-element resize burst of 20 resize events into 1 listener, <=50 reads, and <=1 NgZone.run', () => {
    const runOutsideAngular = vi.fn(<T>(fn: () => T): T => fn());
    const run = vi.fn(<T>(fn: () => T): T => fn());
    const mockZone = { runOutsideAngular, run } as unknown as NgZone;

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: mockZone },
      ],
    });

    const addSpy = vi.spyOn(window, 'addEventListener');
    const parentInjector = TestBed.inject(EnvironmentInjector);

    let viewportDelta = 0;
    let totalRectReads = 0;

    const childInjectors: EnvironmentInjector[] = [];
    const refs = Array.from({ length: 50 }, (_, index) => {
      const el = document.createElement('div');
      vi.spyOn(el, 'getBoundingClientRect').mockImplementation(() => {
        totalRectReads++;
        return createDomRect({
          x: index,
          y: 0,
          width: 100 + viewportDelta,
          height: 50,
        });
      });

      const injector = createEnvironmentInjector([], parentInjector);
      childInjectors.push(injector);
      return runInInjectionContext(injector, () => injectElementBounding(el));
    });

    try {
      const resizeAddCalls = addSpy.mock.calls.filter(([eventName]) => eventName === 'resize');
      expect(resizeAddCalls).toHaveLength(1);
      expect(resizeAddCalls[0][2]).toEqual({ passive: true });

      totalRectReads = 0;
      run.mockClear();

      for (let i = 1; i <= 20; i++) {
        viewportDelta = i * 10;
        window.dispatchEvent(new Event('resize'));
      }

      expect(totalRectReads).toBe(0);
      expect(rafSpy).toHaveBeenCalledTimes(1);
      expect(run).not.toHaveBeenCalled();

      flushAnimationFrames();

      expect(totalRectReads).toBe(50);
      expect(run).toHaveBeenCalledTimes(1);
      expect(refs[0].width()).toBe(300);
      expect(refs[49].width()).toBe(300);
    } finally {
      childInjectors.forEach((injector) => injector.destroy());
    }
  });

  it('should skip signal writes and NgZone.run when scroll or resize produces identical DOMRect values', () => {
    const runOutsideAngular = vi.fn(<T>(fn: () => T): T => fn());
    const run = vi.fn(<T>(fn: () => T): T => fn());
    const mockZone = { runOutsideAngular, run } as unknown as NgZone;

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: mockZone },
      ],
    });

    const el = document.createElement('div');
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(
      createDomRect({ x: 10, y: 20, width: 120, height: 60 }),
    );

    TestBed.runInInjectionContext(() => {
      const ref = injectElementBounding(el);
      run.mockClear();

      window.dispatchEvent(new Event('scroll'));
      window.dispatchEvent(new Event('resize'));
      flushAnimationFrames();

      expect(run).not.toHaveBeenCalled();
      expect(ref.x()).toBe(10);
      expect(ref.y()).toBe(20);
      expect(ref.width()).toBe(120);
      expect(ref.height()).toBe(60);
    });
  });

  it('should perform all getBoundingClientRect() reads before entering NgZone.run for signal writes', () => {
    const events: string[] = [];
    const runOutsideAngular = vi.fn(<T>(fn: () => T): T => fn());
    const run = vi.fn(<T>(fn: () => T): T => {
      events.push('zone.run');
      return fn();
    });
    const mockZone = { runOutsideAngular, run } as unknown as NgZone;

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: mockZone },
      ],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjectors: EnvironmentInjector[] = [];
    let offset = 0;

    for (let i = 0; i < 3; i++) {
      const el = document.createElement('div');
      vi.spyOn(el, 'getBoundingClientRect').mockImplementation(() => {
        events.push(`read:${i}`);
        return createDomRect({ x: 0, y: offset + i, width: 100, height: 40 });
      });
      const injector = createEnvironmentInjector([], parentInjector);
      childInjectors.push(injector);
      runInInjectionContext(injector, () => injectElementBounding(el));
    }

    try {
      events.length = 0;
      offset = 50;
      window.dispatchEvent(new Event('scroll'));
      flushAnimationFrames();

      expect(events).toEqual(['read:0', 'read:1', 'read:2', 'zone.run']);
    } finally {
      childInjectors.forEach((injector) => injector.destroy());
    }
  });

  it('should coalesce scroll, resize, and ResizeObserver into a single animation frame pass', () => {
    const runOutsideAngular = vi.fn(<T>(fn: () => T): T => fn());
    const run = vi.fn(<T>(fn: () => T): T => fn());
    const mockZone = { runOutsideAngular, run } as unknown as NgZone;

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: mockZone },
      ],
    });

    const el = document.createElement('div');
    let currentRect = createDomRect({ x: 0, y: 0, width: 100, height: 100 });
    const rectSpy = vi.spyOn(el, 'getBoundingClientRect').mockImplementation(() => currentRect);

    TestBed.runInInjectionContext(() => {
      const ref = injectElementBounding(el);
      rectSpy.mockClear();
      run.mockClear();

      currentRect = createDomRect({ x: 5, y: 15, width: 220, height: 110 });
      window.dispatchEvent(new Event('scroll'));
      window.dispatchEvent(new Event('resize'));
      roCallbacks[0]?.([], {} as ResizeObserver);

      expect(rafSpy).toHaveBeenCalledTimes(1);
      expect(rectSpy).not.toHaveBeenCalled();

      flushAnimationFrames();

      expect(rectSpy).toHaveBeenCalledTimes(1);
      expect(run).toHaveBeenCalledTimes(1);
      expect(ref.x()).toBe(5);
      expect(ref.y()).toBe(15);
      expect(ref.width()).toBe(220);
      expect(ref.height()).toBe(110);
    });
  });

  it('should keep shared listeners active until last subscriber destroys, then remove listeners, cancel pending rAF, and disconnect every ResizeObserver', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const addSpy = vi.spyOn(window, 'addEventListener');
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    const parentInjector = TestBed.inject(EnvironmentInjector);

    const childInjectors = Array.from({ length: 5 }, () =>
      createEnvironmentInjector([], parentInjector),
    );

    childInjectors.forEach((injector) => {
      const el = document.createElement('div');
      vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(
        createDomRect({ x: 0, y: 0, width: 50, height: 50 }),
      );
      runInInjectionContext(injector, () => injectElementBounding(el));
    });

    expect(addSpy.mock.calls.filter(([name]) => name === 'scroll')).toHaveLength(1);
    expect(addSpy.mock.calls.filter(([name]) => name === 'resize')).toHaveLength(1);

    // Queue a pending rAF
    window.dispatchEvent(new Event('scroll'));
    expect(rafSpy).toHaveBeenCalledTimes(1);

    // Destroy 4 of 5 subscribers
    for (let i = 0; i < 4; i++) {
      childInjectors[i].destroy();
    }
    expect(removeSpy).not.toHaveBeenCalled();
    expect(cancelRafSpy).not.toHaveBeenCalled();
    expect(roDisconnect).toHaveBeenCalledTimes(4);

    // Destroy the 5th subscriber
    childInjectors[4].destroy();
    expect(roDisconnect).toHaveBeenCalledTimes(5);
    expect(cancelRafSpy).toHaveBeenCalledWith(1);
    expect(removeSpy).toHaveBeenCalledWith('scroll', expect.any(Function), {
      capture: true,
      passive: true,
    });
    expect(removeSpy).toHaveBeenCalledWith('resize', expect.any(Function), { passive: true });
  });

  it('should support opting out of coalescing and out-of-zone execution', () => {
    const runOutsideAngular = vi.fn(<T>(fn: () => T): T => fn());
    const run = vi.fn(<T>(fn: () => T): T => fn());
    const mockZone = { runOutsideAngular, run } as unknown as NgZone;

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: mockZone },
      ],
    });

    const el = document.createElement('div');
    let currentRect = createDomRect({ x: 0, y: 0, width: 100, height: 50 });
    vi.spyOn(el, 'getBoundingClientRect').mockImplementation(() => currentRect);

    TestBed.runInInjectionContext(() => {
      const ref = injectElementBounding(el, { coalesce: false, runOutsideAngular: false });
      expect(runOutsideAngular).not.toHaveBeenCalled();

      currentRect = createDomRect({ x: 10, y: 20, width: 150, height: 75 });
      window.dispatchEvent(new Event('scroll'));
      expect(rafSpy).not.toHaveBeenCalled();
      expect(run).not.toHaveBeenCalled();
      expect(ref.top()).toBe(20);
      expect(ref.width()).toBe(150);

      currentRect = createDomRect({ x: 30, y: 40, width: 250, height: 90 });
      roCallbacks[0]?.([], {} as ResizeObserver);
      expect(rafSpy).not.toHaveBeenCalled();
      expect(run).not.toHaveBeenCalled();
      expect(ref.width()).toBe(250);
    });
  });

  it('should work without errors in zoneless mode when NgZone is null', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: null },
      ],
    });

    const el = document.createElement('div');
    let currentRect = createDomRect({ x: 0, y: 0, width: 80, height: 40 });
    vi.spyOn(el, 'getBoundingClientRect').mockImplementation(() => currentRect);

    TestBed.runInInjectionContext(() => {
      const ref = injectElementBounding(el);
      currentRect = createDomRect({ x: 15, y: 25, width: 160, height: 80 });
      window.dispatchEvent(new Event('scroll'));
      flushAnimationFrames();

      expect(ref.x()).toBe(15);
      expect(ref.y()).toBe(25);
      expect(ref.width()).toBe(160);
      expect(ref.height()).toBe(80);
    });
  });

  it('should fall back to synchronous flush when requestAnimationFrame is unavailable', () => {
    vi.stubGlobal('requestAnimationFrame', undefined);
    vi.stubGlobal('cancelAnimationFrame', undefined);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const el = document.createElement('div');
    let currentRect = createDomRect({ x: 0, y: 0, width: 100, height: 50 });
    vi.spyOn(el, 'getBoundingClientRect').mockImplementation(() => currentRect);

    TestBed.runInInjectionContext(() => {
      const ref = injectElementBounding(el);
      currentRect = createDomRect({ x: 40, y: 60, width: 200, height: 100 });
      window.dispatchEvent(new Event('scroll'));

      expect(ref.x()).toBe(40);
      expect(ref.y()).toBe(60);
      expect(ref.width()).toBe(200);
      expect(ref.height()).toBe(100);
    });
  });

  it('should isolate coordinators per Window instance', () => {
    const secondListeners: Record<string, EventListener[]> = {};
    const secondWindow = {
      addEventListener: vi.fn((event: string, listener: EventListener) => {
        if (!secondListeners[event]) {
          secondListeners[event] = [];
        }
        secondListeners[event].push(listener);
      }),
      removeEventListener: vi.fn(),
      requestAnimationFrame: rafSpy,
      cancelAnimationFrame: cancelRafSpy,
    } as unknown as Window;

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: WINDOW, useValue: secondWindow },
      ],
    });

    const defaultAddSpy = vi.spyOn(window, 'addEventListener');
    const el = document.createElement('div');
    let currentRect = createDomRect({ x: 1, y: 2, width: 50, height: 25 });
    vi.spyOn(el, 'getBoundingClientRect').mockImplementation(() => currentRect);

    const childInjector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    const ref = runInInjectionContext(childInjector, () => injectElementBounding(el));

    expect(secondWindow.addEventListener).toHaveBeenCalledTimes(2);
    expect(defaultAddSpy).not.toHaveBeenCalled();

    currentRect = createDomRect({ x: 10, y: 20, width: 150, height: 75 });
    secondListeners['scroll']?.forEach((l) => l(new Event('scroll')));
    flushAnimationFrames();
    expect(ref.x()).toBe(10);
    expect(ref.width()).toBe(150);

    childInjector.destroy();
    expect(secondWindow.removeEventListener).toHaveBeenCalledTimes(2);
  });
});
