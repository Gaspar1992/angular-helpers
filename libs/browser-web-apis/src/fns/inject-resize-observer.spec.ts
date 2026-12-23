import { TestBed } from '@angular/core/testing';
import {
  createEnvironmentInjector,
  ElementRef,
  EnvironmentInjector,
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
      TestBed.flushEffects();

      roCallback([{ contentRect: { width: 100, height: 50 } }]);
      expect(ref.width()).toBe(100);

      // Simulates unmounting via @if / @defer
      elSignal.set(null);
      TestBed.flushEffects();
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
});
