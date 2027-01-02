import {
  computed,
  createEnvironmentInjector,
  EnvironmentInjector,
  makeStateKey,
  PLATFORM_ID,
  runInInjectionContext,
  signal,
  TransferState,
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

    TestBed.tick();
    expect(state.status()).toBe('loading');
    expect(state.isLoading()).toBe(true);

    id.set(2);
    TestBed.tick();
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

    TestBed.tick();
    expect(subscribed).toEqual([1]);

    id.set(2);
    TestBed.tick();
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

    TestBed.tick();
    id.set(2);
    TestBed.tick();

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

    TestBed.tick();
    expect(subscribed).toEqual([1]);

    // Ignored while 1 is still active
    id.set(2);
    TestBed.tick();
    expect(subscribed).toEqual([1]);

    subjects.get(1)?.next('first');
    subjects.get(1)?.complete();
    expect(state.value()).toBe('first');
    expect(state.status()).toBe('resolved');

    // Now that 1 completed, 3 is accepted
    id.set(3);
    TestBed.tick();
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

    TestBed.tick();
    expect(state.value()).toBe('sync-val');
    expect(state.status()).toBe('resolved');

    mode.set('promise');
    TestBed.tick();
    expect(state.isLoading()).toBe(true);
    expect(state.value()).toBe('sync-val');

    deferred.resolve('promise-val');
    await flushMicrotasks();
    expect(state.value()).toBe('promise-val');
    expect(state.status()).toBe('resolved');

    mode.set('empty');
    TestBed.tick();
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

    TestBed.tick();
    expect(state.status()).toBe('error');
    expect(state.error()?.message).toBe('obs-boom');

    mode.set('promise-err');
    TestBed.tick();
    await flushMicrotasks();
    expect(state.status()).toBe('error');
    expect(state.error()?.message).toBe('promise-boom');

    mode.set('sync-err');
    TestBed.tick();
    expect(state.status()).toBe('error');
    expect(state.error()?.message).toBe('sync-boom');

    mode.set('ok');
    TestBed.tick();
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

    TestBed.tick();
    expect(derivedId()).toBe(1);
    expect(evaluations).toBe(2);

    label.set('b');
    TestBed.tick();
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

    TestBed.tick();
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

    TestBed.tick();
    expect(computation).not.toHaveBeenCalled();
    expect(state.value()).toBe('ssr-initial');
    expect(state.status()).toBe('idle');
    expect(state.isLoading()).toBe(false);
    expect(state.error()).toBeUndefined();
  });

  describe('TransferState SSR hydration', () => {
    it('should execute Observable and serialize resolved values into TransferState on the server when configured', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      const transferState = TestBed.inject(TransferState);
      const state = TestBed.runInInjectionContext(() =>
        rxDerivedAsync(() => of({ team: 'core', count: 3 }), {
          transferState: 'rx-derived:team',
        }),
      );

      TestBed.tick();
      expect(state.status()).toBe('resolved');
      expect(state.value()).toEqual({ team: 'core', count: 3 });

      const stateKey = makeStateKey<{ team: string; count: number }>('rx-derived:team');
      expect(transferState.hasKey(stateKey)).toBe(true);
      expect(transferState.get(stateKey, null)).toEqual({ team: 'core', count: 3 });
    });

    it('should hydrate synchronously in the browser as resolved without subscribing, and re-subscribe on reactive key change', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      const transferState = TestBed.inject(TransferState);
      const stateKey = makeStateKey<string>('rx-derived:doc-1');
      transferState.set(stateKey, 'ssr-doc-1');

      const docId = signal(1);
      const computation = vi.fn(({ previousValue }: { previousValue: string | undefined }) =>
        of(`client-doc-${docId()}-prev:${previousValue ?? 'none'}`),
      );

      const state = TestBed.runInInjectionContext(() =>
        rxDerivedAsync(computation, {
          transferState: () => `rx-derived:doc-${docId()}`,
        }),
      );

      expect(state.status()).toBe('resolved');
      expect(state.isLoading()).toBe(false);
      expect(state.value()).toBe('ssr-doc-1');
      expect(transferState.hasKey(stateKey)).toBe(false);

      // First tick skips initial subscription
      TestBed.tick();
      expect(computation).not.toHaveBeenCalled();
      expect(state.value()).toBe('ssr-doc-1');

      // Dependency change triggers subscription
      docId.set(2);
      TestBed.tick();
      expect(computation).toHaveBeenCalledTimes(1);
      expect(state.value()).toBe('client-doc-2-prev:ssr-doc-1');
      expect(state.status()).toBe('resolved');
    });

    it('should support custom codecs and fall back cleanly when TransferState is absent', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      const transferState = TestBed.inject(TransferState);
      transferState.set(makeStateKey<string>('rx-derived:date'), '2026-08-09T00:00:00.000Z');

      const computation = vi.fn(() => of(new Date(0)));
      const state = TestBed.runInInjectionContext(() =>
        rxDerivedAsync(computation, {
          transferState: {
            key: 'rx-derived:date',
            deserialize: (raw) => new Date(raw as string),
          },
        }),
      );

      TestBed.tick();
      expect(computation).not.toHaveBeenCalled();
      expect(state.value()).toBeInstanceOf(Date);
      expect(state.value()?.toISOString()).toBe('2026-08-09T00:00:00.000Z');

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'browser' },
          { provide: TransferState, useValue: null },
        ],
      });

      const fallbackComputation = vi.fn(() => of('live-stream'));
      const fallbackState = TestBed.runInInjectionContext(() =>
        rxDerivedAsync(fallbackComputation, { transferState: 'rx-derived:no-ts' }),
      );

      TestBed.tick();
      expect(fallbackComputation).toHaveBeenCalledTimes(1);
      expect(fallbackState.value()).toBe('live-stream');
      expect(fallbackState.status()).toBe('resolved');

      // Server synchronous value with custom serialize and reactive key in options object
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });
      const serverTs = TestBed.inject(TransferState);
      const syncState = TestBed.runInInjectionContext(() =>
        rxDerivedAsync(() => new Date('2026-09-10T00:00:00.000Z'), {
          transferState: {
            key: () => 'rx-derived:sync-date',
            serialize: (d) => d.toISOString(),
          },
        }),
      );
      TestBed.tick();
      expect(syncState.status()).toBe('resolved');
      expect(serverTs.get(makeStateKey<string>('rx-derived:sync-date'), '')).toBe(
        '2026-09-10T00:00:00.000Z',
      );

      // Browser static key cache miss runs computation normally
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });
      const missComputation = vi.fn(() => of('computed-on-miss'));
      const missState = TestBed.runInInjectionContext(() =>
        rxDerivedAsync(missComputation, { transferState: 'rx-derived:miss-key' }),
      );
      expect(missState.status()).toBe('idle');
      TestBed.tick();
      expect(missComputation).toHaveBeenCalledTimes(1);
      expect(missState.value()).toBe('computed-on-miss');
      expect(missState.status()).toBe('resolved');
    });
  });

  describe('reload()', () => {
    it('should manually refresh and retry after Observable, Promise, and sync errors', async () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      let attempt = 0;
      const state = TestBed.runInInjectionContext(() =>
        rxDerivedAsync<string, Error>(() => {
          attempt += 1;
          if (attempt === 1) {
            return throwError(() => new Error('obs-fail'));
          }
          if (attempt === 2) {
            return Promise.reject(new Error('promise-fail'));
          }
          if (attempt === 3) {
            throw new Error('sync-fail');
          }
          return of(`ok-${attempt}`);
        }),
      );

      TestBed.tick();
      expect(state.status()).toBe('error');
      expect(state.error()?.message).toBe('obs-fail');

      state.reload();
      TestBed.tick();
      await flushMicrotasks();
      expect(state.status()).toBe('error');
      expect(state.error()?.message).toBe('promise-fail');

      state.reload();
      TestBed.tick();
      expect(state.status()).toBe('error');
      expect(state.error()?.message).toBe('sync-fail');

      state.reload();
      TestBed.tick();
      expect(state.status()).toBe('resolved');
      expect(state.error()).toBeUndefined();
      expect(state.value()).toBe('ok-4');

      state.reload();
      TestBed.tick();
      expect(state.status()).toBe('resolved');
      expect(state.value()).toBe('ok-5');
    });

    it('should coalesce multiple synchronous reload() calls in one tick into a single run', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      let calls = 0;
      const state = TestBed.runInInjectionContext(() =>
        rxDerivedAsync(() => {
          calls += 1;
          return of(`run-${calls}`);
        }),
      );

      TestBed.tick();
      expect(calls).toBe(1);
      expect(state.value()).toBe('run-1');

      state.reload();
      state.reload();
      state.reload();
      TestBed.tick();

      expect(calls).toBe(2);
      expect(state.value()).toBe('run-2');
    });

    it('should apply switch, concat, merge, and exhaust flattening behaviors on reload()', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      // switch (default): unsubscribes previous Observable
      const switchUnsubscribed: number[] = [];
      const switchSubjects: Array<Subject<string>> = [];
      const switchState = TestBed.runInInjectionContext(() =>
        rxDerivedAsync(() => {
          const run = switchSubjects.length + 1;
          const subject = new Subject<string>();
          switchSubjects.push(subject);
          return new Observable<string>((subscriber) => {
            const sub = subject.subscribe(subscriber);
            return () => {
              switchUnsubscribed.push(run);
              sub.unsubscribe();
            };
          });
        }),
      );

      TestBed.tick();
      switchState.reload();
      TestBed.tick();
      expect(switchUnsubscribed).toEqual([1]);
      switchSubjects[0].next('stale');
      expect(switchState.value()).toBeUndefined();
      switchSubjects[1].next('fresh');
      expect(switchState.value()).toBe('fresh');

      // concat: queues reloaded Observable until current completes
      const concatSubscribed: number[] = [];
      const concatSubjects: Array<Subject<string>> = [];
      const concatState = TestBed.runInInjectionContext(() =>
        rxDerivedAsync(
          () => {
            const run = concatSubjects.length + 1;
            const subject = new Subject<string>();
            concatSubjects.push(subject);
            return new Observable<string>((subscriber) => {
              concatSubscribed.push(run);
              const sub = subject.subscribe(subscriber);
              return () => sub.unsubscribe();
            });
          },
          { behavior: 'concat' },
        ),
      );

      TestBed.tick();
      concatState.reload();
      TestBed.tick();
      expect(concatSubscribed).toEqual([1]);
      concatSubjects[0].next('c1');
      concatSubjects[0].complete();
      expect(concatSubscribed).toEqual([1, 2]);
      concatSubjects[1].next('c2');
      concatSubjects[1].complete();
      expect(concatState.value()).toBe('c2');

      // merge: subscribes concurrently
      const mergeSubscribed: number[] = [];
      const mergeSubjects: Array<Subject<string>> = [];
      const mergeState = TestBed.runInInjectionContext(() =>
        rxDerivedAsync(
          () => {
            const run = mergeSubjects.length + 1;
            const subject = new Subject<string>();
            mergeSubjects.push(subject);
            return new Observable<string>((subscriber) => {
              mergeSubscribed.push(run);
              const sub = subject.subscribe(subscriber);
              return () => sub.unsubscribe();
            });
          },
          { behavior: 'merge' },
        ),
      );

      TestBed.tick();
      mergeState.reload();
      TestBed.tick();
      expect(mergeSubscribed).toEqual([1, 2]);
      mergeSubjects[1].next('m2');
      expect(mergeState.value()).toBe('m2');
      mergeSubjects[0].next('m1');
      expect(mergeState.value()).toBe('m1');

      // exhaust: ignores reload while active, accepts reload after completion
      const exhaustSubscribed: number[] = [];
      const exhaustSubjects: Array<Subject<string>> = [];
      const exhaustState = TestBed.runInInjectionContext(() =>
        rxDerivedAsync(
          () => {
            const run = exhaustSubjects.length + 1;
            const subject = new Subject<string>();
            exhaustSubjects.push(subject);
            return new Observable<string>((subscriber) => {
              exhaustSubscribed.push(run);
              const sub = subject.subscribe(subscriber);
              return () => sub.unsubscribe();
            });
          },
          { behavior: 'exhaust' },
        ),
      );

      TestBed.tick();
      exhaustState.reload();
      TestBed.tick();
      expect(exhaustSubscribed).toEqual([1]);

      exhaustSubjects[0].next('e1');
      exhaustSubjects[0].complete();
      expect(exhaustState.value()).toBe('e1');

      exhaustState.reload();
      TestBed.tick();
      expect(exhaustSubscribed).toEqual([1, 3]);
      exhaustSubjects[2].next('e3');
      exhaustSubjects[2].complete();
      expect(exhaustState.value()).toBe('e3');
    });

    it('should allow reloading hydrated TransferState both before and after the first browser tick', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      const transferState = TestBed.inject(TransferState);

      // Before first browser tick
      transferState.set(makeStateKey<string>('rx-derived:reload-before'), 'ssr-before');
      const beforeComp = vi.fn(({ previousValue }: { previousValue: string | undefined }) =>
        of(`live-before-prev:${previousValue ?? 'none'}`),
      );
      const beforeState = TestBed.runInInjectionContext(() =>
        rxDerivedAsync(beforeComp, { transferState: 'rx-derived:reload-before' }),
      );

      expect(beforeState.value()).toBe('ssr-before');
      beforeState.reload();
      TestBed.tick();

      expect(beforeComp).toHaveBeenCalledTimes(1);
      expect(beforeState.value()).toBe('live-before-prev:ssr-before');
      expect(beforeState.status()).toBe('resolved');

      // After first browser tick
      transferState.set(makeStateKey<string>('rx-derived:reload-after'), 'ssr-after');
      const afterComp = vi.fn(({ previousValue }: { previousValue: string | undefined }) =>
        of(`live-after-prev:${previousValue ?? 'none'}`),
      );
      const afterState = TestBed.runInInjectionContext(() =>
        rxDerivedAsync(afterComp, { transferState: 'rx-derived:reload-after' }),
      );

      TestBed.tick();
      expect(afterComp).not.toHaveBeenCalled();
      expect(afterState.value()).toBe('ssr-after');

      afterState.reload();
      TestBed.tick();

      expect(afterComp).toHaveBeenCalledTimes(1);
      expect(afterState.value()).toBe('live-after-prev:ssr-after');
      expect(afterState.status()).toBe('resolved');
    });

    it('should be a safe no-op during SSR without transferState and after DestroyRef teardown', () => {
      // SSR without transferState
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      const ssrComp = vi.fn(() => of('server-data'));
      const ssrState = TestBed.runInInjectionContext(() =>
        rxDerivedAsync(ssrComp, { initialValue: 'ssr-init' }),
      );

      expect(() => ssrState.reload()).not.toThrow();
      TestBed.tick();
      expect(ssrComp).not.toHaveBeenCalled();
      expect(ssrState.value()).toBe('ssr-init');
      expect(ssrState.status()).toBe('idle');

      // After DestroyRef teardown
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      const parentInjector = TestBed.inject(EnvironmentInjector);
      const childInjector = createEnvironmentInjector([], parentInjector);
      const browserComp = vi.fn(() => of('browser-data'));

      let browserState!: ReturnType<typeof rxDerivedAsync<string>>;
      runInInjectionContext(childInjector, () => {
        browserState = rxDerivedAsync(browserComp);
      });

      TestBed.tick();
      expect(browserComp).toHaveBeenCalledTimes(1);

      childInjector.destroy();
      expect(() => browserState.reload()).not.toThrow();
      TestBed.tick();
      expect(browserComp).toHaveBeenCalledTimes(1);
    });
  });
});
