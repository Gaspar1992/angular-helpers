import {
  computed,
  createEnvironmentInjector,
  EnvironmentInjector,
  PLATFORM_ID,
  runInInjectionContext,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EMPTY, Observable, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { rxMutationSignal } from './rx-mutation-signal';

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('rxMutationSignal', () => {
  it('should throw when called outside an injection context without an injector', () => {
    expect(() => rxMutationSignal((x: number) => of(x * 2))).toThrow();
  });

  it('should handle Observable idle -> pending -> success lifecycle and callbacks', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const onSuccess = vi.fn();
    const onError = vi.fn();
    const onSettled = vi.fn();
    const subject = new Subject<string>();

    const mutation = TestBed.runInInjectionContext(() =>
      rxMutationSignal((_input: number) => subject.asObservable(), {
        initialValue: 'init',
        onSuccess,
        onError,
        onSettled,
      }),
    );

    expect(mutation.status()).toBe('idle');
    expect(mutation.isPending()).toBe(false);
    expect(mutation.value()).toBe('init');
    expect(mutation.error()).toBeUndefined();

    const promise = mutation.mutate(42);
    expect(mutation.status()).toBe('pending');
    expect(mutation.isPending()).toBe(true);

    subject.next('saved-42');
    subject.complete();
    const result = await promise;

    expect(result).toBe('saved-42');
    expect(mutation.status()).toBe('success');
    expect(mutation.isPending()).toBe(false);
    expect(mutation.value()).toBe('saved-42');
    expect(mutation.error()).toBeUndefined();
    expect(onSuccess).toHaveBeenCalledWith('saved-42');
    expect(onError).not.toHaveBeenCalled();
    expect(onSettled).toHaveBeenCalledWith('saved-42', undefined);
  });

  it('should handle synchronous Observables (of, throwError, EMPTY) and synchronous throws', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const onSuccessEmpty = vi.fn();
    const { syncOk, syncErr, syncEmpty, syncThrow } = TestBed.runInInjectionContext(() => ({
      syncOk: rxMutationSignal((x: number) => of(x + 1)),
      syncErr: rxMutationSignal<void, string, Error>(() =>
        throwError(() => new Error('sync-obs-err')),
      ),
      syncEmpty: rxMutationSignal<void, void>(() => EMPTY, { onSuccess: onSuccessEmpty }),
      syncThrow: rxMutationSignal<void, string, Error>(() => {
        throw new Error('sync-throw');
      }),
    }));

    expect(await syncOk.mutate(5)).toBe(6);
    expect(syncOk.status()).toBe('success');
    expect(syncOk.value()).toBe(6);

    expect(await syncErr.mutate()).toBeUndefined();
    expect(syncErr.status()).toBe('error');
    expect(syncErr.error()?.message).toBe('sync-obs-err');

    expect(await syncEmpty.mutate()).toBeUndefined();
    expect(syncEmpty.status()).toBe('success');
    expect(onSuccessEmpty).toHaveBeenCalledWith(undefined);

    expect(await syncThrow.mutate()).toBeUndefined();
    expect(syncThrow.status()).toBe('error');
    expect(syncThrow.error()?.message).toBe('sync-throw');
  });

  it('should handle Observable errors and invoke onError/onSettled', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const onSuccess = vi.fn();
    const onError = vi.fn();
    const onSettled = vi.fn();
    const subject = new Subject<string>();
    const failure = new Error('HTTP 500');

    const mutation = TestBed.runInInjectionContext(() =>
      rxMutationSignal<void, string, Error>(() => subject.asObservable(), {
        onSuccess,
        onError,
        onSettled,
      }),
    );

    const promise = mutation.mutate();
    expect(mutation.isPending()).toBe(true);

    subject.error(failure);
    expect(await promise).toBeUndefined();
    expect(mutation.status()).toBe('error');
    expect(mutation.isPending()).toBe(false);
    expect(mutation.error()).toBe(failure);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(failure);
    expect(onSettled).toHaveBeenCalledWith(undefined, failure);
  });

  it('should unsubscribe from in-flight Observable on supersede and resolve stale promise to undefined', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const unsubscribed: number[] = [];
    const subjects = new Map<number, Subject<string>>();
    const onSuccess = vi.fn();
    const onError = vi.fn();

    const mutation = TestBed.runInInjectionContext(() =>
      rxMutationSignal(
        (id: number) => {
          const subject = new Subject<string>();
          subjects.set(id, subject);
          return new Observable<string>((subscriber) => {
            const sub = subject.subscribe(subscriber);
            return () => {
              unsubscribed.push(id);
              sub.unsubscribe();
            };
          });
        },
        { onSuccess, onError },
      ),
    );

    const p1 = mutation.mutate(1);
    const p2 = mutation.mutate(2);

    expect(unsubscribed).toEqual([1]);
    expect(await p1).toBeUndefined();

    subjects.get(2)?.next('second-result');
    subjects.get(2)?.complete();
    expect(await p2).toBe('second-result');
    expect(mutation.value()).toBe('second-result');
    expect(mutation.status()).toBe('success');
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });

  it('should unsubscribe from in-flight Observable on reset()', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    let unsubscribed = false;
    const mutation = TestBed.runInInjectionContext(() =>
      rxMutationSignal<void, string>(
        () =>
          new Observable<string>(() => () => {
            unsubscribed = true;
          }),
        { initialValue: 'init' },
      ),
    );

    const p = mutation.mutate();
    expect(mutation.isPending()).toBe(true);

    mutation.reset();
    expect(unsubscribed).toBe(true);
    expect(mutation.status()).toBe('idle');
    expect(mutation.isPending()).toBe(false);
    expect(mutation.value()).toBe('init');
    expect(await p).toBeUndefined();
  });

  it('should unsubscribe from in-flight Observable on DestroyRef teardown and ignore subsequent calls', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    let unsubscribed = false;
    const onSuccess = vi.fn();

    let mutation!: ReturnType<typeof rxMutationSignal<void, string>>;
    runInInjectionContext(childInjector, () => {
      mutation = rxMutationSignal(
        () =>
          new Observable<string>(() => () => {
            unsubscribed = true;
          }),
        { onSuccess },
      );
    });

    const p = mutation.mutate();
    childInjector.destroy();

    expect(unsubscribed).toBe(true);
    expect(await p).toBeUndefined();
    expect(onSuccess).not.toHaveBeenCalled();

    // Calls after destroy are ignored
    expect(await mutation.mutate()).toBeUndefined();
  });

  it('should also support Promise-returning mutationFn with AbortSignal cancellation', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const signals: AbortSignal[] = [];
    const secondDeferred = createDeferred<string>();
    const onError = vi.fn();

    const mutation = TestBed.runInInjectionContext(() =>
      rxMutationSignal(
        (id: number, { signal }) => {
          signals.push(signal);
          if (id === 1) {
            return new Promise<string>((_resolve, reject) => {
              signal.addEventListener('abort', () => {
                reject(new DOMException('Aborted', 'AbortError'));
              });
            });
          }
          if (id === 3) {
            return Promise.reject(new Error('promise-failed'));
          }
          return secondDeferred.promise;
        },
        { onError },
      ),
    );

    const p1 = mutation.mutate(1);
    const p2 = mutation.mutate(2);

    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);
    expect(await p1).toBeUndefined();
    expect(onError).not.toHaveBeenCalled();

    secondDeferred.resolve('promise-ok');
    expect(await p2).toBe('promise-ok');
    expect(mutation.value()).toBe('promise-ok');
    expect(mutation.status()).toBe('success');

    expect(await mutation.mutate(3)).toBeUndefined();
    expect(mutation.status()).toBe('error');
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('should support custom equal comparator and custom injector', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const injector = TestBed.inject(EnvironmentInjector);
    const mutation = rxMutationSignal((name: string) => of({ id: 1, name }), {
      injector,
      equal: (a, b) => a?.id === b?.id,
    });

    let evaluations = 0;
    const derived = computed(() => {
      evaluations += 1;
      return mutation.value()?.id;
    });

    expect(derived()).toBeUndefined();
    expect(evaluations).toBe(1);

    await mutation.mutate('first');
    expect(derived()).toBe(1);
    expect(evaluations).toBe(2);

    await mutation.mutate('second');
    expect(derived()).toBe(1);
    expect(evaluations).toBe(2);
  });

  it('should execute mutations in SSR context by default and unsubscribe on DestroyRef teardown', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    const fn = vi.fn((label: string) => of(`ssr-${label}`));

    const mutation = runInInjectionContext(childInjector, () => rxMutationSignal(fn));

    const result = await mutation.mutate('ok');
    expect(result).toBe('ssr-ok');
    expect(fn).toHaveBeenCalledTimes(1);
    expect(mutation.status()).toBe('success');
    expect(mutation.value()).toBe('ssr-ok');

    // Verify in-flight SSR Observable is unsubscribed on DestroyRef teardown
    let unsubscribed = false;
    const inFlightMutation = runInInjectionContext(childInjector, () =>
      rxMutationSignal<void, string>(
        () =>
          new Observable<string>(() => () => {
            unsubscribed = true;
          }),
      ),
    );

    const pending = inFlightMutation.mutate();
    childInjector.destroy();
    expect(unsubscribed).toBe(true);
    expect(await pending).toBeUndefined();
    expect(await inFlightMutation.mutate()).toBeUndefined();
  });

  it('should skip mutations in SSR context when browserOnly is true', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const fn = vi.fn(() => of('ssr'));
    const mutation = TestBed.runInInjectionContext(() =>
      rxMutationSignal(fn, { browserOnly: true }),
    );

    const result = await mutation.mutate();
    expect(result).toBeUndefined();
    expect(fn).not.toHaveBeenCalled();
    expect(mutation.status()).toBe('idle');
    expect(mutation.isPending()).toBe(false);
  });

  it('should remove abort listeners after normal Observable completion', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const addSpies: ReturnType<typeof vi.spyOn>[] = [];
    const removeSpies: ReturnType<typeof vi.spyOn>[] = [];
    const subject = new Subject<string>();

    const mutation = TestBed.runInInjectionContext(() =>
      rxMutationSignal((mode: 'async' | 'sync' | 'empty' | 'error', { signal }) => {
        addSpies.push(vi.spyOn(signal, 'addEventListener'));
        removeSpies.push(vi.spyOn(signal, 'removeEventListener'));

        if (mode === 'sync') {
          return of('sync-value');
        }
        if (mode === 'empty') {
          return EMPTY;
        }
        if (mode === 'error') {
          return throwError(() => new Error('boom'));
        }
        return subject.asObservable();
      }),
    );

    const asyncPromise = mutation.mutate('async');
    expect(addSpies[0]).toHaveBeenCalledWith('abort', expect.any(Function), { once: true });
    const asyncListener = addSpies[0].mock.calls[0][1];
    expect(removeSpies[0]).not.toHaveBeenCalled();

    subject.next('done');
    subject.complete();
    await asyncPromise;
    expect(removeSpies[0]).toHaveBeenCalledWith('abort', asyncListener);

    await mutation.mutate('sync');
    expect(removeSpies[1]).toHaveBeenCalledWith('abort', addSpies[1].mock.calls[0][1]);

    await mutation.mutate('empty');
    expect(removeSpies[2]).toHaveBeenCalledWith('abort', addSpies[2].mock.calls[0][1]);

    await mutation.mutate('error');
    expect(removeSpies[3]).toHaveBeenCalledWith('abort', addSpies[3].mock.calls[0][1]);
  });

  it('should expose variables(), clear on reset(), and run per-call callbacks with inferred TContext', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const order: string[] = [];
    const subject = new Subject<string>();

    const mutation = TestBed.runInInjectionContext(() =>
      rxMutationSignal((_id: number) => subject.asObservable(), {
        onMutate: (id) => ({ rollbackId: id * 10 }),
        onSuccess: (val, input, ctx) => {
          order.push(`factory:success:${val}:${input}:${ctx?.rollbackId}`);
        },
        onSettled: (val, _err, input, ctx) => {
          order.push(`factory:settled:${val}:${input}:${ctx?.rollbackId}`);
        },
      }),
    );

    expect(mutation.variables()).toBeUndefined();

    const p = mutation.mutate(3, {
      onSuccess: (val, input, ctx) => {
        const rollbackId: number | undefined = ctx?.rollbackId;
        order.push(`call:success:${val}:${input}:${rollbackId}`);
      },
      onSettled: (val, _err, input, ctx) => {
        order.push(`call:settled:${val}:${input}:${ctx?.rollbackId}`);
      },
    });

    expect(mutation.variables()).toBe(3);

    subject.next('ok-3');
    subject.complete();
    expect(await p).toBe('ok-3');
    expect(mutation.variables()).toBe(3);
    expect(order).toEqual([
      'factory:success:ok-3:3:30',
      'call:success:ok-3:3:30',
      'factory:settled:ok-3:3:30',
      'call:settled:ok-3:3:30',
    ]);

    mutation.reset();
    expect(mutation.variables()).toBeUndefined();
  });

  it('should suppress per-call callbacks on superseded, reset, or destroyed Observable calls', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    const subjects = new Map<number, Subject<string>>();

    let mutation!: ReturnType<typeof rxMutationSignal<number, string>>;
    runInInjectionContext(childInjector, () => {
      mutation = rxMutationSignal((id: number) => {
        const s = new Subject<string>();
        subjects.set(id, s);
        return s.asObservable();
      });
    });

    const cb1 = vi.fn();
    const cb2 = vi.fn();
    const cb3 = vi.fn();
    const cb4 = vi.fn();

    const p1 = mutation.mutate(1, { onSuccess: cb1, onSettled: cb1 });
    const p2 = mutation.mutate(2, { onSuccess: cb2 });

    expect(await p1).toBeUndefined();
    expect(cb1).not.toHaveBeenCalled();

    subjects.get(2)?.next('done-2');
    subjects.get(2)?.complete();
    expect(await p2).toBe('done-2');
    expect(cb2).toHaveBeenCalledWith('done-2', 2, undefined);

    const p3 = mutation.mutate(3, { onSuccess: cb3, onSettled: cb3 });
    mutation.reset();
    expect(await p3).toBeUndefined();
    expect(cb3).not.toHaveBeenCalled();

    const p4 = mutation.mutate(4, { onError: cb4, onSettled: cb4 });
    childInjector.destroy();
    expect(await p4).toBeUndefined();
    expect(cb4).not.toHaveBeenCalled();
  });
});
