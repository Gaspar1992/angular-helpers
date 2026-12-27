import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  isResizeObserverSupported,
  resizeObserverStream,
  resizeObserverEntriesStream,
} from './resize-observer.utils';

describe('resize-observer.utils', () => {
  let mockObserve: ReturnType<typeof vi.fn>;
  let mockUnobserve: ReturnType<typeof vi.fn>;
  let mockDisconnect: ReturnType<typeof vi.fn>;
  let observerCallback: (entries: Partial<ResizeObserverEntry>[]) => void;

  beforeEach(() => {
    mockObserve = vi.fn();
    mockUnobserve = vi.fn();
    mockDisconnect = vi.fn();

    class MockResizeObserver {
      constructor(callback: any) {
        observerCallback = callback;
      }
      observe = mockObserve;
      unobserve = mockUnobserve;
      disconnect = mockDisconnect;
    }

    vi.stubGlobal('ResizeObserver', MockResizeObserver);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('isResizeObserverSupported returns true when ResizeObserver is available', () => {
    expect(isResizeObserverSupported()).toBe(true);
  });

  it('resizeObserverStream maps entries to ElementSize', () => {
    const el = document.createElement('div');
    const emitted: any[] = [];

    const sub = resizeObserverStream(el).subscribe((size) => emitted.push(size));

    expect(mockObserve).toHaveBeenCalledWith(el, {});

    observerCallback([
      {
        contentRect: { width: 300, height: 150 } as DOMRectReadOnly,
        borderBoxSize: [{ inlineSize: 310, blockSize: 160 } as ResizeObserverSize],
      } as unknown as ResizeObserverEntry,
    ]);

    expect(emitted).toEqual([
      {
        width: 300,
        height: 150,
        inlineSize: 310,
        blockSize: 160,
      },
    ]);

    sub.unsubscribe();
    expect(mockUnobserve).toHaveBeenCalledWith(el);
    expect(mockDisconnect).toHaveBeenCalled();
  });

  it('resizeObserverEntriesStream emits raw ResizeObserverEntry array', () => {
    const el = document.createElement('div');
    const emitted: any[] = [];

    const sub = resizeObserverEntriesStream(el).subscribe((entries) => emitted.push(entries));

    expect(mockObserve).toHaveBeenCalledWith(el, {});

    const mockEntries = [{ contentRect: { width: 100, height: 50 } } as any];
    observerCallback(mockEntries);

    expect(emitted).toEqual([mockEntries]);

    sub.unsubscribe();
    expect(mockUnobserve).toHaveBeenCalledWith(el);
    expect(mockDisconnect).toHaveBeenCalled();
  });

  it('pools 200 elements with identical options into 1 native ResizeObserver and disconnects after all unsubscribe', () => {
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

    const elements = Array.from({ length: 200 }, () => document.createElement('div'));
    const received = new Map<Element, number[]>();
    const subs = elements.map((el, index) => {
      received.set(el, []);
      return resizeObserverStream(el, index % 2 === 0 ? {} : { box: 'content-box' }).subscribe(
        (size) => received.get(el)!.push(size.width),
      );
    });

    expect(instances).toHaveLength(1);
    expect(instances[0].observe).toHaveBeenCalledTimes(200);

    instances[0].callback(
      elements.map((el, idx) => ({
        target: el,
        contentRect: { width: idx + 1, height: 50 } as DOMRectReadOnly,
      })),
    );

    elements.forEach((el, idx) => {
      expect(received.get(el)).toEqual([idx + 1]);
    });

    // Unsubscribing first 199 elements should not disconnect the pooled observer
    for (let i = 0; i < 199; i++) {
      subs[i].unsubscribe();
    }
    expect(instances[0].unobserve).toHaveBeenCalledTimes(199);
    expect(instances[0].disconnect).not.toHaveBeenCalled();

    // Unsubscribing the last element disconnects and clears the pool
    subs[199].unsubscribe();
    expect(instances[0].unobserve).toHaveBeenCalledTimes(200);
    expect(instances[0].disconnect).toHaveBeenCalledTimes(1);
  });

  it('uses distinct pooled observers for different box options and supports multiple subscribers on the same element', () => {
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

    const el = document.createElement('div');
    const a: number[] = [];
    const b: number[] = [];
    const c: number[] = [];

    const subA = resizeObserverStream(el).subscribe((s) => a.push(s.width));
    const subB = resizeObserverEntriesStream(el, { box: 'content-box' }).subscribe((entries) =>
      b.push(entries[0].contentRect.width),
    );
    const subC = resizeObserverStream(el, { box: 'border-box' }).subscribe((s) => c.push(s.width));

    expect(instances).toHaveLength(2);
    expect(instances[0].observe).toHaveBeenCalledTimes(1);
    expect(instances[1].observe).toHaveBeenCalledTimes(1);
    expect(instances[1].observe).toHaveBeenCalledWith(el, { box: 'border-box' });

    instances[0].callback([
      { target: el, contentRect: { width: 100, height: 10 } as DOMRectReadOnly },
    ]);
    instances[1].callback([
      { target: el, contentRect: { width: 120, height: 12 } as DOMRectReadOnly },
    ]);

    expect(a).toEqual([100]);
    expect(b).toEqual([100]);
    expect(c).toEqual([120]);

    subA.unsubscribe();
    expect(instances[0].unobserve).not.toHaveBeenCalled();
    expect(instances[0].disconnect).not.toHaveBeenCalled();

    subB.unsubscribe();
    expect(instances[0].unobserve).toHaveBeenCalledWith(el);
    expect(instances[0].disconnect).toHaveBeenCalledTimes(1);
    expect(instances[1].disconnect).not.toHaveBeenCalled();

    subC.unsubscribe();
    expect(instances[1].unobserve).toHaveBeenCalledWith(el);
    expect(instances[1].disconnect).toHaveBeenCalledTimes(1);
  });

  it('strips debounceMs and throttleMs from native observe calls and applies timing', () => {
    vi.useFakeTimers();
    const el = document.createElement('div');
    const debounced: number[] = [];

    const sub = resizeObserverStream(el, { box: 'border-box', debounceMs: 50 }).subscribe((s) =>
      debounced.push(s.width),
    );

    expect(mockObserve).toHaveBeenCalledWith(el, { box: 'border-box' });
    const passedOptions = mockObserve.mock.calls[0][1];
    expect('debounceMs' in passedOptions).toBe(false);
    expect('throttleMs' in passedOptions).toBe(false);

    observerCallback([{ target: el, contentRect: { width: 10, height: 10 } as DOMRectReadOnly }]);
    observerCallback([{ target: el, contentRect: { width: 20, height: 10 } as DOMRectReadOnly }]);
    expect(debounced).toEqual([]);

    vi.advanceTimersByTime(50);
    expect(debounced).toEqual([20]);

    sub.unsubscribe();
  });
});
