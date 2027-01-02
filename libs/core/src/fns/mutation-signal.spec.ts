import {
  computed,
  createEnvironmentInjector,
  EnvironmentInjector,
  PLATFORM_ID,
  runInInjectionContext,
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

describe('mutationSignal', () => {
  it('should throw when called outside an injection context without an injector', () => {
    expect(() => mutationSignal(async (x: number) => x * 2)).toThrow();
  });

  it('should expose idle -> pending -> success lifecycle and callbacks', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const onSuccess = vi.fn();
    const onError = vi.fn();
    const onSettled = vi.fn();
    const deferred = createDeferred<string>();

    const mutation = TestBed.runInInjectionContext(() =>
      mutationSignal(async (_input: number) => deferred.promise, {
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

    deferred.resolve('saved-42');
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

  it('should handle rejected mutations and invoke onError/onSettled', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const onSuccess = vi.fn();
    const onError = vi.fn();
    const onSettled = vi.fn();
    const failure = new Error('Network error');

    const mutation = TestBed.runInInjectionContext(() =>
      mutationSignal<void, string, Error>(
        async () => {
          throw failure;
        },
        { onSuccess, onError, onSettled },
      ),
    );

    const result = await mutation.mutate();
    expect(result).toBeUndefined();
    expect(mutation.status()).toBe('error');
    expect(mutation.isPending()).toBe(false);
    expect(mutation.error()).toBe(failure);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(failure);
    expect(onSettled).toHaveBeenCalledWith(undefined, failure);
  });

  it('should ignore stale out-of-order resolutions and rejections (race conditions)', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const first = createDeferred<string>();
    const second = createDeferred<string>();
    const third = createDeferred<string>();
    const onSuccess = vi.fn();
    const onError = vi.fn();

    const mutation = TestBed.runInInjectionContext(() =>
      mutationSignal(
        (id: number) => {
          if (id === 1) return first.promise;
          if (id === 2) return second.promise;
          return third.promise;
        },
        { onSuccess, onError },
      ),
    );

    const p1 = mutation.mutate(1);
    const p2 = mutation.mutate(2);

    // Second resolves before first
    second.resolve('second-result');
    expect(await p2).toBe('second-result');
    expect(mutation.value()).toBe('second-result');
    expect(mutation.status()).toBe('success');

    // First resolves late -> must be ignored
    first.resolve('stale-first-result');
    expect(await p1).toBeUndefined();
    expect(mutation.value()).toBe('second-result');
    expect(mutation.status()).toBe('success');
    expect(onSuccess).toHaveBeenCalledTimes(1);

    // Start a third request, then immediately supersede with a fourth
    const p3 = mutation.mutate(3);
    mutation.reset();

    // Third rejects after reset -> must be ignored
    third.reject(new Error('stale-error'));
    expect(await p3).toBeUndefined();
    expect(mutation.status()).toBe('idle');
    expect(mutation.error()).toBeUndefined();
    expect(onError).not.toHaveBeenCalled();
  });

  it('should reset state to initialValue and cancel tracking of in-flight mutations', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const deferred = createDeferred<number>();
    const mutation = TestBed.runInInjectionContext(() =>
      mutationSignal(async () => deferred.promise, { initialValue: 0 }),
    );

    const p = mutation.mutate();
    expect(mutation.isPending()).toBe(true);

    mutation.reset();
    expect(mutation.status()).toBe('idle');
    expect(mutation.isPending()).toBe(false);
    expect(mutation.value()).toBe(0);
    expect(mutation.error()).toBeUndefined();

    deferred.resolve(99);
    expect(await p).toBeUndefined();
    expect(mutation.value()).toBe(0);
    expect(mutation.status()).toBe('idle');
  });

  it('should support custom equal comparator and custom injector', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const injector = TestBed.inject(EnvironmentInjector);
    const mutation = mutationSignal(async (name: string) => ({ id: 1, name }), {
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

    // Same id -> custom equal treats it as unchanged
    await mutation.mutate('second');
    expect(derived()).toBe(1);
    expect(evaluations).toBe(2);
  });

  it('should ignore settlements and subsequent calls after DestroyRef teardown', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    const deferred = createDeferred<string>();
    const onSuccess = vi.fn();

    let mutation!: ReturnType<typeof mutationSignal<void, string>>;
    runInInjectionContext(childInjector, () => {
      mutation = mutationSignal(async () => deferred.promise, { onSuccess });
    });

    const inFlight = mutation.mutate();
    childInjector.destroy();

    deferred.resolve('late');
    expect(await inFlight).toBeUndefined();
    expect(mutation.value()).toBeUndefined();
    expect(onSuccess).not.toHaveBeenCalled();

    // Calls after destroy are ignored
    expect(await mutation.mutate()).toBeUndefined();
  });

  it('should execute mutations in SSR context by default and abort on DestroyRef teardown', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    const fn = vi.fn(async (label: string) => `ssr-${label}`);

    const mutation = runInInjectionContext(childInjector, () => mutationSignal(fn));

    const result = await mutation.mutate('ok');
    expect(result).toBe('ssr-ok');
    expect(fn).toHaveBeenCalledTimes(1);
    expect(mutation.status()).toBe('success');
    expect(mutation.value()).toBe('ssr-ok');

    // Verify in-flight SSR request is aborted when DestroyRef tears down
    let capturedSignal!: AbortSignal;
    const inFlightMutation = runInInjectionContext(childInjector, () =>
      mutationSignal<void, string>((_input, { signal }) => {
        capturedSignal = signal;
        return new Promise<string>(() => {});
      }),
    );

    const pending = inFlightMutation.mutate();
    expect(capturedSignal.aborted).toBe(false);
    childInjector.destroy();
    expect(capturedSignal.aborted).toBe(true);
    expect(await inFlightMutation.mutate()).toBeUndefined();
    void pending;
  });

  it('should skip mutations in SSR context when browserOnly is true', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const fn = vi.fn(async () => 'ssr');
    const mutation = TestBed.runInInjectionContext(() => mutationSignal(fn, { browserOnly: true }));

    const result = await mutation.mutate();
    expect(result).toBeUndefined();
    expect(fn).not.toHaveBeenCalled();
    expect(mutation.status()).toBe('idle');
    expect(mutation.isPending()).toBe(false);
  });

  it('should pass an AbortSignal and abort previous requests on supersede without updating error callbacks', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const signals: AbortSignal[] = [];
    const onSuccess = vi.fn();
    const onError = vi.fn();
    const onSettled = vi.fn();
    const secondDeferred = createDeferred<string>();

    const mutation = TestBed.runInInjectionContext(() =>
      mutationSignal(
        (id: number, { signal }) => {
          signals.push(signal);
          if (id === 1) {
            return new Promise<string>((_resolve, reject) => {
              signal.addEventListener('abort', () => {
                reject(new DOMException('The operation was aborted.', 'AbortError'));
              });
            });
          }
          return secondDeferred.promise;
        },
        { onSuccess, onError, onSettled },
      ),
    );

    const p1 = mutation.mutate(1);
    expect(signals).toHaveLength(1);
    expect(signals[0].aborted).toBe(false);

    const p2 = mutation.mutate(2);
    expect(signals).toHaveLength(2);
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);

    expect(await p1).toBeUndefined();
    expect(mutation.status()).toBe('pending');
    expect(mutation.error()).toBeUndefined();
    expect(onError).not.toHaveBeenCalled();
    expect(onSettled).not.toHaveBeenCalled();

    secondDeferred.resolve('second-ok');
    expect(await p2).toBe('second-ok');
    expect(mutation.status()).toBe('success');
    expect(mutation.value()).toBe('second-ok');
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledWith('second-ok');
    expect(onError).not.toHaveBeenCalled();
    expect(onSettled).toHaveBeenCalledTimes(1);
    expect(onSettled).toHaveBeenCalledWith('second-ok', undefined);
  });

  it('should abort active AbortSignal on reset() and ignore abort rejection', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    let capturedSignal!: AbortSignal;
    const onError = vi.fn();
    const onSettled = vi.fn();

    const mutation = TestBed.runInInjectionContext(() =>
      mutationSignal<string, string>(
        (_input, { signal }) => {
          capturedSignal = signal;
          return new Promise<string>((_resolve, reject) => {
            signal.addEventListener('abort', () => {
              reject(new DOMException('Aborted', 'AbortError'));
            });
          });
        },
        { initialValue: 'initial', onError, onSettled },
      ),
    );

    const p = mutation.mutate('req');
    expect(capturedSignal.aborted).toBe(false);

    mutation.reset();
    expect(capturedSignal.aborted).toBe(true);
    expect(mutation.status()).toBe('idle');
    expect(mutation.value()).toBe('initial');

    expect(await p).toBeUndefined();
    expect(mutation.status()).toBe('idle');
    expect(mutation.error()).toBeUndefined();
    expect(onError).not.toHaveBeenCalled();
    expect(onSettled).not.toHaveBeenCalled();
  });

  it('should abort active AbortSignal on DestroyRef teardown and ignore abort rejection', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    let capturedSignal!: AbortSignal;
    const onError = vi.fn();
    const onSettled = vi.fn();

    let mutation!: ReturnType<typeof mutationSignal<void, string>>;
    runInInjectionContext(childInjector, () => {
      mutation = mutationSignal(
        (_input, { signal }) => {
          capturedSignal = signal;
          return new Promise<string>((_resolve, reject) => {
            signal.addEventListener('abort', () => {
              reject(new DOMException('Aborted', 'AbortError'));
            });
          });
        },
        { onError, onSettled },
      );
    });

    const p = mutation.mutate();
    expect(capturedSignal.aborted).toBe(false);

    childInjector.destroy();
    expect(capturedSignal.aborted).toBe(true);

    expect(await p).toBeUndefined();
    expect(mutation.error()).toBeUndefined();
    expect(onError).not.toHaveBeenCalled();
    expect(onSettled).not.toHaveBeenCalled();
  });

  it('should track the latest input in variables() and clear it on reset()', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const first = createDeferred<string>();
    const second = createDeferred<string>();
    const mutation = TestBed.runInInjectionContext(() =>
      mutationSignal((payload: { id: number }) =>
        payload.id === 1 ? first.promise : second.promise,
      ),
    );

    expect(mutation.variables()).toBeUndefined();

    const p1 = mutation.mutate({ id: 1 });
    expect(mutation.variables()).toEqual({ id: 1 });

    first.resolve('ok-1');
    await p1;
    expect(mutation.variables()).toEqual({ id: 1 });

    const p2 = mutation.mutate({ id: 2 });
    expect(mutation.variables()).toEqual({ id: 2 });

    mutation.reset();
    expect(mutation.variables()).toBeUndefined();
    second.resolve('late-2');
    expect(await p2).toBeUndefined();
    expect(mutation.variables()).toBeUndefined();
  });

  it('should run per-call onSuccess, onError, and onSettled after factory callbacks with inferred TContext', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const order: string[] = [];
    const failure = new Error('save-failed');

    const mutation = TestBed.runInInjectionContext(() =>
      mutationSignal(
        async (name: string) => {
          if (name === 'boom') {
            throw failure;
          }
          return `saved:${name}`;
        },
        {
          onMutate: (name) => ({ token: `ctx:${name}` }),
          onSuccess: (value, input, context) => {
            order.push(`factory:success:${value}:${input}:${context?.token}`);
          },
          onError: (err, input, context) => {
            order.push(`factory:error:${(err as Error).message}:${input}:${context?.token}`);
          },
          onSettled: (value, err, input, context) => {
            order.push(
              `factory:settled:${value ?? 'none'}:${(err as Error | undefined)?.message ?? 'none'}:${input}:${context?.token}`,
            );
          },
        },
      ),
    );

    await mutation.mutate('alice', {
      onSuccess: (value, input, context) => {
        const token: string | undefined = context?.token;
        order.push(`call:success:${value}:${input}:${token}`);
      },
      onSettled: (value, err, input, context) => {
        order.push(
          `call:settled:${value ?? 'none'}:${(err as Error | undefined)?.message ?? 'none'}:${input}:${context?.token}`,
        );
      },
    });

    expect(order).toEqual([
      'factory:success:saved:alice:alice:ctx:alice',
      'call:success:saved:alice:alice:ctx:alice',
      'factory:settled:saved:alice:none:alice:ctx:alice',
      'call:settled:saved:alice:none:alice:ctx:alice',
    ]);

    order.length = 0;
    await mutation.mutate('boom', {
      onError: (err, input, context) => {
        order.push(`call:error:${(err as Error).message}:${input}:${context?.token}`);
      },
      onSettled: (value, err, input, context) => {
        order.push(
          `call:settled:${value ?? 'none'}:${(err as Error | undefined)?.message ?? 'none'}:${input}:${context?.token}`,
        );
      },
    });

    expect(order).toEqual([
      'factory:error:save-failed:boom:ctx:boom',
      'call:error:save-failed:boom:ctx:boom',
      'factory:settled:none:save-failed:boom:ctx:boom',
      'call:settled:none:save-failed:boom:ctx:boom',
    ]);
  });

  it('should invoke per-call onError and onSettled when onMutate rejects', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const order: string[] = [];
    const failure = new Error('optimistic-fail');

    const mutation = TestBed.runInInjectionContext(() =>
      mutationSignal(async (id: number) => `ok:${id}`, {
        onMutate: async () => {
          throw failure;
        },
        onError: () => order.push('factory:error'),
        onSettled: () => order.push('factory:settled'),
      }),
    );

    const callOnError = vi.fn(() => order.push('call:error'));
    const callOnSettled = vi.fn(() => order.push('call:settled'));

    await mutation.mutate(7, { onError: callOnError, onSettled: callOnSettled });

    expect(order).toEqual(['factory:error', 'call:error', 'factory:settled', 'call:settled']);
    expect(callOnError).toHaveBeenCalledWith(failure, 7, undefined);
    expect(callOnSettled).toHaveBeenCalledWith(undefined, failure, 7, undefined);
  });

  it('should support void mutations with mutate() and mutate(undefined, callOptions)', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    let count = 0;
    const mutation = TestBed.runInInjectionContext(() =>
      mutationSignal<void, number>(async () => ++count),
    );

    expect(await mutation.mutate()).toBe(1);

    const onSuccess = vi.fn();
    const onSettled = vi.fn();
    expect(await mutation.mutate(undefined, { onSuccess, onSettled })).toBe(2);
    expect(onSuccess).toHaveBeenCalledWith(2, undefined, undefined);
    expect(onSettled).toHaveBeenCalledWith(2, undefined, undefined, undefined);
  });

  it('should isolate per-call callbacks across rapid calls and suppress them on supersede, reset, or destroy', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);

    const d1 = createDeferred<string>();
    const d2 = createDeferred<string>();
    const d3 = createDeferred<string>();
    const d4 = createDeferred<string>();

    let mutation!: ReturnType<typeof mutationSignal<number, string>>;
    runInInjectionContext(childInjector, () => {
      mutation = mutationSignal((id: number) => {
        if (id === 1) return d1.promise;
        if (id === 2) return d2.promise;
        if (id === 3) return d3.promise;
        return d4.promise;
      });
    });

    const cb1Success = vi.fn();
    const cb1Settled = vi.fn();
    const cb2Success = vi.fn();
    const cb2Settled = vi.fn();

    // Mutating the options object after calling mutate must not cross-wire callbacks
    const sharedOptions = { onSuccess: cb1Success, onSettled: cb1Settled };
    const p1 = mutation.mutate(1, sharedOptions);
    sharedOptions.onSuccess = cb2Success;
    sharedOptions.onSettled = cb2Settled;
    const p2 = mutation.mutate(2, sharedOptions);

    expect(mutation.variables()).toBe(2);

    d1.resolve('stale-1');
    expect(await p1).toBeUndefined();
    expect(cb1Success).not.toHaveBeenCalled();
    expect(cb1Settled).not.toHaveBeenCalled();

    d2.resolve('fresh-2');
    expect(await p2).toBe('fresh-2');
    expect(cb1Success).not.toHaveBeenCalled();
    expect(cb2Success).toHaveBeenCalledTimes(1);
    expect(cb2Success).toHaveBeenCalledWith('fresh-2', 2, undefined);
    expect(cb2Settled).toHaveBeenCalledWith('fresh-2', undefined, 2, undefined);

    // Suppress on reset()
    const cb3Success = vi.fn();
    const cb3Settled = vi.fn();
    const p3 = mutation.mutate(3, { onSuccess: cb3Success, onSettled: cb3Settled });
    mutation.reset();
    d3.resolve('after-reset');
    expect(await p3).toBeUndefined();
    expect(cb3Success).not.toHaveBeenCalled();
    expect(cb3Settled).not.toHaveBeenCalled();

    // Suppress on DestroyRef teardown
    const cb4Error = vi.fn();
    const cb4Settled = vi.fn();
    const p4 = mutation.mutate(4, { onError: cb4Error, onSettled: cb4Settled });
    childInjector.destroy();
    d4.reject(new Error('after-destroy'));
    expect(await p4).toBeUndefined();
    expect(cb4Error).not.toHaveBeenCalled();
    expect(cb4Settled).not.toHaveBeenCalled();
  });

  it('should suppress call-site callbacks if factory onSuccess calls reset()', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const callOnSuccess = vi.fn();
    const callOnSettled = vi.fn();
    const factoryOnSettled = vi.fn();

    const mutation: ReturnType<typeof mutationSignal<string, string>> =
      TestBed.runInInjectionContext(() =>
        mutationSignal(async (x: string) => x.toUpperCase(), {
          onSuccess: () => {
            mutation.reset();
          },
          onSettled: factoryOnSettled,
        }),
      );

    await mutation.mutate('hi', { onSuccess: callOnSuccess, onSettled: callOnSettled });
    expect(mutation.status()).toBe('idle');
    expect(mutation.variables()).toBeUndefined();
    expect(callOnSuccess).not.toHaveBeenCalled();
    expect(factoryOnSettled).not.toHaveBeenCalled();
    expect(callOnSettled).not.toHaveBeenCalled();
  });
});
