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
import { injectResizeObserver } from './inject-resize-observer';

describe('injectResizeObserver', () => {
  let roCallback: any;
  let roObserve: ReturnType<typeof vi.fn>;
  let roUnobserve: ReturnType<typeof vi.fn>;
  let roDisconnect: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    roObserve = vi.fn();
    roUnobserve = vi.fn();
    roDisconnect = vi.fn();

    class MockResizeObserver {
      constructor(cb: any) {
        roCallback = cb;
      }
      observe = roObserve;
      unobserve = roUnobserve;
      disconnect = roDisconnect;
    }

    vi.stubGlobal('ResizeObserver', MockResizeObserver);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('should throw when called outside injection context', () => {
    const el = document.createElement('div');
    expect(() => injectResizeObserver(el)).toThrow(/injectResizeObserver/);
  });

  it('should observe element size and expose computed signals', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const el = document.createElement('div');
      const ref = injectResizeObserver(new ElementRef(el));

      expect(ref.size()).toBeNull();
      expect(ref.width()).toBe(0);
      expect(ref.height()).toBe(0);

      const entry = {
        contentRect: { width: 400, height: 200 },
        borderBoxSize: [{ inlineSize: 420, blockSize: 220 }],
      };
      roCallback([entry]);

      expect(ref.size()).toEqual({
        width: 400,
        height: 200,
        inlineSize: 420,
        blockSize: 220,
      });
      expect(ref.width()).toBe(400);
      expect(ref.height()).toBe(200);
      expect(ref.inlineSize()).toBe(420);
      expect(ref.blockSize()).toBe(220);
    });
  });

  it('should observe element signal and reset when signal becomes null', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const elSignal = signal<HTMLElement | null>(null);
      const ref = injectResizeObserver(elSignal);

      const div = document.createElement('div');
      elSignal.set(div);
      TestBed.tick();

      roCallback([{ contentRect: { width: 100, height: 50 } }]);
      expect(ref.width()).toBe(100);

      // Simulates unmounting via @if / @defer
      elSignal.set(null);
      TestBed.tick();
      expect(ref.size()).toBeNull();
      expect(ref.width()).toBe(0);
    });
  });

  it('should support debouncing resize events when debounceMs is specified', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    await TestBed.runInInjectionContext(async () => {
      const el = document.createElement('div');
      const ref = injectResizeObserver(el, { debounceMs: 20 });

      roCallback([{ contentRect: { width: 300, height: 150 } }]);
      expect(ref.width()).toBe(0); // Not updated immediately due to debounce

      await new Promise((r) => setTimeout(r, 30));
      expect(ref.width()).toBe(300);
    });
  });

  it('should support throttling resize events when throttleMs is specified', () => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const el = document.createElement('div');
      const ref = injectResizeObserver(el, { throttleMs: 50 });

      roCallback([{ contentRect: { width: 120, height: 60 } }]);
      expect(ref.width()).toBe(120); // Leading

      roCallback([{ contentRect: { width: 240, height: 120 } }]);
      expect(ref.width()).toBe(120); // Throttled

      vi.advanceTimersByTime(50);
      expect(ref.width()).toBe(240); // Trailing
    });
  });

  it('should be a no-op during SSR', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    TestBed.runInInjectionContext(() => {
      const el = document.createElement('div');
      const ref = injectResizeObserver(el);

      expect(ref.size()).toBeNull();
      expect(ref.width()).toBe(0);
      expect(roObserve).not.toHaveBeenCalled();
    });
  });

  it('should disconnect observer on destroy', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const envInjector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    const el = document.createElement('div');

    runInInjectionContext(envInjector, () => {
      injectResizeObserver(el);
    });

    expect(roObserve).toHaveBeenCalledWith(el, {});
    envInjector.destroy();
    expect(roUnobserve).toHaveBeenCalledWith(el);
    expect(roDisconnect).toHaveBeenCalledTimes(1);
  });

  it('should support immediate: false, pause/resume, stop, and isSupported', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const el = document.createElement('div');
      const ref = injectResizeObserver(el, { immediate: false });

      expect(ref.isSupported()).toBe(true);
      expect(ref.isActive()).toBe(false);
      expect(roObserve).not.toHaveBeenCalled();

      ref.resume();
      expect(ref.isActive()).toBe(true);
      expect(roObserve).toHaveBeenCalledWith(el, {});

      ref.pause();
      expect(ref.isActive()).toBe(false);
      expect(roDisconnect).toHaveBeenCalledTimes(1);

      ref.resume();
      expect(ref.isActive()).toBe(true);
      expect(roObserve).toHaveBeenCalledTimes(2);

      ref.stop();
      expect(ref.isActive()).toBe(false);
      expect(roDisconnect).toHaveBeenCalledTimes(2);

      ref.resume();
      expect(ref.isActive()).toBe(false);
      expect(roObserve).toHaveBeenCalledTimes(2);
    });
  });

  it('should pool 50 elements into 1 native ResizeObserver outside NgZone and re-enter only on debounced emissions', () => {
    vi.useFakeTimers();

    const instances: {
      callback: (entries: Partial<ResizeObserverEntry>[]) => void;
      observe: ReturnType<typeof vi.fn>;
      unobserve: ReturnType<typeof vi.fn>;
      disconnect: ReturnType<typeof vi.fn>;
    }[] = [];

    class TrackingResizeObserver {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
      constructor(cb: (entries: Partial<ResizeObserverEntry>[]) => void) {
        instances.push({
          callback: cb,
          observe: this.observe,
          unobserve: this.unobserve,
          disconnect: this.disconnect,
        });
      }
    }

    vi.stubGlobal('ResizeObserver', TrackingResizeObserver);

    let inOutsideAngular = false;
    let constructedOutsideAngular = false;
    const runOutsideAngular = vi.fn((fn: () => unknown) => {
      const prev = inOutsideAngular;
      inOutsideAngular = true;
      try {
        return fn();
      } finally {
        inOutsideAngular = prev;
      }
    });
    const run = vi.fn((fn: () => unknown) => fn());
    const mockZone = { runOutsideAngular, run } as unknown as NgZone;

    class ZoneCheckingResizeObserver extends TrackingResizeObserver {
      constructor(cb: (entries: Partial<ResizeObserverEntry>[]) => void) {
        super(cb);
        constructedOutsideAngular = inOutsideAngular;
      }
    }
    vi.stubGlobal('ResizeObserver', ZoneCheckingResizeObserver);

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: mockZone },
      ],
    });

    const envInjector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    const elements = Array.from({ length: 50 }, () => document.createElement('div'));
    const refs = runInInjectionContext(envInjector, () =>
      elements.map((el) => injectResizeObserver(el, { debounceMs: 50 })),
    );

    expect(instances).toHaveLength(1);
    expect(constructedOutsideAngular).toBe(true);
    expect(instances[0].observe).toHaveBeenCalledTimes(50);

    // 5 burst ticks across all 50 elements
    for (let tick = 1; tick <= 5; tick++) {
      instances[0].callback(
        elements.map((el, idx) => ({
          target: el,
          contentRect: { width: idx + tick * 10, height: 40 } as DOMRectReadOnly,
        })),
      );
    }

    // No NgZone re-entry during debounce window
    expect(run).not.toHaveBeenCalled();

    vi.advanceTimersByTime(50);

    // Exactly 1 NgZone re-entry per element (50 instead of 250)
    expect(run).toHaveBeenCalledTimes(50);
    expect(refs[0].width()).toBe(50);
    expect(refs[49].width()).toBe(99);

    envInjector.destroy();
    expect(instances[0].unobserve).toHaveBeenCalledTimes(50);
    expect(instances[0].disconnect).toHaveBeenCalledTimes(1);
  });
});
