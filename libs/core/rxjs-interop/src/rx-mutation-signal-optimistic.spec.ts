import {
  createEnvironmentInjector,
  EnvironmentInjector,
  PLATFORM_ID,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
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

describe('rxMutationSignal optimistic hooks', () => {
  it('should infer TContext from sync onMutate and forward (input, context) for Observable success and rollback', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const items = signal<string[]>(['x']);
    const onSuccess = vi.fn();
    const onError = vi.fn();
    const onSettled = vi.fn();
    const failure = new Error('HTTP 500');

    const mutation = TestBed.runInInjectionContext(() =>
      rxMutationSignal(
        (item: string) => (item === 'bad' ? throwError(() => failure) : of(`saved:${item}`)),
        {
          onMutate: (item) => {
            const previous = items();
            items.set([...previous, item]);
            return { previous };
          },
          onSuccess: (value, input, context) => {
            onSuccess(value, input, context);
          },
          onError: (err, input, context) => {
            if (context) {
              items.set(context.previous);
            }
            onError(err, input, context);
          },
          onSettled: (value, err, input, context) => {
            onSettled(value, err, input, context);
          },
        },
      ),
    );

    expect(await mutation.mutate('y')).toBe('saved:y');
    expect(items()).toEqual(['x', 'y']);
    expect(onSuccess).toHaveBeenCalledWith('saved:y', 'y', { previous: ['x'] });
    expect(onSettled).toHaveBeenCalledWith('saved:y', undefined, 'y', { previous: ['x'] });

    expect(await mutation.mutate('bad')).toBeUndefined();
    expect(items()).toEqual(['x', 'y']);
    expect(onError).toHaveBeenCalledWith(failure, 'bad', { previous: ['x', 'y'] });
    expect(onSettled).toHaveBeenCalledWith(undefined, failure, 'bad', {
      previous: ['x', 'y'],
    });
  });

  it('should support async onMutate and infer unwrapped TContext', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const deferred = createDeferred<{ prevCount: number }>();
    const mutationFn = vi.fn((input: number) => of(input * 10));
    const onSuccess = vi.fn();
    const onSettled = vi.fn();

    const mutation = TestBed.runInInjectionContext(() =>
      rxMutationSignal(mutationFn, {
        onMutate: async () => deferred.promise,
        onSuccess,
        onSettled,
      }),
    );

    const promise = mutation.mutate(3);
    expect(mutation.isPending()).toBe(true);
    expect(mutationFn).not.toHaveBeenCalled();

    deferred.resolve({ prevCount: 2 });
    expect(await promise).toBe(30);
    expect(onSuccess).toHaveBeenCalledWith(30, 3, { prevCount: 2 });
    expect(onSettled).toHaveBeenCalledWith(30, undefined, 3, { prevCount: 2 });
  });

  it('should transition to error, invoke onError/onSettled with undefined context, and skip mutationFn when async onMutate rejects', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const failure = new Error('async-onMutate-error');
    const mutationFn = vi.fn((input: string) => of(input));
    const onSuccess = vi.fn();
    const onError = vi.fn();
    const onSettled = vi.fn();

    const mutation = TestBed.runInInjectionContext(() =>
      rxMutationSignal(mutationFn, {
        onMutate: async (_input: string): Promise<{ snapshot: string }> => {
          throw failure;
        },
        onSuccess,
        onError,
        onSettled,
      }),
    );

    expect(await mutation.mutate('req')).toBeUndefined();
    expect(mutation.status()).toBe('error');
    expect(mutation.error()).toBe(failure);
    expect(mutationFn).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(failure, 'req', undefined);
    expect(onSettled).toHaveBeenCalledWith(undefined, failure, 'req', undefined);
  });

  it('should ignore superseded async onMutate, reset(), and DestroyRef teardown before mutationFn starts', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    const first = createDeferred<{ id: number }>();
    const second = createDeferred<{ id: number }>();
    const third = createDeferred<{ id: number }>();
    const fourth = createDeferred<{ id: number }>();
    const mutationFn = vi.fn((id: number) => of(`ok-${id}`));
    const onSuccess = vi.fn();
    const onError = vi.fn();

    let mutation!: ReturnType<typeof rxMutationSignal<number, string>>;
    runInInjectionContext(childInjector, () => {
      mutation = rxMutationSignal(mutationFn, {
        onMutate: (id) => {
          if (id === 1) return first.promise;
          if (id === 2) return second.promise;
          if (id === 3) return third.promise;
          return fourth.promise;
        },
        onSuccess,
        onError,
      });
    });

    // Supersede 1 with 2
    const p1 = mutation.mutate(1);
    const p2 = mutation.mutate(2);
    expect(await p1).toBeUndefined();
    first.resolve({ id: 1 });
    await Promise.resolve();
    expect(mutationFn).not.toHaveBeenCalled();

    second.resolve({ id: 2 });
    expect(await p2).toBe('ok-2');
    expect(onSuccess).toHaveBeenCalledWith('ok-2', 2, { id: 2 });

    // Reset during 3
    const p3 = mutation.mutate(3);
    mutation.reset();
    expect(await p3).toBeUndefined();
    third.resolve({ id: 3 });
    await Promise.resolve();
    expect(mutationFn).toHaveBeenCalledTimes(1);

    // Destroy during 4
    const p4 = mutation.mutate(4);
    childInjector.destroy();
    expect(await p4).toBeUndefined();
    fourth.reject(new Error('late'));
    await Promise.resolve();
    expect(mutationFn).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });

  it('should handle synchronous onMutate throw and forward input to multi-arg callbacks without onMutate', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const syncErr = new Error('sync-onMutate-boom');
    const mutationFn = vi.fn((x: string) => of(x));
    const onError = vi.fn();
    const onSettled = vi.fn();

    const failing = TestBed.runInInjectionContext(() =>
      rxMutationSignal(mutationFn, {
        onMutate: () => {
          throw syncErr;
        },
        onError,
        onSettled,
      }),
    );

    expect(await failing.mutate('req')).toBeUndefined();
    expect(failing.status()).toBe('error');
    expect(failing.error()).toBe(syncErr);
    expect(mutationFn).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(syncErr, 'req', undefined);
    expect(onSettled).toHaveBeenCalledWith(undefined, syncErr, 'req', undefined);

    const received: Array<unknown[]> = [];
    const noOnMutate = TestBed.runInInjectionContext(() =>
      rxMutationSignal((x: string) => of(x.toUpperCase()), {
        onSuccess: (val, input, ctx) => {
          received.push(['success', val, input, ctx]);
        },
        onSettled: (val, err, input, ctx) => {
          received.push(['settled', val, err, input, ctx]);
        },
      }),
    );

    await noOnMutate.mutate('hi');
    expect(received).toEqual([
      ['success', 'HI', 'hi', undefined],
      ['settled', 'HI', undefined, 'hi', undefined],
    ]);
  });

  it('should skip onMutate and mutationFn in SSR context when browserOnly is true', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const onMutate = vi.fn(() => ({ prev: true }));
    const mutationFn = vi.fn(() => of('ssr'));

    const mutation = TestBed.runInInjectionContext(() =>
      rxMutationSignal(mutationFn, { onMutate, browserOnly: true }),
    );

    expect(await mutation.mutate()).toBeUndefined();
    expect(onMutate).not.toHaveBeenCalled();
    expect(mutationFn).not.toHaveBeenCalled();
    expect(mutation.status()).toBe('idle');
  });
});
