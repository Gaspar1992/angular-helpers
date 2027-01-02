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

  it('should expose entry, entries, and multi-threshold intersectionRatio signals', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const el = document.createElement('div');
      const ref = injectIntersectionObserver(el, { threshold: [0.25, 0.5, 1] });

      expect(ref.entry()).toBeNull();
      expect(ref.entries()).toEqual([]);
      expect(ref.intersectionRatio()).toBe(0);
      expect(ref.isIntersecting()).toBe(false);
      expect(ref.isVisible()).toBe(false);

      const firstEntry = {
        target: el,
        isIntersecting: true,
        intersectionRatio: 0.25,
        boundingClientRect: { top: 100, left: 0, width: 200, height: 100 } as DOMRectReadOnly,
        intersectionRect: { top: 100, left: 0, width: 200, height: 25 } as DOMRectReadOnly,
        rootBounds: { top: 0, left: 0, width: 800, height: 600 } as DOMRectReadOnly,
        time: 120,
      } as IntersectionObserverEntry;

      const latestEntry = {
        target: el,
        isIntersecting: true,
        intersectionRatio: 0.5,
        boundingClientRect: { top: 50, left: 0, width: 200, height: 100 } as DOMRectReadOnly,
        intersectionRect: { top: 50, left: 0, width: 200, height: 50 } as DOMRectReadOnly,
        rootBounds: { top: 0, left: 0, width: 800, height: 600 } as DOMRectReadOnly,
        time: 160,
      } as IntersectionObserverEntry;

      ioCallback([firstEntry, latestEntry]);

      expect(ref.entries()).toEqual([firstEntry, latestEntry]);
      expect(ref.entry()).toBe(latestEntry);
      expect(ref.entry()?.boundingClientRect.top).toBe(50);
      expect(ref.intersectionRatio()).toBe(0.5);
      expect(ref.isIntersecting()).toBe(true);
      expect(ref.isVisible()).toBe(true);

      const fullEntry = {
        target: el,
        isIntersecting: true,
        intersectionRatio: 1,
        time: 200,
      } as IntersectionObserverEntry;

      ioCallback([fullEntry]);
      expect(ref.entries()).toEqual([fullEntry]);
      expect(ref.entry()).toBe(fullEntry);
      expect(ref.intersectionRatio()).toBe(1);

      const exitEntry = {
        target: el,
        isIntersecting: false,
        intersectionRatio: 0,
        time: 240,
      } as IntersectionObserverEntry;

      ioCallback([exitEntry]);
      expect(ref.entry()).toBe(exitEntry);
      expect(ref.intersectionRatio()).toBe(0);
      expect(ref.isIntersecting()).toBe(false);
      expect(ref.isVisible()).toBe(false);
    });
  });

  it('should reset entry, entries, and intersectionRatio when target signal becomes null', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const elSignal = signal<HTMLElement | null>(null);
      const ref = injectIntersectionObserver(elSignal);

      const div = document.createElement('div');
      elSignal.set(div);
      TestBed.tick();

      const mockEntry = {
        target: div,
        isIntersecting: true,
        intersectionRatio: 0.75,
      } as IntersectionObserverEntry;
      ioCallback([mockEntry]);

      expect(ref.entry()).toBe(mockEntry);
      expect(ref.entries()).toEqual([mockEntry]);
      expect(ref.intersectionRatio()).toBe(0.75);

      elSignal.set(null);
      TestBed.tick();

      expect(ref.entries()).toEqual([]);
      expect(ref.entry()).toBeNull();
      expect(ref.intersectionRatio()).toBe(0);
      expect(ref.isIntersecting()).toBe(false);
      expect(ref.isVisible()).toBe(false);
    });
  });

  it('should unwrap static ElementRef root and pool observers per element root and viewport root', () => {
    const instances: {
      options?: IntersectionObserverInit;
      callback: (entries: Partial<IntersectionObserverEntry>[]) => void;
      observe: ReturnType<typeof vi.fn>;
      unobserve: ReturnType<typeof vi.fn>;
      disconnect: ReturnType<typeof vi.fn>;
    }[] = [];

    class OptionsTrackingIntersectionObserver {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
      constructor(
        cb: (entries: Partial<IntersectionObserverEntry>[]) => void,
        options?: IntersectionObserverInit,
      ) {
        instances.push({
          options,
          callback: cb,
          observe: this.observe,
          unobserve: this.unobserve,
          disconnect: this.disconnect,
        });
      }
    }

    vi.stubGlobal('IntersectionObserver', OptionsTrackingIntersectionObserver);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const envInjector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    const scroller = document.createElement('div');
    const item1 = document.createElement('div');
    const item2 = document.createElement('div');
    const vpItem1 = document.createElement('div');
    const vpItem2 = document.createElement('div');

    const [ref1, ref2, vpRef1, vpRef2] = runInInjectionContext(envInjector, () => [
      injectIntersectionObserver(item1, { root: new ElementRef(scroller), threshold: 0.5 }),
      injectIntersectionObserver(item2, { root: scroller, threshold: 0.5 }),
      injectIntersectionObserver(vpItem1, { root: null, threshold: 0.5 }),
      injectIntersectionObserver(vpItem2, { threshold: 0.5 }),
    ]);

    // 1 pooled observer for `scroller` + 1 pooled observer for viewport (`null` / omitted)
    expect(instances).toHaveLength(2);
    expect(instances[0].options?.root).toBe(scroller);
    expect(instances[0].observe).toHaveBeenCalledTimes(2);
    expect(instances[1].options?.root).toBeNull();
    expect(instances[1].observe).toHaveBeenCalledTimes(2);

    instances[0].callback([{ target: item1, isIntersecting: true, intersectionRatio: 0.6 }]);
    expect(ref1.intersectionRatio()).toBe(0.6);
    expect(ref2.intersectionRatio()).toBe(0);

    instances[1].callback([{ target: vpItem2, isIntersecting: true, intersectionRatio: 0.8 }]);
    expect(vpRef1.intersectionRatio()).toBe(0);
    expect(vpRef2.intersectionRatio()).toBe(0.8);

    envInjector.destroy();
    expect(instances[0].disconnect).toHaveBeenCalledTimes(1);
    expect(instances[1].disconnect).toHaveBeenCalledTimes(1);
  });

  it('should support reactive root signal lifecycle (deferred undefined, ElementRef, root swap, viewport null, reset to undefined) outside NgZone', () => {
    const instances: {
      options?: IntersectionObserverInit;
      callback: (entries: Partial<IntersectionObserverEntry>[]) => void;
      observe: ReturnType<typeof vi.fn>;
      unobserve: ReturnType<typeof vi.fn>;
      disconnect: ReturnType<typeof vi.fn>;
      constructedOutsideAngular: boolean;
      disconnectedOutsideAngular: boolean;
    }[] = [];

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const ngZone = TestBed.inject(NgZone);
    let inOutsideAngular = false;
    const origRunOutside = ngZone.runOutsideAngular.bind(ngZone);
    vi.spyOn(ngZone, 'runOutsideAngular').mockImplementation((fn) => {
      const prev = inOutsideAngular;
      inOutsideAngular = true;
      try {
        return origRunOutside(fn);
      } finally {
        inOutsideAngular = prev;
      }
    });
    const runSpy = vi.spyOn(ngZone, 'run');

    class ReactiveRootIntersectionObserver {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn(() => {
        this.record.disconnectedOutsideAngular = inOutsideAngular;
      });
      private readonly record: (typeof instances)[number];
      constructor(
        cb: (entries: Partial<IntersectionObserverEntry>[]) => void,
        options?: IntersectionObserverInit,
      ) {
        this.record = {
          options,
          callback: cb,
          observe: this.observe,
          unobserve: this.unobserve,
          disconnect: this.disconnect,
          constructedOutsideAngular: inOutsideAngular,
          disconnectedOutsideAngular: false,
        };
        instances.push(this.record);
      }
    }

    vi.stubGlobal('IntersectionObserver', ReactiveRootIntersectionObserver);

    const envInjector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    const target = document.createElement('div');
    const scroller1 = document.createElement('section');
    const scroller2 = document.createElement('main');
    const rootSignal = signal<Element | Document | ElementRef<Element> | null | undefined>(
      undefined,
    );

    const ref = runInInjectionContext(envInjector, () =>
      injectIntersectionObserver(target, { root: rootSignal, threshold: [0.25, 0.75] }),
    );

    // Waiting while rootSignal() is undefined
    TestBed.tick();
    expect(instances).toHaveLength(0);
    expect(ref.entry()).toBeNull();
    expect(ref.entries()).toEqual([]);
    expect(ref.intersectionRatio()).toBe(0);

    // Populating viewChild-like ElementRef starts observing outside NgZone
    rootSignal.set(new ElementRef(scroller1));
    TestBed.tick();
    expect(instances).toHaveLength(1);
    expect(instances[0].options?.root).toBe(scroller1);
    expect(instances[0].constructedOutsideAngular).toBe(true);
    expect(instances[0].observe).toHaveBeenCalledWith(target);

    runSpy.mockClear();
    instances[0].callback([{ target, isIntersecting: true, intersectionRatio: 0.4 }]);
    expect(runSpy).toHaveBeenCalledTimes(1);
    expect(ref.intersectionRatio()).toBe(0.4);
    expect(ref.isIntersecting()).toBe(true);

    // Swapping to a new container disconnects the old observer outside NgZone and observes the new one
    rootSignal.set(scroller2);
    TestBed.tick();
    expect(instances[0].disconnect).toHaveBeenCalledTimes(1);
    expect(instances[0].disconnectedOutsideAngular).toBe(true);
    expect(instances).toHaveLength(2);
    expect(instances[1].options?.root).toBe(scroller2);
    expect(instances[1].constructedOutsideAngular).toBe(true);

    instances[1].callback([{ target, isIntersecting: true, intersectionRatio: 0.9 }]);
    expect(ref.intersectionRatio()).toBe(0.9);

    // Switching root signal to explicit null observes against the viewport
    rootSignal.set(null);
    TestBed.tick();
    expect(instances[1].disconnect).toHaveBeenCalledTimes(1);
    expect(instances).toHaveLength(3);
    expect(instances[2].options?.root).toBeNull();
    expect(instances[2].constructedOutsideAngular).toBe(true);

    instances[2].callback([{ target, isIntersecting: true, intersectionRatio: 1 }]);
    expect(ref.intersectionRatio()).toBe(1);

    // Returning root signal to undefined unsubscribes and resets all entry signals
    rootSignal.set(undefined);
    TestBed.tick();
    expect(instances[2].disconnect).toHaveBeenCalledTimes(1);
    expect(instances[2].disconnectedOutsideAngular).toBe(true);
    expect(ref.entries()).toEqual([]);
    expect(ref.entry()).toBeNull();
    expect(ref.intersectionRatio()).toBe(0);
    expect(ref.isIntersecting()).toBe(false);
    expect(ref.isVisible()).toBe(false);

    envInjector.destroy();
  });

  it('should support Document root and combined target + root signals', () => {
    const observedRoots: (Element | Document | null | undefined)[] = [];

    class RootCaptureObserver {
      observe = ioObserve;
      unobserve = ioUnobserve;
      disconnect = ioDisconnect;
      constructor(cb: any, options?: IntersectionObserverInit) {
        ioCallback = cb;
        observedRoots.push(options?.root);
      }
    }

    vi.stubGlobal('IntersectionObserver', RootCaptureObserver);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const targetSignal = signal<ElementRef<Element> | undefined>(undefined);
      const rootSignal = signal<Document | Element | null | undefined>(undefined);

      const ref = injectIntersectionObserver(targetSignal, { root: rootSignal });
      TestBed.tick();
      expect(observedRoots).toHaveLength(0);

      const el = document.createElement('div');
      targetSignal.set(new ElementRef(el));
      TestBed.tick();
      expect(observedRoots).toHaveLength(0);

      rootSignal.set(document);
      TestBed.tick();
      expect(observedRoots).toEqual([document]);
      expect(ioObserve).toHaveBeenCalledWith(el);

      ioCallback([{ target: el, isIntersecting: true, intersectionRatio: 0.5 }]);
      expect(ref.intersectionRatio()).toBe(0.5);
      expect(ref.isIntersecting()).toBe(true);
    });
  });

  it('should keep initial entry, entries, and intersectionRatio values during SSR', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    TestBed.runInInjectionContext(() => {
      const el = document.createElement('div');
      const rootSignal = signal<Element | undefined>(document.createElement('section'));
      const ref = injectIntersectionObserver(el, { root: rootSignal });

      expect(ref.entry()).toBeNull();
      expect(ref.entries()).toEqual([]);
      expect(ref.intersectionRatio()).toBe(0);
      expect(ref.isIntersecting()).toBe(false);
      expect(ref.isVisible()).toBe(false);
      expect(ref.isSupported()).toBe(false);
      expect(ioObserve).not.toHaveBeenCalled();
    });
  });
});
