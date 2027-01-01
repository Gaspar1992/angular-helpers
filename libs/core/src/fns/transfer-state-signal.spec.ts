import {
  computed,
  EnvironmentInjector,
  makeStateKey,
  PLATFORM_ID,
  TransferState,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import {
  transferStateSignal,
  ɵreadTransferState,
  ɵwriteTransferState,
} from './transfer-state-signal';

describe('transferStateSignal', () => {
  it('should throw when called outside an injection context without an injector', () => {
    expect(() => transferStateSignal('no-context', 'default')).toThrow(/transferStateSignal/);
  });

  it('should serialize initial value and lazy factory on the server and sync subsequent updates', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const transferState = TestBed.inject(TransferState);
    const factory = vi.fn(() => ({ name: 'Ada', count: 1 }));

    const sig = TestBed.runInInjectionContext(() => transferStateSignal('ssr:user', factory));

    expect(factory).toHaveBeenCalledTimes(1);
    expect(sig()).toEqual({ name: 'Ada', count: 1 });

    const stateKey = makeStateKey<{ name: string; count: number }>('ssr:user');
    expect(transferState.hasKey(stateKey)).toBe(true);
    expect(transferState.get(stateKey, null)).toEqual({ name: 'Ada', count: 1 });

    sig.set({ name: 'Grace', count: 2 });
    expect(transferState.get(stateKey, null)).toEqual({ name: 'Grace', count: 2 });

    sig.update((curr) => ({ ...curr, count: curr.count + 1 }));
    expect(transferState.get(stateKey, null)).toEqual({ name: 'Grace', count: 3 });
  });

  it('should hydrate synchronously in the browser, skip factory, and remove the key by default', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const transferState = TestBed.inject(TransferState);
    const stateKey = makeStateKey<{ title: string }>('ssr:page');
    transferState.set(stateKey, { title: 'Hydrated from SSR' });

    const factory = vi.fn(() => ({ title: 'Client fallback' }));

    const sig = TestBed.runInInjectionContext(() => transferStateSignal('ssr:page', factory));

    expect(sig()).toEqual({ title: 'Hydrated from SSR' });
    expect(factory).not.toHaveBeenCalled();
    expect(transferState.hasKey(stateKey)).toBe(false);
  });

  it('should preserve falsy hydrated values (0, false, "", null)', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const transferState = TestBed.inject(TransferState);
    transferState.set(makeStateKey<number>('falsy:zero'), 0);
    transferState.set(makeStateKey<boolean>('falsy:bool'), false);
    transferState.set(makeStateKey<string>('falsy:empty'), '');
    transferState.set(makeStateKey<string | null>('falsy:null'), null);

    TestBed.runInInjectionContext(() => {
      expect(transferStateSignal('falsy:zero', 42)()).toBe(0);
      expect(transferStateSignal('falsy:bool', true)()).toBe(false);
      expect(transferStateSignal('falsy:empty', 'fallback')()).toBe('');
      expect(transferStateSignal<string | null>('falsy:null', 'fallback')()).toBeNull();
    });
  });

  it('should retain key in TransferState when removeOnRead is false', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const transferState = TestBed.inject(TransferState);
    const stateKey = makeStateKey<string>('ssr:shared');
    transferState.set(stateKey, 'shared-value');

    TestBed.runInInjectionContext(() => {
      const first = transferStateSignal('ssr:shared', 'fallback', { removeOnRead: false });
      const second = transferStateSignal('ssr:shared', 'fallback', { removeOnRead: false });

      expect(first()).toBe('shared-value');
      expect(second()).toBe('shared-value');
    });

    expect(transferState.hasKey(stateKey)).toBe(true);
  });

  it('should fall back to initial value when TransferState key is missing in browser', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const factory = vi.fn(() => 'client-computed');
    const sig = TestBed.runInInjectionContext(() => transferStateSignal('ssr:missing', factory));

    expect(sig()).toBe('client-computed');
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('should fall back safely without throwing when TransferState provider is absent', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: TransferState, useValue: null },
      ],
    });

    const browserSig = TestBed.runInInjectionContext(() =>
      transferStateSignal('no-provider:browser', 'safe-browser'),
    );
    expect(browserSig()).toBe('safe-browser');

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: TransferState, useValue: null },
      ],
    });

    const serverSig = TestBed.runInInjectionContext(() =>
      transferStateSignal('no-provider:server', 'safe-server'),
    );
    expect(serverSig()).toBe('safe-server');
    serverSig.set('updated-server');
    expect(serverSig()).toBe('updated-server');
  });

  it('should handle non-serializable values on the server without throwing', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const transferState = TestBed.inject(TransferState);
    const circular: Record<string, unknown> = { label: 'loop' };
    circular['self'] = circular;

    TestBed.runInInjectionContext(() => {
      const circularSig = transferStateSignal('ssr:circular', circular);
      const undefSig = transferStateSignal<string | undefined>('ssr:undef', undefined);
      const bigIntSig = transferStateSignal('ssr:bigint', BigInt(123));

      expect(circularSig()).toBe(circular);
      expect(undefSig()).toBeUndefined();
      expect(bigIntSig()).toBe(BigInt(123));
    });

    expect(transferState.hasKey(makeStateKey('ssr:circular'))).toBe(false);
    expect(transferState.hasKey(makeStateKey('ssr:undef'))).toBe(false);
    expect(transferState.hasKey(makeStateKey('ssr:bigint'))).toBe(false);
  });

  it('should support custom serialize and deserialize codecs across SSR and browser', () => {
    const serverDate = new Date('2026-06-15T12:00:00.000Z');
    const serializedStore = new Map<string, string>();

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const serverTransferState = TestBed.inject(TransferState);
    const serverSig = TestBed.runInInjectionContext(() =>
      transferStateSignal<Date, string>('ssr:date', serverDate, {
        serialize: (date) => date.toISOString(),
        deserialize: (raw) => new Date(raw),
      }),
    );

    expect(serverSig().toISOString()).toBe('2026-06-15T12:00:00.000Z');
    const stateKey = makeStateKey<string>('ssr:date');
    const rawValue = serverTransferState.get(stateKey, '');
    expect(rawValue).toBe('2026-06-15T12:00:00.000Z');
    serializedStore.set('ssr:date', rawValue);

    // Hydrate in browser
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const browserTransferState = TestBed.inject(TransferState);
    browserTransferState.set(stateKey, serializedStore.get('ssr:date') ?? '');

    const browserSig = TestBed.runInInjectionContext(() =>
      transferStateSignal<Date, string>('ssr:date', () => new Date(0), {
        serialize: (date) => date.toISOString(),
        deserialize: (raw) => new Date(raw),
      }),
    );

    expect(browserSig()).toBeInstanceOf(Date);
    expect(browserSig().toISOString()).toBe('2026-06-15T12:00:00.000Z');
  });

  it('should fall back safely when custom serialize or deserialize throws', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const serverTransferState = TestBed.inject(TransferState);
    const serverSig = TestBed.runInInjectionContext(() =>
      transferStateSignal('ssr:bad-codec', 'initial', {
        serialize: () => {
          throw new Error('serialize boom');
        },
      }),
    );
    expect(serverSig()).toBe('initial');
    expect(serverTransferState.hasKey(makeStateKey('ssr:bad-codec'))).toBe(false);

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const browserTransferState = TestBed.inject(TransferState);
    browserTransferState.set(makeStateKey<string>('ssr:bad-codec'), 'corrupt');

    const browserSig = TestBed.runInInjectionContext(() =>
      transferStateSignal('ssr:bad-codec', 'safe-fallback', {
        deserialize: () => {
          throw new Error('deserialize boom');
        },
      }),
    );
    expect(browserSig()).toBe('safe-fallback');
  });

  it('should support custom equal comparator and explicit injector', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const injector = TestBed.inject(EnvironmentInjector);
    const transferState = TestBed.inject(TransferState);
    transferState.set(makeStateKey<{ id: number; label: string }>('ssr:item'), {
      id: 1,
      label: 'from-ssr',
    });

    const sig = transferStateSignal(
      'ssr:item',
      { id: 0, label: 'init' },
      {
        injector,
        equal: (a, b) => a.id === b.id,
      },
    );

    let evaluations = 0;
    const derivedLabel = computed(() => {
      evaluations += 1;
      return sig().label;
    });

    expect(derivedLabel()).toBe('from-ssr');
    expect(evaluations).toBe(1);

    // Same id -> ignored by custom equal
    sig.set({ id: 1, label: 'ignored' });
    expect(derivedLabel()).toBe('from-ssr');
    expect(evaluations).toBe(1);

    // Different id -> updates
    sig.set({ id: 2, label: 'updated' });
    expect(derivedLabel()).toBe('updated');
    expect(evaluations).toBe(2);
  });

  it('should invoke onError callbacks in internal read/write helpers on codec failure', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });
    const transferState = TestBed.inject(TransferState);
    const writeError = vi.fn();
    const readError = vi.fn();

    const circular: Record<string, unknown> = {};
    circular['self'] = circular;
    expect(ɵwriteTransferState(transferState, 'k:err', circular, { onError: writeError })).toBe(
      false,
    );
    expect(writeError).toHaveBeenCalledTimes(1);

    transferState.set(makeStateKey<string>('k:bad-read'), 'raw');
    expect(
      ɵreadTransferState(transferState, 'k:bad-read', {
        deserialize: () => {
          throw new Error('decode failed');
        },
        onError: readError,
      }),
    ).toEqual({ hit: false });
    expect(readError).toHaveBeenCalledTimes(1);
  });

  it('should skip JSON.stringify in ɵwriteTransferState when validate is false so toJson runs 1 pass', () => {
    const transferState = new TransferState();
    const stringifySpy = vi.spyOn(JSON, 'stringify');

    try {
      const payload = { items: Array.from({ length: 10 }, (_, i) => ({ id: i, label: `v-${i}` })) };
      const written = ɵwriteTransferState(transferState, 'prod:key', payload, {
        validate: false,
      });

      expect(written).toBe(true);
      expect(stringifySpy).toHaveBeenCalledTimes(0);

      const stateKey = makeStateKey<typeof payload>('prod:key');
      expect(transferState.hasKey(stateKey)).toBe(true);
      expect(transferState.get(stateKey, null)).toBe(payload);

      const serialized = transferState.toJson();
      expect(serialized).toContain('prod:key');
      expect(stringifySpy).toHaveBeenCalledTimes(1);
    } finally {
      stringifySpy.mockRestore();
    }
  });

  it('should always reject top-level undefined, function, symbol, bigint, and throwing serialize when validate is false', () => {
    const transferState = new TransferState();
    const stringifySpy = vi.spyOn(JSON, 'stringify');
    const onError = vi.fn();

    try {
      expect(ɵwriteTransferState(transferState, 'k:undef', undefined, { validate: false })).toBe(
        false,
      );
      expect(
        ɵwriteTransferState(transferState, 'k:fn', () => 'nope', { validate: false, onError }),
      ).toBe(false);
      expect(
        ɵwriteTransferState(transferState, 'k:sym', Symbol('s'), { validate: false, onError }),
      ).toBe(false);
      expect(onError).toHaveBeenCalledTimes(0);

      expect(
        ɵwriteTransferState(transferState, 'k:bigint', BigInt(42), { validate: false, onError }),
      ).toBe(false);
      expect(onError).toHaveBeenCalledTimes(1);

      expect(
        ɵwriteTransferState(transferState, 'k:serialize-err', 'ok', {
          validate: false,
          serialize: () => {
            throw new Error('custom serialize failed');
          },
          onError,
        }),
      ).toBe(false);
      expect(onError).toHaveBeenCalledTimes(2);

      expect(
        ɵwriteTransferState(transferState, 'k:serialize-undef', 'ok', {
          validate: false,
          serialize: () => undefined,
        }),
      ).toBe(false);

      expect(stringifySpy).toHaveBeenCalledTimes(0);
      expect(transferState.hasKey(makeStateKey('k:undef'))).toBe(false);
      expect(transferState.hasKey(makeStateKey('k:fn'))).toBe(false);
      expect(transferState.hasKey(makeStateKey('k:sym'))).toBe(false);
      expect(transferState.hasKey(makeStateKey('k:bigint'))).toBe(false);
      expect(transferState.hasKey(makeStateKey('k:serialize-err'))).toBe(false);
      expect(transferState.hasKey(makeStateKey('k:serialize-undef'))).toBe(false);
    } finally {
      stringifySpy.mockRestore();
    }
  });

  it('should reject nested BigInt, circular objects, and toJSON-undefined payloads in dev validation mode', () => {
    const transferState = new TransferState();
    const onError = vi.fn();
    const circular: Record<string, unknown> = { ok: true };
    circular['self'] = circular;

    expect(ɵwriteTransferState(transferState, 'dev:circular', circular, { onError })).toBe(false);
    expect(
      ɵwriteTransferState(transferState, 'dev:nested-bigint', { count: BigInt(9) }, { onError }),
    ).toBe(false);
    expect(
      ɵwriteTransferState(transferState, 'dev:tojson-undef', { toJSON: () => undefined }),
    ).toBe(false);

    expect(onError).toHaveBeenCalledTimes(2);
    expect(transferState.hasKey(makeStateKey('dev:circular'))).toBe(false);
    expect(transferState.hasKey(makeStateKey('dev:nested-bigint'))).toBe(false);
    expect(transferState.hasKey(makeStateKey('dev:tojson-undef'))).toBe(false);
  });

  it('should skip TransferState writes on the server when transferStateSignal updates are rejected by equal or Object.is', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const transferState = TestBed.inject(TransferState);
    const setSpy = vi.spyOn(transferState, 'set');
    const serializeSpy = vi.fn((v: { id: number; label: string }) => ({ ...v }));

    const sig = TestBed.runInInjectionContext(() =>
      transferStateSignal(
        'ssr:equal-guard',
        { id: 1, label: 'initial' },
        {
          equal: (a, b) => a.id === b.id,
          serialize: serializeSpy,
        },
      ),
    );

    expect(serializeSpy).toHaveBeenCalledTimes(1);
    expect(setSpy).toHaveBeenCalledTimes(1);

    // Rejected by custom equal via .set() and .update()
    sig.set({ id: 1, label: 'ignored-set' });
    sig.update((curr) => ({ id: curr.id, label: 'ignored-update' }));

    expect(serializeSpy).toHaveBeenCalledTimes(1);
    expect(setSpy).toHaveBeenCalledTimes(1);
    expect(
      transferState.get(makeStateKey<{ id: number; label: string }>('ssr:equal-guard'), null),
    ).toEqual({ id: 1, label: 'initial' });

    // Accepted change writes immediately
    sig.set({ id: 2, label: 'accepted-set' });
    expect(serializeSpy).toHaveBeenCalledTimes(2);
    expect(setSpy).toHaveBeenCalledTimes(2);
    expect(
      transferState.get(makeStateKey<{ id: number; label: string }>('ssr:equal-guard'), null),
    ).toEqual({ id: 2, label: 'accepted-set' });

    sig.update((curr) => ({ id: curr.id + 1, label: 'accepted-update' }));
    expect(serializeSpy).toHaveBeenCalledTimes(3);
    expect(setSpy).toHaveBeenCalledTimes(3);
    expect(
      transferState.get(makeStateKey<{ id: number; label: string }>('ssr:equal-guard'), null),
    ).toEqual({ id: 3, label: 'accepted-update' });
  });
});
