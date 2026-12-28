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
import { injectIntersectionObserver } from './inject-intersection-observer';

describe('injectIntersectionObserver', () => {
  let ioCallback: any;
  let ioObserve: ReturnType<typeof vi.fn>;
  let ioUnobserve: ReturnType<typeof vi.fn>;
  let ioDisconnect: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    ioObserve = vi.fn();
    ioUnobserve = vi.fn();
    ioDisconnect = vi.fn();

    class MockIntersectionObserver {
      constructor(cb: any) {
        ioCallback = cb;
      }
      observe = ioObserve;
      unobserve = ioUnobserve;
      disconnect = ioDisconnect;
    }

    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('should throw when called outside injection context', () => {
    const el = document.createElement('div');
    expect(() => injectIntersectionObserver(el)).toThrow(/injectIntersectionObserver/);
  });

  it('should observe standard element and ElementRef', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const el = document.createElement('div');
      const ref = injectIntersectionObserver(new ElementRef(el));

      expect(ref.isIntersecting()).toBe(false);
      expect(ref.isVisible()).toBe(false);

      ioCallback([{ isIntersecting: true }]);
      expect(ref.isIntersecting()).toBe(true);
      expect(ref.isVisible()).toBe(true);
    });
  });

  it('should observe element passed as a signal', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    await TestBed.runInInjectionContext(async () => {
      const elSignal = signal<HTMLElement | null>(null);
      const ref = injectIntersectionObserver(elSignal);

      const div = document.createElement('div');
      elSignal.set(div);

      // Allow effect to run
      TestBed.tick();

      ioCallback([{ isIntersecting: true }]);
      expect(ref.isIntersecting()).toBe(true);
    });
  });

  it('should reset intersection state to false when element signal becomes null', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const elSignal = signal<HTMLElement | null>(null);
      const ref = injectIntersectionObserver(elSignal);

      const div = document.createElement('div');
      elSignal.set(div);
      TestBed.tick();

      ioCallback([{ isIntersecting: true }]);
      expect(ref.isIntersecting()).toBe(true);
      expect(ref.isVisible()).toBe(true);

      elSignal.set(null);
      TestBed.tick();

      expect(ref.isIntersecting()).toBe(false);
      expect(ref.isVisible()).toBe(false);
      expect(ioDisconnect).toHaveBeenCalledTimes(1);
    });
  });

  it('should support debouncing intersection events when debounceMs is specified', () => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const el = document.createElement('div');
      const ref = injectIntersectionObserver(el, { debounceMs: 30 });

      ioCallback([{ isIntersecting: true }]);
      expect(ref.isIntersecting()).toBe(false);

      vi.advanceTimersByTime(30);
      expect(ref.isIntersecting()).toBe(true);
    });
  });

  it('should support throttling intersection events when throttleMs is specified', () => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const el = document.createElement('div');
      const ref = injectIntersectionObserver(el, { throttleMs: 50 });

      ioCallback([{ isIntersecting: true }]);
      expect(ref.isIntersecting()).toBe(true); // Leading

      ioCallback([{ isIntersecting: false }]);
      expect(ref.isIntersecting()).toBe(true); // Throttled

      vi.advanceTimersByTime(50);
      expect(ref.isIntersecting()).toBe(false); // Trailing
    });
  });

  it('should be a no-op during SSR', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    TestBed.runInInjectionContext(() => {
      const el = document.createElement('div');
      const ref = injectIntersectionObserver(el);

      expect(ref.isIntersecting()).toBe(false);
      expect(ref.isVisible()).toBe(false);
      expect(ioObserve).not.toHaveBeenCalled();
    });
  });

  it('should disconnect observer on destroy', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const envInjector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    const el = document.createElement('div');

    runInInjectionContext(envInjector, () => {
      injectIntersectionObserver(el);
    });

    expect(ioObserve).toHaveBeenCalledWith(el);
    envInjector.destroy();
    expect(ioUnobserve).toHaveBeenCalledWith(el);
    expect(ioDisconnect).toHaveBeenCalledTimes(1);
  });

  it('should support immediate: false, pause/resume, stop, and isSupported', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const el = document.createElement('div');
      const ref = injectIntersectionObserver(el, { immediate: false });

      expect(ref.isSupported()).toBe(true);
      expect(ref.isActive()).toBe(false);
      expect(ioObserve).not.toHaveBeenCalled();

      ref.resume();
      expect(ref.isActive()).toBe(true);
      expect(ioObserve).toHaveBeenCalledTimes(1);

      ref.pause();
      expect(ref.isActive()).toBe(false);
      expect(ioDisconnect).toHaveBeenCalledTimes(1);

      ref.stop();
      ref.resume();
      expect(ref.isActive()).toBe(false);
      expect(ioObserve).toHaveBeenCalledTimes(1);
    });
  });

  it('should pool 50 elements into 1 native IntersectionObserver outside NgZone and re-enter only on debounced emissions', () => {
    vi.useFakeTimers();

    const instances: {
      callback: (entries: Partial<IntersectionObserverEntry>[]) => void;
      observe: ReturnType<typeof vi.fn>;
      unobserve: ReturnType<typeof vi.fn>;
      disconnect: ReturnType<typeof vi.fn>;
    }[] = [];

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

    class TrackingIntersectionObserver {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
      constructor(cb: (entries: Partial<IntersectionObserverEntry>[]) => void) {
        constructedOutsideAngular = inOutsideAngular;
        instances.push({
          callback: cb,
          observe: this.observe,
          unobserve: this.unobserve,
          disconnect: this.disconnect,
        });
      }
    }

    vi.stubGlobal('IntersectionObserver', TrackingIntersectionObserver);

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: mockZone },
      ],
    });

    const envInjector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    const elements = Array.from({ length: 50 }, () => document.createElement('div'));
    const refs = runInInjectionContext(envInjector, () =>
      elements.map((el) => injectIntersectionObserver(el, { threshold: 0.5, debounceMs: 40 })),
    );

    expect(instances).toHaveLength(1);
    expect(constructedOutsideAngular).toBe(true);
    expect(instances[0].observe).toHaveBeenCalledTimes(50);

    for (let tick = 0; tick < 5; tick++) {
      instances[0].callback(
        elements.map((el) => ({
          target: el,
          isIntersecting: tick % 2 === 0,
        })),
      );
    }

    expect(run).not.toHaveBeenCalled();

    vi.advanceTimersByTime(40);
    expect(run).toHaveBeenCalledTimes(50);
    expect(refs[0].isIntersecting()).toBe(true);
    expect(refs[49].isIntersecting()).toBe(true);

    envInjector.destroy();
    expect(instances[0].unobserve).toHaveBeenCalledTimes(50);
    expect(instances[0].disconnect).toHaveBeenCalledTimes(1);
  });
});
