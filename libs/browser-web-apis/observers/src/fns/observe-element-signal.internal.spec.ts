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

    const ref = runInInjectionContext(envInjector, () =>
      observeElementSignal(el, {
        initialValue: () => 0,
        isSupported: () => true,
        createStream,
      }),
    );

    expect(createStream).toHaveBeenCalledWith(el);
    expect(ref.isSupported()).toBe(true);
    expect(ref.isActive()).toBe(true);
    expect(ref.value()).toBe(0);

    subject.next(42);
    expect(ref.value()).toBe(42);

    envInjector.destroy();
    expect(teardown).toHaveBeenCalledTimes(1);
    expect(ref.isActive()).toBe(false);

    subject.next(99);
    expect(ref.value()).toBe(42);
  });

  it('should unwrap a static ElementRef<Element>', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const subject = new Subject<string>();
    const createStream = vi.fn(() => subject.asObservable());
    const el = document.createElement('section');

    TestBed.runInInjectionContext(() => {
      const ref = observeElementSignal(new ElementRef(el), {
        initialValue: () => 'init',
        isSupported: () => true,
        createStream,
      });

      expect(createStream).toHaveBeenCalledWith(el);
      subject.next('updated');
      expect(ref.value()).toBe('updated');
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

    const ref = runInInjectionContext(envInjector, () =>
      observeElementSignal<number[]>(elSignal, {
        initialValue: () => [],
        isSupported: () => true,
        createStream,
      }),
    );

    const initialRef = ref.value();
    expect(initialRef).toEqual([]);

    const div1 = document.createElement('div');
    elSignal.set(new ElementRef(div1));
    TestBed.tick();

    expect(createStream).toHaveBeenCalledWith(div1);
    subjects.get(div1)?.next([1, 2]);
    expect(ref.value()).toEqual([1, 2]);

    // Switching to another element unsubscribes the first
    const div2 = document.createElement('span');
    elSignal.set(div2);
    TestBed.tick();

    expect(teardowns.get(div1)).toHaveBeenCalledTimes(1);
    expect(createStream).toHaveBeenCalledWith(div2);
    subjects.get(div2)?.next([3]);
    expect(ref.value()).toEqual([3]);

    // Setting signal to null unsubscribes and resets via fresh initialValue()
    elSignal.set(null);
    TestBed.tick();

    expect(teardowns.get(div2)).toHaveBeenCalledTimes(1);
    const resetRef = ref.value();
    expect(resetRef).toEqual([]);
    expect(resetRef).not.toBe(initialRef);

    // Re-attaching and destroying cleans up active subscription
    const div3 = document.createElement('article');
    elSignal.set(div3);
    TestBed.tick();
    expect(createStream).toHaveBeenCalledWith(div3);

    envInjector.destroy();
    expect(teardowns.get(div3)).toHaveBeenCalledTimes(1);
  });

  it('should subscribe and unsubscribe outside NgZone and re-enter via ngZone.run on emission', () => {
    const runOutsideAngular = vi.fn((fn: () => unknown) => fn());
    const run = vi.fn((fn: () => unknown) => fn());
    const mockZone = { runOutsideAngular, run } as unknown as NgZone;

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: mockZone },
      ],
    });

    const subject = new Subject<number>();
    const envInjector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    const el = document.createElement('div');

    const ref = runInInjectionContext(envInjector, () =>
      observeElementSignal(el, {
        initialValue: () => 0,
        isSupported: () => true,
        createStream: () => subject.asObservable(),
      }),
    );

    expect(runOutsideAngular).toHaveBeenCalledTimes(1);
    expect(run).not.toHaveBeenCalled();

    subject.next(42);
    expect(ref.value()).toBe(42);
    expect(run).toHaveBeenCalledTimes(1);

    envInjector.destroy();
    expect(runOutsideAngular).toHaveBeenCalledTimes(2);
  });

  it('should work cleanly without NgZone (zoneless)', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NgZone, useValue: null },
      ],
    });

    const subject = new Subject<number>();
    const el = document.createElement('div');

    TestBed.runInInjectionContext(() => {
      const ref = observeElementSignal(el, {
        initialValue: () => 0,
        isSupported: () => true,
        createStream: () => subject.asObservable(),
      });

      subject.next(7);
      expect(ref.value()).toBe(7);
    });
  });

  it('should be a no-op during SSR and return initialValue without subscribing', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const createStream = vi.fn(() => new Subject<string>().asObservable());
    const el = document.createElement('div');

    TestBed.runInInjectionContext(() => {
      const ref = observeElementSignal(el, {
        initialValue: () => 'ssr-default',
        isSupported: () => true,
        createStream,
      });

      expect(ref.value()).toBe('ssr-default');
      expect(ref.isSupported()).toBe(false);
      expect(ref.isActive()).toBe(false);
      expect(createStream).not.toHaveBeenCalled();

      ref.resume();
      expect(ref.isActive()).toBe(false);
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
      const ref = observeElementSignal(el, {
        initialValue: () => 'unsupported',
        isSupported: () => false,
        createStream,
      });

      expect(ref.value()).toBe('unsupported');
      expect(ref.isSupported()).toBe(false);
      expect(ref.isActive()).toBe(false);
      expect(createStream).not.toHaveBeenCalled();
    });
  });

  it('should support immediate: false, pause/resume cycles, and permanent stop', () => {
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

    const el = document.createElement('div');

    TestBed.runInInjectionContext(() => {
      const ref = observeElementSignal(el, {
        initialValue: () => 0,
        isSupported: () => true,
        createStream,
        immediate: false,
      });

      expect(ref.isActive()).toBe(false);
      expect(createStream).not.toHaveBeenCalled();

      ref.resume();
      expect(ref.isActive()).toBe(true);
      expect(createStream).toHaveBeenCalledTimes(1);

      subject.next(10);
      expect(ref.value()).toBe(10);

      ref.pause();
      expect(ref.isActive()).toBe(false);
      expect(teardown).toHaveBeenCalledTimes(1);

      subject.next(20);
      expect(ref.value()).toBe(10);

      ref.resume();
      expect(ref.isActive()).toBe(true);
      expect(createStream).toHaveBeenCalledTimes(2);

      subject.next(30);
      expect(ref.value()).toBe(30);

      ref.stop();
      expect(ref.isActive()).toBe(false);
      expect(teardown).toHaveBeenCalledTimes(2);

      ref.resume();
      expect(ref.isActive()).toBe(false);
      expect(createStream).toHaveBeenCalledTimes(2);
    });
  });

  it('should track a reactive dependency, re-subscribe outside NgZone on changes, and reset when unready', () => {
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

    const subjects = new Map<string, Subject<string[]>>();
    const teardowns = new Map<string, ReturnType<typeof vi.fn>>();
    const subscribedOutsideAngular: boolean[] = [];
    const unsubscribedOutsideAngular: boolean[] = [];

    const createStream = vi.fn((_el: Element, dep: string | null) => {
      const key = String(dep);
      const subject = new Subject<string[]>();
      const teardown = vi.fn(() => {
        unsubscribedOutsideAngular.push(inOutsideAngular);
      });
      subjects.set(key, subject);
      teardowns.set(key, teardown);
      return new Observable<string[]>((subscriber) => {
        subscribedOutsideAngular.push(inOutsideAngular);
        const sub = subject.subscribe(subscriber);
        return () => {
          sub.unsubscribe();
          teardown();
        };
      });
    });

    const envInjector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    const el = document.createElement('div');
    const depSignal = signal<string | null | undefined>(undefined);

    const ref = runInInjectionContext(envInjector, () =>
      observeElementSignal<string[], string | null>(el, {
        initialValue: () => [],
        isSupported: () => true,
        isReactiveDependency: true,
        readDependency: () => {
          const val = depSignal();
          return val === undefined ? { ready: false } : { ready: true, value: val };
        },
        createStream,
      }),
    );

    const initialRef = ref.value();
    expect(initialRef).toEqual([]);
    expect(createStream).not.toHaveBeenCalled();

    // Becomes ready with 'root-a'
    depSignal.set('root-a');
    TestBed.tick();
    expect(createStream).toHaveBeenCalledTimes(1);
    expect(createStream).toHaveBeenLastCalledWith(el, 'root-a');
    expect(subscribedOutsideAngular).toEqual([true]);

    runSpy.mockClear();
    subjects.get('root-a')?.next(['a']);
    expect(ref.value()).toEqual(['a']);
    expect(runSpy).toHaveBeenCalledTimes(1);

    // Switches to 'root-b' outside NgZone
    depSignal.set('root-b');
    TestBed.tick();
    expect(teardowns.get('root-a')).toHaveBeenCalledTimes(1);
    expect(createStream).toHaveBeenCalledTimes(2);
    expect(createStream).toHaveBeenLastCalledWith(el, 'root-b');
    expect(subscribedOutsideAngular).toEqual([true, true]);
    expect(unsubscribedOutsideAngular).toEqual([true]);

    subjects.get('root-b')?.next(['b']);
    expect(ref.value()).toEqual(['b']);

    // Switches to null (still ready, distinct from undefined)
    depSignal.set(null);
    TestBed.tick();
    expect(teardowns.get('root-b')).toHaveBeenCalledTimes(1);
    expect(createStream).toHaveBeenCalledTimes(3);
    expect(createStream).toHaveBeenLastCalledWith(el, null);

    subjects.get('null')?.next(['viewport']);
    expect(ref.value()).toEqual(['viewport']);

    // Returns to undefined -> unsubscribes and resets via fresh initialValue()
    depSignal.set(undefined);
    TestBed.tick();
    expect(teardowns.get('null')).toHaveBeenCalledTimes(1);
    expect(ref.value()).toEqual([]);
    expect(ref.value()).not.toBe(initialRef);
    expect(unsubscribedOutsideAngular).toEqual([true, true, true]);

    // Re-attaches and cleans up on destroy
    depSignal.set('root-c');
    TestBed.tick();
    expect(createStream).toHaveBeenCalledTimes(4);

    envInjector.destroy();
    expect(teardowns.get('root-c')).toHaveBeenCalledTimes(1);
    expect(unsubscribedOutsideAngular).toEqual([true, true, true, true]);
  });
});
