import {
  createEnvironmentInjector,
  EnvironmentInjector,
  PLATFORM_ID,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { mutationSignal } from './mutation-signal';

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('mutationSignal optimistic hooks', () => {
  it('should infer TContext from sync onMutate and forward (input, context) for optimistic update and rollback', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const items = signal<string[]>(['a', 'b']);
    const onSuccess = vi.fn();
    const onError = vi.fn();
    const onSettled = vi.fn();
    const failure = new Error('Server rejected');

    const toggle = TestBed.runInInjectionContext(() =>
      mutationSignal(
        async (item: string) => {
          if (item === 'fail') {
            throw failure;
          }
          return `saved:${item}`;
        },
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

    // Success path
    const okResult = await toggle.mutate('c');
    expect(okResult).toBe('saved:c');
    expect(items()).toEqual(['a', 'b', 'c']);
    expect(onSuccess).toHaveBeenCalledWith('saved:c', 'c', { previous: ['a', 'b'] });
    expect(onSettled).toHaveBeenCalledWith('saved:c', undefined, 'c', { previous: ['a', 'b'] });

    // Error + rollback path
    const failResult = await toggle.mutate('fail');
    expect(failResult).toBeUndefined();
    expect(items()).toEqual(['a', 'b', 'c']);
    expect(onError).toHaveBeenCalledWith(failure, 'fail', { previous: ['a', 'b', 'c'] });
    expect(onSettled).toHaveBeenCalledWith(undefined, failure, 'fail', {
      previous: ['a', 'b', 'c'],
    });
  });

  it('should support async onMutate and infer unwrapped TContext', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const onMutateDeferred = createDeferred<{ snapshotId: number }>();
    const onSuccess = vi.fn();
    const onSettled = vi.fn();
    const mutationFn = vi.fn(async (input: string) => `done:${input}`);

    const mutation = TestBed.runInInjectionContext(() =>
      mutationSignal(mutationFn, {
        onMutate: async () => onMutateDeferred.promise,
        onSuccess,
        onSettled,
      }),
    );

    const promise = mutation.mutate('task-1');
    expect(mutation.isPending()).toBe(true);
    expect(mutationFn).not.toHaveBeenCalled();

    onMutateDeferred.resolve({ snapshotId: 7 });
    const result = await promise;

    expect(result).toBe('done:task-1');
    expect(mutationFn).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledWith('done:task-1', 'task-1', { snapshotId: 7 });
    expect(onSettled).toHaveBeenCalledWith('done:task-1', undefined, 'task-1', { snapshotId: 7 });
  });

  it('should transition to error, invoke onError/onSettled with undefined context, and skip mutationFn when async onMutate rejects', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const failure = new Error('onMutate failed');
    const mutationFn = vi.fn(async (input: string) => input);
    const onSuccess = vi.fn();
    const onError = vi.fn();
    const onSettled = vi.fn();

    const mutation = TestBed.runInInjectionContext(() =>
      mutationSignal(mutationFn, {
        onMutate: async (_input: string): Promise<{ snapshot: number }> => {
          throw failure;
        },
        onSuccess,
        onError,
        onSettled,
      }),
    );

    const result = await mutation.mutate('item-1');
    expect(result).toBeUndefined();
    expect(mutation.status()).toBe('error');
    expect(mutation.error()).toBe(failure);
    expect(mutationFn).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(failure, 'item-1', undefined);
    expect(onSettled).toHaveBeenCalledWith(undefined, failure, 'item-1', undefined);
  });

  it('should skip mutationFn and ignore stale async onMutate when superseded by a newer mutate() call', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const firstMutate = createDeferred<{ tag: string }>();
    const secondMutate = createDeferred<{ tag: string }>();
    const mutationFn = vi.fn(async (id: number) => `res-${id}`);
    const onSuccess = vi.fn();

    const mutation = TestBed.runInInjectionContext(() =>
      mutationSignal(mutationFn, {
        onMutate: (id) => (id === 1 ? firstMutate.promise : secondMutate.promise),
        onSuccess,
      }),
    );

    const p1 = mutation.mutate(1);
    const p2 = mutation.mutate(2);

    // p1 resolves immediately to undefined without even waiting for firstMutate
    expect(await p1).toBeUndefined();

    // Even if firstMutate resolves later, mutationFn(1) must never be called
    firstMutate.resolve({ tag: 'stale' });
    await Promise.resolve();
    expect(mutationFn).not.toHaveBeenCalled();

    secondMutate.resolve({ tag: 'fresh' });
    expect(await p2).toBe('res-2');
    expect(mutationFn).toHaveBeenCalledTimes(1);
    expect(mutationFn).toHaveBeenCalledWith(
      2,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(onSuccess).toHaveBeenCalledWith('res-2', 2, { tag: 'fresh' });
  });

  it('should abort pending async onMutate on reset() and DestroyRef teardown without calling mutationFn', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    const resetDeferred = createDeferred<{ step: string }>();
    const destroyDeferred = createDeferred<{ step: string }>();
    const mutationFn = vi.fn(async (id: string) => id);
    const onError = vi.fn();
    const onSettled = vi.fn();

    let mutation!: ReturnType<typeof mutationSignal<string, string>>;
    runInInjectionContext(childInjector, () => {
      mutation = mutationSignal(mutationFn, {
        onMutate: (id) => (id === 'reset' ? resetDeferred.promise : destroyDeferred.promise),
        onError,
        onSettled,
      });
    });

    // Reset before async onMutate resolves
    const pReset = mutation.mutate('reset');
    mutation.reset();
    expect(await pReset).toBeUndefined();
    resetDeferred.resolve({ step: 'after-reset' });
    await Promise.resolve();
    expect(mutationFn).not.toHaveBeenCalled();
    expect(mutation.status()).toBe('idle');

    // Destroy before async onMutate resolves
    const pDestroy = mutation.mutate('destroy');
    childInjector.destroy();
    expect(await pDestroy).toBeUndefined();
    destroyDeferred.reject(new Error('late-reject'));
    await Promise.resolve();
    expect(mutationFn).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    expect(onSettled).not.toHaveBeenCalled();
  });

  it('should skip onMutate and mutationFn in SSR context when browserOnly is true', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const onMutate = vi.fn(() => ({ prev: 1 }));
    const mutationFn = vi.fn(async (x: number) => x * 2);

    const mutation = TestBed.runInInjectionContext(() =>
      mutationSignal(mutationFn, { onMutate, browserOnly: true }),
    );

    expect(await mutation.mutate(5)).toBeUndefined();
    expect(onMutate).not.toHaveBeenCalled();
    expect(mutationFn).not.toHaveBeenCalled();
    expect(mutation.status()).toBe('idle');
  });

  it('should forward input to multi-argument callbacks even when onMutate is omitted', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const received: Array<unknown[]> = [];
    const mutation = TestBed.runInInjectionContext(() =>
      mutationSignal(async (input: string) => input.toUpperCase(), {
        onSuccess: (value, input, context) => {
          received.push(['success', value, input, context]);
        },
        onSettled: (value, err, input, context) => {
          received.push(['settled', value, err, input, context]);
        },
      }),
    );

    await mutation.mutate('hello');
    expect(received).toEqual([
      ['success', 'HELLO', 'hello', undefined],
      ['settled', 'HELLO', undefined, 'hello', undefined],
    ]);
  });
});
