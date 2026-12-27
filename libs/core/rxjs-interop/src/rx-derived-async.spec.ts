import {
  computed,
  createEnvironmentInjector,
  EnvironmentInjector,
  PLATFORM_ID,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EMPTY, Observable, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { rxDerivedAsync } from './rx-derived-async';

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('rxDerivedAsync', () => {
  it('should throw when called outside an injection context without an injector', () => {
    expect(() => rxDerivedAsync(() => of(1))).toThrow();
  });

  it('should default to switch behavior, unsubscribing previous Observable on signal change', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const id = signal(1);
    const unsubscribed: number[] = [];
    const subjects = new Map<number, Subject<string>>();

    const state = TestBed.runInInjectionContext(() =>
      rxDerivedAsync(() => {
        const currentId = id();
        const subject = new Subject<string>();
        subjects.set(currentId, subject);
        return new Observable<string>((subscriber) => {
          const sub = subject.subscribe(subscriber);
          return () => {
            unsubscribed.push(currentId);
            sub.unsubscribe();
          };
        });
      }),
    );

    TestBed.flushEffects();
    expect(state.status()).toBe('loading');
    expect(state.isLoading()).toBe(true);

    id.set(2);
    TestBed.flushEffects();
    expect(unsubscribed).toEqual([1]);

    subjects.get(1)?.next('stale-1');
    expect(state.value()).toBeUndefined();

    subjects.get(2)?.next('fresh-2');
    expect(state.value()).toBe('fresh-2');
    expect(state.status()).toBe('resolved');
    expect(state.isLoading()).toBe(false);
  });

  it('should support concat behavior, queueing inner Observables sequentially', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const id = signal(1);
    const subscribed: number[] = [];
    const subjects = new Map<number, Subject<string>>();

    const state = TestBed.runInInjectionContext(() =>
      rxDerivedAsync(
        () => {
          const currentId = id();
          const subject = new Subject<string>();
          subjects.set(currentId, subject);
          return new Observable<string>((subscriber) => {
            subscribed.push(currentId);
            const sub = subject.subscribe(subscriber);
            return () => sub.unsubscribe();
          });
        },
        { behavior: 'concat' },
      ),
    );

    TestBed.flushEffects();
    expect(subscribed).toEqual([1]);

    id.set(2);
    TestBed.flushEffects();
    // Second Observable is queued, not subscribed yet
    expect(subscribed).toEqual([1]);

    subjects.get(1)?.next('first');
    expect(state.value()).toBe('first');
    expect(subscribed).toEqual([1]);

    subjects.get(1)?.complete();
    // Now second Observable subscribes
    expect(subscribed).toEqual([1, 2]);
    expect(state.isLoading()).toBe(true);

    subjects.get(2)?.next('second');
    subjects.get(2)?.complete();
    expect(state.value()).toBe('second');
    expect(state.status()).toBe('resolved');
  });

  it('should support merge behavior, subscribing to inner Observables concurrently', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const id = signal(1);
    const subscribed: number[] = [];
    const subjects = new Map<number, Subject<string>>();

    const state = TestBed.runInInjectionContext(() =>
      rxDerivedAsync(
        () => {
          const currentId = id();
          const subject = new Subject<string>();
          subjects.set(currentId, subject);
          return new Observable<string>((subscriber) => {
            subscribed.push(currentId);
            const sub = subject.subscribe(subscriber);
            return () => sub.unsubscribe();
          });
        },
        { behavior: 'merge' },
      ),
    );

    TestBed.flushEffects();
    id.set(2);
    TestBed.flushEffects();

    expect(subscribed).toEqual([1, 2]);

    subjects.get(2)?.next('from-2');
    expect(state.value()).toBe('from-2');
    expect(state.status()).toBe('resolved');

    subjects.get(1)?.next('from-1');
    expect(state.value()).toBe('from-1');
  });

  it('should support exhaust behavior, ignoring triggers while an inner Observable is active', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const id = signal(1);
    const subscribed: number[] = [];
    const subjects = new Map<number, Subject<string>>();

    const state = TestBed.runInInjectionContext(() =>
      rxDerivedAsync(
        () => {
          const currentId = id();
          const subject = new Subject<string>();
          subjects.set(currentId, subject);
          return new Observable<string>((subscriber) => {
            subscribed.push(currentId);
            const sub = subject.subscribe(subscriber);
            return () => sub.unsubscribe();
          });
        },
        { behavior: 'exhaust', initialValue: 'init', keepPreviousValue: false },
      ),
    );

    TestBed.flushEffects();
    expect(subscribed).toEqual([1]);

    // Ignored while 1 is still active
    id.set(2);
    TestBed.flushEffects();
    expect(subscribed).toEqual([1]);

    subjects.get(1)?.next('first');
    subjects.get(1)?.complete();
    expect(state.value()).toBe('first');
    expect(state.status()).toBe('resolved');

    // Now that 1 completed, 3 is accepted
    id.set(3);
    TestBed.flushEffects();
    expect(subscribed).toEqual([1, 3]);
    expect(state.value()).toBe('init');
    expect(state.isLoading()).toBe(true);

    subjects.get(3)?.next('third');
    subjects.get(3)?.complete();
    expect(state.value()).toBe('third');
    expect(state.status()).toBe('resolved');
  });

  it('should support Promise, synchronous values, EMPTY, and previousValue tracking', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const mode = signal<'sync' | 'promise' | 'empty'>('sync');
    const deferred = createDeferred<string>();
    const previousValues: Array<string | undefined> = [];

    const state = TestBed.runInInjectionContext(() =>
      rxDerivedAsync(
        ({ previousValue }) => {
          previousValues.push(previousValue);
          const current = mode();
          if (current === 'sync') {
            return 'sync-val';
          }
          if (current === 'promise') {
            return deferred.promise;
          }
          return EMPTY;
        },
        { initialValue: 'init' },
      ),
    );

    TestBed.flushEffects();
    expect(state.value()).toBe('sync-val');
    expect(state.status()).toBe('resolved');

    mode.set('promise');
    TestBed.flushEffects();
    expect(state.isLoading()).toBe(true);
    expect(state.value()).toBe('sync-val');

    deferred.resolve('promise-val');
    await flushMicrotasks();
    expect(state.value()).toBe('promise-val');
    expect(state.status()).toBe('resolved');

    mode.set('empty');
    TestBed.flushEffects();
    expect(state.status()).toBe('resolved');
    expect(state.value()).toBe('promise-val');
    expect(previousValues).toEqual(['init', 'sync-val', 'promise-val']);
  });

  it('should handle Observable errors, Promise rejections, and sync throws while staying alive', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const mode = signal<'obs-err' | 'promise-err' | 'sync-err' | 'ok'>('obs-err');

    const state = TestBed.runInInjectionContext(() =>
      rxDerivedAsync<string, Error>(() => {
        const current = mode();
        if (current === 'obs-err') {
          return throwError(() => new Error('obs-boom'));
        }
        if (current === 'promise-err') {
          return Promise.reject(new Error('promise-boom'));
        }
        if (current === 'sync-err') {
          throw new Error('sync-boom');
        }
        return of('recovered');
      }),
    );

    TestBed.flushEffects();
    expect(state.status()).toBe('error');
    expect(state.error()?.message).toBe('obs-boom');

    mode.set('promise-err');
    TestBed.flushEffects();
    await flushMicrotasks();
    expect(state.status()).toBe('error');
    expect(state.error()?.message).toBe('promise-boom');

    mode.set('sync-err');
    TestBed.flushEffects();
    expect(state.status()).toBe('error');
    expect(state.error()?.message).toBe('sync-boom');

    mode.set('ok');
    TestBed.flushEffects();
    expect(state.status()).toBe('resolved');
    expect(state.error()).toBeUndefined();
    expect(state.value()).toBe('recovered');
  });

  it('should support custom equal comparator and explicit injector', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const injector = TestBed.inject(EnvironmentInjector);
    const label = signal('a');

    const state = rxDerivedAsync(() => of({ id: 1, label: label() }), {
      injector,
      equal: (a, b) => a?.id === b?.id,
    });

    let evaluations = 0;
    const derivedId = computed(() => {
      evaluations += 1;
      return state.value()?.id;
    });

    expect(derivedId()).toBeUndefined();
    expect(evaluations).toBe(1);

    TestBed.flushEffects();
    expect(derivedId()).toBe(1);
    expect(evaluations).toBe(2);

    label.set('b');
    TestBed.flushEffects();
    expect(derivedId()).toBe(1);
    expect(evaluations).toBe(2);
  });

  it('should unsubscribe active Observable on DestroyRef teardown', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    let unsubscribed = false;

    let state!: ReturnType<typeof rxDerivedAsync<string>>;
    runInInjectionContext(childInjector, () => {
      state = rxDerivedAsync(
        () =>
          new Observable<string>(() => () => {
            unsubscribed = true;
          }),
      );
    });

    TestBed.flushEffects();
    expect(state.isLoading()).toBe(true);
    expect(unsubscribed).toBe(false);

    childInjector.destroy();
    expect(unsubscribed).toBe(true);
  });

  it('should skip subscriptions and effects in SSR context and return initialValue', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const computation = vi.fn(() => of('server-data'));

    const state = TestBed.runInInjectionContext(() =>
      rxDerivedAsync(computation, { initialValue: 'ssr-initial' }),
    );

    TestBed.flushEffects();
    expect(computation).not.toHaveBeenCalled();
    expect(state.value()).toBe('ssr-initial');
    expect(state.status()).toBe('idle');
    expect(state.isLoading()).toBe(false);
    expect(state.error()).toBeUndefined();
  });
});
