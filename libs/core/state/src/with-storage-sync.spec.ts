import {
  createEnvironmentInjector,
  EnvironmentInjector,
  PLATFORM_ID,
  runInInjectionContext,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { patchState, signalState, type StateStorageAdapter, withStorageSync } from './index';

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
      TestBed.flushEffects();
      expect(mem.setItem).not.toHaveBeenCalled();

      // Updating state triggers automatic persistence
      patchState(state, { pageSize: 50 });
      TestBed.flushEffects();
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
      TestBed.flushEffects();
      expect(mem.setItem).toHaveBeenCalledTimes(1);
      expect(mem.setItem).toHaveBeenCalledWith('app:custom', 'theme=contrast');

      // Updating unselected field does not trigger another setItem because serialized payload is identical
      patchState(state, { ephemeralCounter: 1 });
      TestBed.flushEffects();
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
      TestBed.flushEffects();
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
    TestBed.flushEffects();
    expect(mem.setItem).toHaveBeenCalledTimes(1);

    child.destroy();
    patchState(state, { count: 2 });
    TestBed.flushEffects();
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
        TestBed.flushEffects();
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
      TestBed.flushEffects();
      expect(mem.setItem).not.toHaveBeenCalled();

      // Ref methods are safe no-ops
      expect(sync.hydrate()).toBe(false);
      expect(sync.persist()).toBe(false);
      expect(() => sync.clear()).not.toThrow();
      expect(() => sync.destroy()).not.toThrow();
      expect(mem.removeItem).not.toHaveBeenCalled();
    });
  });
});
