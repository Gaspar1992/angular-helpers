import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  isIntersectionObserverSupported,
  intersectionObserverStream,
  intersectionObserverEntriesStream,
} from './intersection-observer.utils';

describe('intersection-observer.utils', () => {
  let mockObserve: ReturnType<typeof vi.fn>;
  let mockUnobserve: ReturnType<typeof vi.fn>;
  let mockDisconnect: ReturnType<typeof vi.fn>;
  let observerCallback: (entries: Partial<IntersectionObserverEntry>[]) => void;

  beforeEach(() => {
    mockObserve = vi.fn();
    mockUnobserve = vi.fn();
    mockDisconnect = vi.fn();

    class MockIntersectionObserver {
      constructor(callback: any) {
        observerCallback = callback;
      }
      observe = mockObserve;
      unobserve = mockUnobserve;
      disconnect = mockDisconnect;
    }

    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('isIntersectionObserverSupported returns true when IntersectionObserver is on window', () => {
    expect(isIntersectionObserverSupported()).toBe(true);
  });

  it('intersectionObserverStream observes element and emits isIntersecting boolean', () => {
    const el = document.createElement('div');
    const emitted: boolean[] = [];

    const sub = intersectionObserverStream(el).subscribe((val) => emitted.push(val));

    expect(mockObserve).toHaveBeenCalledWith(el);

    observerCallback([{ isIntersecting: true } as IntersectionObserverEntry]);
    observerCallback([{ isIntersecting: false } as IntersectionObserverEntry]);

    expect(emitted).toEqual([true, false]);

    sub.unsubscribe();
    expect(mockUnobserve).toHaveBeenCalledWith(el);
    expect(mockDisconnect).toHaveBeenCalled();
  });

  it('intersectionObserverEntriesStream observes element and emits full entries array', () => {
    const el = document.createElement('div');
    const emitted: IntersectionObserverEntry[][] = [];

    const sub = intersectionObserverEntriesStream(el).subscribe((entries) => emitted.push(entries));

    expect(mockObserve).toHaveBeenCalledWith(el);

    const mockEntries = [{ isIntersecting: true } as IntersectionObserverEntry];
    observerCallback(mockEntries);

    expect(emitted).toEqual([mockEntries]);

    sub.unsubscribe();
    expect(mockUnobserve).toHaveBeenCalledWith(el);
    expect(mockDisconnect).toHaveBeenCalled();
  });

  it('pools 200 elements with equivalent normalized options into 1 native IntersectionObserver and disconnects after all unsubscribe', () => {
    const instances: {
      callback: (entries: Partial<IntersectionObserverEntry>[]) => void;
      options: IntersectionObserverInit | undefined;
      observe: ReturnType<typeof vi.fn>;
      unobserve: ReturnType<typeof vi.fn>;
      disconnect: ReturnType<typeof vi.fn>;
    }[] = [];

    class TrackingIntersectionObserver {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
      constructor(
        cb: (entries: Partial<IntersectionObserverEntry>[]) => void,
        opts?: IntersectionObserverInit,
      ) {
        instances.push({
          callback: cb,
          options: opts,
          observe: this.observe,
          unobserve: this.unobserve,
          disconnect: this.disconnect,
        });
      }
    }

    vi.stubGlobal('IntersectionObserver', TrackingIntersectionObserver);

    const elements = Array.from({ length: 200 }, () => document.createElement('div'));
    const received = new Map<Element, boolean[]>();
    const optionVariants = [
      {},
      { root: null, rootMargin: '0px', threshold: 0 },
      { rootMargin: '0px 0px 0px 0px', threshold: [0] },
    ];

    const subs = elements.map((el, idx) => {
      received.set(el, []);
      return intersectionObserverStream(el, optionVariants[idx % optionVariants.length]).subscribe(
        (visible) => received.get(el)!.push(visible),
      );
    });

    expect(instances).toHaveLength(1);
    expect(instances[0].observe).toHaveBeenCalledTimes(200);

    instances[0].callback(
      elements.map((el, idx) => ({
        target: el,
        isIntersecting: idx % 2 === 0,
      })),
    );

    elements.forEach((el, idx) => {
      expect(received.get(el)).toEqual([idx % 2 === 0]);
    });

    for (let i = 0; i < 199; i++) {
      subs[i].unsubscribe();
    }
    expect(instances[0].unobserve).toHaveBeenCalledTimes(199);
    expect(instances[0].disconnect).not.toHaveBeenCalled();

    subs[199].unsubscribe();
    expect(instances[0].unobserve).toHaveBeenCalledTimes(200);
    expect(instances[0].disconnect).toHaveBeenCalledTimes(1);
  });

  it('uses distinct pooled observers for different root, rootMargin, or threshold options and normalizes threshold order', () => {
    const instances: {
      options: IntersectionObserverInit | undefined;
      observe: ReturnType<typeof vi.fn>;
      unobserve: ReturnType<typeof vi.fn>;
      disconnect: ReturnType<typeof vi.fn>;
    }[] = [];

    class TrackingIntersectionObserver {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
      constructor(
        _cb: (entries: Partial<IntersectionObserverEntry>[]) => void,
        opts?: IntersectionObserverInit,
      ) {
        instances.push({
          options: opts,
          observe: this.observe,
          unobserve: this.unobserve,
          disconnect: this.disconnect,
        });
      }
    }

    vi.stubGlobal('IntersectionObserver', TrackingIntersectionObserver);

    const rootA = document.createElement('section');
    const rootB = document.createElement('section');
    const el1 = document.createElement('div');
    const el2 = document.createElement('div');

    // Equivalent threshold arrays in different order should share 1 observer
    const sub1 = intersectionObserverStream(el1, {
      root: rootA,
      threshold: [1, 0, 0.5],
    }).subscribe();
    const sub2 = intersectionObserverStream(el2, {
      root: rootA,
      threshold: [0, 0.5, 1],
    }).subscribe();
    // Different root -> new observer
    const sub3 = intersectionObserverStream(el1, {
      root: rootB,
      threshold: [0, 0.5, 1],
    }).subscribe();
    // Different rootMargin -> new observer
    const sub4 = intersectionObserverStream(el1, {
      root: rootA,
      rootMargin: '10px',
      threshold: [0, 0.5, 1],
    }).subscribe();
    // Different threshold -> new observer
    const sub5 = intersectionObserverStream(el1, { root: rootA, threshold: 0.25 }).subscribe();

    expect(instances).toHaveLength(4);

    sub1.unsubscribe();
    sub2.unsubscribe();
    sub3.unsubscribe();
    sub4.unsubscribe();
    sub5.unsubscribe();

    instances.forEach((inst) => {
      expect(inst.disconnect).toHaveBeenCalledTimes(1);
    });
  });

  it('strips debounceMs and throttleMs from constructor options and applies throttleMs', () => {
    vi.useFakeTimers();
    let capturedOptions: IntersectionObserverInit | undefined;

    class CapturingIntersectionObserver {
      constructor(cb: any, opts?: IntersectionObserverInit) {
        observerCallback = cb;
        capturedOptions = opts;
      }
      observe = mockObserve;
      unobserve = mockUnobserve;
      disconnect = mockDisconnect;
    }

    vi.stubGlobal('IntersectionObserver', CapturingIntersectionObserver);

    const el = document.createElement('div');
    const emitted: boolean[] = [];

    const sub = intersectionObserverStream(el, {
      threshold: 0.5,
      throttleMs: 50,
    }).subscribe((v) => emitted.push(v));

    expect(capturedOptions).toEqual({ threshold: 0.5 });
    expect('throttleMs' in (capturedOptions ?? {})).toBe(false);
    expect('debounceMs' in (capturedOptions ?? {})).toBe(false);

    observerCallback([{ target: el, isIntersecting: true } as IntersectionObserverEntry]);
    observerCallback([{ target: el, isIntersecting: false } as IntersectionObserverEntry]);
    expect(emitted).toEqual([true]);

    vi.advanceTimersByTime(50);
    expect(emitted).toEqual([true, false]);

    sub.unsubscribe();
  });
});
