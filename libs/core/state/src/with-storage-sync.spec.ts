import {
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
  patchState,
  signalState,
  type StateStorageAdapter,
  type StateStorageTransport,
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
