import { describe, it, expect, beforeEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DestroyRef, Injector, signal } from '@angular/core';
import { injectStorageSignal } from './inject-storage-signal';
import { StorageTransport } from '../services/storage-transport';
import { STORAGE_LOGGER, STORAGE_TRANSPORT } from '../tokens/storage.tokens';
import { DefaultStorageTransport } from '@angular-helpers/storage/transports';

describe('injectStorageSignal', () => {
  let mockTransport: StorageTransport & { onChange?: any };

  beforeEach(() => {
    mockTransport = {
      read: vi.fn().mockResolvedValue(undefined),
      write: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(undefined),
      onChange: vi.fn().mockReturnValue(vi.fn()),
    };

    TestBed.configureTestingModule({
      providers: [{ provide: STORAGE_TRANSPORT, useValue: mockTransport }],
    });
  });

  it('should throw an error when called outside of an injection context', () => {
    const opts = { storageType: 'local', serializer: 'json' } as const;
    expect(() => injectStorageSignal('user-pref', 'light-mode', opts)).toThrow(
      /injectStorageSignal/,
    );
  });

  it('should fallback to DefaultStorageTransport if STORAGE_TRANSPORT is not provided', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [DefaultStorageTransport],
    });

    await TestBed.runInInjectionContext(async () => {
      const opts = { storageType: 'local', serializer: 'json' } as const;
      const sig = injectStorageSignal('fallback-sig', 'default', opts);

      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(sig()).toBe('default');
    });
  });

  it('should initialize with default value if transport has no persisted data', async () => {
    await TestBed.runInInjectionContext(async () => {
      const sig = injectStorageSignal('user-pref', 'light-mode');

      expect(sig()).toBe('light-mode');
      expect(mockTransport.read).toHaveBeenCalledWith('user-pref', {
        storageType: 'local',
        serializer: 'json',
      });
    });
  });

  it('should restore persisted value asynchronously from L2 transport', async () => {
    mockTransport.read = vi.fn().mockResolvedValue('dark-mode');

    await TestBed.runInInjectionContext(async () => {
      const sig = injectStorageSignal('user-pref', 'light-mode', {
        storageType: 'local',
        serializer: 'json',
      });

      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(sig()).toBe('dark-mode');
      expect(sig.loading()).toBe(false);
      expect(sig.error()).toBeNull();
    });
  });

  it('should set loading signal to true initially for async storage types (indexeddb/cacheapi)', async () => {
    let resolveRead: (val: any) => void;
    mockTransport.read = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRead = resolve;
        }),
    );

    await TestBed.runInInjectionContext(async () => {
      const sig = injectStorageSignal('async-key', 'init', {
        storageType: 'indexeddb',
        serializer: 'json',
      });

      // Initially loading should be true
      expect(sig.loading()).toBe(true);

      resolveRead!('persisted');
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(sig()).toBe('persisted');
      expect(sig.loading()).toBe(false);
    });
  });

  it('should persist changes reactively when using set and clear error state', async () => {
    await TestBed.runInInjectionContext(async () => {
      const opts = { storageType: 'local', serializer: 'json' } as const;
      const sig = injectStorageSignal('user-pref', 'light-mode', opts);

      sig.set('dark-mode');

      expect(sig()).toBe('dark-mode');
      expect(mockTransport.write).toHaveBeenCalledWith('user-pref', 'dark-mode', opts);
      expect(sig.error()).toBeNull();
    });
  });

  it('should update signal value reactively using update method and clear error state', async () => {
    await TestBed.runInInjectionContext(async () => {
      const opts = { storageType: 'local', serializer: 'json' } as const;
      const sig = injectStorageSignal('counter', 10, opts);

      sig.update((val) => val + 5);

      expect(sig()).toBe(15);
      expect(mockTransport.write).toHaveBeenCalledWith('counter', 15, opts);
      expect(sig.error()).toBeNull();
    });
  });

  it('should handle transport write errors gracefully, log them, and set error signal', async () => {
    const consoleErrorSpy = vi
      .spyOn(TestBed.inject(STORAGE_LOGGER), 'error')
      .mockImplementation(() => {});
    const quotaError = new DOMException('Quota exceeded', 'QuotaExceededError');
    mockTransport.write = vi.fn().mockRejectedValue(quotaError);

    await TestBed.runInInjectionContext(async () => {
      const opts = { storageType: 'local', serializer: 'json' } as const;
      const sig = injectStorageSignal('err-key', 'data', opts);

      sig.set('updated');
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('[injectStorageSignal] Error writing key: err-key'),
        quotaError,
      );
      expect(sig.error()).toBe(quotaError);
    });

    consoleErrorSpy.mockRestore();
  });

  it('should propagate write errors from update() and clear them on subsequent write', async () => {
    mockTransport.write = vi.fn().mockRejectedValueOnce('raw write error').mockResolvedValueOnce();

    await TestBed.runInInjectionContext(async () => {
      const sig = injectStorageSignal('counter-err', 1);

      sig.update((n) => n + 1);
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(sig.error()).toBeInstanceOf(Error);
      expect(sig.error()?.message).toBe('raw write error');

      sig.set(3);
      expect(sig.error()).toBeNull();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(sig.error()).toBeNull();
    });
  });

  it('should ignore stale write rejections when a newer write has started', async () => {
    let rejectFirstWrite!: (err: Error) => void;
    mockTransport.write = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectFirstWrite = reject;
          }),
      )
      .mockResolvedValueOnce(undefined);

    await TestBed.runInInjectionContext(async () => {
      const sig = injectStorageSignal('race-key', 'v0');

      sig.set('v1');
      sig.set('v2');

      rejectFirstWrite(new Error('Stale write failure'));
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(sig()).toBe('v2');
      expect(sig.error()).toBeNull();
    });
  });

  it('should handle transport failures gracefully and maintain fallback', async () => {
    const error = new Error('IndexedDB blocked');
    mockTransport.read = vi.fn().mockRejectedValue(error);

    await TestBed.runInInjectionContext(async () => {
      const sig = injectStorageSignal('secure-data', 'default-value', {
        storageType: 'indexeddb',
        serializer: 'json',
      });

      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(sig()).toBe('default-value');
      expect(sig.loading()).toBe(false);
      expect(sig.error()).toEqual(error);
    });
  });

  it('should handle non-Error transport failures by wrapping them in Error', async () => {
    mockTransport.read = vi.fn().mockRejectedValue('string error');

    await TestBed.runInInjectionContext(async () => {
      const sig = injectStorageSignal('str-err-data', 'default', {
        storageType: 'local',
        serializer: 'json',
      });

      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(sig.error()).toBeInstanceOf(Error);
      expect(sig.error()?.message).toBe('string error');
    });
  });

  it('should log error when auto-repair write fails on schema drift', async () => {
    const logger = TestBed.inject(STORAGE_LOGGER);
    const consoleErrorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {});
    const consoleWarnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => {});

    mockTransport.read = vi.fn().mockResolvedValue({ corrupt: true });
    mockTransport.write = vi.fn().mockRejectedValue(new Error('Repair write failed'));

    await TestBed.runInInjectionContext(async () => {
      injectStorageSignal(
        'repair-fail-key',
        { valid: true },
        {
          storageType: 'local',
          serializer: 'json',
          validator: (data: any): data is { valid: boolean } => data?.valid === true,
        },
      );

      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining(
          '[injectStorageSignal] Error repairing storage key: repair-fail-key',
        ),
        expect.any(Error),
      );
    });

    consoleErrorSpy.mockRestore();
    consoleWarnSpy.mockRestore();
  });

  it('should handle multi-tab synchronization via crossTabSync and cleanup on DestroyRef', async () => {
    let changeHandler: ((val: any) => void) | null = null;
    const unsubSpy = vi.fn();
    mockTransport.onChange = vi.fn().mockImplementation((_key, cb) => {
      changeHandler = cb;
      return unsubSpy;
    });

    await TestBed.runInInjectionContext(async () => {
      const destroyRef = TestBed.inject(DestroyRef);
      const onDestroySpy = vi.spyOn(destroyRef, 'onDestroy');

      const sig = injectStorageSignal('sync-sig-key', 'initial', {
        storageType: 'local',
        serializer: 'json',
        crossTabSync: true,
      });

      expect(mockTransport.onChange).toHaveBeenCalledWith('sync-sig-key', expect.any(Function));
      expect(onDestroySpy).toHaveBeenCalled();

      // Trigger cross tab change
      changeHandler?.('cross-tab-val');
      expect(sig()).toBe('cross-tab-val');

      // Call destroy callbacks
      for (const call of onDestroySpy.mock.calls) {
        call[0]();
      }
      expect(unsubSpy).toHaveBeenCalled();
    });
  });

  it('should work outside an injection context with an explicit injector for a static key and strip injector from transport options', async () => {
    const injector = TestBed.inject(Injector);
    const sig = injectStorageSignal('explicit-key', 'init', {
      storageType: 'local',
      serializer: 'json',
      injector,
    });

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sig()).toBe('init');

    const readOpts = (mockTransport.read as ReturnType<typeof vi.fn>).mock.calls[0][1];
    expect(readOpts).toEqual({ storageType: 'local', serializer: 'json' });
    expect('injector' in readOpts).toBe(false);

    sig.set('updated');
    const writeOpts = (mockTransport.write as ReturnType<typeof vi.fn>).mock.calls[0][2];
    expect(writeOpts).toEqual({ storageType: 'local', serializer: 'json' });
    expect('injector' in writeOpts).toBe(false);
  });

  it('should work outside an injection context with an explicit injector for a reactive Signal<string> key', async () => {
    const injector = TestBed.inject(Injector);
    const keySig = signal('key-a');
    mockTransport.read = vi.fn().mockImplementation(async (k: string) => `val-${k}`);

    const sig = injectStorageSignal(keySig, 'default', {
      storageType: 'local',
      serializer: 'json',
      injector,
    });

    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sig()).toBe('val-key-a');

    keySig.set('key-b');
    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sig()).toBe('val-key-b');

    const lastReadOpts = (mockTransport.read as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[1];
    expect('injector' in lastReadOpts).toBe(false);
  });

  it('should skip transport.write on no-op set and update while still clearing error state', async () => {
    mockTransport.read = vi.fn().mockRejectedValue(new Error('Initial read failed'));

    await TestBed.runInInjectionContext(async () => {
      const opts = { storageType: 'local', serializer: 'json' } as const;
      const sig = injectStorageSignal('noop-key', { items: [1, 2], meta: { active: true } }, opts);

      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(sig.error()).toBeInstanceOf(Error);

      // Structurally equal object via set() should not write, but should clear error
      sig.set({ items: [1, 2], meta: { active: true } });
      expect(mockTransport.write).not.toHaveBeenCalled();
      expect(sig.error()).toBeNull();

      // Structurally equal object via update() should not write
      sig.update((curr) => ({ items: [...curr.items], meta: { ...curr.meta } }));
      expect(mockTransport.write).not.toHaveBeenCalled();

      // Structurally different object should write once
      sig.set({ items: [1, 2, 3], meta: { active: true } });
      expect(mockTransport.write).toHaveBeenCalledTimes(1);

      // Structurally different object via update() should write once more
      sig.update((curr) => ({ ...curr, meta: { active: false } }));
      expect(mockTransport.write).toHaveBeenCalledTimes(2);
    });
  });

  it('should not call JSON.stringify inside safeEqual and run only one JSON.stringify on changed transport writes', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [DefaultStorageTransport],
    });

    const stringifySpy = vi.spyOn(JSON, 'stringify');

    await TestBed.runInInjectionContext(async () => {
      const sig = injectStorageSignal(
        'stringify-count-key',
        { count: 1, tags: ['a', 'b'] },
        { storageType: 'memory', serializer: 'json' },
      );

      await new Promise((resolve) => setTimeout(resolve, 0));
      stringifySpy.mockClear();

      // No-op write should trigger 0 JSON.stringify calls
      sig.set({ count: 1, tags: ['a', 'b'] });
      expect(stringifySpy).toHaveBeenCalledTimes(0);

      // Changed write should trigger exactly 1 JSON.stringify call (inside serializeData)
      sig.set({ count: 2, tags: ['a', 'b'] });
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(stringifySpy).toHaveBeenCalledTimes(1);
    });

    stringifySpy.mockRestore();
  });

  it('should structurally compare Date, NaN, signed zero, BigInt, arrays, objects, and circular references without throwing', async () => {
    await TestBed.runInInjectionContext(async () => {
      // NaN & signed zero
      const numSig = injectStorageSignal<number>('num-key', Number.NaN);
      numSig.set(Number.NaN);
      expect(mockTransport.write).not.toHaveBeenCalled();

      numSig.set(+0);
      expect(mockTransport.write).toHaveBeenCalledTimes(1);
      numSig.set(-0);
      expect(mockTransport.write).toHaveBeenCalledTimes(2);

      // Date equality (same timestamp, different timestamp, invalid date, non-Date)
      (mockTransport.write as ReturnType<typeof vi.fn>).mockClear();
      const dateSig = injectStorageSignal<unknown>('date-key', new Date(1_700_000_000_000));
      dateSig.set(new Date(1_700_000_000_000));
      expect(mockTransport.write).not.toHaveBeenCalled();

      dateSig.set(new Date(1_700_000_000_001));
      expect(mockTransport.write).toHaveBeenCalledTimes(1);

      dateSig.set(new Date(Number.NaN));
      expect(mockTransport.write).toHaveBeenCalledTimes(2);
      dateSig.set(new Date(Number.NaN));
      expect(mockTransport.write).toHaveBeenCalledTimes(2);

      dateSig.set({});
      expect(mockTransport.write).toHaveBeenCalledTimes(3);

      // BigInt equality
      (mockTransport.write as ReturnType<typeof vi.fn>).mockClear();
      const bigSig = injectStorageSignal<unknown>('big-key', { n: 42n });
      bigSig.set({ n: 42n });
      expect(mockTransport.write).not.toHaveBeenCalled();
      bigSig.set({ n: 43n });
      expect(mockTransport.write).toHaveBeenCalledTimes(1);

      // Array vs object, array length, key mismatch, prototype mismatch
      (mockTransport.write as ReturnType<typeof vi.fn>).mockClear();
      const shapeSig = injectStorageSignal<unknown>('shape-key', [1, 2]);
      shapeSig.set([1, 2]);
      expect(mockTransport.write).not.toHaveBeenCalled();
      shapeSig.set([1, 2, 3]);
      expect(mockTransport.write).toHaveBeenCalledTimes(1);
      shapeSig.set({ 0: 1, 1: 2, 2: 3 });
      expect(mockTransport.write).toHaveBeenCalledTimes(2);
      shapeSig.set({ a: undefined });
      expect(mockTransport.write).toHaveBeenCalledTimes(3);
      shapeSig.set({ b: undefined });
      expect(mockTransport.write).toHaveBeenCalledTimes(4);
      const nullProto = Object.assign(Object.create(null), { b: undefined });
      shapeSig.set(nullProto);
      expect(mockTransport.write).toHaveBeenCalledTimes(5);

      // Circular references (equal and unequal)
      (mockTransport.write as ReturnType<typeof vi.fn>).mockClear();
      const cycleA: Record<string, unknown> = { name: 'node' };
      cycleA['self'] = cycleA;
      const cycleB: Record<string, unknown> = { name: 'node' };
      cycleB['self'] = cycleB;
      const cycleC: Record<string, unknown> = { name: 'other' };
      cycleC['self'] = cycleC;

      const cycleSig = injectStorageSignal<unknown>('cycle-key', cycleA);
      expect(() => cycleSig.set(cycleB)).not.toThrow();
      expect(mockTransport.write).not.toHaveBeenCalled();

      expect(() => cycleSig.set(cycleC)).not.toThrow();
      expect(mockTransport.write).toHaveBeenCalledTimes(1);

      // Shared reference compared against multiple distinct equal objects (DAG / alternating cycle)
      (mockTransport.write as ReturnType<typeof vi.fn>).mockClear();
      const sharedNode: Record<string, unknown> = { v: 1 };
      sharedNode['next'] = sharedNode;
      const alt1: Record<string, unknown> = { v: 1 };
      const alt2: Record<string, unknown> = { v: 1, next: alt1 };
      alt1['next'] = alt2;
      const dagSig = injectStorageSignal<unknown>('dag-key', {
        a: sharedNode,
        b: sharedNode,
        c: sharedNode,
      });
      expect(() =>
        dagSig.set({
          a: alt1,
          b: alt2,
          c: { v: 1, next: alt1 },
        }),
      ).not.toThrow();
      expect(mockTransport.write).not.toHaveBeenCalled();
    });
  });
});
