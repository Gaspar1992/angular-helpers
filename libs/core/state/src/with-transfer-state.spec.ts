import { EnvironmentInjector, makeStateKey, PLATFORM_ID, TransferState } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { deepMergeState } from './deep-merge-state';
import { getState } from './get-state';
import { patchState } from './patch-state';
import { signalState } from './signal-state';
import {
  type AsyncStateStorageAdapter,
  type StateStorageAdapter,
  withAsyncStorageSync,
  withStorageSync,
} from './with-storage-sync';
import { withTransferState } from './with-transfer-state';

function createMemoryStorage(initial: Record<string, string> = {}): StateStorageAdapter {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

function createAsyncMemoryStorage(initial: Record<string, string> = {}): AsyncStateStorageAdapter {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem: async (key) => store.get(key) ?? null,
    setItem: async (key, value) => {
      store.set(key, value);
    },
    removeItem: async (key) => {
      store.delete(key);
    },
  };
}

describe('withTransferState', () => {
  it('should throw when called outside an injection context without an injector', () => {
    const state = signalState({ count: 0 });
    expect(() => withTransferState(state, 'app:state')).toThrow(/withTransferState/);
  });

  it('should serialize full state on the server and keep it synchronized after patchState', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const transferState = TestBed.inject(TransferState);
    const state = signalState({ count: 1, label: 'initial' });

    const ref = TestBed.runInInjectionContext(() => withTransferState(state, 'app:counter'));

    const stateKey = makeStateKey<{ count: number; label: string }>('app:counter');
    expect(ref.isHydrated()).toBe(false);
    expect(transferState.hasKey(stateKey)).toBe(true);
    expect(transferState.get(stateKey, null)).toEqual({ count: 1, label: 'initial' });

    patchState(state, { count: 5 });
    TestBed.tick();
    expect(transferState.get(stateKey, null)).toEqual({ count: 5, label: 'initial' });

    ref.destroy();
    patchState(state, { count: 99 });
    TestBed.tick();
    expect(transferState.get(stateKey, null)).toEqual({ count: 5, label: 'initial' });
  });

  it('should transfer only selected slices when select is provided', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const serverTransferState = TestBed.inject(TransferState);
    const serverState = signalState({
      user: { id: 7, name: 'Ada' },
      ephemeralToken: 'secret-token',
      theme: 'light',
    });

    TestBed.runInInjectionContext(() =>
      withTransferState(serverState, {
        key: 'app:slice',
        select: (s) => ({ user: s.user }),
      }),
    );

    const stateKey = makeStateKey<{ user: { id: number; name: string } }>('app:slice');
    const serialized = serverTransferState.get(stateKey, null);
    expect(serialized).toEqual({ user: { id: 7, name: 'Ada' } });

    // Hydrate in browser
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const browserTransferState = TestBed.inject(TransferState);
    browserTransferState.set(stateKey, serialized!);

    const browserState = signalState({
      user: { id: 0, name: 'Guest' },
      ephemeralToken: 'client-token',
      theme: 'dark',
    });

    const ref = TestBed.runInInjectionContext(() =>
      withTransferState(browserState, {
        key: 'app:slice',
        select: (s) => ({ user: s.user }),
      }),
    );

    expect(ref.isHydrated()).toBe(true);
    expect(getState(browserState)).toEqual({
      user: { id: 7, name: 'Ada' },
      ephemeralToken: 'client-token',
      theme: 'dark',
    });
    expect(browserTransferState.hasKey(stateKey)).toBe(false);
  });

  it('should support custom merge strategies including deepMergeState', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const transferState = TestBed.inject(TransferState);
    const stateKey = makeStateKey<{ settings: { theme: string } }>('app:deep');
    transferState.set(stateKey, { settings: { theme: 'dark' } });

    const state = signalState({
      settings: { theme: 'light', density: 'compact', fontSize: 14 },
      ready: true,
    });

    const ref = TestBed.runInInjectionContext(() =>
      withTransferState(state, {
        key: 'app:deep',
        merge: deepMergeState,
      }),
    );

    expect(ref.isHydrated()).toBe(true);
    expect(getState(state)).toEqual({
      settings: { theme: 'dark', density: 'compact', fontSize: 14 },
      ready: true,
    });
  });

  it('should compose cleanly with withStorageSync so server state hydrates before client storage reconciles', () => {
    // 1. Server render: withTransferState writes server slice, withStorageSync is a no-op
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const serverTransferState = TestBed.inject(TransferState);
    const serverState = signalState({
      user: 'Ada',
      items: ['a', 'b'],
      theme: 'light',
    });

    TestBed.runInInjectionContext(() => {
      withTransferState(serverState, {
        key: 'app:ssr-store',
        select: (s) => ({ user: s.user, items: s.items }),
      });
      const storageSync = withStorageSync(serverState, {
        key: 'app:prefs',
        select: (s) => ({ theme: s.theme }),
      });
      expect(storageSync.isHydrated()).toBe(false);
    });

    const transferKey = makeStateKey<{ user: string; items: string[] }>('app:ssr-store');
    const serverSnapshot = serverTransferState.get(transferKey, null);
    expect(serverSnapshot).toEqual({ user: 'Ada', items: ['a', 'b'] });

    // 2. Browser hydration with existing client storage preference
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const browserTransferState = TestBed.inject(TransferState);
    browserTransferState.set(transferKey, serverSnapshot!);
    const memoryStorage = createMemoryStorage({
      'app:prefs': JSON.stringify({ theme: 'dark' }),
    });

    const browserState = signalState({
      user: 'Guest',
      items: [] as string[],
      theme: 'light',
    });

    TestBed.runInInjectionContext(() => {
      const transferRef = withTransferState(browserState, {
        key: 'app:ssr-store',
        select: (s) => ({ user: s.user, items: s.items }),
      });
      // Synchronously hydrated before withStorageSync runs
      expect(transferRef.isHydrated()).toBe(true);
      expect(browserState.user()).toBe('Ada');
      expect(browserState.items()).toEqual(['a', 'b']);

      const storageRef = withStorageSync(browserState, {
        key: 'app:prefs',
        storage: memoryStorage,
        select: (s) => ({ theme: s.theme }),
        crossTabSync: false,
      });
      expect(storageRef.isHydrated()).toBe(true);
    });

    expect(getState(browserState)).toEqual({
      user: 'Ada',
      items: ['a', 'b'],
      theme: 'dark',
    });
  });

  it('should compose cleanly with withAsyncStorageSync without clobbering server-hydrated slices', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const transferState = TestBed.inject(TransferState);
    transferState.set(makeStateKey<{ serverCount: number }>('app:async-combo'), {
      serverCount: 42,
    });

    const asyncStorage = createAsyncMemoryStorage({
      'app:async-prefs': JSON.stringify({ theme: 'ocean' }),
    });

    const state = signalState({ serverCount: 0, theme: 'light' });

    TestBed.runInInjectionContext(() => {
      const transferRef = withTransferState(state, {
        key: 'app:async-combo',
        select: (s) => ({ serverCount: s.serverCount }),
      });
      expect(transferRef.isHydrated()).toBe(true);
      expect(state.serverCount()).toBe(42);

      withAsyncStorageSync(state, {
        key: 'app:async-prefs',
        storage: asyncStorage,
        select: (s) => ({ theme: s.theme }),
        crossTabSync: false,
      });
    });

    await Promise.resolve();
    await Promise.resolve();

    expect(getState(state)).toEqual({ serverCount: 42, theme: 'ocean' });
  });

  it('should support custom serialize/deserialize codecs and removeOnRead: false', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const serverTransferState = TestBed.inject(TransferState);
    const serverState = signalState({ updatedAt: new Date('2026-01-02T03:04:05.000Z') });

    TestBed.runInInjectionContext(() =>
      withTransferState<{ updatedAt: Date }, { updatedAt: string }>(serverState, {
        key: 'app:codec',
        serialize: (s) => ({ updatedAt: s.updatedAt?.toISOString() ?? '' }),
      }),
    );

    const stateKey = makeStateKey<{ updatedAt: string }>('app:codec');
    const raw = serverTransferState.get(stateKey, null);
    expect(raw).toEqual({ updatedAt: '2026-01-02T03:04:05.000Z' });

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const browserTransferState = TestBed.inject(TransferState);
    browserTransferState.set(stateKey, raw!);

    const browserState = signalState({ updatedAt: new Date(0) });
    TestBed.runInInjectionContext(() =>
      withTransferState<{ updatedAt: Date }, { updatedAt: string }>(browserState, {
        key: 'app:codec',
        removeOnRead: false,
        deserialize: (payload) => ({ updatedAt: new Date(payload.updatedAt) }),
      }),
    );

    expect(browserState.updatedAt()).toBeInstanceOf(Date);
    expect(browserState.updatedAt().toISOString()).toBe('2026-01-02T03:04:05.000Z');
    expect(browserTransferState.hasKey(stateKey)).toBe(true);
  });

  it('should fall back safely when TransferState is absent, non-serializable, or merge fails', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: TransferState, useValue: null },
      ],
    });

    const injector = TestBed.inject(EnvironmentInjector);
    const state = signalState({ count: 10 });
    const ref = withTransferState(state, { key: 'no-ts', injector });
    expect(ref.isHydrated()).toBe(false);
    expect(ref.hydrate()).toBe(false);
    expect(state.count()).toBe(10);

    // Server non-serializable slice
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });
    const serverTransferState = TestBed.inject(TransferState);
    const circular: Record<string, unknown> = { a: 1 };
    circular['self'] = circular;
    const circularState = signalState({ data: circular });

    TestBed.runInInjectionContext(() => {
      const serverRef = withTransferState(circularState, 'ssr:circular-state');
      expect(serverRef.serialize()).toBe(false);
    });
    expect(serverTransferState.hasKey(makeStateKey('ssr:circular-state'))).toBe(false);

    // Browser throwing merge and non-object merge return
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });
    const browserTransferState = TestBed.inject(TransferState);
    browserTransferState.set(makeStateKey<{ count: number }>('bad:merge'), { count: 20 });
    const mergeState = signalState({ count: 1 });
    const mergeSpy = vi.fn(() => {
      throw new Error('merge boom');
    });

    TestBed.runInInjectionContext(() => {
      const badMergeRef = withTransferState(mergeState, {
        key: 'bad:merge',
        merge: mergeSpy,
      });
      expect(badMergeRef.isHydrated()).toBe(false);
    });
    expect(mergeState.count()).toBe(1);

    browserTransferState.set(makeStateKey<{ count: number }>('bad:merge-return'), { count: 30 });
    TestBed.runInInjectionContext(() => {
      const nonObjMergeRef = withTransferState(mergeState, {
        key: 'bad:merge-return',
        merge: () => null as unknown as { count: number },
      });
      expect(nonObjMergeRef.isHydrated()).toBe(false);
    });
    expect(mergeState.count()).toBe(1);

    // Server throwing select
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });
    const throwingSelectState = signalState({ count: 5 });
    TestBed.runInInjectionContext(() => {
      const refWithBadSelect = withTransferState(throwingSelectState, {
        key: 'bad:select',
        select: () => {
          throw new Error('select boom');
        },
      });
      expect(refWithBadSelect.serialize()).toBe(false);
    });

    // Browser non-plain-object payload in TransferState
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });
    const primitiveTs = TestBed.inject(TransferState);
    primitiveTs.set(makeStateKey<string>('bad:primitive'), 'not-an-object');
    const plainState = signalState({ count: 1 });
    TestBed.runInInjectionContext(() => {
      const primRef = withTransferState(plainState, 'bad:primitive');
      expect(primRef.isHydrated()).toBe(false);
    });
    expect(plainState.count()).toBe(1);
  });

  it('should serialize only once on initial setup + TestBed.tick() when no patchState occurs', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const transferState = TestBed.inject(TransferState);
    const setSpy = vi.spyOn(transferState, 'set');
    const serializeSpy = vi.fn((slice: Partial<{ count: number; label: string }>) => ({
      ...slice,
    }));

    const state = signalState({ count: 1, label: 'hello' });
    TestBed.runInInjectionContext(() =>
      withTransferState(state, {
        key: 'ssr:single-init',
        serialize: serializeSpy,
      }),
    );

    expect(serializeSpy).toHaveBeenCalledTimes(1);
    expect(setSpy).toHaveBeenCalledTimes(1);

    TestBed.tick();
    expect(serializeSpy).toHaveBeenCalledTimes(1);
    expect(setSpy).toHaveBeenCalledTimes(1);
  });

  it('should skip customSerialize and TransferState writes when patchState only mutates fields excluded by select', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const transferState = TestBed.inject(TransferState);
    const setSpy = vi.spyOn(transferState, 'set');
    const serializeSpy = vi.fn((slice: Partial<{ user: { id: number }; theme: string }>) => ({
      ...slice,
    }));

    const state = signalState({
      user: { id: 7 },
      theme: 'light',
      sidebarOpen: false,
    });

    TestBed.runInInjectionContext(() =>
      withTransferState(state, {
        key: 'ssr:scoped-select',
        select: (s) => ({ user: s.user }),
        serialize: serializeSpy,
      }),
    );

    TestBed.tick();
    expect(serializeSpy).toHaveBeenCalledTimes(1);
    expect(setSpy).toHaveBeenCalledTimes(1);

    // Mutate only excluded fields
    patchState(state, { theme: 'dark' });
    TestBed.tick();
    patchState(state, { sidebarOpen: true });
    TestBed.tick();

    expect(serializeSpy).toHaveBeenCalledTimes(1);
    expect(setSpy).toHaveBeenCalledTimes(1);

    // Mutate selected field -> triggers serialize and TransferState write
    patchState(state, { user: { id: 8 } });
    TestBed.tick();

    expect(serializeSpy).toHaveBeenCalledTimes(2);
    expect(setSpy).toHaveBeenCalledTimes(2);
    expect(
      transferState.get(makeStateKey<{ user: { id: number } }>('ssr:scoped-select'), null),
    ).toEqual({ user: { id: 8 } });
  });

  it('should sync patchState updates that occur before the first TestBed.tick() and detect key-shape changes in select', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const transferState = TestBed.inject(TransferState);
    const state = signalState<{ mode: 'a' | 'b'; a?: number; b?: number }>({
      mode: 'a',
      a: undefined,
      b: undefined,
    });

    const ref = TestBed.runInInjectionContext(() =>
      withTransferState(state, {
        key: 'ssr:pre-tick-and-keys',
        select: (s) => (s.mode === 'a' ? { a: s.a } : { b: s.b }),
      }),
    );

    // Mutate before the first TestBed.tick()
    patchState(state, { mode: 'b' });
    TestBed.tick();

    const stateKey = makeStateKey<Partial<{ a?: number; b?: number }>>('ssr:pre-tick-and-keys');
    expect(transferState.get(stateKey, null)).toEqual({ b: undefined });

    // Key count change (1 key -> 2 keys)
    const multiKeyState = signalState<{ extra: boolean; a: number; b: number }>({
      extra: false,
      a: 1,
      b: 2,
    });
    TestBed.runInInjectionContext(() =>
      withTransferState(multiKeyState, {
        key: 'ssr:key-count-change',
        select: (s) => (s.extra ? { a: s.a, b: s.b } : { a: s.a }),
      }),
    );
    TestBed.tick();
    patchState(multiKeyState, { extra: true });
    TestBed.tick();
    expect(
      transferState.get(
        makeStateKey<Partial<{ a: number; b: number }>>('ssr:key-count-change'),
        null,
      ),
    ).toEqual({ a: 1, b: 2 });

    // Same reference returned by select skips re-write
    const sharedSlice = { a: 10 };
    const sameRefState = signalState({ a: 10, unrelated: 0 });
    const setSpy = vi.spyOn(transferState, 'set');
    TestBed.runInInjectionContext(() =>
      withTransferState(sameRefState, {
        key: 'ssr:same-ref-select',
        select: () => sharedSlice,
      }),
    );
    TestBed.tick();
    const writesAfterInit = setSpy.mock.calls.length;
    patchState(sameRefState, { unrelated: 1 });
    TestBed.tick();
    expect(setSpy.mock.calls.length).toBe(writesAfterInit);

    // Non-plain-record returned by select always writes when reference changes
    const arraySelectState = signalState({ items: [1], unrelated: 0 });
    TestBed.runInInjectionContext(() =>
      withTransferState(arraySelectState, {
        key: 'ssr:array-select',
        select: (s) => [...s.items] as unknown as Partial<{ items: number[] }>,
      }),
    );
    TestBed.tick();
    const writesBeforeArrayPatch = setSpy.mock.calls.length;
    patchState(arraySelectState, { unrelated: 1 });
    TestBed.tick();
    expect(setSpy.mock.calls.length).toBe(writesBeforeArrayPatch + 1);

    ref.destroy();
    expect(ref.serialize()).toBe(false);
  });
});
