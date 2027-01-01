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

    TestBed.tick();
    expect(state.value()).toBe(10);
    expect(state.status()).toBe('resolved');
    expect(state.isLoading()).toBe(false);
    expect(state.error()).toBeUndefined();
    expect(previousValues).toEqual([0]);

    count.set(2);
    TestBed.tick();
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

    TestBed.tick();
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
    TestBed.tick();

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

    TestBed.tick();
    expect(abortSignals).toHaveLength(1);
    expect(abortSignals[0].aborted).toBe(false);
    expect(state.isLoading()).toBe(true);

    id.set(2);
    TestBed.tick();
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
    TestBed.tick();
    mode.set('fourth');
    TestBed.tick();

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

    TestBed.tick();
    expect(state.status()).toBe('error');
    expect(state.error()).toBe(syncFailure);

    mode.set('async-err');
    TestBed.tick();
    await flushMicrotasks();
    expect(state.status()).toBe('error');
    expect(state.error()).toBe(asyncFailure);

    mode.set('ok');
    TestBed.tick();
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

    TestBed.tick();
    await flushMicrotasks();
    expect(derivedId()).toBe(1);
    expect(evaluations).toBe(2);

    // Same id -> custom equal ignores redundant change
    label.set('b');
    TestBed.tick();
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

    TestBed.tick();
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

    TestBed.tick();
    expect(computation).not.toHaveBeenCalled();
    expect(state.value()).toBe('ssr-initial');
    expect(state.status()).toBe('idle');
    expect(state.isLoading()).toBe(false);
    expect(state.error()).toBeUndefined();
  });

  describe('TransferState SSR hydration', () => {
    it('should execute and serialize resolved values into TransferState on the server when configured', async () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      const transferState = TestBed.inject(TransferState);
      const state = TestBed.runInInjectionContext(() =>
        derivedAsync(async () => ({ user: 'Ada', score: 99 }), {
          transferState: 'derived:user',
        }),
      );

      TestBed.tick();
      await flushMicrotasks();

      expect(state.status()).toBe('resolved');
      expect(state.value()).toEqual({ user: 'Ada', score: 99 });

      const stateKey = makeStateKey<{ user: string; score: number }>('derived:user');
      expect(transferState.hasKey(stateKey)).toBe(true);
      expect(transferState.get(stateKey, null)).toEqual({ user: 'Ada', score: 99 });
    });

    it('should hydrate synchronously in the browser as resolved without re-running computation, and re-run on reactive key change', async () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      const transferState = TestBed.inject(TransferState);
      const stateKey = makeStateKey<string>('derived:item-1');
      transferState.set(stateKey, 'ssr-item-1');

      const itemId = signal(1);
      const computation = vi.fn(
        async ({ previousValue }: { previousValue: string | undefined }) => {
          return `client-item-${itemId()}-prev:${previousValue ?? 'none'}`;
        },
      );

      const state = TestBed.runInInjectionContext(() =>
        derivedAsync(computation, {
          transferState: () => `derived:item-${itemId()}`,
        }),
      );

      // Immediately resolved before any tick
      expect(state.status()).toBe('resolved');
      expect(state.isLoading()).toBe(false);
      expect(state.value()).toBe('ssr-item-1');
      expect(transferState.hasKey(stateKey)).toBe(false);

      // First effect tick skips duplicate fetch while tracking itemId
      TestBed.tick();
      await flushMicrotasks();
      expect(computation).not.toHaveBeenCalled();
      expect(state.value()).toBe('ssr-item-1');
      expect(state.status()).toBe('resolved');

      // Changing tracked dependency triggers fresh fetch with hydrated previousValue
      itemId.set(2);
      TestBed.tick();
      await flushMicrotasks();
      expect(computation).toHaveBeenCalledTimes(1);
      expect(state.value()).toBe('client-item-2-prev:ssr-item-1');
      expect(state.status()).toBe('resolved');
    });

    it('should support custom codecs and fall back cleanly when TransferState is absent or misses', async () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      const transferState = TestBed.inject(TransferState);
      transferState.set(makeStateKey<string>('derived:date'), '2026-03-04T00:00:00.000Z');

      const computation = vi.fn(async () => new Date(0));
      const state = TestBed.runInInjectionContext(() =>
        derivedAsync(computation, {
          transferState: {
            key: 'derived:date',
            deserialize: (raw) => new Date(raw as string),
            removeOnRead: false,
          },
        }),
      );

      TestBed.tick();
      expect(computation).not.toHaveBeenCalled();
      expect(state.value()).toBeInstanceOf(Date);
      expect(state.value()?.toISOString()).toBe('2026-03-04T00:00:00.000Z');
      expect(transferState.hasKey(makeStateKey('derived:date'))).toBe(true);

      // Missing TransferState provider falls back to running computation normally
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'browser' },
          { provide: TransferState, useValue: null },
        ],
      });

      const fallbackComputation = vi.fn(async () => 'fetched-live');
      const fallbackState = TestBed.runInInjectionContext(() =>
        derivedAsync(fallbackComputation, { transferState: 'derived:missing' }),
      );

      TestBed.tick();
      await flushMicrotasks();
      expect(fallbackComputation).toHaveBeenCalledTimes(1);
      expect(fallbackState.value()).toBe('fetched-live');
      expect(fallbackState.status()).toBe('resolved');

      // Server synchronous value with custom serialize and reactive key in options object
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });
      const serverTs = TestBed.inject(TransferState);
      const syncState = TestBed.runInInjectionContext(() =>
        derivedAsync(() => new Date('2026-05-06T00:00:00.000Z'), {
          transferState: {
            key: () => 'derived:sync-date',
            serialize: (d) => d.toISOString(),
          },
        }),
      );
      TestBed.tick();
      expect(syncState.status()).toBe('resolved');
      expect(serverTs.get(makeStateKey<string>('derived:sync-date'), '')).toBe(
        '2026-05-06T00:00:00.000Z',
      );
    });
  });
});
