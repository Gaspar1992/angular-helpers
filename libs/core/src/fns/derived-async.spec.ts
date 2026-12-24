import {
  computed,
  createEnvironmentInjector,
  EnvironmentInjector,
  PLATFORM_ID,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { derivedAsync } from './derived-async';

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

describe('derivedAsync', () => {
  it('should throw when called outside an injection context without an injector', () => {
    expect(() => derivedAsync(() => 42)).toThrow();
  });

  it('should derive synchronous values and pass previousValue across reactive updates', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const count = signal(1);
    const previousValues: Array<number | undefined> = [];

    const state = TestBed.runInInjectionContext(() =>
      derivedAsync(
        ({ previousValue }) => {
          previousValues.push(previousValue);
          return count() * 10;
        },
        { initialValue: 0 },
      ),
    );

    TestBed.flushEffects();
    expect(state.value()).toBe(10);
    expect(state.status()).toBe('resolved');
    expect(state.isLoading()).toBe(false);
    expect(state.error()).toBeUndefined();
    expect(previousValues).toEqual([0]);

    count.set(2);
    TestBed.flushEffects();
    expect(state.value()).toBe(20);
    expect(state.status()).toBe('resolved');
    expect(previousValues).toEqual([0, 10]);
  });

  it('should handle Promise derivations, loading status, and keepPreviousValue', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const query = signal('first');
    const first = createDeferred<string>();
    const second = createDeferred<string>();
    const previousValues: Array<string | undefined> = [];

    const kept = TestBed.runInInjectionContext(() =>
      derivedAsync(
        ({ previousValue }) => {
          previousValues.push(previousValue);
          return query() === 'first' ? first.promise : second.promise;
        },
        { initialValue: 'init' },
      ),
    );

    const resetOnLoad = TestBed.runInInjectionContext(() =>
      derivedAsync(() => (query() === 'first' ? first.promise : second.promise), {
        initialValue: 'init',
        keepPreviousValue: false,
      }),
    );

    expect(kept.value()).toBe('init');
    expect(kept.status()).toBe('idle');

    TestBed.flushEffects();
    expect(kept.status()).toBe('loading');
    expect(kept.isLoading()).toBe(true);
    expect(kept.value()).toBe('init');
    expect(resetOnLoad.status()).toBe('loading');
    expect(resetOnLoad.value()).toBe('init');

    first.resolve('result-1');
    await flushMicrotasks();

    expect(kept.status()).toBe('resolved');
    expect(kept.isLoading()).toBe(false);
    expect(kept.value()).toBe('result-1');
    expect(resetOnLoad.value()).toBe('result-1');

    query.set('second');
    TestBed.flushEffects();

    expect(kept.status()).toBe('loading');
    expect(kept.isLoading()).toBe(true);
    expect(kept.value()).toBe('result-1');
    expect(resetOnLoad.value()).toBe('init');
    expect(previousValues).toEqual(['init', 'result-1']);

    second.resolve('result-2');
    await flushMicrotasks();

    expect(kept.status()).toBe('resolved');
    expect(kept.value()).toBe('result-2');
    expect(resetOnLoad.value()).toBe('result-2');
  });

  it('should abort superseded AbortSignal on re-run and ignore stale promise settlements', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const id = signal(1);
    const first = createDeferred<string>();
    const second = createDeferred<string>();
    const abortSignals: AbortSignal[] = [];

    const state = TestBed.runInInjectionContext(() =>
      derivedAsync(({ signal: abortSignal }) => {
        abortSignals.push(abortSignal);
        const currentId = id();
        return currentId === 1 ? first.promise : second.promise;
      }),
    );

    TestBed.flushEffects();
    expect(abortSignals).toHaveLength(1);
    expect(abortSignals[0].aborted).toBe(false);
    expect(state.isLoading()).toBe(true);

    id.set(2);
    TestBed.flushEffects();
    expect(abortSignals).toHaveLength(2);
    expect(abortSignals[0].aborted).toBe(true);
    expect(abortSignals[1].aborted).toBe(false);

    // Resolve second first, then resolve stale first
    second.resolve('fresh-2');
    await flushMicrotasks();
    expect(state.value()).toBe('fresh-2');
    expect(state.status()).toBe('resolved');

    first.resolve('stale-1');
    await flushMicrotasks();
    expect(state.value()).toBe('fresh-2');
    expect(state.status()).toBe('resolved');

    // Start a third run and supersede it, then reject the stale third promise
    const third = createDeferred<string>();
    const fourth = createDeferred<string>();
    const mode = signal<'third' | 'fourth'>('third');
    const state2 = TestBed.runInInjectionContext(() =>
      derivedAsync(() => (mode() === 'third' ? third.promise : fourth.promise)),
    );
    TestBed.flushEffects();
    mode.set('fourth');
    TestBed.flushEffects();

    third.reject(new Error('stale-reject'));
    await flushMicrotasks();
    expect(state2.status()).toBe('loading');
    expect(state2.error()).toBeUndefined();

    fourth.resolve('ok-4');
    await flushMicrotasks();
    expect(state2.value()).toBe('ok-4');
    expect(state2.status()).toBe('resolved');
  });

  it('should handle synchronous throws and async rejections, then recover on next signal change', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const mode = signal<'sync-err' | 'async-err' | 'ok'>('sync-err');
    const syncFailure = new Error('sync-boom');
    const asyncFailure = new Error('async-boom');

    const state = TestBed.runInInjectionContext(() =>
      derivedAsync<string, Error>(() => {
        const current = mode();
        if (current === 'sync-err') {
          throw syncFailure;
        }
        if (current === 'async-err') {
          return Promise.reject(asyncFailure);
        }
        return Promise.resolve('recovered');
      }),
    );

    TestBed.flushEffects();
    expect(state.status()).toBe('error');
    expect(state.error()).toBe(syncFailure);

    mode.set('async-err');
    TestBed.flushEffects();
    await flushMicrotasks();
    expect(state.status()).toBe('error');
    expect(state.error()).toBe(asyncFailure);

    mode.set('ok');
    TestBed.flushEffects();
    await flushMicrotasks();
    expect(state.status()).toBe('resolved');
    expect(state.error()).toBeUndefined();
    expect(state.value()).toBe('recovered');
  });

  it('should support custom equal comparator and explicit injector', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const injector = TestBed.inject(EnvironmentInjector);
    const label = signal('a');

    const state = derivedAsync(async () => ({ id: 1, label: label() }), {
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
    await flushMicrotasks();
    expect(derivedId()).toBe(1);
    expect(evaluations).toBe(2);

    // Same id -> custom equal ignores redundant change
    label.set('b');
    TestBed.flushEffects();
    await flushMicrotasks();
    expect(derivedId()).toBe(1);
    expect(evaluations).toBe(2);
  });

  it('should abort in-flight AbortSignal and ignore late settlements on DestroyRef teardown', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    const deferred = createDeferred<string>();
    let capturedSignal!: AbortSignal;

    let state!: ReturnType<typeof derivedAsync<string>>;
    runInInjectionContext(childInjector, () => {
      state = derivedAsync(({ signal: abortSignal }) => {
        capturedSignal = abortSignal;
        return deferred.promise;
      });
    });

    TestBed.flushEffects();
    expect(capturedSignal.aborted).toBe(false);
    expect(state.isLoading()).toBe(true);

    childInjector.destroy();
    expect(capturedSignal.aborted).toBe(true);

    deferred.resolve('late-value');
    await flushMicrotasks();
    expect(state.value()).toBeUndefined();
  });

  it('should skip async execution in SSR context and return initialValue cleanly', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const computation = vi.fn(async () => 'server-data');

    const state = TestBed.runInInjectionContext(() =>
      derivedAsync(computation, { initialValue: 'ssr-initial' }),
    );

    TestBed.flushEffects();
    expect(computation).not.toHaveBeenCalled();
    expect(state.value()).toBe('ssr-initial');
    expect(state.status()).toBe('idle');
    expect(state.isLoading()).toBe(false);
    expect(state.error()).toBeUndefined();
  });
});
