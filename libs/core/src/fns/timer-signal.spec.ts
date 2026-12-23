import { TestBed } from '@angular/core/testing';
import {
  PLATFORM_ID,
  EnvironmentInjector,
  createEnvironmentInjector,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { timerSignal } from './timer-signal';

describe('timerSignal', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should throw an error when called outside an injection context and no injector is provided', () => {
    expect(() => timerSignal(100)).toThrow();
  });

  it('should start with 0 and emit 1 after the specified delay', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const timer = timerSignal(100);

      expect(timer()).toBe(0);

      // Advance time by 50ms
      vi.advanceTimersByTime(50);
      expect(timer()).toBe(0);

      // Advance remaining time
      vi.advanceTimersByTime(50);
      expect(timer()).toBe(1);

      // Advance more time (no interval, so should remain 1)
      vi.advanceTimersByTime(100);
      expect(timer()).toBe(1);
    });
  });

  it('should tick periodically if an interval is provided', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const timer = timerSignal(100, 200);

      expect(timer()).toBe(0);

      // Advance to delay (t=100)
      vi.advanceTimersByTime(100);
      expect(timer()).toBe(1);

      // Advance to delay + interval (t=300)
      vi.advanceTimersByTime(200);
      expect(timer()).toBe(2);

      // Advance to delay + 2*interval (t=500)
      vi.advanceTimersByTime(200);
      expect(timer()).toBe(3);
    });
  });

  it('should support a custom injector', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const injector = TestBed.inject(EnvironmentInjector);
    const timer = timerSignal(100, undefined, { injector });

    expect(timer()).toBe(0);
  });

  it('should bypass scheduling timers in SSR context', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    TestBed.runInInjectionContext(() => {
      const timer = timerSignal(100, 200);

      expect(timer()).toBe(0);

      vi.advanceTimersByTime(500);
      expect(timer()).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  it('should clean up timers on destroy to prevent memory leaks', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);

    runInInjectionContext(childInjector, () => {
      timerSignal(100, 200);
    });

    expect(vi.getTimerCount()).toBe(1);

    // Destroy during delay
    childInjector.destroy();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should clean up repeating interval timer on destroy', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);

    let timer;

    runInInjectionContext(childInjector, () => {
      timer = timerSignal(100, 200);
    });

    // Advance to delay (t=100), transitioning from timeout to interval
    vi.advanceTimersByTime(100);
    expect(timer()).toBe(1);
    expect(vi.getTimerCount()).toBe(1);

    // Destroy during interval
    childInjector.destroy();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('should support controls: true with pause, resume, and stop', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const ref = timerSignal(100, 200, { controls: true });

      expect(ref.value()).toBe(0);
      expect(ref.isActive()).toBe(true);
      expect(vi.getTimerCount()).toBe(1);

      vi.advanceTimersByTime(100);
      expect(ref.value()).toBe(1);

      // Pause clears active interval
      ref.pause();
      expect(ref.isActive()).toBe(false);
      expect(vi.getTimerCount()).toBe(0);

      vi.advanceTimersByTime(1000);
      expect(ref.value()).toBe(1);

      // Resume restarts timer and continues incrementing
      ref.resume();
      expect(ref.isActive()).toBe(true);
      expect(vi.getTimerCount()).toBe(1);

      vi.advanceTimersByTime(100);
      expect(ref.value()).toBe(2);

      vi.advanceTimersByTime(200);
      expect(ref.value()).toBe(3);

      // Stop permanently disposes
      ref.stop();
      expect(ref.isActive()).toBe(false);
      expect(vi.getTimerCount()).toBe(0);

      ref.resume();
      expect(ref.isActive()).toBe(false);
      expect(vi.getTimerCount()).toBe(0);

      vi.advanceTimersByTime(1000);
      expect(ref.value()).toBe(3);
    });
  });

  it('should support immediate: false with controls: true', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const ref = timerSignal(100, 50, { controls: true, immediate: false });

      expect(ref.value()).toBe(0);
      expect(ref.isActive()).toBe(false);
      expect(vi.getTimerCount()).toBe(0);

      vi.advanceTimersByTime(500);
      expect(ref.value()).toBe(0);

      ref.resume();
      expect(ref.isActive()).toBe(true);
      expect(vi.getTimerCount()).toBe(1);

      vi.advanceTimersByTime(100);
      expect(ref.value()).toBe(1);

      vi.advanceTimersByTime(50);
      expect(ref.value()).toBe(2);
    });
  });

  it('should keep isActive false and treat controls as no-ops during SSR', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    TestBed.runInInjectionContext(() => {
      const ref = timerSignal(100, 200, { controls: true });

      expect(ref.value()).toBe(0);
      expect(ref.isActive()).toBe(false);
      expect(vi.getTimerCount()).toBe(0);

      ref.resume();
      expect(ref.isActive()).toBe(false);
      expect(vi.getTimerCount()).toBe(0);

      ref.pause();
      ref.stop();
      expect(ref.isActive()).toBe(false);
    });
  });

  it('should react to Signal delay and interval updates without leaking timers', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const delaySig = signal(100);
      const intervalSig = signal(200);
      const ref = timerSignal(delaySig, intervalSig, { controls: true });
      TestBed.flushEffects();

      // Update delay before initial timeout fires
      delaySig.set(300);
      TestBed.flushEffects();

      vi.advanceTimersByTime(150);
      expect(ref.value()).toBe(0);

      vi.advanceTimersByTime(150);
      expect(ref.value()).toBe(1);

      // Update interval while interval is active
      intervalSig.set(50);
      TestBed.flushEffects();

      vi.advanceTimersByTime(50);
      expect(ref.value()).toBe(2);

      vi.advanceTimersByTime(50);
      expect(ref.value()).toBe(3);

      ref.stop();
      TestBed.flushEffects();
      expect(vi.getTimerCount()).toBe(0);
    });
  });
});
