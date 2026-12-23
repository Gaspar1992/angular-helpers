import { TestBed } from '@angular/core/testing';
import {
  PLATFORM_ID,
  EnvironmentInjector,
  NgZone,
  createEnvironmentInjector,
  runInInjectionContext,
} from '@angular/core';
import { WINDOW } from '@angular-helpers/core';
import { injectWindowScroll } from './inject-window-scroll';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

describe('injectWindowScroll', () => {
  let addEventListenerSpy: ReturnType<typeof vi.spyOn>;
  let removeEventListenerSpy: ReturnType<typeof vi.spyOn>;
  let eventListeners: Record<string, Array<(event?: unknown) => void>> = {};
  let rafCallbacks: Map<number, FrameRequestCallback>;
  let nextRafId: number;
  let rafSpy: ReturnType<typeof vi.fn>;
  let cancelRafSpy: ReturnType<typeof vi.fn>;

  const flushAnimationFrames = (timestamp = 16) => {
    const callbacks = Array.from(rafCallbacks.entries());
    rafCallbacks.clear();
    for (const [, cb] of callbacks) {
      cb(timestamp);
    }
  };

  beforeEach(() => {
    eventListeners = {};
    rafCallbacks = new Map();
    nextRafId = 1;

    addEventListenerSpy = vi
      .spyOn(window, 'addEventListener')
      .mockImplementation((event, listener) => {
        if (!eventListeners[event]) {
          eventListeners[event] = [];
        }
        eventListeners[event].push(listener as (event?: unknown) => void);
      });

    removeEventListenerSpy = vi
      .spyOn(window, 'removeEventListener')
      .mockImplementation((event, listener) => {
        if (eventListeners[event]) {
          eventListeners[event] = eventListeners[event].filter((l) => l !== listener);
        }
      });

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
    vi.stubGlobal('scrollX', 0);
    vi.stubGlobal('scrollY', 0);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('should throw an error when called outside an injection context', () => {
    expect(() => injectWindowScroll()).toThrow(/injectWindowScroll/);
  });

  it('should return initial zeros on server platform without touching window or rAF', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    await TestBed.runInInjectionContext(async () => {
      const scroll = injectWindowScroll();
      expect(scroll()).toEqual({ x: 0, y: 0 });
      expect(addEventListenerSpy).not.toHaveBeenCalled();
      expect(rafSpy).not.toHaveBeenCalled();
    });
  });

  it('should track scroll position reactively with a passive listener and animation-frame coalescing', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    await TestBed.runInInjectionContext(async () => {
      const scroll = injectWindowScroll();
      expect(scroll()).toEqual({ x: 0, y: 0 });

      expect(addEventListenerSpy).toHaveBeenCalledWith('scroll', expect.any(Function), {
        passive: true,
      });

      vi.stubGlobal('scrollX', 50);
      vi.stubGlobal('scrollY', 150);

      eventListeners['scroll']?.forEach((l) => l());

      // Coalesced: signal updates on the next animation frame
      expect(scroll()).toEqual({ x: 0, y: 0 });
      expect(rafSpy).toHaveBeenCalledTimes(1);

      flushAnimationFrames();

      expect(scroll()).toEqual({ x: 50, y: 150 });
    });
  });

  it('should share 1 passive out-of-zone listener across 20 callers and coalesce 100 events into 1 NgZone.run', () => {
    const runOutsideAngular = vi.fn(<T>(fn: () => T): T => fn());
    const run = vi.fn(<T>(fn: () => T): T => fn());
    const mockZone = { runOutsideAngular, run } as unknown as NgZone;

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: mockZone },
      ],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjectors = Array.from({ length: 20 }, () =>
      createEnvironmentInjector([], parentInjector),
    );

    const signals = childInjectors.map((injector) =>
      runInInjectionContext(injector, () => injectWindowScroll()),
    );

    expect(addEventListenerSpy).toHaveBeenCalledTimes(1);
    expect(addEventListenerSpy).toHaveBeenCalledWith('scroll', expect.any(Function), {
      passive: true,
    });
    expect(runOutsideAngular).toHaveBeenCalledTimes(1);

    for (let i = 1; i <= 100; i++) {
      vi.stubGlobal('scrollX', i);
      vi.stubGlobal('scrollY', i * 3);
      eventListeners['scroll']?.forEach((l) => l());
    }

    expect(rafSpy).toHaveBeenCalledTimes(1);
    expect(runOutsideAngular).toHaveBeenCalledTimes(2); // 1 listener registration + 1 rAF schedule
    expect(run).not.toHaveBeenCalled();

    flushAnimationFrames();

    expect(run).toHaveBeenCalledTimes(1);
    for (const sig of signals) {
      expect(sig()).toEqual({ x: 100, y: 300 });
    }

    childInjectors.forEach((injector) => injector.destroy());
  });

  it('should skip signal writes and NgZone.run when scroll coordinates match previous emitted values', () => {
    const runOutsideAngular = vi.fn(<T>(fn: () => T): T => fn());
    const run = vi.fn(<T>(fn: () => T): T => fn());
    const mockZone = { runOutsideAngular, run } as unknown as NgZone;

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: mockZone },
      ],
    });

    TestBed.runInInjectionContext(() => {
      const scroll = injectWindowScroll();
      const initialRef = scroll();

      vi.stubGlobal('scrollX', 25);
      vi.stubGlobal('scrollY', 75);
      eventListeners['scroll']?.forEach((l) => l());

      // Scroll returns to initial position before frame flush
      vi.stubGlobal('scrollX', 0);
      vi.stubGlobal('scrollY', 0);
      eventListeners['scroll']?.forEach((l) => l());

      flushAnimationFrames();

      expect(run).not.toHaveBeenCalled();
      expect(scroll()).toBe(initialRef);
    });
  });

  it('should keep listener active while callers remain and remove listener + cancel pending rAF on last destroy', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjectors = Array.from({ length: 20 }, () =>
      createEnvironmentInjector([], parentInjector),
    );

    childInjectors.forEach((injector) => {
      runInInjectionContext(injector, () => {
        injectWindowScroll();
      });
    });

    expect(addEventListenerSpy).toHaveBeenCalledTimes(1);

    // Queue a pending rAF
    vi.stubGlobal('scrollX', 10);
    vi.stubGlobal('scrollY', 20);
    eventListeners['scroll']?.forEach((l) => l());
    expect(rafSpy).toHaveBeenCalledTimes(1);

    // Destroy 19 of 20 callers
    for (let i = 0; i < 19; i++) {
      childInjectors[i].destroy();
    }
    expect(removeEventListenerSpy).not.toHaveBeenCalled();
    expect(cancelRafSpy).not.toHaveBeenCalled();

    // Destroy the 20th caller
    childInjectors[19].destroy();
    expect(removeEventListenerSpy).toHaveBeenCalledTimes(1);
    expect(removeEventListenerSpy).toHaveBeenCalledWith('scroll', expect.any(Function));
    expect(cancelRafSpy).toHaveBeenCalledWith(1);
  });

  it('should work without errors in zoneless mode when NgZone is null', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: null },
      ],
    });

    TestBed.runInInjectionContext(() => {
      const scroll = injectWindowScroll();
      vi.stubGlobal('scrollX', 33);
      vi.stubGlobal('scrollY', 99);
      eventListeners['scroll']?.forEach((l) => l());
      flushAnimationFrames();

      expect(scroll()).toEqual({ x: 33, y: 99 });
    });
  });

  it('should support opting out of animation-frame coalescing and out-of-zone execution', () => {
    const runOutsideAngular = vi.fn(<T>(fn: () => T): T => fn());
    const run = vi.fn(<T>(fn: () => T): T => fn());
    const mockZone = { runOutsideAngular, run } as unknown as NgZone;

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: mockZone },
      ],
    });

    TestBed.runInInjectionContext(() => {
      const scroll = injectWindowScroll({ coalesce: false, runOutsideAngular: false });
      expect(runOutsideAngular).not.toHaveBeenCalled();

      vi.stubGlobal('scrollX', 120);
      vi.stubGlobal('scrollY', 240);
      eventListeners['scroll']?.forEach((l) => l());

      expect(rafSpy).not.toHaveBeenCalled();
      expect(run).not.toHaveBeenCalled();
      expect(scroll()).toEqual({ x: 120, y: 240 });
    });
  });

  it('should fall back to pageXOffset/pageYOffset and isolate listeners per Window instance', () => {
    const secondListeners: Array<(event?: unknown) => void> = [];
    const secondWindow = {
      scrollX: undefined,
      scrollY: undefined,
      pageXOffset: 15,
      pageYOffset: 30,
      addEventListener: vi.fn((event: string, listener: EventListener) => {
        if (event === 'scroll') {
          secondListeners.push(listener as (event?: unknown) => void);
        }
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

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    const scroll = runInInjectionContext(childInjector, () => injectWindowScroll());

    expect(scroll()).toEqual({ x: 15, y: 30 });
    expect(secondWindow.addEventListener).toHaveBeenCalledTimes(1);
    expect(addEventListenerSpy).not.toHaveBeenCalled();

    (secondWindow as unknown as { pageXOffset: number; pageYOffset: number }).pageXOffset = 45;
    (secondWindow as unknown as { pageXOffset: number; pageYOffset: number }).pageYOffset = 90;
    secondListeners.forEach((l) => l());
    flushAnimationFrames();

    expect(scroll()).toEqual({ x: 45, y: 90 });

    childInjector.destroy();
    expect(secondWindow.removeEventListener).toHaveBeenCalledTimes(1);
  });

  it('should support controls: true with immediate: false, pause, resume, and stop', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const ref = injectWindowScroll({ controls: true, immediate: false });

      expect(ref.isActive()).toBe(false);
      expect(ref.value()).toEqual({ x: 0, y: 0 });
      expect(addEventListenerSpy).not.toHaveBeenCalled();

      vi.stubGlobal('scrollX', 10);
      vi.stubGlobal('scrollY', 20);
      ref.resume();
      expect(ref.isActive()).toBe(true);
      expect(ref.value()).toEqual({ x: 10, y: 20 });
      expect(addEventListenerSpy).toHaveBeenCalledTimes(1);

      ref.pause();
      expect(ref.isActive()).toBe(false);
      expect(removeEventListenerSpy).toHaveBeenCalledTimes(1);

      vi.stubGlobal('scrollX', 100);
      vi.stubGlobal('scrollY', 200);
      eventListeners['scroll']?.forEach((l) => l());
      expect(ref.value()).toEqual({ x: 10, y: 20 });

      ref.resume();
      expect(ref.isActive()).toBe(true);
      expect(ref.value()).toEqual({ x: 100, y: 200 });
      expect(addEventListenerSpy).toHaveBeenCalledTimes(2);

      ref.stop();
      expect(ref.isActive()).toBe(false);
      expect(removeEventListenerSpy).toHaveBeenCalledTimes(2);

      ref.resume();
      expect(ref.isActive()).toBe(false);
      expect(addEventListenerSpy).toHaveBeenCalledTimes(2);
    });
  });

  it('should keep isActive false during SSR with controls: true', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    TestBed.runInInjectionContext(() => {
      const ref = injectWindowScroll({ controls: true });
      expect(ref.value()).toEqual({ x: 0, y: 0 });
      expect(ref.isActive()).toBe(false);
      ref.resume();
      expect(ref.isActive()).toBe(false);
      expect(addEventListenerSpy).not.toHaveBeenCalled();
    });
  });
});
