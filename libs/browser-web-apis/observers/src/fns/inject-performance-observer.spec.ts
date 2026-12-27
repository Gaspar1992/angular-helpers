import { TestBed } from '@angular/core/testing';
import { PLATFORM_ID } from '@angular/core';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { injectPerformanceObserver } from './inject-performance-observer';

describe('injectPerformanceObserver', () => {
  let poCallback: any;

  beforeEach(() => {
    class MockPerformanceObserver {
      constructor(cb: any) {
        poCallback = cb;
      }
      observe = vi.fn();
      disconnect = vi.fn();
    }

    vi.stubGlobal('PerformanceObserver', MockPerformanceObserver);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should throw when called outside injection context', () => {
    expect(() => injectPerformanceObserver({ type: 'mark' })).toThrow(/injectPerformanceObserver/);
  });

  it('should track performance entries via signals', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const ref = injectPerformanceObserver({ type: 'mark' });
      expect(ref.entries()).toEqual([]);
      expect(ref.entryCount()).toBe(0);
      expect(ref.latestEntry()).toBeUndefined();

      const mockEntries = [{ name: 'mark1' }, { name: 'mark2' }] as any;
      poCallback({ getEntries: () => mockEntries });

      expect(ref.entries()).toEqual(mockEntries);
      expect(ref.entryCount()).toBe(2);
      expect(ref.latestEntry()?.name).toBe('mark2');

      const nextBatch = [{ name: 'mark3' }] as any;
      poCallback({ getEntries: () => nextBatch });

      expect(ref.entries()).toEqual([...mockEntries, ...nextBatch]);
      expect(ref.entryCount()).toBe(3);
      expect(ref.latestEntry()?.name).toBe('mark3');
    });
  });

  it('should not throw when browser does not support an observed entry type', () => {
    class ThrowingPerformanceObserver {
      observe() {
        throw new TypeError('Unsupported entry type');
      }
      disconnect = vi.fn();
    }
    vi.stubGlobal('PerformanceObserver', ThrowingPerformanceObserver);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      expect(() =>
        injectPerformanceObserver({ type: 'event', durationThreshold: 16 }),
      ).not.toThrow();
    });
  });

  it('should evict older entries when maxEntries is exceeded while preserving latestEntry', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const ref = injectPerformanceObserver({ type: 'mark', maxEntries: 2 });

      poCallback({ getEntries: () => [{ name: 'mark1' }, { name: 'mark2' }] as any });
      expect(ref.entries().map((e) => e.name)).toEqual(['mark1', 'mark2']);
      expect(ref.entryCount()).toBe(2);
      expect(ref.latestEntry()?.name).toBe('mark2');

      poCallback({ getEntries: () => [{ name: 'mark3' }] as any });
      expect(ref.entries().map((e) => e.name)).toEqual(['mark2', 'mark3']);
      expect(ref.entryCount()).toBe(2);
      expect(ref.latestEntry()?.name).toBe('mark3');

      // Single batch larger than maxEntries keeps only the most recent maxEntries items
      poCallback({
        getEntries: () => [{ name: 'mark4' }, { name: 'mark5' }, { name: 'mark6' }] as any,
      });
      expect(ref.entries().map((e) => e.name)).toEqual(['mark5', 'mark6']);
      expect(ref.entryCount()).toBe(2);
      expect(ref.latestEntry()?.name).toBe('mark6');
    });
  });

  it('should skip retaining entries when maxEntries is 0 while updating latestEntry and invoking onEntries', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const batches: PerformanceEntryList[] = [];
      const ref = injectPerformanceObserver({
        type: 'event',
        maxEntries: 0,
        onEntries: (batch) => batches.push(batch),
      });

      const batch1 = [{ name: 'click-1' }, { name: 'click-2' }] as any;
      const batch2 = [{ name: 'click-3' }] as any;
      const emptyBatch = [] as any;

      poCallback({ getEntries: () => batch1 });
      poCallback({ getEntries: () => batch2 });
      poCallback({ getEntries: () => emptyBatch });

      expect(ref.entries()).toEqual([]);
      expect(ref.entryCount()).toBe(0);
      expect(ref.latestEntry()?.name).toBe('click-3');
      expect(batches).toEqual([batch1, batch2, emptyBatch]);
    });
  });

  it('should invoke onEntries synchronously for each raw batch', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const events: string[] = [];
      const ref = injectPerformanceObserver({
        type: 'mark',
        maxEntries: 3,
        onEntries: (batch) => {
          events.push(`batch:${batch.map((e) => e.name).join(',')}`);
        },
      });

      poCallback({ getEntries: () => [{ name: 'a' }, { name: 'b' }] as any });
      events.push('after-first');
      poCallback({ getEntries: () => [{ name: 'c' }] as any });
      events.push('after-second');

      expect(events).toEqual(['batch:a,b', 'after-first', 'batch:c', 'after-second']);
      expect(ref.entryCount()).toBe(3);
    });
  });

  it('should bound retained entries by default and handle edge maxEntries values', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const defaultRef = injectPerformanceObserver({ type: 'mark' });
      const largeBatch = Array.from({ length: 600 }, (_, i) => ({ name: `m-${i}` })) as any;
      poCallback({ getEntries: () => largeBatch });

      expect(defaultRef.entryCount()).toBe(500);
      expect(defaultRef.entries()[0]?.name).toBe('m-100');
      expect(defaultRef.latestEntry()?.name).toBe('m-599');

      const negativeRef = injectPerformanceObserver({ type: 'mark', maxEntries: -10 });
      poCallback({ getEntries: () => [{ name: 'neg' }] as any });
      expect(negativeRef.entryCount()).toBe(0);
      expect(negativeRef.latestEntry()?.name).toBe('neg');

      const unboundedRef = injectPerformanceObserver({
        type: 'mark',
        maxEntries: Number.POSITIVE_INFINITY,
      });
      poCallback({ getEntries: () => largeBatch });
      expect(unboundedRef.entryCount()).toBe(600);
    });
  });

  it('should support immediate: false, pause/resume, stop, and isSupported', () => {
    const observeSpy = vi.fn();
    const disconnectSpy = vi.fn();
    class SpyPerformanceObserver {
      constructor(cb: any) {
        poCallback = cb;
      }
      observe = observeSpy;
      disconnect = disconnectSpy;
    }
    vi.stubGlobal('PerformanceObserver', SpyPerformanceObserver);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const ref = injectPerformanceObserver({ type: 'mark', immediate: false });

      expect(ref.isSupported()).toBe(true);
      expect(ref.isActive()).toBe(false);
      expect(observeSpy).not.toHaveBeenCalled();

      ref.resume();
      expect(ref.isActive()).toBe(true);
      expect(observeSpy).toHaveBeenCalledTimes(1);

      ref.pause();
      expect(ref.isActive()).toBe(false);
      expect(disconnectSpy).toHaveBeenCalledTimes(1);

      ref.resume();
      expect(ref.isActive()).toBe(true);
      expect(observeSpy).toHaveBeenCalledTimes(2);

      ref.stop();
      expect(ref.isActive()).toBe(false);
      expect(disconnectSpy).toHaveBeenCalledTimes(2);

      ref.resume();
      expect(ref.isActive()).toBe(false);
      expect(observeSpy).toHaveBeenCalledTimes(2);
    });
  });

  it('should be a no-op during SSR with isActive false', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    TestBed.runInInjectionContext(() => {
      const ref = injectPerformanceObserver({ type: 'mark' });
      expect(ref.isSupported()).toBe(false);
      expect(ref.isActive()).toBe(false);
      ref.resume();
      expect(ref.isActive()).toBe(false);
    });
  });
});
