import { TestBed } from '@angular/core/testing';
import {
  createEnvironmentInjector,
  ElementRef,
  EnvironmentInjector,
  PLATFORM_ID,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { observeElementSignal } from './observe-element-signal.internal';

describe('observeElementSignal', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('should observe a static Element and unsubscribe on destroy', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const subject = new Subject<number>();
    const teardown = vi.fn();
    const createStream = vi.fn(
      () =>
        new Observable<number>((subscriber) => {
          const sub = subject.subscribe(subscriber);
          return () => {
            sub.unsubscribe();
            teardown();
          };
        }),
    );

    const envInjector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    const el = document.createElement('div');

    const value = runInInjectionContext(envInjector, () =>
      observeElementSignal(el, {
        initialValue: () => 0,
        isSupported: () => true,
        createStream,
      }),
    );

    expect(createStream).toHaveBeenCalledWith(el);
    expect(value()).toBe(0);

    subject.next(42);
    expect(value()).toBe(42);

    envInjector.destroy();
    expect(teardown).toHaveBeenCalledTimes(1);

    subject.next(99);
    expect(value()).toBe(42);
  });

  it('should unwrap a static ElementRef<Element>', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const subject = new Subject<string>();
    const createStream = vi.fn(() => subject.asObservable());
    const el = document.createElement('section');

    TestBed.runInInjectionContext(() => {
      const value = observeElementSignal(new ElementRef(el), {
        initialValue: () => 'init',
        isSupported: () => true,
        createStream,
      });

      expect(createStream).toHaveBeenCalledWith(el);
      subject.next('updated');
      expect(value()).toBe('updated');
    });
  });

  it('should observe a Signal input, unwrap ElementRef, switch streams, reset on null with fresh factory values, and clean up on destroy', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const subjects = new Map<Element, Subject<number[]>>();
    const teardowns = new Map<Element, ReturnType<typeof vi.fn>>();

    const createStream = vi.fn((el: Element) => {
      const subject = new Subject<number[]>();
      const teardown = vi.fn();
      subjects.set(el, subject);
      teardowns.set(el, teardown);
      return new Observable<number[]>((subscriber) => {
        const sub = subject.subscribe(subscriber);
        return () => {
          sub.unsubscribe();
          teardown();
        };
      });
    });

    const envInjector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    const elSignal = signal<Element | ElementRef<Element> | null>(null);

    const value = runInInjectionContext(envInjector, () =>
      observeElementSignal<number[]>(elSignal, {
        initialValue: () => [],
        isSupported: () => true,
        createStream,
      }),
    );

    const initialRef = value();
    expect(initialRef).toEqual([]);

    const div1 = document.createElement('div');
    elSignal.set(new ElementRef(div1));
    TestBed.flushEffects();

    expect(createStream).toHaveBeenCalledWith(div1);
    subjects.get(div1)?.next([1, 2]);
    expect(value()).toEqual([1, 2]);

    // Switching to another element unsubscribes the first
    const div2 = document.createElement('span');
    elSignal.set(div2);
    TestBed.flushEffects();

    expect(teardowns.get(div1)).toHaveBeenCalledTimes(1);
    expect(createStream).toHaveBeenCalledWith(div2);
    subjects.get(div2)?.next([3]);
    expect(value()).toEqual([3]);

    // Setting signal to null unsubscribes and resets via fresh initialValue()
    elSignal.set(null);
    TestBed.flushEffects();

    expect(teardowns.get(div2)).toHaveBeenCalledTimes(1);
    const resetRef = value();
    expect(resetRef).toEqual([]);
    expect(resetRef).not.toBe(initialRef);

    // Re-attaching and destroying cleans up active subscription
    const div3 = document.createElement('article');
    elSignal.set(div3);
    TestBed.flushEffects();
    expect(createStream).toHaveBeenCalledWith(div3);

    envInjector.destroy();
    expect(teardowns.get(div3)).toHaveBeenCalledTimes(1);
  });

  it('should apply debounceMs when specified', () => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const subject = new Subject<number>();
    const el = document.createElement('div');

    TestBed.runInInjectionContext(() => {
      const value = observeElementSignal(el, {
        initialValue: () => 0,
        isSupported: () => true,
        createStream: () => subject.asObservable(),
        debounceMs: 50,
      });

      subject.next(1);
      subject.next(2);
      expect(value()).toBe(0);

      vi.advanceTimersByTime(49);
      expect(value()).toBe(0);

      vi.advanceTimersByTime(1);
      expect(value()).toBe(2);
    });
  });

  it('should apply throttleMs with leading and trailing emissions when specified', () => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const subject = new Subject<number>();
    const el = document.createElement('div');

    TestBed.runInInjectionContext(() => {
      const value = observeElementSignal(el, {
        initialValue: () => 0,
        isSupported: () => true,
        createStream: () => subject.asObservable(),
        throttleMs: 50,
      });

      subject.next(1);
      expect(value()).toBe(1); // Leading emission

      subject.next(2);
      subject.next(3);
      expect(value()).toBe(1); // Throttled within window

      vi.advanceTimersByTime(50);
      expect(value()).toBe(3); // Trailing emission
    });
  });

  it('should prefer debounceMs over throttleMs when both are positive', () => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const subject = new Subject<number>();
    const el = document.createElement('div');

    TestBed.runInInjectionContext(() => {
      const value = observeElementSignal(el, {
        initialValue: () => 0,
        isSupported: () => true,
        createStream: () => subject.asObservable(),
        debounceMs: 40,
        throttleMs: 100,
      });

      subject.next(10);
      expect(value()).toBe(0); // Debounced (no leading emission)

      vi.advanceTimersByTime(40);
      expect(value()).toBe(10);
    });
  });

  it('should be a no-op during SSR and return initialValue without subscribing', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const createStream = vi.fn(() => new Subject<string>().asObservable());
    const el = document.createElement('div');

    TestBed.runInInjectionContext(() => {
      const value = observeElementSignal(el, {
        initialValue: () => 'ssr-default',
        isSupported: () => true,
        createStream,
      });

      expect(value()).toBe('ssr-default');
      expect(createStream).not.toHaveBeenCalled();
    });
  });

  it('should be a no-op when isSupported returns false', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const createStream = vi.fn(() => new Subject<string>().asObservable());
    const el = document.createElement('div');

    TestBed.runInInjectionContext(() => {
      const value = observeElementSignal(el, {
        initialValue: () => 'unsupported',
        isSupported: () => false,
        createStream,
      });

      expect(value()).toBe('unsupported');
      expect(createStream).not.toHaveBeenCalled();
    });
  });
});
