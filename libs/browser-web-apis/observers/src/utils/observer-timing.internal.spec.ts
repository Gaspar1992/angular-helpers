import { type NgZone } from '@angular/core';
import { Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  applyObserverTiming,
  isolateObservableInZone,
  splitObserverTimingOptions,
} from './observer-timing.internal';

describe('observer-timing.internal', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('splitObserverTimingOptions', () => {
    it('strips debounceMs and throttleMs while preserving native options', () => {
      const { nativeOptions, timing } = splitObserverTimingOptions({
        box: 'border-box' as ResizeObserverBoxOptions,
        debounceMs: 50,
        throttleMs: 100,
      });

      expect(nativeOptions).toEqual({ box: 'border-box' });
      expect('debounceMs' in nativeOptions).toBe(false);
      expect('throttleMs' in nativeOptions).toBe(false);
      expect(timing).toEqual({ debounceMs: 50, throttleMs: 100 });
    });

    it('handles undefined options cleanly', () => {
      const { nativeOptions, timing } = splitObserverTimingOptions(undefined);

      expect(nativeOptions).toEqual({});
      expect(timing).toEqual({ debounceMs: undefined, throttleMs: undefined });
    });
  });

  describe('applyObserverTiming', () => {
    it('returns source emissions synchronously when no positive timing option is set', () => {
      const subject = new Subject<number>();
      const emitted: number[] = [];

      const sub = applyObserverTiming(subject.asObservable(), {
        debounceMs: 0,
        throttleMs: 0,
      }).subscribe((v) => emitted.push(v));

      subject.next(1);
      subject.next(2);
      expect(emitted).toEqual([1, 2]);
      sub.unsubscribe();
    });

    it('applies debounceMs when positive', () => {
      vi.useFakeTimers();
      const subject = new Subject<number>();
      const emitted: number[] = [];

      const sub = applyObserverTiming(subject.asObservable(), { debounceMs: 50 }).subscribe((v) =>
        emitted.push(v),
      );

      subject.next(1);
      subject.next(2);
      expect(emitted).toEqual([]);

      vi.advanceTimersByTime(49);
      expect(emitted).toEqual([]);

      vi.advanceTimersByTime(1);
      expect(emitted).toEqual([2]);
      sub.unsubscribe();
    });

    it('applies throttleMs with leading and trailing emissions when positive', () => {
      vi.useFakeTimers();
      const subject = new Subject<number>();
      const emitted: number[] = [];

      const sub = applyObserverTiming(subject.asObservable(), { throttleMs: 50 }).subscribe((v) =>
        emitted.push(v),
      );

      subject.next(1);
      expect(emitted).toEqual([1]);

      subject.next(2);
      subject.next(3);
      expect(emitted).toEqual([1]);

      vi.advanceTimersByTime(50);
      expect(emitted).toEqual([1, 3]);
      sub.unsubscribe();
    });

    it('prefers debounceMs over throttleMs when both are positive', () => {
      vi.useFakeTimers();
      const subject = new Subject<number>();
      const emitted: number[] = [];

      const sub = applyObserverTiming(subject.asObservable(), {
        debounceMs: 40,
        throttleMs: 100,
      }).subscribe((v) => emitted.push(v));

      subject.next(10);
      expect(emitted).toEqual([]);

      vi.advanceTimersByTime(40);
      expect(emitted).toEqual([10]);
      sub.unsubscribe();
    });
  });

  describe('isolateObservableInZone', () => {
    it('passes source through unchanged when ngZone is null or undefined', () => {
      const subject = new Subject<number>();
      const source$ = subject.asObservable();

      expect(isolateObservableInZone(source$, null)).toBe(source$);
      expect(isolateObservableInZone(source$, undefined)).toBe(source$);
    });

    it('subscribes and unsubscribes outside Angular and re-enters on next/error/complete', () => {
      const subject = new Subject<number>();
      const runOutsideAngular = vi.fn((fn: () => unknown) => fn());
      const run = vi.fn((fn: () => unknown) => fn());
      const mockZone = { runOutsideAngular, run } as unknown as NgZone;

      const emitted: number[] = [];
      const onComplete = vi.fn();

      const sub = isolateObservableInZone(subject.asObservable(), mockZone).subscribe({
        next: (v) => emitted.push(v),
        complete: onComplete,
      });

      expect(runOutsideAngular).toHaveBeenCalledTimes(1);
      expect(run).not.toHaveBeenCalled();

      subject.next(42);
      expect(emitted).toEqual([42]);
      expect(run).toHaveBeenCalledTimes(1);

      subject.complete();
      expect(onComplete).toHaveBeenCalledTimes(1);
      expect(run).toHaveBeenCalledTimes(2);

      sub.unsubscribe();
    });

    it('forwards errors inside ngZone.run and runs teardown outside Angular', () => {
      const subject = new Subject<number>();
      const runOutsideAngular = vi.fn((fn: () => unknown) => fn());
      const run = vi.fn((fn: () => unknown) => fn());
      const mockZone = { runOutsideAngular, run } as unknown as NgZone;

      const onError = vi.fn();
      const sub = isolateObservableInZone(subject.asObservable(), mockZone).subscribe({
        error: onError,
      });

      subject.error(new Error('boom'));
      expect(onError).toHaveBeenCalledTimes(1);
      expect(run).toHaveBeenCalledTimes(1);

      sub.unsubscribe();
      expect(runOutsideAngular).toHaveBeenCalledTimes(2);
    });
  });
});
