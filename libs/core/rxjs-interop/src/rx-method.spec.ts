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
      TestBed.tick();
      expect(seen).toEqual([1, 10]);

      count.set(20);
      TestBed.tick();
      expect(seen).toEqual([1, 10, 20]);

      sigRef.destroy();
      // Second destroy is safe
      sigRef.destroy();
      count.set(30);
      TestBed.tick();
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
      TestBed.tick();
      vi.advanceTimersByTime(50);

      query.set('ab');
      TestBed.tick();
      vi.advanceTimersByTime(50);

      query.set('abc');
      TestBed.tick();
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
      TestBed.tick();
      expect(calls).toEqual(['a:0']);

      unrelated.set(1);
      TestBed.tick();
      expect(calls).toEqual(['a:0']);

      source.set('b');
      TestBed.tick();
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
      TestBed.tick();
      expect(seen).toEqual([1]);

      source.set(2);
      TestBed.tick();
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
    TestBed.tick();
    expect(seen).toEqual(['hello']);

    sigCallInjector.destroy();
    src.set('after-sig-destroy');
    TestBed.tick();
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
    TestBed.tick();
    expect(seen).toEqual([2, 3, 1]);

    childInjector.destroy();
    expect(obsUnsubscribed).toBe(true);

    sig.set(10);
    TestBed.tick();

    const postDestroyRef = runner(99);
    postDestroyRef.destroy();
    expect(seen).toEqual([2, 3, 1]);
  });

  it('should reactively track multi-signal computation getter functions', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const page = signal(1);
      const filter = signal('all');
      const seen: Array<{ page: number; filter: string }> = [];

      const load = rxMethod<{ page: number; filter: string }>(pipe(tap((val) => seen.push(val))));

      const ref = load(() => ({ page: page(), filter: filter() }));
      TestBed.tick();
      expect(seen).toEqual([{ page: 1, filter: 'all' }]);

      page.set(2);
      TestBed.tick();
      expect(seen).toEqual([
        { page: 1, filter: 'all' },
        { page: 2, filter: 'all' },
      ]);

      filter.set('open');
      TestBed.tick();
      expect(seen).toEqual([
        { page: 1, filter: 'all' },
        { page: 2, filter: 'all' },
        { page: 2, filter: 'open' },
      ]);

      ref.destroy();
      page.set(3);
      TestBed.tick();
      expect(seen).toHaveLength(3);
    });
  });

  it('should coordinate switchMap across interleaved plain, signal, getter, and Observable calls', () => {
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

      const query = signal('from-signal');
      const prefix = signal('g');
      const suffix = signal('1');
      const stream$ = new Subject<string>();

      // 1. Signal invocation
      search(query);
      TestBed.tick();
      expect(unsubscribed).toEqual([]);

      // 2. Plain invocation cancels active signal inner observable
      search('from-plain');
      expect(unsubscribed).toEqual(['from-signal']);

      // 3. Getter invocation cancels active plain inner observable
      search(() => `${prefix()}-${suffix()}`);
      TestBed.tick();
      expect(unsubscribed).toEqual(['from-signal', 'from-plain']);

      // 4. Observable invocation cancels active getter inner observable
      search(stream$);
      stream$.next('from-obs');
      expect(unsubscribed).toEqual(['from-signal', 'from-plain', 'g-1']);

      subjects.get('from-signal')?.next('stale-1');
      subjects.get('from-plain')?.next('stale-2');
      subjects.get('g-1')?.next('stale-3');
      subjects.get('from-obs')?.next('fresh-obs');
      expect(results).toEqual(['fresh-obs']);

      search.destroy();
      expect(unsubscribed).toEqual(['from-signal', 'from-plain', 'g-1', 'from-obs']);
    });
  });

  it('should coordinate exhaustMap across interleaved plain, signal, getter, and Observable calls', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const started: string[] = [];
      const activeSubjects = new Map<string, Subject<string>>();
      const results: string[] = [];

      const submit = rxMethod<string>(
        pipe(
          exhaustMap((key) => {
            started.push(key);
            const inner$ = new Subject<string>();
            activeSubjects.set(key, inner$);
            return inner$;
          }),
          tap((res) => results.push(res)),
        ),
      );

      const sig = signal('from-signal');
      const a = signal('a');
      const b = signal('b');
      const stream$ = new Subject<string>();

      // Signal starts inner #1
      submit(sig);
      TestBed.tick();
      expect(started).toEqual(['from-signal']);

      // Plain, getter, and Observable calls are ignored while #1 is in flight
      submit('from-plain');
      submit(() => `${a()}-${b()}`);
      TestBed.tick();
      submit(stream$);
      stream$.next('from-obs');
      expect(started).toEqual(['from-signal']);

      // Complete inner #1
      activeSubjects.get('from-signal')?.next('done-signal');
      activeSubjects.get('from-signal')?.complete();
      expect(results).toEqual(['done-signal']);

      // Next emission from observable is now accepted
      stream$.next('from-obs-2');
      expect(started).toEqual(['from-signal', 'from-obs-2']);

      // Updating getter while #2 is in flight is ignored
      b.set('c');
      TestBed.tick();
      expect(started).toEqual(['from-signal', 'from-obs-2']);

      activeSubjects.get('from-obs-2')?.next('done-obs');
      activeSubjects.get('from-obs-2')?.complete();
      expect(results).toEqual(['done-signal', 'done-obs']);

      // Plain call accepted once #2 completes
      submit('from-plain-2');
      expect(started).toEqual(['from-signal', 'from-obs-2', 'from-plain-2']);
    });
  });

  it('should stop only the destroyed invocation when ref.destroy() is called without breaking other active invocations', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const seen: string[] = [];
      const runner = rxMethod<string>(pipe(tap((val) => seen.push(val))));

      const sig = signal('sig-1');
      const getterSig = signal('get-1');
      const stream$ = new Subject<string>();

      const sigRef = runner(sig);
      const getterRef = runner(() => getterSig());
      const obsRef = runner(stream$);
      const plainRef = runner('plain-1');
      TestBed.tick();
      expect(seen).toEqual(['plain-1', 'sig-1', 'get-1']);

      // Destroying plainRef does not break active reactive/observable invocations
      plainRef.destroy();
      stream$.next('obs-1');
      expect(seen).toEqual(['plain-1', 'sig-1', 'get-1', 'obs-1']);

      // Destroying sigRef stops only the signal effect
      sigRef.destroy();
      sig.set('sig-2');
      getterSig.set('get-2');
      stream$.next('obs-2');
      TestBed.tick();
      expect(seen).toEqual(['plain-1', 'sig-1', 'get-1', 'obs-1', 'obs-2', 'get-2']);

      // Destroying obsRef stops only the observable subscription
      obsRef.destroy();
      stream$.next('obs-3');
      getterSig.set('get-3');
      runner('plain-2');
      TestBed.tick();
      expect(seen).toEqual([
        'plain-1',
        'sig-1',
        'get-1',
        'obs-1',
        'obs-2',
        'get-2',
        'plain-2',
        'get-3',
      ]);

      // Destroying getterRef stops the getter effect
      getterRef.destroy();
      getterSig.set('get-4');
      TestBed.tick();
      expect(seen).toEqual([
        'plain-1',
        'sig-1',
        'get-1',
        'obs-1',
        'obs-2',
        'get-2',
        'plain-2',
        'get-3',
      ]);
    });
  });

  it('should execute in SSR context by default and clean up on DestroyRef teardown', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    const seen: string[] = [];
    let obsUnsubscribed = false;

    let runner!: ReturnType<typeof rxMethod<string>>;
    runInInjectionContext(childInjector, () => {
      runner = rxMethod<string>(pipe(tap((val) => seen.push(val))));
    });

    const src = signal('reactive');
    const tag = signal('v1');
    const stream$ = new Observable<string>((subscriber) => {
      subscriber.next('emitted');
      return () => {
        obsUnsubscribed = true;
      };
    });

    runner('plain');
    runner(src);
    runner(() => `${src()}-${tag()}`);
    runner(stream$);
    TestBed.tick();
    expect(seen).toEqual(['plain', 'emitted', 'reactive', 'reactive-v1']);

    childInjector.destroy();
    expect(obsUnsubscribed).toBe(true);

    src.set('after-destroy');
    tag.set('v2');
    TestBed.tick();
    runner('ignored');
    expect(seen).toEqual(['plain', 'emitted', 'reactive', 'reactive-v1']);
  });

  it('should skip execution in SSR context when browserOnly is true', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    TestBed.runInInjectionContext(() => {
      const spy = vi.fn();
      const runner = rxMethod<string>(pipe(tap(spy)), { browserOnly: true });

      const ref1 = runner('plain');
      const src = signal('reactive');
      const ref2 = runner(src);
      const ref3 = runner(() => `${src()}-computed`);
      const stream$ = new Subject<string>();
      const ref4 = runner(stream$);

      TestBed.tick();
      src.set('updated');
      TestBed.tick();
      stream$.next('emitted');

      ref1.destroy();
      ref2.destroy();
      ref3.destroy();
      ref4.destroy();
      runner.destroy();

      expect(spy).not.toHaveBeenCalled();
    });
  });
});
