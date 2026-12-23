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
import { injectMutationObserver } from './inject-mutation-observer';

describe('injectMutationObserver', () => {
  let moCallback: any;
  let moDisconnect: ReturnType<typeof vi.fn>;
  let moObserve: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    moDisconnect = vi.fn();
    moObserve = vi.fn();

    class MockMutationObserver {
      constructor(cb: any) {
        moCallback = cb;
      }
      observe = moObserve;
      disconnect = moDisconnect;
    }

    vi.stubGlobal('MutationObserver', MockMutationObserver);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('should throw when called outside injection context', () => {
    const el = document.createElement('div');
    expect(() => injectMutationObserver(el)).toThrow(/injectMutationObserver/);
  });

  it('should observe element mutations', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const el = document.createElement('div');
      const ref = injectMutationObserver(new ElementRef(el));

      expect(ref.mutations()).toEqual([]);
      expect(ref.mutationCount()).toBe(0);

      moCallback([{ type: 'childList' }, { type: 'attributes' }]);
      expect(ref.mutationCount()).toBe(2);
    });
  });

  it('should observe element signal', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const elSignal = signal<HTMLElement | null>(null);
      const ref = injectMutationObserver(elSignal);

      const div = document.createElement('div');
      elSignal.set(div);
      TestBed.flushEffects();

      moCallback([{ type: 'childList' }]);
      expect(ref.mutationCount()).toBe(1);
    });
  });

  it('should reset mutations to a fresh empty array when element signal becomes null', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const elSignal = signal<HTMLElement | null>(null);
      const ref = injectMutationObserver(elSignal);
      const initialArray = ref.mutations();

      const div = document.createElement('div');
      elSignal.set(div);
      TestBed.flushEffects();

      moCallback([{ type: 'childList' }]);
      expect(ref.mutationCount()).toBe(1);

      elSignal.set(null);
      TestBed.flushEffects();

      expect(ref.mutations()).toEqual([]);
      expect(ref.mutationCount()).toBe(0);
      expect(ref.mutations()).not.toBe(initialArray);
      expect(moDisconnect).toHaveBeenCalledTimes(1);
    });
  });

  it('should support debouncing mutations when debounceMs is specified', () => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const el = document.createElement('div');
      const ref = injectMutationObserver(el, { debounceMs: 30 });

      moCallback([{ type: 'childList' }]);
      expect(ref.mutationCount()).toBe(0);

      vi.advanceTimersByTime(30);
      expect(ref.mutationCount()).toBe(1);
    });
  });

  it('should support throttling mutations when throttleMs is specified', () => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const el = document.createElement('div');
      const ref = injectMutationObserver(el, { throttleMs: 50 });

      moCallback([{ type: 'childList' }]);
      expect(ref.mutationCount()).toBe(1); // Leading

      moCallback([{ type: 'childList' }, { type: 'attributes' }]);
      expect(ref.mutationCount()).toBe(1); // Throttled

      vi.advanceTimersByTime(50);
      expect(ref.mutationCount()).toBe(2); // Trailing
    });
  });

  it('should be a no-op during SSR', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    TestBed.runInInjectionContext(() => {
      const el = document.createElement('div');
      const ref = injectMutationObserver(el);

      expect(ref.mutations()).toEqual([]);
      expect(ref.mutationCount()).toBe(0);
      expect(moObserve).not.toHaveBeenCalled();
    });
  });

  it('should disconnect observer on destroy', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const envInjector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    const el = document.createElement('div');

    runInInjectionContext(envInjector, () => {
      injectMutationObserver(el);
    });

    expect(moObserve).toHaveBeenCalledWith(el, expect.any(Object));
    envInjector.destroy();
    expect(moDisconnect).toHaveBeenCalledTimes(1);
  });

  it('should support immediate: false, pause/resume, stop, and isSupported', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const el = document.createElement('div');
      const ref = injectMutationObserver(el, { immediate: false });

      expect(ref.isSupported()).toBe(true);
      expect(ref.isActive()).toBe(false);
      expect(moObserve).not.toHaveBeenCalled();

      ref.resume();
      expect(ref.isActive()).toBe(true);
      expect(moObserve).toHaveBeenCalledTimes(1);

      ref.pause();
      expect(ref.isActive()).toBe(false);
      expect(moDisconnect).toHaveBeenCalledTimes(1);

      ref.stop();
      ref.resume();
      expect(ref.isActive()).toBe(false);
      expect(moObserve).toHaveBeenCalledTimes(1);
    });
  });
});
