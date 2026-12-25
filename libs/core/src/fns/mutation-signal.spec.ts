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
});
