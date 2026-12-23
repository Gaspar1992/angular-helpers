import {
  createEnvironmentInjector,
  EnvironmentInjector,
  PLATFORM_ID,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  debounceTime,
  exhaustMap,
  Observable,
  of,
  pipe,
  Subject,
  switchMap,
  take,
  tap,
} from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { rxMethod } from './rx-method';

describe('rxMethod', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('should throw when called outside an injection context without an injector', () => {
    expect(() => rxMethod<number>(pipe(tap(() => {})))).toThrow();
  });

  it('should accept plain values, Signal inputs, and Observable inputs', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const seen: number[] = [];
      const runner = rxMethod<number>(pipe(tap((val) => seen.push(val))));

      // Plain value
      const plainRef = runner(1);
      expect(seen).toEqual([1]);
      plainRef.destroy();

      // Signal input
      const count = signal(10);
      const sigRef = runner(count);
      TestBed.flushEffects();
      expect(seen).toEqual([1, 10]);

      count.set(20);
      TestBed.flushEffects();
      expect(seen).toEqual([1, 10, 20]);

      sigRef.destroy();
      // Second destroy is safe
      sigRef.destroy();
      count.set(30);
      TestBed.flushEffects();
      expect(seen).toEqual([1, 10, 20]);

      // Observable input
      const stream$ = new Subject<number>();
      const obsRef = runner(stream$);
      stream$.next(100);
      stream$.next(200);
      expect(seen).toEqual([1, 10, 20, 100, 200]);

      obsRef.destroy();
      // Second destroy is safe
      obsRef.destroy();
      stream$.next(300);
      expect(seen).toEqual([1, 10, 20, 100, 200]);
    });
  });

  it('should apply switchMap cancellation across plain values and signals', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const unsubscribed: string[] = [];
      const subjects = new Map<string, Subject<string>>();
      const results: string[] = [];

      const search = rxMethod<string>(
        pipe(
          switchMap((term) => {
            const inner$ = new Subject<string>();
            subjects.set(term, inner$);
            return new Observable<string>((subscriber) => {
              const sub = inner$.subscribe(subscriber);
              return () => {
                unsubscribed.push(term);
                sub.unsubscribe();
              };
            });
          }),
          tap((res) => results.push(res)),
        ),
      );

      search('ang');
      search('angular');

      expect(unsubscribed).toEqual(['ang']);
      subjects.get('ang')?.next('stale');
      subjects.get('angular')?.next('fresh');
      expect(results).toEqual(['fresh']);

      // Destroy tears down active inner subscription
      search.destroy();
      expect(unsubscribed).toEqual(['ang', 'angular']);
    });
  });

  it('should apply exhaustMap to ignore triggers while inner observable is active', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const started: number[] = [];
      const active$ = new Subject<string>();
      const results: string[] = [];

      const submit = rxMethod<number>(
        pipe(
          exhaustMap((id) => {
            started.push(id);
            return active$;
          }),
          tap((res) => results.push(res)),
        ),
      );

      submit(1);
      submit(2); // ignored because #1 is still active
      expect(started).toEqual([1]);

      active$.next('done-1');
      active$.complete();
      expect(results).toEqual(['done-1']);

      // After inner completes, new trigger is accepted
      submit(3);
      expect(started).toEqual([1, 3]);
    });
  });

  it('should support debounceTime with Signal inputs', () => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const query = signal('a');
      const seen: string[] = [];

      const runner = rxMethod<string>(
        pipe(
          debounceTime(100),
          tap((q) => seen.push(q)),
        ),
      );

      runner(query);
      TestBed.flushEffects();
      vi.advanceTimersByTime(50);

      query.set('ab');
      TestBed.flushEffects();
      vi.advanceTimersByTime(50);

      query.set('abc');
      TestBed.flushEffects();
      expect(seen).toEqual([]);

      vi.advanceTimersByTime(100);
      expect(seen).toEqual(['abc']);
    });
  });

  it('should run pipeline untracked so internal signal reads do not re-trigger signal effects', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const source = signal('a');
      const unrelated = signal(0);
      const calls: string[] = [];

      const runner = rxMethod<string>(
        pipe(
          tap((val) => {
            calls.push(`${val}:${unrelated()}`);
          }),
        ),
      );

      runner(source);
      TestBed.flushEffects();
      expect(calls).toEqual(['a:0']);

      unrelated.set(1);
      TestBed.flushEffects();
      expect(calls).toEqual(['a:0']);

      source.set('b');
      TestBed.flushEffects();
      expect(calls).toEqual(['a:0', 'b:1']);
    });
  });

  it('should support void input methods and synchronous completing observables', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const spy = vi.fn();
      const trigger = rxMethod<void>(pipe(tap(() => spy())));

      trigger();
      expect(spy).toHaveBeenCalledTimes(1);

      const syncSeen: number[] = [];
      const syncRunner = rxMethod<number>(pipe(tap((n) => syncSeen.push(n))));
      const ref = syncRunner(of(1, 2, 3));
      expect(syncSeen).toEqual([1, 2, 3]);
      ref.destroy();
    });
  });

  it('should clean up signal effect when pipeline completes early (e.g. take(1))', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const source = signal(1);
      const seen: number[] = [];
      const runner = rxMethod<number>(
        pipe(
          take(1),
          tap((v) => seen.push(v)),
        ),
      );

      runner(source);
      TestBed.flushEffects();
      expect(seen).toEqual([1]);

      source.set(2);
      TestBed.flushEffects();
      expect(seen).toEqual([1]);

      // Synchronous completion inside generator before effect runs
      const instantRunner = rxMethod<number>(() => of(42));
      const ref = instantRunner(source);
      ref.destroy();
    });
  });

  it('should recreate plain-value pipeline if previous plain pipeline completed or was destroyed', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const seen: number[] = [];
      const runner = rxMethod<number>(
        pipe(
          take(1),
          tap((v) => seen.push(v)),
        ),
      );

      runner(1);
      runner(2);
      expect(seen).toEqual([1, 2]);
    });
  });

  it('should support custom injector at creation and call time for Signal and Observable inputs', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const sigCallInjector = createEnvironmentInjector([], parentInjector);
    const obsCallInjector = createEnvironmentInjector([], parentInjector);
    const seen: string[] = [];

    const runner = rxMethod<string>(pipe(tap((v) => seen.push(v))), { injector: parentInjector });

    const src = signal('hello');
    runner(src, { injector: sigCallInjector });
    TestBed.flushEffects();
    expect(seen).toEqual(['hello']);

    sigCallInjector.destroy();
    src.set('after-sig-destroy');
    TestBed.flushEffects();
    expect(seen).toEqual(['hello']);

    const obs$ = new Subject<string>();
    runner(obs$, { injector: obsCallInjector });
    obs$.next('from-obs');
    expect(seen).toEqual(['hello', 'from-obs']);

    obsCallInjector.destroy();
    obs$.next('after-obs-destroy');
    expect(seen).toEqual(['hello', 'from-obs']);
  });

  it('should unsubscribe all active subscriptions on DestroyRef teardown and ignore later calls', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    const seen: number[] = [];
    let obsUnsubscribed = false;

    let runner!: ReturnType<typeof rxMethod<number>>;
    runInInjectionContext(childInjector, () => {
      runner = rxMethod<number>(pipe(tap((v) => seen.push(v))));
    });

    const sig = signal(1);
    const obs$ = new Observable<number>((subscriber) => {
      subscriber.next(2);
      return () => {
        obsUnsubscribed = true;
      };
    });

    runner(sig);
    runner(obs$);
    runner(3);
    TestBed.flushEffects();
    expect(seen).toEqual([2, 3, 1]);

    childInjector.destroy();
    expect(obsUnsubscribed).toBe(true);

    sig.set(10);
    TestBed.flushEffects();

    const postDestroyRef = runner(99);
    postDestroyRef.destroy();
    expect(seen).toEqual([2, 3, 1]);
  });

  it('should be a safe no-op in SSR context', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    TestBed.runInInjectionContext(() => {
      const spy = vi.fn();
      const runner = rxMethod<string>(pipe(tap(spy)));

      const ref1 = runner('plain');
      const src = signal('reactive');
      const ref2 = runner(src);
      const stream$ = new Subject<string>();
      const ref3 = runner(stream$);

      TestBed.flushEffects();
      src.set('updated');
      TestBed.flushEffects();
      stream$.next('emitted');

      ref1.destroy();
      ref2.destroy();
      ref3.destroy();
      runner.destroy();

      expect(spy).not.toHaveBeenCalled();
    });
  });
});
