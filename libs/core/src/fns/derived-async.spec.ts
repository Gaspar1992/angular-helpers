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

  describe('reload()', () => {
    it('should manually refresh computations without tracked signal changes and respect keepPreviousValue', async () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      let attempt = 0;
      const previousValues: Array<string | undefined> = [];
      const first = createDeferred<string>();
      const second = createDeferred<string>();

      const kept = TestBed.runInInjectionContext(() =>
        derivedAsync(
          ({ previousValue }) => {
            previousValues.push(previousValue);
            attempt += 1;
            return attempt === 1 ? first.promise : second.promise;
          },
          { initialValue: 'init' },
        ),
      );

      let resetAttempt = 0;
      const resetFirst = createDeferred<string>();
      const resetSecond = createDeferred<string>();
      const resetOnLoad = TestBed.runInInjectionContext(() =>
        derivedAsync(
          () => {
            resetAttempt += 1;
            return resetAttempt === 1 ? resetFirst.promise : resetSecond.promise;
          },
          { initialValue: 'init', keepPreviousValue: false },
        ),
      );

      TestBed.tick();
      first.resolve('v1');
      resetFirst.resolve('v1');
      await flushMicrotasks();

      expect(kept.value()).toBe('v1');
      expect(kept.status()).toBe('resolved');
      expect(resetOnLoad.value()).toBe('v1');

      kept.reload();
      resetOnLoad.reload();
      TestBed.tick();

      expect(kept.status()).toBe('loading');
      expect(kept.isLoading()).toBe(true);
      expect(kept.value()).toBe('v1');
      expect(resetOnLoad.status()).toBe('loading');
      expect(resetOnLoad.value()).toBe('init');
      expect(previousValues).toEqual(['init', 'v1']);

      second.resolve('v2');
      resetSecond.resolve('v2');
      await flushMicrotasks();

      expect(kept.status()).toBe('resolved');
      expect(kept.value()).toBe('v2');
      expect(resetOnLoad.status()).toBe('resolved');
      expect(resetOnLoad.value()).toBe('v2');
    });

    it('should retry after synchronous throws and async rejections', async () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      let attempt = 0;
      const syncErr = new Error('sync-fail');
      const asyncErr = new Error('async-fail');

      const state = TestBed.runInInjectionContext(() =>
        derivedAsync<string, Error>(() => {
          attempt += 1;
          if (attempt === 1) {
            throw syncErr;
          }
          if (attempt === 2) {
            return Promise.reject(asyncErr);
          }
          return Promise.resolve('recovered-on-retry');
        }),
      );

      TestBed.tick();
      expect(state.status()).toBe('error');
      expect(state.error()).toBe(syncErr);

      state.reload();
      TestBed.tick();
      await flushMicrotasks();
      expect(state.status()).toBe('error');
      expect(state.error()).toBe(asyncErr);

      state.reload();
      TestBed.tick();
      await flushMicrotasks();
      expect(state.status()).toBe('resolved');
      expect(state.error()).toBeUndefined();
      expect(state.value()).toBe('recovered-on-retry');
    });

    it('should abort in-flight AbortSignal and ignore stale settlements when reloaded', async () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      const first = createDeferred<string>();
      const second = createDeferred<string>();
      const abortSignals: AbortSignal[] = [];

      const state = TestBed.runInInjectionContext(() =>
        derivedAsync(({ signal: abortSignal }) => {
          abortSignals.push(abortSignal);
          return abortSignals.length === 1 ? first.promise : second.promise;
        }),
      );

      TestBed.tick();
      expect(abortSignals).toHaveLength(1);
      expect(abortSignals[0].aborted).toBe(false);

      state.reload();
      TestBed.tick();
      expect(abortSignals).toHaveLength(2);
      expect(abortSignals[0].aborted).toBe(true);
      expect(abortSignals[1].aborted).toBe(false);

      first.resolve('stale-1');
      await flushMicrotasks();
      expect(state.status()).toBe('loading');
      expect(state.value()).toBeUndefined();

      second.resolve('fresh-2');
      await flushMicrotasks();
      expect(state.status()).toBe('resolved');
      expect(state.value()).toBe('fresh-2');
    });

    it('should coalesce multiple synchronous reload() calls in one tick into a single run', async () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      let calls = 0;
      const state = TestBed.runInInjectionContext(() =>
        derivedAsync(async () => {
          calls += 1;
          return `call-${calls}`;
        }),
      );

      TestBed.tick();
      await flushMicrotasks();
      expect(calls).toBe(1);
      expect(state.value()).toBe('call-1');

      state.reload();
      state.reload();
      state.reload();
      TestBed.tick();
      await flushMicrotasks();

      expect(calls).toBe(2);
      expect(state.value()).toBe('call-2');
    });

    it('should allow reloading hydrated TransferState both before and after the first browser tick', async () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      const transferState = TestBed.inject(TransferState);

      // Case 1: reload() called BEFORE first browser tick
      transferState.set(makeStateKey<string>('derived:reload-before'), 'ssr-before');
      const beforeComp = vi.fn(
        async ({ previousValue }: { previousValue: string | undefined }) =>
          `live-before-prev:${previousValue ?? 'none'}`,
      );
      const beforeState = TestBed.runInInjectionContext(() =>
        derivedAsync(beforeComp, { transferState: 'derived:reload-before' }),
      );

      expect(beforeState.value()).toBe('ssr-before');
      expect(beforeState.status()).toBe('resolved');

      beforeState.reload();
      TestBed.tick();
      await flushMicrotasks();

      expect(beforeComp).toHaveBeenCalledTimes(1);
      expect(beforeState.value()).toBe('live-before-prev:ssr-before');
      expect(beforeState.status()).toBe('resolved');

      // Case 2: reload() called AFTER first browser tick (which skipped initial run)
      transferState.set(makeStateKey<string>('derived:reload-after'), 'ssr-after');
      const afterComp = vi.fn(
        async ({ previousValue }: { previousValue: string | undefined }) =>
          `live-after-prev:${previousValue ?? 'none'}`,
      );
      const afterState = TestBed.runInInjectionContext(() =>
        derivedAsync(afterComp, { transferState: 'derived:reload-after' }),
      );

      TestBed.tick();
      await flushMicrotasks();
      expect(afterComp).not.toHaveBeenCalled();
      expect(afterState.value()).toBe('ssr-after');

      afterState.reload();
      TestBed.tick();
      await flushMicrotasks();

      expect(afterComp).toHaveBeenCalledTimes(1);
      expect(afterState.value()).toBe('live-after-prev:ssr-after');
      expect(afterState.status()).toBe('resolved');
    });

    it('should be a safe no-op during SSR without transferState and after DestroyRef teardown', async () => {
      // SSR without transferState
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      const ssrComp = vi.fn(async () => 'server-data');
      const ssrState = TestBed.runInInjectionContext(() =>
        derivedAsync(ssrComp, { initialValue: 'ssr-init' }),
      );

      expect(() => ssrState.reload()).not.toThrow();
      TestBed.tick();
      await flushMicrotasks();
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
      const browserComp = vi.fn(() => 'browser-data');

      let browserState!: ReturnType<typeof derivedAsync<string>>;
      runInInjectionContext(childInjector, () => {
        browserState = derivedAsync(browserComp);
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
