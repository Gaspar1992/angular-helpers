import {
  computed,
  createEnvironmentInjector,
  EnvironmentInjector,
  PLATFORM_ID,
  runInInjectionContext,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import {
  type AsyncStateStorageAdapter,
  type AsyncStorageSyncRef,
  deepMergeState,
  patchState,
  signalState,
  type StateStorageAdapter,
  type StateStorageTransport,
  type StorageSyncOperation,
  type StorageSyncRef,
  withAsyncStorageSync,
  withStorageSync,
} from './index';

function createMemoryStorage(initial: Record<string, string> = {}): {
  adapter: StateStorageAdapter;
  store: Map<string, string>;
  getItem: ReturnType<typeof vi.fn>;
  setItem: ReturnType<typeof vi.fn>;
  removeItem: ReturnType<typeof vi.fn>;
} {
  const store = new Map<string, string>(Object.entries(initial));
  const getItem = vi.fn((key: string) => store.get(key) ?? null);
  const setItem = vi.fn((key: string, value: string) => {
    store.set(key, value);
  });
  const removeItem = vi.fn((key: string) => {
    store.delete(key);
  });

  return {
    adapter: { getItem, setItem, removeItem },
    store,
    getItem,
    setItem,
    removeItem,
  };
}

describe('withStorageSync', () => {
  it('throws when called outside an injection context without an injector option', () => {
    const state = signalState({ count: 0 });
    expect(() => withStorageSync(state, { key: 'test:no-ctx' })).toThrow();
  });

  it('hydrates initial state from storage and persists subsequent patchState updates', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const mem = createMemoryStorage({
      'app:prefs': JSON.stringify({ theme: 'dark' }),
    });

    TestBed.runInInjectionContext(() => {
      const state = signalState({ theme: 'light', pageSize: 25 });
      withStorageSync(state, { key: 'app:prefs', storage: mem.adapter });

      // Hydrated immediately, preserving defaults for missing keys
      expect(state()).toEqual({ theme: 'dark', pageSize: 25 });
      expect(mem.getItem).toHaveBeenCalledWith('app:prefs');

      // Initial effect flush does not redundantly rewrite hydrated state
      TestBed.tick();
      expect(mem.setItem).not.toHaveBeenCalled();

      // Updating state triggers automatic persistence
      patchState(state, { pageSize: 50 });
      TestBed.tick();
      expect(mem.setItem).toHaveBeenCalledTimes(1);
      expect(mem.setItem).toHaveBeenCalledWith(
        'app:prefs',
        JSON.stringify({ theme: 'dark', pageSize: 50 }),
      );
    });
  });

  it('supports select projection, custom serialize/deserialize, and skips duplicate writes', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const mem = createMemoryStorage({
      'app:custom': 'theme=dark',
    });

    TestBed.runInInjectionContext(() => {
      const state = signalState({ theme: 'light', ephemeralCounter: 0 });

      withStorageSync(state, {
        key: 'app:custom',
        storage: () => mem.adapter,
        select: (s) => ({ theme: s.theme }),
        serialize: (s) => `theme=${s.theme ?? 'light'}`,
        deserialize: (raw) => ({ theme: raw.replace('theme=', '') }),
      });

      expect(state.theme()).toBe('dark');

      // First update to selected field persists
      patchState(state, { theme: 'contrast' });
      TestBed.tick();
      expect(mem.setItem).toHaveBeenCalledTimes(1);
      expect(mem.setItem).toHaveBeenCalledWith('app:custom', 'theme=contrast');

      // Updating unselected field does not trigger another setItem because serialized payload is identical
      patchState(state, { ephemeralCounter: 1 });
      TestBed.tick();
      expect(mem.setItem).toHaveBeenCalledTimes(1);
    });
  });

  it('supports manual hydrate, persist, clear, and destroy operations', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const mem = createMemoryStorage();

    TestBed.runInInjectionContext(() => {
      const state = signalState({ count: 1 });
      const sync = withStorageSync(state, { key: 'app:manual', storage: mem.adapter });

      // Manual persist writes current state immediately
      expect(sync.persist()).toBe(true);
      expect(mem.store.get('app:manual')).toBe(JSON.stringify({ count: 1 }));

      // External storage mutation can be manually re-hydrated
      mem.store.set('app:manual', JSON.stringify({ count: 42 }));
      expect(sync.hydrate()).toBe(true);
      expect(state.count()).toBe(42);

      // Clear removes item from storage
      sync.clear();
      expect(mem.removeItem).toHaveBeenCalledWith('app:manual');
      expect(mem.store.has('app:manual')).toBe(false);

      // Destroy stops automatic effect persistence
      sync.destroy();
      mem.setItem.mockClear();
      patchState(state, { count: 100 });
      TestBed.tick();
      expect(mem.setItem).not.toHaveBeenCalled();
    });
  });

  it('supports custom injector option and cleans up when injector is destroyed', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parent = TestBed.inject(EnvironmentInjector);
    const child = createEnvironmentInjector([], parent);
    const mem = createMemoryStorage();
    const state = signalState({ count: 0 });

    withStorageSync(state, { key: 'app:inj', storage: mem.adapter, injector: child });

    patchState(state, { count: 1 });
    TestBed.tick();
    expect(mem.setItem).toHaveBeenCalledTimes(1);

    child.destroy();
    patchState(state, { count: 2 });
    TestBed.tick();
    expect(mem.setItem).toHaveBeenCalledTimes(1);
  });

  it('defaults to window.localStorage when storage option is omitted in browser', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const storageKey = 'angular-helpers:state:default-ls-test';
    globalThis.localStorage.setItem(storageKey, JSON.stringify({ theme: 'solarized' }));

    try {
      TestBed.runInInjectionContext(() => {
        const state = signalState({ theme: 'light' });
        const sync = withStorageSync(state, { key: storageKey });

        expect(state.theme()).toBe('solarized');

        patchState(state, { theme: 'nord' });
        TestBed.tick();
        expect(globalThis.localStorage.getItem(storageKey)).toBe(JSON.stringify({ theme: 'nord' }));

        sync.clear();
        expect(globalThis.localStorage.getItem(storageKey)).toBeNull();
      });
    } finally {
      globalThis.localStorage.removeItem(storageKey);
    }
  });

  it('handles storage errors gracefully and reports them via onError', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const onError = vi.fn();

    TestBed.runInInjectionContext(() => {
      // 1. Invalid JSON on read
      const badJsonStorage = createMemoryStorage({ 'k:json': '{not-valid-json' });
      const state1 = signalState({ a: 1 });
      withStorageSync(state1, { key: 'k:json', storage: badJsonStorage.adapter, onError });
      expect(state1.a()).toBe(1);
      expect(onError).toHaveBeenCalledWith(expect.any(SyntaxError), 'read');

      // 2. Non-plain-object JSON payload on read (e.g. array or primitive)
      onError.mockClear();
      const arrayJsonStorage = createMemoryStorage({ 'k:arr': '[1,2,3]' });
      const state2 = signalState({ a: 1 });
      const sync2 = withStorageSync(state2, {
        key: 'k:arr',
        storage: arrayJsonStorage.adapter,
        onError,
      });
      expect(state2.a()).toBe(1);
      expect(onError).toHaveBeenCalledWith(expect.any(TypeError), 'read');
      expect(sync2.hydrate()).toBe(false);

      // 3. Throwing setItem and removeItem
      onError.mockClear();
      const quotaError = new Error('QuotaExceededError');
      const clearError = new Error('ClearFailed');
      const throwingAdapter: StateStorageAdapter = {
        getItem: () => null,
        setItem: () => {
          throw quotaError;
        },
        removeItem: () => {
          throw clearError;
        },
      };
      const state3 = signalState({ a: 1 });
      const sync3 = withStorageSync(state3, {
        key: 'k:throw',
        storage: throwingAdapter,
        onError,
      });

      expect(sync3.persist()).toBe(false);
      expect(onError).toHaveBeenCalledWith(quotaError, 'write');

      sync3.clear();
      expect(onError).toHaveBeenCalledWith(clearError, 'clear');

      // 4. Throwing storage factory & null storage adapter
      onError.mockClear();
      const securityError = new Error('SecurityError');
      const state4 = signalState({ a: 1 });
      const sync4 = withStorageSync(state4, {
        key: 'k:sec',
        storage: () => {
          throw securityError;
        },
        onError,
      });
      expect(onError).toHaveBeenCalledWith(securityError, 'read');
      expect(sync4.persist()).toBe(false);
      sync4.clear();

      // 5. Adapter without removeItem
      const readOnlyClearAdapter: StateStorageAdapter = {
        getItem: () => null,
        setItem: vi.fn(),
      };
      const state5 = signalState({ a: 1 });
      const sync5 = withStorageSync(state5, { key: 'k:noremove', storage: readOnlyClearAdapter });
      expect(() => sync5.clear()).not.toThrow();
    });
  });

  it('acts as a safe no-op during SSR without accessing storage or scheduling effects', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const mem = createMemoryStorage({
      'app:ssr': JSON.stringify({ theme: 'dark' }),
    });

    const injector = TestBed.inject(EnvironmentInjector);
    runInInjectionContext(injector, () => {
      const state = signalState({ theme: 'light' });
      const sync = withStorageSync(state, { key: 'app:ssr', storage: mem.adapter });

      // Does not hydrate or touch storage on server
      expect(state.theme()).toBe('light');
      expect(mem.getItem).not.toHaveBeenCalled();

      // Patching does not write to storage
      patchState(state, { theme: 'dark' });
      TestBed.tick();
      expect(mem.setItem).not.toHaveBeenCalled();

      // Ref methods are safe no-ops
      expect(sync.hydrate()).toBe(false);
      expect(sync.persist()).toBe(false);
      expect(() => sync.clear()).not.toThrow();
      expect(() => sync.destroy()).not.toThrow();
      expect(mem.removeItem).not.toHaveBeenCalled();
    });
  });

  it('supports AsyncStateStorageAdapter for async hydration, persistence, manual operations, and teardown', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const store = new Map<string, string>([['app:async', JSON.stringify({ theme: 'dark' })]]);
    const getItem = vi.fn(async (key: string) => store.get(key) ?? null);
    const setItem = vi.fn(async (key: string, value: string) => {
      store.set(key, value);
    });
    const removeItem = vi.fn(async (key: string) => {
      store.delete(key);
    });

    const asyncAdapter: AsyncStateStorageAdapter = { getItem, setItem, removeItem };
    const syncAdapter = createMemoryStorage().adapter;

    await TestBed.runInInjectionContext(async () => {
      const syncState = signalState({ theme: 'light' });
      const syncRef = withStorageSync(syncState, { key: 'app:sync-type', storage: syncAdapter });
      expectTypeOf(syncRef).toEqualTypeOf<StorageSyncRef>();

      const state = signalState({ theme: 'light', pageSize: 25 });
      const sync = withStorageSync(state, { key: 'app:async', storage: asyncAdapter });
      expectTypeOf(sync).toEqualTypeOf<AsyncStorageSyncRef>();

      // Wait for initial async hydration to complete
      await Promise.resolve();
      await Promise.resolve();

      expect(state()).toEqual({ theme: 'dark', pageSize: 25 });
      expect(getItem).toHaveBeenCalledWith('app:async');

      // Flushing effects after hydration does not redundantly rewrite hydrated state
      TestBed.tick();
      await Promise.resolve();
      expect(setItem).not.toHaveBeenCalled();

      // Subsequent patchState persists asynchronously
      patchState(state, { pageSize: 50 });
      TestBed.tick();
      await Promise.resolve();
      expect(setItem).toHaveBeenCalledTimes(1);
      expect(store.get('app:async')).toBe(JSON.stringify({ theme: 'dark', pageSize: 50 }));

      // Manual hydrate from external update
      store.set('app:async', JSON.stringify({ theme: 'nord', pageSize: 100 }));
      await expect(sync.hydrate()).resolves.toBe(true);
      expect(state()).toEqual({ theme: 'nord', pageSize: 100 });

      // Manual persist
      await expect(sync.persist()).resolves.toBe(true);

      // Manual clear
      await sync.clear();
      expect(removeItem).toHaveBeenCalledWith('app:async');
      expect(store.has('app:async')).toBe(false);

      // Destroy stops automatic persistence
      sync.destroy();
      setItem.mockClear();
      patchState(state, { pageSize: 999 });
      TestBed.tick();
      await Promise.resolve();
      expect(setItem).not.toHaveBeenCalled();
    });
  });

  it('supports structural StateStorageTransport matching @angular-helpers/storage StorageTransport', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    // Matches StorageTransport shape (generic read/write + delete + optional options)
    const store = new Map<string, unknown>([['app:transport', { theme: 'dark' }]]);
    const readSpy = vi.fn();
    const writeSpy = vi.fn();
    const deleteSpy = vi.fn();

    interface StorageTransportLike {
      read<T>(key: string, options?: Record<string, unknown>): Promise<T | undefined>;
      write<T>(key: string, data: T, options?: Record<string, unknown>): Promise<void>;
      delete(key: string, options?: Record<string, unknown>): Promise<void>;
    }

    const transport: StorageTransportLike = {
      async read<T>(key: string): Promise<T | undefined> {
        readSpy(key);
        return store.get(key) as T | undefined;
      },
      async write<T>(key: string, data: T): Promise<void> {
        writeSpy(key, data);
        store.set(key, data);
      },
      async delete(key: string): Promise<void> {
        deleteSpy(key);
        store.delete(key);
      },
    };

    const state = signalState({ theme: 'light', count: 1 });
    const sync = TestBed.runInInjectionContext(() =>
      withStorageSync(state, { key: 'app:transport', storage: transport }),
    );
    expectTypeOf(sync).toEqualTypeOf<AsyncStorageSyncRef>();

    await Promise.resolve();
    await Promise.resolve();
    expect(readSpy).toHaveBeenCalledWith('app:transport');
    expect(state()).toEqual({ theme: 'dark', count: 1 });

    // Does not rewrite hydrated state
    TestBed.tick();
    await Promise.resolve();
    expect(writeSpy).not.toHaveBeenCalled();

    // Persists plain object payload directly without double JSON-encoding
    patchState(state, { count: 2 });
    TestBed.tick();
    await Promise.resolve();
    expect(writeSpy).toHaveBeenCalledWith('app:transport', { theme: 'dark', count: 2 });
    expect(store.get('app:transport')).toEqual({ theme: 'dark', count: 2 });

    // Clear invokes delete
    await sync.clear();
    expect(deleteSpy).toHaveBeenCalledWith('app:transport');
    expect(store.has('app:transport')).toBe(false);
  });

  it('routes rejected Promises from async adapters and transports to onError', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const readError = new Error('ReadFailed');
    const writeError = new Error('WriteFailed');
    const clearError = new Error('ClearFailed');
    const onError = vi.fn();

    const failingAsyncAdapter: AsyncStateStorageAdapter = {
      getItem: vi.fn(async () => {
        throw readError;
      }),
      setItem: vi.fn(async () => {
        throw writeError;
      }),
      removeItem: vi.fn(async () => {
        throw clearError;
      }),
    };

    const failingTransport: StateStorageTransport = {
      read: vi.fn(async () => {
        throw readError;
      }),
      write: vi.fn(async () => {
        throw writeError;
      }),
      delete: vi.fn(async () => {
        throw clearError;
      }),
    };

    const state1 = signalState({ count: 0 });
    const sync1 = TestBed.runInInjectionContext(() =>
      withStorageSync(state1, {
        key: 'app:fail-async',
        storage: failingAsyncAdapter,
        onError,
      }),
    );

    await Promise.resolve();
    await Promise.resolve();
    expect(onError).toHaveBeenCalledWith(readError, 'read');

    await expect(sync1.persist()).resolves.toBe(false);
    expect(onError).toHaveBeenCalledWith(writeError, 'write');

    await expect(sync1.clear()).resolves.toBeUndefined();
    expect(onError).toHaveBeenCalledWith(clearError, 'clear');

    onError.mockClear();
    const state2 = signalState({ count: 0 });
    const sync2 = TestBed.runInInjectionContext(() =>
      withStorageSync(state2, {
        key: 'app:fail-transport',
        storage: failingTransport,
        onError,
      }),
    );

    await Promise.resolve();
    await Promise.resolve();
    expect(onError).toHaveBeenCalledWith(readError, 'read');

    await expect(sync2.persist()).resolves.toBe(false);
    expect(onError).toHaveBeenCalledWith(writeError, 'write');

    await expect(sync2.clear()).resolves.toBeUndefined();
    expect(onError).toHaveBeenCalledWith(clearError, 'clear');
  });

  it('ignores late async hydration results after destroy() or concurrent patchState()', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    // 1. Teardown via destroy() before hydration resolves
    let resolveDestroyHydrate!: (value: string | null) => void;
    const deferredDestroyAdapter: AsyncStateStorageAdapter = {
      getItem: () =>
        new Promise<string | null>((resolve) => {
          resolveDestroyHydrate = resolve;
        }),
      setItem: vi.fn(async () => {}),
    };

    // 2. Concurrent patchState() before hydration resolves
    let resolveRaceHydrate!: (value: string | null) => void;
    const deferredRaceAdapter: AsyncStateStorageAdapter = {
      getItem: () =>
        new Promise<string | null>((resolve) => {
          resolveRaceHydrate = resolve;
        }),
      setItem: vi.fn(async () => {}),
    };

    const state1 = signalState({ theme: 'light' });
    const sync1 = TestBed.runInInjectionContext(() =>
      withStorageSync(state1, {
        key: 'app:deferred-destroy',
        storage: deferredDestroyAdapter,
      }),
    );

    sync1.destroy();
    resolveDestroyHydrate(JSON.stringify({ theme: 'stale-dark' }));
    await Promise.resolve();
    await Promise.resolve();
    expect(state1.theme()).toBe('light');

    const state2 = signalState({ theme: 'light' });
    TestBed.runInInjectionContext(() =>
      withStorageSync(state2, {
        key: 'app:deferred-race',
        storage: deferredRaceAdapter,
      }),
    );

    // Local update happens before async hydration resolves
    patchState(state2, { theme: 'local-override' });
    resolveRaceHydrate(JSON.stringify({ theme: 'stale-dark' }));
    await Promise.resolve();
    await Promise.resolve();
    expect(state2.theme()).toBe('local-override');
  });

  it('returns an async no-op ref during SSR for StateStorageTransport without touching storage', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const read = vi.fn(async () => ({ theme: 'dark' }));
    const write = vi.fn(async () => {});
    const del = vi.fn(async () => {});
    const transport: StateStorageTransport = { read, write, delete: del };

    const injector = TestBed.inject(EnvironmentInjector);
    await runInInjectionContext(injector, async () => {
      const state = signalState({ theme: 'light' });
      const sync = withStorageSync(state, { key: 'app:ssr-transport', storage: transport });

      expect(state.theme()).toBe('light');
      expect(read).not.toHaveBeenCalled();

      await expect(sync.hydrate()).resolves.toBe(false);
      await expect(sync.persist()).resolves.toBe(false);
      await expect(sync.clear()).resolves.toBeUndefined();
      expect(() => sync.destroy()).not.toThrow();
      expect(read).not.toHaveBeenCalled();
      expect(write).not.toHaveBeenCalled();
      expect(del).not.toHaveBeenCalled();
    });
  });

  it('returns an async no-op ref during SSR for async AsyncStateStorageAdapter without touching storage', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    let getCalled = false;
    let setCalled = false;
    let removeCalled = false;
    const adapter: AsyncStateStorageAdapter = {
      async getItem() {
        getCalled = true;
        return JSON.stringify({ theme: 'dark' });
      },
      async setItem() {
        setCalled = true;
      },
      async removeItem() {
        removeCalled = true;
      },
    };

    const injector = TestBed.inject(EnvironmentInjector);
    await runInInjectionContext(injector, async () => {
      const state = signalState({ theme: 'light' });
      const sync = withStorageSync(state, { key: 'app:ssr-async', storage: adapter });

      expect(state.theme()).toBe('light');
      expect(getCalled).toBe(false);

      const hydrateResult = sync.hydrate();
      const persistResult = sync.persist();
      const clearResult = sync.clear();
      expect(hydrateResult).toBeInstanceOf(Promise);
      expect(persistResult).toBeInstanceOf(Promise);
      expect(clearResult).toBeInstanceOf(Promise);
      await expect(hydrateResult).resolves.toBe(false);
      await expect(persistResult).resolves.toBe(false);
      await expect(clearResult).resolves.toBeUndefined();
      expect(() => sync.destroy()).not.toThrow();
      expect(getCalled).toBe(false);
      expect(setCalled).toBe(false);
      expect(removeCalled).toBe(false);
    });
  });
});

describe('withAsyncStorageSync', () => {
  it('throws when called outside an injection context without an injector option', () => {
    const state = signalState({ count: 0 });
    const adapter: AsyncStateStorageAdapter = {
      getItem: () => Promise.resolve(null),
      setItem: () => Promise.resolve(),
    };
    expect(() =>
      withAsyncStorageSync(state, { key: 'test:async-no-ctx', storage: adapter }),
    ).toThrow();
  });

  it('hydrates and persists asynchronously in browser with plain Promise adapters and lazy factories', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const store = new Map<string, string>([
      ['app:async-explicit', JSON.stringify({ theme: 'dark' })],
    ]);
    // Plain Promise-returning adapter (non-async-keyword functions)
    const getItem = vi.fn((key: string) => Promise.resolve(store.get(key) ?? null));
    const setItem = vi.fn((key: string, value: string) => {
      store.set(key, value);
      return Promise.resolve();
    });
    const removeItem = vi.fn((key: string) => {
      store.delete(key);
      return Promise.resolve();
    });
    const plainPromiseAdapter: AsyncStateStorageAdapter = { getItem, setItem, removeItem };
    const factory = vi.fn(() => plainPromiseAdapter);

    await TestBed.runInInjectionContext(async () => {
      const state = signalState({ theme: 'light', pageSize: 25 });
      const sync = withAsyncStorageSync(state, {
        key: 'app:async-explicit',
        storage: factory,
      });
      expectTypeOf(sync).toEqualTypeOf<AsyncStorageSyncRef>();

      await Promise.resolve();
      await Promise.resolve();
      expect(factory).toHaveBeenCalled();
      expect(state()).toEqual({ theme: 'dark', pageSize: 25 });

      patchState(state, { pageSize: 50 });
      TestBed.tick();
      await Promise.resolve();
      expect(setItem).toHaveBeenCalledWith(
        'app:async-explicit',
        JSON.stringify({ theme: 'dark', pageSize: 50 }),
      );

      await expect(sync.persist()).resolves.toBe(true);
      await expect(sync.clear()).resolves.toBeUndefined();
      expect(store.has('app:async-explicit')).toBe(false);

      sync.destroy();
      const postDestroyHydrate = sync.hydrate();
      expect(postDestroyHydrate).toBeInstanceOf(Promise);
      await expect(postDestroyHydrate).resolves.toBe(false);
    });
  });

  it('always returns resolved Promises in browser on early returns and synchronous adapter/factory errors', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const onError = vi.fn();

    // 1. Lazy factory returning null
    const nullFactory = vi.fn(() => null);
    const state1 = signalState({ count: 0 });
    const sync1 = TestBed.runInInjectionContext(() =>
      withAsyncStorageSync(state1, {
        key: 'app:null-factory',
        storage: nullFactory,
      }),
    );

    const hydrate1 = sync1.hydrate();
    const persist1 = sync1.persist();
    const clear1 = sync1.clear();
    expect(hydrate1).toBeInstanceOf(Promise);
    expect(persist1).toBeInstanceOf(Promise);
    expect(clear1).toBeInstanceOf(Promise);
    await expect(hydrate1).resolves.toBe(false);
    await expect(persist1).resolves.toBe(false);
    await expect(clear1).resolves.toBeUndefined();

    // 2. Lazy factory throwing synchronously
    const factoryError = new Error('StorageUnavailable');
    const state2 = signalState({ count: 0 });
    const sync2 = TestBed.runInInjectionContext(() =>
      withAsyncStorageSync(state2, {
        key: 'app:throwing-factory',
        storage: () => {
          throw factoryError;
        },
        onError,
      }),
    );

    expect(onError).toHaveBeenCalledWith(factoryError, 'read');
    const persist2 = sync2.persist();
    const clear2 = sync2.clear();
    expect(persist2).toBeInstanceOf(Promise);
    expect(clear2).toBeInstanceOf(Promise);
    await expect(persist2).resolves.toBe(false);
    await expect(clear2).resolves.toBeUndefined();

    // 3. Plain Promise adapter throwing synchronously
    onError.mockClear();
    const syncReadErr = new Error('SyncGetError');
    const syncWriteErr = new Error('SyncSetError');
    const syncClearErr = new Error('SyncRemoveError');
    const throwingPlainAdapter: AsyncStateStorageAdapter = {
      getItem: () => {
        throw syncReadErr;
      },
      setItem: () => {
        throw syncWriteErr;
      },
      removeItem: () => {
        throw syncClearErr;
      },
    };
    const state3 = signalState({ count: 0 });
    const sync3 = TestBed.runInInjectionContext(() =>
      withAsyncStorageSync(state3, {
        key: 'app:throwing-plain',
        storage: throwingPlainAdapter,
        onError,
      }),
    );

    const hydrate3 = sync3.hydrate();
    const persist3 = sync3.persist();
    const clear3 = sync3.clear();
    expect(hydrate3).toBeInstanceOf(Promise);
    expect(persist3).toBeInstanceOf(Promise);
    expect(clear3).toBeInstanceOf(Promise);
    await expect(hydrate3).resolves.toBe(false);
    await expect(persist3).resolves.toBe(false);
    await expect(clear3).resolves.toBeUndefined();
    expect(onError).toHaveBeenCalledWith(syncReadErr, 'read');
    expect(onError).toHaveBeenCalledWith(syncWriteErr, 'write');
    expect(onError).toHaveBeenCalledWith(syncClearErr, 'clear');
  });

  it('returns NOOP_ASYNC_SYNC_REF during SSR for direct transports, async adapters, plain Promise adapters, and lazy async factories without invoking factories', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const transportRead = vi.fn(async () => ({ theme: 'dark' }));
    const transportWrite = vi.fn(async () => {});
    const transportDelete = vi.fn(async () => {});
    const transport: StateStorageTransport = {
      read: transportRead,
      write: transportWrite,
      delete: transportDelete,
    };

    const asyncAdapter: AsyncStateStorageAdapter = {
      async getItem() {
        return JSON.stringify({ theme: 'dark' });
      },
      async setItem() {},
      async removeItem() {},
    };
    const asyncGetSpy = vi.spyOn(asyncAdapter, 'getItem');

    const plainGet = vi.fn(() => Promise.resolve(JSON.stringify({ theme: 'dark' })));
    const plainSet = vi.fn(() => Promise.resolve());
    const plainRemove = vi.fn(() => Promise.resolve());
    const plainPromiseAdapter: AsyncStateStorageAdapter = {
      getItem: plainGet,
      setItem: plainSet,
      removeItem: plainRemove,
    };

    const lazyAdapterFactory = vi.fn(() => plainPromiseAdapter);
    const lazyTransportFactory = vi.fn(() => transport);

    const injector = TestBed.inject(EnvironmentInjector);
    const cases = [
      { key: 'ssr:transport', storage: transport },
      { key: 'ssr:async-adapter', storage: asyncAdapter },
      { key: 'ssr:plain-promise-adapter', storage: plainPromiseAdapter },
      { key: 'ssr:lazy-adapter-factory', storage: lazyAdapterFactory },
      { key: 'ssr:lazy-transport-factory', storage: lazyTransportFactory },
    ] as const;

    for (const testCase of cases) {
      const state = signalState({ theme: 'light' });
      const sync = runInInjectionContext(injector, () =>
        withAsyncStorageSync(state, {
          key: testCase.key,
          storage: testCase.storage,
        }),
      );
      expectTypeOf(sync).toEqualTypeOf<AsyncStorageSyncRef>();

      expect(state.theme()).toBe('light');

      const hydrateResult = sync.hydrate();
      const persistResult = sync.persist();
      const clearResult = sync.clear();
      expect(hydrateResult).toBeInstanceOf(Promise);
      expect(persistResult).toBeInstanceOf(Promise);
      expect(clearResult).toBeInstanceOf(Promise);

      await expect(hydrateResult).resolves.toBe(false);
      await expect(persistResult).resolves.toBe(false);
      await expect(clearResult).resolves.toBeUndefined();
      expect(() => sync.destroy()).not.toThrow();
    }

    expect(transportRead).not.toHaveBeenCalled();
    expect(transportWrite).not.toHaveBeenCalled();
    expect(transportDelete).not.toHaveBeenCalled();
    expect(asyncGetSpy).not.toHaveBeenCalled();
    expect(plainGet).not.toHaveBeenCalled();
    expect(plainSet).not.toHaveBeenCalled();
    expect(plainRemove).not.toHaveBeenCalled();
    expect(lazyAdapterFactory).not.toHaveBeenCalled();
    expect(lazyTransportFactory).not.toHaveBeenCalled();
  });

  it('skips JSON.stringify and writes across unrelated patchState updates with select and after sync hydration', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const items = Array.from({ length: 20 }, (_, index) => ({ id: index, label: `Item ${index}` }));
    const mem = createMemoryStorage({
      'app:ref-diff-sync': JSON.stringify({ items }),
    });

    const stringifySpy = vi.spyOn(JSON, 'stringify');
    try {
      TestBed.runInInjectionContext(() => {
        const state = signalState({
          items: [] as typeof items,
          scrollY: 0,
          hoveredId: null as number | null,
        });

        const sync = withStorageSync(state, {
          key: 'app:ref-diff-sync',
          storage: mem.adapter,
          select: (s) => ({ items: s.items }),
        });

        expect(state.items()).toEqual(items);
        TestBed.tick();
        stringifySpy.mockClear();
        mem.setItem.mockClear();

        // First unrelated mutation after sync hydration performs zero writes and zero JSON.stringify calls
        patchState(state, { scrollY: 120 });
        TestBed.tick();
        expect(mem.setItem).not.toHaveBeenCalled();
        expect(stringifySpy).not.toHaveBeenCalled();

        // Repeated unrelated UI mutations skip JSON.stringify and storage writes
        for (let i = 1; i <= 25; i++) {
          patchState(state, { scrollY: 120 + i, hoveredId: i });
          TestBed.tick();
        }
        expect(mem.setItem).not.toHaveBeenCalled();
        expect(stringifySpy).not.toHaveBeenCalled();

        // Manual persist() still forces a write even when state is unchanged
        expect(sync.persist()).toBe(true);
        expect(mem.setItem).toHaveBeenCalledTimes(1);
        expect(stringifySpy).toHaveBeenCalledTimes(1);

        // clear() resets baselines so a subsequent mutation persists again
        stringifySpy.mockClear();
        mem.setItem.mockClear();
        sync.clear();
        patchState(state, { scrollY: 999 });
        TestBed.tick();
        expect(mem.setItem).toHaveBeenCalledTimes(1);
        expect(stringifySpy).toHaveBeenCalledTimes(1);
      });
    } finally {
      stringifySpy.mockRestore();
    }
  });

  it('skips redundant writes and JSON.stringify on first unrelated mutation after async hydration', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const store = new Map<string, string>([
      ['app:ref-diff-async', JSON.stringify({ items: [{ id: 1 }, { id: 2 }] })],
    ]);
    const getItem = vi.fn(async (key: string) => store.get(key) ?? null);
    const setItem = vi.fn(async (key: string, value: string) => {
      store.set(key, value);
    });
    const removeItem = vi.fn(async (key: string) => {
      store.delete(key);
    });

    const stringifySpy = vi.spyOn(JSON, 'stringify');
    try {
      await TestBed.runInInjectionContext(async () => {
        const state = signalState({
          items: [] as Array<{ id: number }>,
          scrollY: 0,
        });

        const sync = withAsyncStorageSync(state, {
          key: 'app:ref-diff-async',
          storage: { getItem, setItem, removeItem },
          select: (s) => ({ items: s.items }),
        });

        await Promise.resolve();
        await Promise.resolve();
        TestBed.tick();
        expect(state.items()).toEqual([{ id: 1 }, { id: 2 }]);

        stringifySpy.mockClear();
        setItem.mockClear();

        // First unrelated mutation after async hydration triggers zero writes and zero JSON.stringify calls
        patchState(state, { scrollY: 42 });
        TestBed.tick();
        await Promise.resolve();
        expect(setItem).not.toHaveBeenCalled();
        expect(stringifySpy).not.toHaveBeenCalled();

        // Clear resets baselines so next update writes
        await sync.clear();
        patchState(state, { scrollY: 43 });
        TestBed.tick();
        await Promise.resolve();
        expect(setItem).toHaveBeenCalledTimes(1);
        expect(stringifySpy).toHaveBeenCalledTimes(1);
      });
    } finally {
      stringifySpy.mockRestore();
    }
  });

  it('skips JSON.stringify completely for StateStorageTransport without customSerialize', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const store = new Map<string, unknown>([
      ['app:transport-native', { items: [{ id: 1 }], filters: { active: true } }],
    ]);
    const read = vi.fn(async (key: string) => store.get(key));
    const write = vi.fn(async (key: string, data: unknown) => {
      store.set(key, data);
    });
    const del = vi.fn(async (key: string) => {
      store.delete(key);
    });
    const transport: StateStorageTransport = { read, write, delete: del };

    const stringifySpy = vi.spyOn(JSON, 'stringify');
    try {
      await TestBed.runInInjectionContext(async () => {
        const state = signalState({
          items: [] as Array<{ id: number }>,
          filters: { active: false },
          scrollY: 0,
        });

        const sync = withAsyncStorageSync(state, {
          key: 'app:transport-native',
          storage: transport,
          select: (s) => ({ items: s.items, filters: s.filters }),
        });

        await Promise.resolve();
        await Promise.resolve();
        TestBed.tick();
        expect(state.items()).toEqual([{ id: 1 }]);

        stringifySpy.mockClear();
        write.mockClear();

        // Unrelated post-hydration mutation skips write and JSON.stringify
        patchState(state, { scrollY: 10 });
        TestBed.tick();
        await Promise.resolve();
        expect(write).not.toHaveBeenCalled();
        expect(stringifySpy).not.toHaveBeenCalled();

        // Selected mutation writes raw payload directly without calling JSON.stringify
        patchState(state, { items: [{ id: 1 }, { id: 2 }] });
        TestBed.tick();
        await Promise.resolve();
        expect(write).toHaveBeenCalledTimes(1);
        expect(write).toHaveBeenCalledWith('app:transport-native', {
          items: [{ id: 1 }, { id: 2 }],
          filters: { active: true },
        });
        expect(stringifySpy).not.toHaveBeenCalled();

        // Subsequent unrelated mutation skips write and JSON.stringify
        patchState(state, { scrollY: 20 });
        TestBed.tick();
        await Promise.resolve();
        expect(write).toHaveBeenCalledTimes(1);
        expect(stringifySpy).not.toHaveBeenCalled();

        // Manual persist forces write without calling JSON.stringify
        await expect(sync.persist()).resolves.toBe(true);
        expect(write).toHaveBeenCalledTimes(2);
        expect(stringifySpy).not.toHaveBeenCalled();

        // Clear resets baseline so next update writes again
        await sync.clear();
        patchState(state, { scrollY: 30 });
        TestBed.tick();
        await Promise.resolve();
        expect(write).toHaveBeenCalledTimes(3);
        expect(stringifySpy).not.toHaveBeenCalled();
      });
    } finally {
      stringifySpy.mockRestore();
    }
  });

  it('retains secondary serialized deduplication for customSerialize and reconstructed objects', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const write = vi.fn(async () => {});
    const transport: StateStorageTransport = {
      read: vi.fn(async () => undefined),
      write,
    };
    const customSerialize = vi.fn(
      (payload: Partial<{ timestamp: Date; count: number }>) =>
        `ts=${payload.timestamp?.getTime() ?? 0}`,
    );

    await TestBed.runInInjectionContext(async () => {
      const state = signalState({ timestamp: new Date(1000), count: 0 });
      withAsyncStorageSync(state, {
        key: 'app:transport-custom-serialize',
        storage: transport,
        serialize: customSerialize,
        select: (s) => ({ timestamp: s.timestamp }),
      });

      await Promise.resolve();
      await Promise.resolve();

      patchState(state, { timestamp: new Date(2000) });
      TestBed.tick();
      await Promise.resolve();
      expect(write).toHaveBeenCalledTimes(1);
      expect(write).toHaveBeenCalledWith('app:transport-custom-serialize', 'ts=2000');

      // New Date instance with identical serialized output is skipped by secondary serialized guard
      patchState(state, { timestamp: new Date(2000), count: 1 });
      TestBed.tick();
      await Promise.resolve();
      expect(write).toHaveBeenCalledTimes(1);
    });
  });

  it('handles edge cases safely: cyclic objects, select errors during hydration, and failed async writes', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const onError = vi.fn();

    // 1. Cyclic object in state does not overflow the stack and reports via onError
    const mem1 = createMemoryStorage();
    TestBed.runInInjectionContext(() => {
      const state = signalState<{ node: Record<string, unknown> }>({ node: { id: 1 } });
      withStorageSync(state, { key: 'app:cyclic', storage: mem1.adapter, onError });

      // Seed a baseline first
      patchState(state, { node: { id: 2 } });
      TestBed.tick();
      expect(mem1.setItem).toHaveBeenCalledTimes(1);

      const cyclic: Record<string, unknown> = { id: 3 };
      cyclic['self'] = cyclic;
      patchState(state, { node: cyclic });
      TestBed.tick();
      expect(onError).toHaveBeenCalledWith(expect.any(TypeError), 'write');
    });

    // 2. select throwing during applyHydratedPayload does not fail hydration
    onError.mockClear();
    const mem2 = createMemoryStorage({ 'app:select-throw': JSON.stringify({ theme: 'dark' }) });
    let shouldThrow = true;
    TestBed.runInInjectionContext(() => {
      const state = signalState({ theme: 'light', scrollY: 0 });
      withStorageSync(state, {
        key: 'app:select-throw',
        storage: mem2.adapter,
        select: (s) => {
          if (shouldThrow) {
            throw new Error('SelectNotReady');
          }
          return { theme: s.theme };
        },
        onError,
      });

      // Hydration still succeeded despite select throwing
      expect(state.theme()).toBe('dark');
      shouldThrow = false;

      // Baseline was left null, so next mutation persists cleanly
      patchState(state, { scrollY: 1 });
      TestBed.tick();
      expect(mem2.setItem).toHaveBeenCalledTimes(1);
    });

    // 3. Failed async write does not update lastPersistedPayload
    onError.mockClear();
    let failNextWrite = true;
    const write = vi.fn(async () => {
      if (failNextWrite) {
        throw new Error('TransientWriteError');
      }
    });
    const transport: StateStorageTransport = {
      read: vi.fn(async () => undefined),
      write,
    };

    await TestBed.runInInjectionContext(async () => {
      const state = signalState({ count: 0, scrollY: 0 });
      withAsyncStorageSync(state, {
        key: 'app:failed-write',
        storage: transport,
        select: (s) => ({ count: s.count }),
        onError,
      });

      await Promise.resolve();
      await Promise.resolve();

      // First write fails
      patchState(state, { count: 1 });
      TestBed.tick();
      await Promise.resolve();
      await Promise.resolve();
      expect(write).toHaveBeenCalledTimes(1);
      expect(onError).toHaveBeenCalledWith(expect.any(Error), 'write');

      // Because baseline was not updated on failure, next update still attempts to persist count: 1
      failNextWrite = false;
      patchState(state, { scrollY: 5 });
      TestBed.tick();
      await Promise.resolve();
      expect(write).toHaveBeenCalledTimes(2);
      expect(write).toHaveBeenLastCalledWith('app:failed-write', { count: 1 });
    });

    // 4. Nested reconstructed plain objects and arrays compare equal without writing
    const mem4 = createMemoryStorage();
    const stringifySpy = vi.spyOn(JSON, 'stringify');
    try {
      TestBed.runInInjectionContext(() => {
        const state = signalState({
          nested: { tags: ['a', 'b'] },
          ephemeral: 0,
        });
        withStorageSync(state, {
          key: 'app:nested-reconstruct',
          storage: mem4.adapter,
          select: (s) => ({ nested: { tags: [...s.nested.tags] } }),
        });

        patchState(state, { ephemeral: 1 });
        TestBed.tick();
        expect(mem4.setItem).toHaveBeenCalledTimes(1);

        stringifySpy.mockClear();
        mem4.setItem.mockClear();

        patchState(state, { ephemeral: 2 });
        TestBed.tick();
        expect(mem4.setItem).not.toHaveBeenCalled();
        expect(stringifySpy).not.toHaveBeenCalled();
      });
    } finally {
      stringifySpy.mockRestore();
    }
  });
});

describe('deepMergeState', () => {
  it('recursively merges nested plain objects while preserving defaults', () => {
    const current = {
      theme: 'light',
      filters: {
        query: '',
        sort: 'asc',
        nested: { page: 1, pageSize: 25 },
      },
      tags: ['default'],
    };

    const persisted = {
      filters: {
        query: 'angular',
        nested: { page: 3 },
      },
      tags: ['saved'],
    };

    const merged = deepMergeState(persisted, current);

    expect(merged).toEqual({
      theme: 'light',
      filters: {
        query: 'angular',
        sort: 'asc',
        nested: { page: 3, pageSize: 25 },
      },
      tags: ['saved'],
    });
    // Does not mutate current state
    expect(current.filters.query).toBe('');
    expect(current.filters.nested.page).toBe(1);
  });

  it('handles non-plain persisted values, undefined fields, and blocks prototype pollution', () => {
    const current = { a: 1, nested: { keep: true, replaceMe: 'yes' as string | null } };

    expect(deepMergeState(null, current)).toBe(current);
    expect(deepMergeState(['not-a-record'], current)).toBe(current);
    expect(deepMergeState('primitive', current)).toBe(current);

    const malicious = JSON.parse(
      '{"__proto__":{"polluted":true},"constructor":{"bad":true},"nested":{"replaceMe":null}}',
    ) as unknown;
    const merged = deepMergeState(malicious, current);

    expect(merged).toEqual({ a: 1, nested: { keep: true, replaceMe: null } });
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();

    const withUndefined = deepMergeState(
      { nested: { keep: undefined, replaceMe: 'updated' } },
      current,
    );
    expect(withUndefined).toEqual({ a: 1, nested: { keep: true, replaceMe: 'updated' } });
  });
});

describe('withStorageSync & withAsyncStorageSync migrations, merge, and hydration signals', () => {
  it('wraps payloads in a versioned envelope only when version is configured and migrates legacy v0 payloads', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    // Legacy unversioned payload (treated as version 0)
    const mem = createMemoryStorage({
      'app:versioned': JSON.stringify({ darkMode: true }),
    });

    const migrate = vi.fn((persisted: unknown, fromVersion: number) => {
      const legacy = persisted as { darkMode?: boolean };
      if (fromVersion === 0) {
        return {
          theme: legacy.darkMode ? ('dark' as const) : ('light' as const),
          density: 'comfortable' as const,
        };
      }
      return persisted as { theme: 'light' | 'dark'; density: 'compact' | 'comfortable' };
    });

    TestBed.runInInjectionContext(() => {
      const state = signalState<{ theme: 'light' | 'dark'; density: 'compact' | 'comfortable' }>({
        theme: 'light',
        density: 'compact',
      });
      const sync = withStorageSync(state, {
        key: 'app:versioned',
        storage: mem.adapter,
        version: 1,
        migrate,
      });

      expect(migrate).toHaveBeenCalledWith({ darkMode: true }, 0);
      expect(state()).toEqual({ theme: 'dark', density: 'comfortable' });
      expect(sync.isHydrated()).toBe(true);

      // Migrated state is written back to storage in the versioned envelope
      expect(mem.store.get('app:versioned')).toBe(
        JSON.stringify({
          state: { theme: 'dark', density: 'comfortable' },
          version: 1,
        }),
      );

      // Subsequent updates persist inside the versioned envelope
      mem.setItem.mockClear();
      patchState(state, { density: 'compact' });
      TestBed.tick();
      expect(mem.setItem).toHaveBeenCalledTimes(1);
      expect(mem.store.get('app:versioned')).toBe(
        JSON.stringify({
          state: { theme: 'dark', density: 'compact' },
          version: 1,
        }),
      );
    });
  });

  it('supports multi-version upgrades and async migrate in withAsyncStorageSync', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const store = new Map<string, unknown>([['app:multi', { state: { name: 'Ada' }, version: 1 }]]);
    const transport: StateStorageTransport = {
      read: vi.fn(async (key: string) => store.get(key)),
      write: vi.fn(async (key: string, data: unknown) => {
        store.set(key, data);
      }),
    };

    const migrate = vi.fn(async (persisted: unknown, fromVersion: number) => {
      let current = { ...(persisted as Record<string, unknown>) };
      if (fromVersion < 2) {
        current = { displayName: current['name'], role: 'member' };
      }
      if (fromVersion < 3) {
        await Promise.resolve();
        current = { ...current, active: true };
      }
      return current as { displayName: string; role: string; active: boolean };
    });

    const state = signalState({ displayName: 'Guest', role: 'viewer', active: false });
    const sync = TestBed.runInInjectionContext(() =>
      withAsyncStorageSync(state, {
        key: 'app:multi',
        storage: transport,
        version: 3,
        migrate,
      }),
    );

    expect(sync.isHydrated()).toBe(false);

    // Wait for async read + async migrate + write-back to settle
    await vi.waitFor(() => {
      expect(sync.isHydrated()).toBe(true);
    });

    expect(migrate).toHaveBeenCalledWith({ name: 'Ada' }, 1);
    expect(state()).toEqual({ displayName: 'Ada', role: 'member', active: true });
    expect(store.get('app:multi')).toEqual({
      state: { displayName: 'Ada', role: 'member', active: true },
      version: 3,
    });
  });

  it('reports missing migrate, newer stored version, thrown/rejected migrations, and invalid migration returns via onError(error, "migrate")', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const errors: Array<{ error: unknown; op: StorageSyncOperation }> = [];
    const onError = vi.fn((error: unknown, op: StorageSyncOperation) => {
      errors.push({ error, op });
    });

    await TestBed.runInInjectionContext(async () => {
      // 1. Missing migrate function when stored version < configured version
      const missingMem = createMemoryStorage({
        'k:missing': JSON.stringify({ state: { count: 10 }, version: 1 }),
      });
      const state1 = signalState({ count: 0 });
      withStorageSync(state1, {
        key: 'k:missing',
        storage: missingMem.adapter,
        version: 2,
        onError,
      });
      expect(state1.count()).toBe(0);
      expect(onError).toHaveBeenLastCalledWith(expect.any(Error), 'migrate');

      // 2. Newer stored version (version downgrade)
      onError.mockClear();
      const newerMem = createMemoryStorage({
        'k:newer': JSON.stringify({ state: { count: 99 }, version: 5 }),
      });
      const state2 = signalState({ count: 1 });
      withStorageSync(state2, {
        key: 'k:newer',
        storage: newerMem.adapter,
        version: 2,
        migrate: vi.fn(),
        onError,
      });
      expect(state2.count()).toBe(1);
      expect(onError).toHaveBeenLastCalledWith(expect.any(Error), 'migrate');

      // 3. Throwing synchronous migrate
      onError.mockClear();
      const migError = new Error('MigrationBoom');
      const throwMem = createMemoryStorage({
        'k:throw-mig': JSON.stringify({ state: { count: 5 }, version: 0 }),
      });
      const state3 = signalState({ count: 2 });
      withStorageSync(state3, {
        key: 'k:throw-mig',
        storage: throwMem.adapter,
        version: 1,
        migrate: () => {
          throw migError;
        },
        onError,
      });
      expect(state3.count()).toBe(2);
      expect(onError).toHaveBeenLastCalledWith(migError, 'migrate');

      // 4. Non-plain-object migration return
      onError.mockClear();
      const badReturnMem = createMemoryStorage({
        'k:bad-ret': JSON.stringify({ state: { count: 5 }, version: 0 }),
      });
      const state4 = signalState({ count: 3 });
      withStorageSync(state4, {
        key: 'k:bad-ret',
        storage: badReturnMem.adapter,
        version: 1,
        migrate: () => 'invalid' as unknown as { count: number },
        onError,
      });
      expect(state4.count()).toBe(3);
      expect(onError).toHaveBeenLastCalledWith(expect.any(TypeError), 'migrate');

      // 5. Rejected async migrate in withAsyncStorageSync
      onError.mockClear();
      const asyncMigError = new Error('AsyncMigrationBoom');
      const asyncAdapter: AsyncStateStorageAdapter = {
        getItem: async () => JSON.stringify({ state: { count: 5 }, version: 0 }),
        setItem: vi.fn(async () => {}),
      };
      const state5 = signalState({ count: 4 });
      const sync5 = withAsyncStorageSync(state5, {
        key: 'k:async-reject',
        storage: asyncAdapter,
        version: 1,
        migrate: async () => {
          throw asyncMigError;
        },
        onError,
      });

      await vi.waitFor(() => {
        expect(sync5.isHydrated()).toBe(true);
      });
      expect(state5.count()).toBe(4);
      expect(onError).toHaveBeenLastCalledWith(asyncMigError, 'migrate');

      // 6. Async migrate passed to sync withStorageSync is rejected safely
      onError.mockClear();
      const syncWithAsyncMigMem = createMemoryStorage({
        'k:sync-async-mig': JSON.stringify({ state: { count: 5 }, version: 0 }),
      });
      const state6 = signalState({ count: 6 });
      TestBed.runInInjectionContext(() =>
        withStorageSync(state6, {
          key: 'k:sync-async-mig',
          storage: syncWithAsyncMigMem.adapter,
          version: 1,
          migrate: (async () => ({ count: 99 })) as unknown as (
            persisted: unknown,
            version: number,
          ) => { count: number },
          onError,
        }),
      );
      expect(state6.count()).toBe(6);
      expect(onError).toHaveBeenLastCalledWith(expect.any(TypeError), 'migrate');
    });
  });

  it('applies custom merge and deepMergeState to preserve nested defaults during hydration', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const mem = createMemoryStorage({
      'app:nested': JSON.stringify({
        filters: { query: 'signals' },
      }),
    });

    TestBed.runInInjectionContext(() => {
      const state = signalState({
        theme: 'light',
        filters: { query: '', pageSize: 25, sort: 'asc' },
      });

      withStorageSync(state, {
        key: 'app:nested',
        storage: mem.adapter,
        merge: deepMergeState,
      });

      expect(state()).toEqual({
        theme: 'light',
        filters: { query: 'signals', pageSize: 25, sort: 'asc' },
      });

      // Custom merge function
      const customMem = createMemoryStorage({
        'app:custom-merge': JSON.stringify({ count: 10 }),
      });
      const state2 = signalState({ count: 5, label: 'init' });
      withStorageSync(state2, {
        key: 'app:custom-merge',
        storage: customMem.adapter,
        merge: (persisted, current) => ({
          ...current,
          count: current.count + ((persisted as { count?: number }).count ?? 0),
        }),
      });
      expect(state2()).toEqual({ count: 15, label: 'init' });
    });
  });

  it('tracks isHydrated reactively for sync, async, skipHydration, and SSR', async () => {
    // 1. Browser: sync, skipHydration, and async
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const syncMem = createMemoryStorage({
      'app:hyd-sync': JSON.stringify({ count: 7 }),
    });

    let resolveAsync!: (value: string | null) => void;
    const deferredAdapter: AsyncStateStorageAdapter = {
      getItem: () =>
        new Promise<string | null>((resolve) => {
          resolveAsync = resolve;
        }),
      setItem: vi.fn(async () => {}),
    };

    await TestBed.runInInjectionContext(async () => {
      // Sync hydration sets isHydrated immediately
      const syncState = signalState({ count: 0 });
      const syncRef = withStorageSync(syncState, {
        key: 'app:hyd-sync',
        storage: syncMem.adapter,
      });
      expect(syncRef.isHydrated()).toBe(true);
      expect(syncState.count()).toBe(7);

      // skipHydration keeps isHydrated false until manual hydrate()
      const deferredState = signalState({ count: 0 });
      const skippedRef = withStorageSync(deferredState, {
        key: 'app:hyd-sync',
        storage: syncMem.adapter,
        skipHydration: true,
      });
      expect(skippedRef.isHydrated()).toBe(false);
      expect(deferredState.count()).toBe(0);

      expect(skippedRef.hydrate()).toBe(true);
      expect(skippedRef.isHydrated()).toBe(true);
      expect(deferredState.count()).toBe(7);

      // Async hydration transitions isHydrated from false to true and updates computed()
      const asyncState = signalState({ theme: 'light' });
      const asyncRef = withAsyncStorageSync(asyncState, {
        key: 'app:hyd-async',
        storage: deferredAdapter,
      });
      const statusLabel = computed(() => (asyncRef.isHydrated() ? asyncState.theme() : 'loading'));

      expect(asyncRef.isHydrated()).toBe(false);
      expect(statusLabel()).toBe('loading');

      // Flushing effects before initial async hydration completes must not overwrite storage
      TestBed.tick();
      expect(deferredAdapter.setItem).not.toHaveBeenCalled();

      resolveAsync(JSON.stringify({ theme: 'dark' }));
      await vi.waitFor(() => {
        expect(asyncRef.isHydrated()).toBe(true);
      });
      expect(statusLabel()).toBe('dark');
      TestBed.tick();
      expect(deferredAdapter.setItem).not.toHaveBeenCalled();
    });

    // 2. SSR: isHydrated stays false on both NOOP refs
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const serverInjector = TestBed.inject(EnvironmentInjector);
    runInInjectionContext(serverInjector, () => {
      const ssrSyncState = signalState({ theme: 'light' });
      const ssrSync = withStorageSync(ssrSyncState, {
        key: 'app:ssr-hyd',
        storage: syncMem.adapter,
      });
      expect(ssrSync.isHydrated()).toBe(false);

      const ssrAsyncState = signalState({ theme: 'light' });
      const ssrAsync = withAsyncStorageSync(ssrAsyncState, {
        key: 'app:ssr-async-hyd',
        storage: deferredAdapter,
      });
      expect(ssrAsync.isHydrated()).toBe(false);
    });
  });

  it('invokes onRehydrateStorage before hydration and passes final state or error to returned listener', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    await TestBed.runInInjectionContext(async () => {
      // 1. Success with stored data
      const callOrder: string[] = [];
      const listener1 = vi.fn((s, err) => {
        callOrder.push('after');
        expect(err).toBeUndefined();
        expect(s).toEqual({ theme: 'dark' });
      });
      const mem1 = createMemoryStorage({
        'app:rehyd-ok': JSON.stringify({ theme: 'dark' }),
      });
      const state1 = signalState({ theme: 'light' });
      withStorageSync(state1, {
        key: 'app:rehyd-ok',
        storage: mem1.adapter,
        onRehydrateStorage: (initial) => {
          callOrder.push('before');
          expect(initial).toEqual({ theme: 'light' });
          return listener1;
        },
      });
      expect(callOrder).toEqual(['before', 'after']);
      expect(listener1).toHaveBeenCalledTimes(1);

      // 2. Empty storage still invokes listener with current state and undefined error
      const listener2 = vi.fn();
      const emptyMem = createMemoryStorage();
      const state2 = signalState({ theme: 'light' });
      const sync2 = withStorageSync(state2, {
        key: 'app:rehyd-empty',
        storage: emptyMem.adapter,
        onRehydrateStorage: () => listener2,
      });
      expect(sync2.isHydrated()).toBe(true);
      expect(listener2).toHaveBeenCalledWith({ theme: 'light' }, undefined);

      // 3. Read failure passes error to listener
      const readError = new Error('StorageReadBroken');
      const listener3 = vi.fn();
      const failingAdapter: AsyncStateStorageAdapter = {
        getItem: async () => {
          throw readError;
        },
        setItem: async () => {},
      };
      const state3 = signalState({ theme: 'light' });
      const sync3 = withAsyncStorageSync(state3, {
        key: 'app:rehyd-fail',
        storage: failingAdapter,
        onRehydrateStorage: () => listener3,
      });
      await vi.waitFor(() => {
        expect(sync3.isHydrated()).toBe(true);
      });
      expect(listener3).toHaveBeenCalledWith(undefined, readError);

      // 4. Migration failure passes error to listener
      const migErr = new Error('MigFailed');
      const listener4 = vi.fn();
      const migMem = createMemoryStorage({
        'app:rehyd-mig-fail': JSON.stringify({ state: { count: 1 }, version: 0 }),
      });
      const state4 = signalState({ count: 0 });
      TestBed.runInInjectionContext(() =>
        withStorageSync(state4, {
          key: 'app:rehyd-mig-fail',
          storage: migMem.adapter,
          version: 1,
          migrate: () => {
            throw migErr;
          },
          onRehydrateStorage: () => listener4,
        }),
      );
      expect(state4.count()).toBe(0);
      expect(listener4).toHaveBeenCalledWith(undefined, migErr);
    });
  });

  it('keeps isHydrated consistent across concurrent hydrate() calls and destroy()', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const resolvers: Array<(value: string | null) => void> = [];
    const adapter: AsyncStateStorageAdapter = {
      getItem: () =>
        new Promise<string | null>((resolve) => {
          resolvers.push(resolve);
        }),
      setItem: vi.fn(async () => {}),
    };

    const listener = vi.fn();
    const state = signalState({ theme: 'light' });
    const sync = TestBed.runInInjectionContext(() =>
      withAsyncStorageSync(state, {
        key: 'app:concurrent',
        storage: adapter,
        onRehydrateStorage: () => listener,
      }),
    );

    // Start a second hydrate() while the first is still pending
    const secondHydrate = sync.hydrate();
    expect(resolvers).toHaveLength(2);
    expect(sync.isHydrated()).toBe(false);

    // First (stale) hydration resolves — must NOT overwrite state or flip isHydrated
    resolvers[0](JSON.stringify({ theme: 'stale' }));
    await Promise.resolve();
    await Promise.resolve();
    expect(state.theme()).toBe('light');
    expect(sync.isHydrated()).toBe(false);
    expect(listener).not.toHaveBeenCalled();

    // Second (latest) hydration resolves — applies state and flips isHydrated
    resolvers[1](JSON.stringify({ theme: 'fresh' }));
    await expect(secondHydrate).resolves.toBe(true);
    expect(state.theme()).toBe('fresh');
    expect(sync.isHydrated()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith({ theme: 'fresh' }, undefined);
  });

  it('wraps custom-serialized versioned state in { __ahVersion, data } and passes Partial<T> to serialize/deserialize in sync and async modes', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    interface TypedPrefs {
      theme: 'light' | 'dark';
      count: number;
    }

    const encode = vi.fn((partial: Partial<TypedPrefs>): string => {
      // Directly access typed fields on Partial<T> — would fail if passed { state, version }
      return `v_custom:${partial.theme ?? 'none'}:${partial.count ?? -1}`;
    });

    const decode = vi.fn((raw: string): Partial<TypedPrefs> => {
      if (!raw.startsWith('v_custom:')) {
        throw new Error(`Unexpected raw format: ${raw}`);
      }
      const [, theme, countStr] = raw.split(':');
      return {
        theme: theme as 'light' | 'dark',
        count: Number(countStr),
      };
    });

    await TestBed.runInInjectionContext(async () => {
      // 1. Synchronous withStorageSync: persist, hydrate, and migrate v1 -> v2
      const mem = createMemoryStorage({
        'app:custom-sync': JSON.stringify({
          __ahVersion: 1,
          data: 'v_custom:dark:4',
        }),
      });

      const migrateSync = vi.fn((persisted: unknown, fromVersion: number): Partial<TypedPrefs> => {
        const prev = persisted as Partial<TypedPrefs>;
        if (fromVersion === 1) {
          return { theme: prev.theme ?? 'light', count: (prev.count ?? 0) * 10 };
        }
        return prev;
      });

      const syncState = signalState<TypedPrefs>({ theme: 'light', count: 0 });
      const syncRef = withStorageSync(syncState, {
        key: 'app:custom-sync',
        storage: mem.adapter,
        version: 2,
        serialize: encode,
        deserialize: decode,
        migrate: migrateSync,
      });

      expect(decode).toHaveBeenCalledWith('v_custom:dark:4');
      expect(migrateSync).toHaveBeenCalledWith({ theme: 'dark', count: 4 }, 1);
      expect(syncState()).toEqual({ theme: 'dark', count: 40 });
      expect(syncRef.isHydrated()).toBe(true);
      expect(encode).toHaveBeenCalledWith({ theme: 'dark', count: 40 });
      expect(mem.store.get('app:custom-sync')).toBe(
        JSON.stringify({
          __ahVersion: 2,
          data: 'v_custom:dark:40',
        }),
      );

      // Subsequent patchState persists using { __ahVersion, data } with Partial<T> passed to serialize
      encode.mockClear();
      patchState(syncState, { count: 41 });
      TestBed.tick();
      expect(encode).toHaveBeenCalledWith({ theme: 'dark', count: 41 });
      expect(mem.store.get('app:custom-sync')).toBe(
        JSON.stringify({
          __ahVersion: 2,
          data: 'v_custom:dark:41',
        }),
      );

      // Re-hydrating at the same version skips migrate and passes only envelope.data to deserialize
      decode.mockClear();
      migrateSync.mockClear();
      const syncState2 = signalState<TypedPrefs>({ theme: 'light', count: 0 });
      withStorageSync(syncState2, {
        key: 'app:custom-sync',
        storage: mem.adapter,
        version: 2,
        serialize: encode,
        deserialize: decode,
        migrate: migrateSync,
      });
      expect(decode).toHaveBeenCalledWith('v_custom:dark:41');
      expect(migrateSync).not.toHaveBeenCalled();
      expect(syncState2()).toEqual({ theme: 'dark', count: 41 });

      // 2. Asynchronous withAsyncStorageSync with AsyncStateStorageAdapter + async migrate
      encode.mockClear();
      decode.mockClear();
      const asyncStore = new Map<string, string>([
        [
          'app:custom-async',
          JSON.stringify({
            __ahVersion: 1,
            data: 'v_custom:light:7',
          }),
        ],
      ]);
      const asyncAdapter: AsyncStateStorageAdapter = {
        getItem: vi.fn(async (k: string) => asyncStore.get(k) ?? null),
        setItem: vi.fn(async (k: string, v: string) => {
          asyncStore.set(k, v);
        }),
      };
      const migrateAsync = vi.fn(
        async (persisted: unknown, fromVersion: number): Promise<Partial<TypedPrefs>> => {
          await Promise.resolve();
          const prev = persisted as Partial<TypedPrefs>;
          return fromVersion === 1 ? { theme: 'dark', count: (prev.count ?? 0) + 100 } : prev;
        },
      );

      const asyncState = signalState<TypedPrefs>({ theme: 'light', count: 0 });
      const asyncRef = withAsyncStorageSync(asyncState, {
        key: 'app:custom-async',
        storage: asyncAdapter,
        version: 2,
        serialize: encode,
        deserialize: decode,
        migrate: migrateAsync,
      });

      await vi.waitFor(() => {
        expect(asyncRef.isHydrated()).toBe(true);
      });
      expect(decode).toHaveBeenCalledWith('v_custom:light:7');
      expect(migrateAsync).toHaveBeenCalledWith({ theme: 'light', count: 7 }, 1);
      expect(asyncState()).toEqual({ theme: 'dark', count: 107 });
      expect(encode).toHaveBeenCalledWith({ theme: 'dark', count: 107 });
      expect(asyncStore.get('app:custom-async')).toBe(
        JSON.stringify({
          __ahVersion: 2,
          data: 'v_custom:dark:107',
        }),
      );

      // 3. Asynchronous withAsyncStorageSync with StateStorageTransport
      encode.mockClear();
      decode.mockClear();
      const transportStore = new Map<string, unknown>([
        [
          'app:custom-transport',
          JSON.stringify({
            __ahVersion: 2,
            data: 'v_custom:dark:99',
          }),
        ],
      ]);
      const transport: StateStorageTransport = {
        read: vi.fn(async (k: string) => transportStore.get(k)),
        write: vi.fn(async (k: string, v: unknown) => {
          transportStore.set(k, v);
        }),
      };

      const transportState = signalState<TypedPrefs>({ theme: 'light', count: 0 });
      const transportRef = TestBed.runInInjectionContext(() =>
        withAsyncStorageSync(transportState, {
          key: 'app:custom-transport',
          storage: transport,
          version: 2,
          serialize: encode,
          deserialize: decode,
        }),
      );

      await vi.waitFor(() => {
        expect(transportRef.isHydrated()).toBe(true);
      });
      expect(decode).toHaveBeenCalledWith('v_custom:dark:99');
      expect(transportState()).toEqual({ theme: 'dark', count: 99 });

      patchState(transportState, { count: 100 });
      TestBed.tick();
      await vi.waitFor(() => {
        expect(transport.write).toHaveBeenCalledTimes(1);
      });
      expect(transportStore.get('app:custom-transport')).toBe(
        JSON.stringify({
          __ahVersion: 2,
          data: 'v_custom:dark:100',
        }),
      );
    });
  });

  it('hydrates legacy unversioned custom-serialized strings as version 0 and upgrades into { __ahVersion, data }', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    interface AppSettings {
      theme: 'light' | 'dark';
      fontSize: number;
    }

    // Legacy non-JSON custom format stored before `version` was enabled
    const mem = createMemoryStorage({
      'app:legacy-custom': 'legacy|dark|14',
    });

    const serialize = vi.fn(
      (state: Partial<AppSettings>) => `v1|${state.theme ?? 'light'}|${state.fontSize ?? 12}`,
    );
    const deserialize = vi.fn((raw: string): Partial<AppSettings> => {
      const parts = raw.split('|');
      return {
        theme: parts[1] as 'light' | 'dark',
        fontSize: Number(parts[2]),
      };
    });
    const migrate = vi.fn((persisted: unknown, fromVersion: number): Partial<AppSettings> => {
      const prev = persisted as Partial<AppSettings>;
      if (fromVersion === 0) {
        return {
          theme: prev.theme ?? 'light',
          fontSize: (prev.fontSize ?? 12) + 2,
        };
      }
      return prev;
    });

    TestBed.runInInjectionContext(() => {
      const state = signalState<AppSettings>({ theme: 'light', fontSize: 12 });
      const sync = withStorageSync(state, {
        key: 'app:legacy-custom',
        storage: mem.adapter,
        version: 1,
        serialize,
        deserialize,
        migrate,
      });

      expect(deserialize).toHaveBeenCalledWith('legacy|dark|14');
      expect(migrate).toHaveBeenCalledWith({ theme: 'dark', fontSize: 14 }, 0);
      expect(state()).toEqual({ theme: 'dark', fontSize: 16 });
      expect(sync.isHydrated()).toBe(true);
      expect(serialize).toHaveBeenCalledWith({ theme: 'dark', fontSize: 16 });
      expect(mem.store.get('app:legacy-custom')).toBe(
        JSON.stringify({
          __ahVersion: 1,
          data: 'v1|dark|16',
        }),
      );
    });
  });

  it('catches synchronous throws in onRehydrateStorage, settles isHydrated, reports onError, and keeps auto-persistence working', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    await TestBed.runInInjectionContext(async () => {
      // 1. Synchronous withStorageSync
      const syncHookError = new Error('SyncOnRehydrateBoom');
      const syncOnError = vi.fn();
      const mem = createMemoryStorage({
        'app:hook-throw-sync': JSON.stringify({ count: 5 }),
      });
      const syncState = signalState({ count: 0 });

      const syncRef = withStorageSync(syncState, {
        key: 'app:hook-throw-sync',
        storage: mem.adapter,
        onRehydrateStorage: () => {
          throw syncHookError;
        },
        onError: syncOnError,
      });

      expect(syncOnError).toHaveBeenCalledWith(syncHookError, 'read');
      expect(syncRef.isHydrated()).toBe(true);
      expect(syncState.count()).toBe(0);

      // Subsequent patchState must still persist because isHydrated() settled to true
      mem.setItem.mockClear();
      patchState(syncState, { count: 42 });
      TestBed.tick();
      expect(mem.setItem).toHaveBeenCalledTimes(1);
      expect(mem.store.get('app:hook-throw-sync')).toBe(JSON.stringify({ count: 42 }));

      // Calling hydrate() manually also returns false instead of throwing
      syncOnError.mockClear();
      expect(syncRef.hydrate()).toBe(false);
      expect(syncOnError).toHaveBeenCalledWith(syncHookError, 'read');
      expect(syncRef.isHydrated()).toBe(true);

      // 2. Asynchronous withAsyncStorageSync
      const asyncHookError = new Error('AsyncOnRehydrateBoom');
      const asyncOnError = vi.fn();
      const asyncStore = new Map<string, string>();
      const asyncAdapter: AsyncStateStorageAdapter = {
        getItem: vi.fn(async (k: string) => asyncStore.get(k) ?? null),
        setItem: vi.fn(async (k: string, v: string) => {
          asyncStore.set(k, v);
        }),
      };
      const asyncState = signalState({ count: 1 });

      const asyncRef = withAsyncStorageSync(asyncState, {
        key: 'app:hook-throw-async',
        storage: asyncAdapter,
        onRehydrateStorage: () => {
          throw asyncHookError;
        },
        onError: asyncOnError,
      });

      expect(asyncOnError).toHaveBeenCalledWith(asyncHookError, 'read');
      expect(asyncRef.isHydrated()).toBe(true);

      // Manual async hydrate() resolves to false rather than throwing or rejecting
      asyncOnError.mockClear();
      await expect(asyncRef.hydrate()).resolves.toBe(false);
      expect(asyncOnError).toHaveBeenCalledWith(asyncHookError, 'read');
      expect(asyncRef.isHydrated()).toBe(true);

      // Subsequent patchState persists normally
      patchState(asyncState, { count: 99 });
      TestBed.tick();
      await vi.waitFor(() => {
        expect(asyncAdapter.setItem).toHaveBeenCalledTimes(1);
      });
      expect(asyncStore.get('app:hook-throw-async')).toBe(JSON.stringify({ count: 99 }));
    });
  });

  it('catches throws in the post-rehydration listener in sync and async modes without unhandled rejections', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    await TestBed.runInInjectionContext(async () => {
      // 1. Sync success path: listener throws
      const syncListenerError = new Error('SyncListenerBoom');
      const syncOnError = vi.fn();
      const mem = createMemoryStorage({
        'app:listener-throw-sync': JSON.stringify({ theme: 'dark' }),
      });
      const syncState = signalState({ theme: 'light' });

      const syncRef = withStorageSync(syncState, {
        key: 'app:listener-throw-sync',
        storage: mem.adapter,
        onRehydrateStorage: () => () => {
          throw syncListenerError;
        },
        onError: syncOnError,
      });

      expect(syncState.theme()).toBe('dark');
      expect(syncRef.isHydrated()).toBe(true);
      expect(syncOnError).toHaveBeenCalledTimes(1);
      expect(syncOnError).toHaveBeenCalledWith(syncListenerError, 'read');

      // 2. Async success path: listener throws (must not cause unhandled rejection)
      const asyncListenerError = new Error('AsyncListenerBoom');
      const asyncOnError = vi.fn();
      const asyncAdapter: AsyncStateStorageAdapter = {
        getItem: async () => JSON.stringify({ theme: 'dark' }),
        setItem: vi.fn(async () => {}),
      };
      const asyncState = signalState({ theme: 'light' });

      const asyncRef = withAsyncStorageSync(asyncState, {
        key: 'app:listener-throw-async',
        storage: asyncAdapter,
        onRehydrateStorage: () => () => {
          throw asyncListenerError;
        },
        onError: asyncOnError,
      });

      await vi.waitFor(() => {
        expect(asyncRef.isHydrated()).toBe(true);
      });
      expect(asyncState.theme()).toBe('dark');
      expect(asyncOnError).toHaveBeenCalledTimes(1);
      expect(asyncOnError).toHaveBeenCalledWith(asyncListenerError, 'read');

      // Explicit hydrate() resolves cleanly to true
      asyncOnError.mockClear();
      patchState(asyncState, { theme: 'light' });
      await expect(asyncRef.hydrate()).resolves.toBe(true);
      expect(asyncRef.isHydrated()).toBe(true);
      expect(asyncOnError).toHaveBeenCalledWith(asyncListenerError, 'read');

      // 3. Async read error path: getItem rejects AND listener also throws
      const readError = new Error('AsyncReadFail');
      const errorListenerBoom = new Error('ErrorListenerBoom');
      const bothOnError = vi.fn();
      const failingAdapter: AsyncStateStorageAdapter = {
        getItem: async () => {
          throw readError;
        },
        setItem: async () => {},
      };
      const failState = signalState({ theme: 'light' });

      const failRef = TestBed.runInInjectionContext(() =>
        withAsyncStorageSync(failState, {
          key: 'app:listener-throw-on-err',
          storage: failingAdapter,
          onRehydrateStorage: () => () => {
            throw errorListenerBoom;
          },
          onError: bothOnError,
        }),
      );

      await vi.waitFor(() => {
        expect(failRef.isHydrated()).toBe(true);
      });
      expect(bothOnError).toHaveBeenNthCalledWith(1, readError, 'read');
      expect(bothOnError).toHaveBeenNthCalledWith(2, errorListenerBoom, 'read');
      await expect(failRef.hydrate()).resolves.toBe(false);
    });
  });

  describe('cross-tab synchronization', () => {
    it('updates signalState on matching window localStorage StorageEvent without echoing back to setItem', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      const storageKey = 'angular-helpers:state:cross-tab-ls';
      globalThis.localStorage.removeItem(storageKey);

      const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
      try {
        TestBed.runInInjectionContext(() => {
          const state = signalState({ theme: 'light', pageSize: 25 });
          const sync = withStorageSync(state, { key: storageKey });

          // Simulate another tab updating theme in localStorage
          window.dispatchEvent(
            new StorageEvent('storage', {
              key: storageKey,
              newValue: JSON.stringify({ theme: 'dark', pageSize: 25 }),
              storageArea: window.localStorage,
            }),
          );

          expect(state()).toEqual({ theme: 'dark', pageSize: 25 });

          // Flushing effects must not echo the incoming update back to storage
          TestBed.tick();
          expect(setItemSpy).not.toHaveBeenCalled();

          // Subsequent local edit preserves tab B's change and persists cleanly
          patchState(state, { pageSize: 50 });
          TestBed.tick();
          expect(setItemSpy).toHaveBeenCalledTimes(1);
          expect(setItemSpy).toHaveBeenCalledWith(
            storageKey,
            JSON.stringify({ theme: 'dark', pageSize: 50 }),
          );

          sync.destroy();
        });
      } finally {
        setItemSpy.mockRestore();
        globalThis.localStorage.removeItem(storageKey);
      }
    });

    it('synchronizes custom-serialized versioned { __ahVersion, data } envelopes across tabs without echoing', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      const storageKey = 'angular-helpers:state:cross-tab-custom-ver';
      globalThis.localStorage.removeItem(storageKey);

      const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
      try {
        TestBed.runInInjectionContext(() => {
          interface Prefs {
            theme: 'light' | 'dark';
            count: number;
          }
          const state = signalState<Prefs>({ theme: 'light', count: 0 });
          const encode = vi.fn(
            (s: Partial<Prefs>) => `custom:${s.theme ?? 'light'}:${s.count ?? 0}`,
          );
          const decode = vi.fn((raw: string): Partial<Prefs> => {
            const [, theme, count] = raw.split(':');
            return { theme: theme as 'light' | 'dark', count: Number(count) };
          });

          const sync = withStorageSync(state, {
            key: storageKey,
            version: 2,
            serialize: encode,
            deserialize: decode,
            migrate: (persisted, fromVersion) => {
              const prev = persisted as Partial<Prefs>;
              return fromVersion === 1
                ? { theme: prev.theme ?? 'light', count: (prev.count ?? 0) + 10 }
                : prev;
            },
          });

          window.dispatchEvent(
            new StorageEvent('storage', {
              key: storageKey,
              newValue: JSON.stringify({ __ahVersion: 1, data: 'custom:dark:5' }),
              storageArea: window.localStorage,
            }),
          );

          expect(decode).toHaveBeenCalledWith('custom:dark:5');
          expect(state()).toEqual({ theme: 'dark', count: 15 });
          expect(encode).toHaveBeenCalledWith({ theme: 'dark', count: 15 });

          TestBed.tick();
          expect(setItemSpy).not.toHaveBeenCalled();

          sync.destroy();
        });
      } finally {
        setItemSpy.mockRestore();
        globalThis.localStorage.removeItem(storageKey);
      }
    });

    it('ignores StorageEvent for a different key or different storageArea', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      const storageKey = 'angular-helpers:state:cross-tab-filter';
      globalThis.localStorage.removeItem(storageKey);

      try {
        TestBed.runInInjectionContext(() => {
          const state = signalState({ theme: 'light' });
          const sync = withStorageSync(state, { key: storageKey });

          // Different key on localStorage
          window.dispatchEvent(
            new StorageEvent('storage', {
              key: 'angular-helpers:state:other-key',
              newValue: JSON.stringify({ theme: 'dark' }),
              storageArea: window.localStorage,
            }),
          );
          expect(state.theme()).toBe('light');

          // Same key on sessionStorage (different storageArea)
          window.dispatchEvent(
            new StorageEvent('storage', {
              key: storageKey,
              newValue: JSON.stringify({ theme: 'contrast' }),
              storageArea: window.sessionStorage,
            }),
          );
          expect(state.theme()).toBe('light');

          sync.destroy();
        });
      } finally {
        globalThis.localStorage.removeItem(storageKey);
      }
    });

    it('resets deduplication state on external key removal (newValue: null) and clear (key: null) without writing back', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      const storageKey = 'angular-helpers:state:cross-tab-delete';
      globalThis.localStorage.removeItem(storageKey);

      const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
      try {
        TestBed.runInInjectionContext(() => {
          const state = signalState({ theme: 'light', ephemeral: 0 });
          const sync = withStorageSync(state, {
            key: storageKey,
            select: (s) => ({ theme: s.theme }),
          });

          patchState(state, { theme: 'dark' });
          TestBed.tick();
          expect(setItemSpy).toHaveBeenCalledTimes(1);
          setItemSpy.mockClear();

          // Unselected field mutation is deduplicated before external removal
          patchState(state, { ephemeral: 1 });
          TestBed.tick();
          expect(setItemSpy).not.toHaveBeenCalled();

          // External tab removes the key
          window.dispatchEvent(
            new StorageEvent('storage', {
              key: storageKey,
              newValue: null,
              storageArea: window.localStorage,
            }),
          );
          TestBed.tick();
          expect(state.theme()).toBe('dark');
          expect(setItemSpy).not.toHaveBeenCalled();

          // Next state change persists the same selected value because deduplication cache was reset
          patchState(state, { ephemeral: 2 });
          TestBed.tick();
          expect(setItemSpy).toHaveBeenCalledTimes(1);
          setItemSpy.mockClear();

          // External tab clears all localStorage (key: null)
          window.dispatchEvent(
            new StorageEvent('storage', {
              key: null,
              newValue: null,
              storageArea: window.localStorage,
            }),
          );
          TestBed.tick();
          expect(state.theme()).toBe('dark');
          expect(setItemSpy).not.toHaveBeenCalled();

          patchState(state, { ephemeral: 3 });
          TestBed.tick();
          expect(setItemSpy).toHaveBeenCalledTimes(1);

          sync.destroy();
        });
      } finally {
        setItemSpy.mockRestore();
        globalThis.localStorage.removeItem(storageKey);
      }
    });

    it('does not attach window storage listeners for sessionStorage or custom adapters without onChange', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      const addEventListenerSpy = vi.spyOn(window, 'addEventListener');
      try {
        TestBed.runInInjectionContext(() => {
          const sessionState = signalState({ theme: 'light' });
          const syncSession = withStorageSync(sessionState, {
            key: 'app:session-only',
            storage: window.sessionStorage,
          });

          const mem = createMemoryStorage();
          const memState = signalState({ theme: 'light' });
          const syncMem = withStorageSync(memState, {
            key: 'app:mem-only',
            storage: mem.adapter,
          });

          const storageCalls = addEventListenerSpy.mock.calls.filter(
            ([eventName]) => eventName === 'storage',
          );
          expect(storageCalls).toHaveLength(0);

          syncSession.destroy();
          syncMem.destroy();
        });
      } finally {
        addEventListenerSpy.mockRestore();
      }
    });

    it('subscribes once to StateStorageTransport.onChange, applies version/migrate/merge, and never echoes back to write', async () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      let onChangeCallback: ((value: unknown) => void) | undefined;
      const unsubscribe = vi.fn();
      const write = vi.fn(async () => {});
      const onChange = vi.fn((_key: string, cb: (value: unknown) => void) => {
        onChangeCallback = cb;
        return unsubscribe;
      });
      const transport: StateStorageTransport = {
        read: vi.fn(async () => undefined),
        write,
        delete: vi.fn(async () => {}),
        onChange,
      };

      const state = signalState({
        theme: 'light',
        filters: { query: '', pageSize: 25 },
        ephemeral: 0,
      });

      const sync = TestBed.runInInjectionContext(() =>
        withAsyncStorageSync(state, {
          key: 'app:transport-sync',
          storage: transport,
          select: (s) => ({ theme: s.theme, filters: s.filters }),
          version: 2,
          migrate: (persisted, fromVersion) => {
            if (fromVersion === 1) {
              const old = persisted as { search?: string };
              return { filters: { query: old.search ?? '' } } as Partial<typeof state>;
            }
            return persisted as Partial<typeof state>;
          },
          merge: deepMergeState,
        }),
      );

      await vi.waitFor(() => {
        expect(sync.isHydrated()).toBe(true);
      });

      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith('app:transport-sync', expect.any(Function));

      // Emit external v1 payload through transport.onChange
      onChangeCallback?.({ state: { search: 'signals' }, version: 1 });

      expect(state()).toEqual({
        theme: 'light',
        filters: { query: 'signals', pageSize: 25 },
        ephemeral: 0,
      });

      // Must never echo incoming values back to transport.write
      TestBed.tick();
      expect(write).not.toHaveBeenCalled();

      // Local write persists normally
      patchState(state, { theme: 'dark' });
      TestBed.tick();
      await vi.waitFor(() => {
        expect(write).toHaveBeenCalledTimes(1);
      });
      write.mockClear();

      // External deletion via onChange(undefined) resets deduplication without calling write
      onChangeCallback?.(undefined);
      TestBed.tick();
      expect(write).not.toHaveBeenCalled();
      expect(state.theme()).toBe('dark');

      patchState(state, { ephemeral: 1 });
      TestBed.tick();
      await vi.waitFor(() => {
        expect(write).toHaveBeenCalledTimes(1);
      });

      sync.destroy();
      expect(unsubscribe).toHaveBeenCalledTimes(1);
    });

    it('guards async external migrations with a monotonic sequence token so stale updates cannot overwrite newer updates', async () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      let onChangeCallback: ((value: unknown) => void) | undefined;
      const write = vi.fn(async () => {});
      const transport: StateStorageTransport = {
        read: vi.fn(async () => undefined),
        write,
        onChange: (_key, cb) => {
          onChangeCallback = cb;
          return () => {};
        },
      };

      const resolvers: Array<(value: { label: string }) => void> = [];
      const state = signalState({ label: 'initial' });
      const sync = TestBed.runInInjectionContext(() =>
        withAsyncStorageSync(state, {
          key: 'app:async-ext-seq',
          storage: transport,
          version: 2,
          migrate: () =>
            new Promise<{ label: string }>((resolve) => {
              resolvers.push(resolve);
            }),
        }),
      );

      await vi.waitFor(() => {
        expect(sync.isHydrated()).toBe(true);
      });

      // Trigger external update #1 (slow) and #2 (fast)
      onChangeCallback?.({ state: { oldLabel: 'first' }, version: 1 });
      onChangeCallback?.({ state: { oldLabel: 'second' }, version: 1 });
      expect(resolvers).toHaveLength(2);

      // Update #2 resolves first
      resolvers[1]({ label: 'second' });
      await vi.waitFor(() => {
        expect(state.label()).toBe('second');
      });

      // Stale update #1 resolves later — must NOT overwrite 'second'
      resolvers[0]({ label: 'stale-first' });
      await Promise.resolve();
      await Promise.resolve();
      expect(state.label()).toBe('second');

      // Update #3 starts, then external deletion arrives before #3 settles
      onChangeCallback?.({ state: { oldLabel: 'third' }, version: 1 });
      expect(resolvers).toHaveLength(3);
      onChangeCallback?.(undefined);

      resolvers[2]({ label: 'stale-third' });
      await Promise.resolve();
      await Promise.resolve();
      expect(state.label()).toBe('second');

      TestBed.tick();
      expect(write).not.toHaveBeenCalled();
      sync.destroy();
    });

    it('disables window storage listener and transport.onChange when crossTabSync is false', async () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      const storageKey = 'angular-helpers:state:cross-tab-disabled';
      const addEventListenerSpy = vi.spyOn(window, 'addEventListener');
      const onChange = vi.fn(() => () => {});
      const transport: StateStorageTransport = {
        read: vi.fn(async () => undefined),
        write: vi.fn(async () => {}),
        onChange,
      };

      try {
        await TestBed.runInInjectionContext(async () => {
          const lsState = signalState({ theme: 'light' });
          const syncLs = withStorageSync(lsState, {
            key: storageKey,
            crossTabSync: false,
          });

          const storageListenerCalls = addEventListenerSpy.mock.calls.filter(
            ([eventName]) => eventName === 'storage',
          );
          expect(storageListenerCalls).toHaveLength(0);

          window.dispatchEvent(
            new StorageEvent('storage', {
              key: storageKey,
              newValue: JSON.stringify({ theme: 'dark' }),
              storageArea: window.localStorage,
            }),
          );
          expect(lsState.theme()).toBe('light');

          const transportState = signalState({ theme: 'light' });
          const syncTransport = withAsyncStorageSync(transportState, {
            key: 'app:transport-disabled',
            storage: transport,
            crossTabSync: false,
          });
          await vi.waitFor(() => {
            expect(syncTransport.isHydrated()).toBe(true);
          });
          expect(onChange).not.toHaveBeenCalled();

          syncLs.destroy();
          syncTransport.destroy();
        });
      } finally {
        addEventListenerSpy.mockRestore();
      }
    });

    it('detaches window listener and unsubscribes transport.onChange on syncRef.destroy() and injector destruction', async () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      const parent = TestBed.inject(EnvironmentInjector);

      // 1. Explicit syncRef.destroy()
      const storageKey1 = 'angular-helpers:state:destroy-manual';
      let transportCb1: ((value: unknown) => void) | undefined;
      const unsub1 = vi.fn();
      const transport1: StateStorageTransport = {
        read: vi.fn(async () => undefined),
        write: vi.fn(async () => {}),
        onChange: (_key, cb) => {
          transportCb1 = cb;
          return unsub1;
        },
      };

      const state1 = signalState({ theme: 'light' });
      const state2 = signalState({ theme: 'light' });
      const [sync1, sync2] = TestBed.runInInjectionContext(() => [
        withStorageSync(state1, { key: storageKey1 }),
        withAsyncStorageSync(state2, { key: 'app:destroy-transport', storage: transport1 }),
      ]);

      await vi.waitFor(() => {
        expect(sync2.isHydrated()).toBe(true);
      });

      sync1.destroy();
      sync2.destroy();
      sync2.destroy(); // Idempotent
      expect(unsub1).toHaveBeenCalledTimes(1);

      window.dispatchEvent(
        new StorageEvent('storage', {
          key: storageKey1,
          newValue: JSON.stringify({ theme: 'dark' }),
          storageArea: window.localStorage,
        }),
      );
      transportCb1?.({ theme: 'dark' });
      expect(state1.theme()).toBe('light');
      expect(state2.theme()).toBe('light');

      // 2. Angular injection context (DestroyRef) destruction
      const child = createEnvironmentInjector([], parent);
      const storageKey2 = 'angular-helpers:state:destroy-ctx';
      let transportCb2: ((value: unknown) => void) | undefined;
      const unsub2 = vi.fn();
      const transport2: StateStorageTransport = {
        read: vi.fn(async () => undefined),
        write: vi.fn(async () => {}),
        onChange: (_key, cb) => {
          transportCb2 = cb;
          return unsub2;
        },
      };

      const state3 = signalState({ theme: 'light' });
      const state4 = signalState({ theme: 'light' });
      withStorageSync(state3, { key: storageKey2, injector: child });
      const sync4 = withAsyncStorageSync(state4, {
        key: 'app:destroy-ctx-transport',
        storage: transport2,
        injector: child,
      });
      await vi.waitFor(() => {
        expect(sync4.isHydrated()).toBe(true);
      });

      child.destroy();
      expect(unsub2).toHaveBeenCalledTimes(1);

      window.dispatchEvent(
        new StorageEvent('storage', {
          key: storageKey2,
          newValue: JSON.stringify({ theme: 'dark' }),
          storageArea: window.localStorage,
        }),
      );
      transportCb2?.({ theme: 'dark' });
      expect(state3.theme()).toBe('light');
      expect(state4.theme()).toBe('light');
    });

    it('reports malformed external payloads, migration errors, and merge errors to onError without mutating state', async () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      const onError = vi.fn();
      const storageKey = 'angular-helpers:state:cross-tab-errors';

      await TestBed.runInInjectionContext(async () => {
        // 1. Malformed JSON and non-plain-object on localStorage StorageEvent
        const state1 = signalState({ count: 1 });
        const sync1 = withStorageSync(state1, { key: storageKey, onError });

        window.dispatchEvent(
          new StorageEvent('storage', {
            key: storageKey,
            newValue: '{not-valid-json',
            storageArea: window.localStorage,
          }),
        );
        expect(state1.count()).toBe(1);
        expect(onError).toHaveBeenLastCalledWith(expect.any(SyntaxError), 'read');

        onError.mockClear();
        window.dispatchEvent(
          new StorageEvent('storage', {
            key: storageKey,
            newValue: '[1,2,3]',
            storageArea: window.localStorage,
          }),
        );
        expect(state1.count()).toBe(1);
        expect(onError).toHaveBeenLastCalledWith(expect.any(TypeError), 'read');
        sync1.destroy();

        // 2. Version mismatch, missing migrate, and rejected async migrate on transport.onChange
        let transportCb: ((value: unknown) => void) | undefined;
        const transport: StateStorageTransport = {
          read: vi.fn(async () => undefined),
          write: vi.fn(async () => {}),
          onChange: (_key, cb) => {
            transportCb = cb;
            return () => {};
          },
        };

        const migError = new Error('ExternalMigFailed');
        const state2 = signalState({ count: 2 });
        const sync2 = withAsyncStorageSync(state2, {
          key: 'app:ext-mig-err',
          storage: transport,
          version: 2,
          migrate: async () => {
            throw migError;
          },
          onError,
        });
        await vi.waitFor(() => {
          expect(sync2.isHydrated()).toBe(true);
        });

        // Newer version
        onError.mockClear();
        transportCb?.({ state: { count: 99 }, version: 5 });
        expect(state2.count()).toBe(2);
        expect(onError).toHaveBeenLastCalledWith(expect.any(Error), 'migrate');

        // Rejected async migrate
        onError.mockClear();
        transportCb?.({ state: { count: 10 }, version: 1 });
        await vi.waitFor(() => {
          expect(onError).toHaveBeenCalledWith(migError, 'migrate');
        });
        expect(state2.count()).toBe(2);
        sync2.destroy();

        // 3. Throwing merge on external update
        onError.mockClear();
        const mergeError = new Error('MergeBoom');
        const state3 = signalState({ count: 3 });
        const sync3 = TestBed.runInInjectionContext(() =>
          withStorageSync(state3, {
            key: storageKey,
            merge: () => {
              throw mergeError;
            },
            onError,
          }),
        );

        window.dispatchEvent(
          new StorageEvent('storage', {
            key: storageKey,
            newValue: JSON.stringify({ count: 42 }),
            storageArea: window.localStorage,
          }),
        );
        expect(state3.count()).toBe(3);
        expect(onError).toHaveBeenLastCalledWith(mergeError, 'read');
        sync3.destroy();
      });
    });

    it('is a safe no-op under SSR without registering window listeners or calling transport.onChange', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      const addEventListenerSpy = vi.spyOn(window, 'addEventListener');
      const onChange = vi.fn(() => () => {});
      const transport: StateStorageTransport = {
        read: vi.fn(async () => undefined),
        write: vi.fn(async () => {}),
        onChange,
      };

      try {
        const serverInjector = TestBed.inject(EnvironmentInjector);
        runInInjectionContext(serverInjector, () => {
          const state1 = signalState({ theme: 'light' });
          const sync1 = withStorageSync(state1, { key: 'app:ssr-ls' });
          expect(sync1.isHydrated()).toBe(false);

          const state2 = signalState({ theme: 'light' });
          const sync2 = withAsyncStorageSync(state2, {
            key: 'app:ssr-transport',
            storage: transport,
          });
          expect(sync2.isHydrated()).toBe(false);
        });

        const storageListenerCalls = addEventListenerSpy.mock.calls.filter(
          ([eventName]) => eventName === 'storage',
        );
        expect(storageListenerCalls).toHaveLength(0);
        expect(onChange).not.toHaveBeenCalled();
      } finally {
        addEventListenerSpy.mockRestore();
      }
    });
  });
});
