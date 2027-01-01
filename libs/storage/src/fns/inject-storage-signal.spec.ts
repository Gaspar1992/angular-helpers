import { describe, it, expect, beforeEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DestroyRef, Injector, PLATFORM_ID, signal } from '@angular/core';
import { LOCAL_STORAGE, SESSION_STORAGE, WINDOW } from '@angular-helpers/core';
import { injectStorageSignal } from './inject-storage-signal';
import { StorageTransport } from '../services/storage-transport';
import { STORAGE_LOGGER, STORAGE_TRANSPORT } from '../tokens/storage.tokens';
import { StorageSerializers } from '../utils/storage-serializers';
import { provideStorage } from '../providers';
import { withCacheApi, withCrypto, withToon, withWebStorage } from '../features';
import {
  DefaultStorageTransport,
  WorkerStorageTransport,
} from '@angular-helpers/storage/transports';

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

      expect(mockTransport.onChange).toHaveBeenCalledWith('sync-sig-key', expect.any(Function), {
        storageType: 'local',
        serializer: 'json',
        crossTabSync: true,
      });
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

  describe('inline & built-in serializers, prefix, mergeDefaults, remove/reset, and safe crossTabSync', () => {
    it('should round-trip built-in StorageSerializers (date, map, set, boolean, number, string, object, any) and custom serializer across memory/local/session/worker transports', async () => {
      const sampleDate = new Date('2026-05-01T12:34:56.000Z');
      expect(StorageSerializers.date.read(StorageSerializers.date.write(sampleDate))).toEqual(
        sampleDate,
      );
      expect(StorageSerializers.boolean.read(StorageSerializers.boolean.write(true))).toBe(true);
      expect(StorageSerializers.boolean.read(StorageSerializers.boolean.write(false))).toBe(false);
      expect(StorageSerializers.number.read(StorageSerializers.number.write(3.14))).toBe(3.14);
      expect(StorageSerializers.string.read(StorageSerializers.string.write('abc'))).toBe('abc');
      expect(StorageSerializers.any.read(StorageSerializers.any.write('xyz'))).toBe('xyz');
      expect(StorageSerializers.object.read(StorageSerializers.object.write({ a: 1 }))).toEqual({
        a: 1,
      });

      const sampleMap = new Map([
        ['a', 1],
        ['b', 2],
      ]);
      expect(StorageSerializers.map.read(StorageSerializers.map.write(sampleMap))).toEqual(
        sampleMap,
      );

      const sampleSet = new Set(['x', 'y']);
      expect(StorageSerializers.set.read(StorageSerializers.set.write(sampleSet))).toEqual(
        sampleSet,
      );

      // Round-trip across memory, local, session via DefaultStorageTransport
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [DefaultStorageTransport],
      });

      for (const storageType of ['memory', 'local', 'session'] as const) {
        const sig1 = TestBed.runInInjectionContext(() =>
          injectStorageSignal<Date>(`date-${storageType}`, new Date(0), {
            storageType,
            serializer: StorageSerializers.date,
          }),
        );
        await new Promise((r) => setTimeout(r, 0));
        sig1.set(sampleDate);
        await new Promise((r) => setTimeout(r, 0));

        const sig2 = TestBed.runInInjectionContext(() =>
          injectStorageSignal<Date>(`date-${storageType}`, new Date(0), {
            storageType,
            serializer: StorageSerializers.date,
          }),
        );
        await new Promise((r) => setTimeout(r, 0));
        expect(sig2()).toBeInstanceOf(Date);
        expect(sig2().toISOString()).toBe(sampleDate.toISOString());

        // Set & Map deep equality triggers writes when contents change
        const setSig = TestBed.runInInjectionContext(() =>
          injectStorageSignal<Set<string>>(`set-${storageType}`, new Set(['a']), {
            storageType,
            serializer: StorageSerializers.set,
          }),
        );
        await new Promise((r) => setTimeout(r, 0));
        setSig.set(new Set(['a', 'b']));
        await new Promise((r) => setTimeout(r, 0));
        expect(Array.from(setSig())).toEqual(['a', 'b']);

        const mapSig = TestBed.runInInjectionContext(() =>
          injectStorageSignal<Map<string, number>>(`map-${storageType}`, new Map([['k', 1]]), {
            storageType,
            serializer: StorageSerializers.map,
          }),
        );
        await new Promise((r) => setTimeout(r, 0));
        mapSig.set(new Map([['k', 2]]));
        await new Promise((r) => setTimeout(r, 0));
        expect(mapSig().get('k')).toBe(2);
      }

      // Round-trip through WorkerStorageTransport without passing functions over postMessage
      const workerStore = new Map<string, unknown>();
      const postedMessages: any[] = [];
      const mockWorker: any = {
        onmessage: null,
        onerror: null,
        terminate: vi.fn(),
        postMessage: vi.fn((msg: any) => {
          // Verify structured-cloneable (no functions in options or payload)
          expect(() => structuredClone(msg)).not.toThrow();
          postedMessages.push(msg);
          setTimeout(() => {
            if (msg.type === 'write') {
              workerStore.set(msg.key, msg.payload);
              mockWorker.onmessage?.({ data: { type: 'response', requestId: msg.requestId } });
            } else if (msg.type === 'read') {
              mockWorker.onmessage?.({
                data: {
                  type: 'response',
                  requestId: msg.requestId,
                  payload: workerStore.get(msg.key),
                },
              });
            }
          }, 0);
        }),
      };

      const workerTransport = WorkerStorageTransport.create(() => mockWorker as Worker);
      const customSerializer = {
        read: (raw: string) => ({ tag: raw.replace(/^TAG:/, '') }),
        write: (val: { tag: string }) => `TAG:${val.tag}`,
      };

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: STORAGE_TRANSPORT, useValue: workerTransport }],
      });

      const wSig1 = TestBed.runInInjectionContext(() =>
        injectStorageSignal(
          'worker-custom',
          { tag: 'init' },
          {
            serializer: customSerializer,
            validator: (d): d is { tag: string } =>
              typeof d === 'object' && d !== null && 'tag' in d,
            mergeDefaults: (stored, defs) => ({ ...defs, ...stored }),
          },
        ),
      );
      await new Promise((r) => setTimeout(r, 10));
      wSig1.set({ tag: 'hello' });
      await new Promise((r) => setTimeout(r, 10));

      expect(workerStore.get('worker-custom')).toBe('TAG:hello');

      const wSig2 = TestBed.runInInjectionContext(() =>
        injectStorageSignal('worker-custom', { tag: 'init' }, { serializer: customSerializer }),
      );
      await new Promise((r) => setTimeout(r, 10));
      expect(wSig2()).toEqual({ tag: 'hello' });
    });

    it('should apply prefix consistently to read, write, delete, and onChange', async () => {
      await TestBed.runInInjectionContext(async () => {
        const sig = injectStorageSignal('prefs', 'light', {
          prefix: 'myapp',
        });

        expect(mockTransport.read).toHaveBeenCalledWith('myapp:prefs', {
          storageType: 'local',
          serializer: 'json',
          prefix: 'myapp',
        });
        expect(mockTransport.onChange).toHaveBeenCalledWith('myapp:prefs', expect.any(Function), {
          storageType: 'local',
          serializer: 'json',
          prefix: 'myapp',
        });

        sig.set('dark');
        expect(mockTransport.write).toHaveBeenCalledWith('myapp:prefs', 'dark', {
          storageType: 'local',
          serializer: 'json',
          prefix: 'myapp',
        });

        await sig.remove();
        expect(mockTransport.delete).toHaveBeenCalledWith('myapp:prefs', {
          storageType: 'local',
          serializer: 'json',
          prefix: 'myapp',
        });
      });
    });

    it('should merge plain object defaults with mergeDefaults: true and replace arrays/primitives/instances, or use custom merger', async () => {
      mockTransport.read = vi.fn().mockResolvedValue({ theme: 'dark' });

      await TestBed.runInInjectionContext(async () => {
        const prefs = injectStorageSignal(
          'prefs-merge',
          { theme: 'light', fontSize: 14, sidebar: true },
          { mergeDefaults: true },
        );

        await new Promise((r) => setTimeout(r, 0));
        expect(prefs()).toEqual({ theme: 'dark', fontSize: 14, sidebar: true });
      });

      // Array should be replaced, not merged
      mockTransport.read = vi.fn().mockResolvedValue([3]);
      await TestBed.runInInjectionContext(async () => {
        const arr = injectStorageSignal('arr-merge', [1, 2], { mergeDefaults: true });
        await new Promise((r) => setTimeout(r, 0));
        expect(arr()).toEqual([3]);
      });

      // Class instance (Date) should be replaced, not merged
      const storedDate = new Date('2026-06-01T00:00:00.000Z');
      mockTransport.read = vi.fn().mockResolvedValue(storedDate.toISOString());
      await TestBed.runInInjectionContext(async () => {
        const dt = injectStorageSignal('date-merge', new Date(0), {
          serializer: StorageSerializers.date,
          mergeDefaults: true,
        });
        await new Promise((r) => setTimeout(r, 0));
        expect(dt()).toEqual(storedDate);
      });

      // Custom merger function
      mockTransport.read = vi.fn().mockResolvedValue({ theme: 'dark', nested: { a: 1 } });
      await TestBed.runInInjectionContext(async () => {
        const custom = injectStorageSignal(
          'custom-merge',
          { theme: 'light', nested: { a: 0, b: 2 } },
          {
            mergeDefaults: (stored, defaults) => ({
              ...defaults,
              ...stored,
              nested: { ...defaults.nested, ...stored.nested },
            }),
          },
        );
        await new Promise((r) => setTimeout(r, 0));
        expect(custom()).toEqual({ theme: 'dark', nested: { a: 1, b: 2 } });
      });
    });

    it('should delete key and reset signal to defaultValue on remove(), reset(), and removeOnNull: true', async () => {
      await TestBed.runInInjectionContext(async () => {
        const sig = injectStorageSignal<string | null>('token', 'anon', {
          removeOnNull: true,
        });

        sig.set('secret-jwt');
        expect(sig()).toBe('secret-jwt');
        expect(mockTransport.write).toHaveBeenCalledWith('token', 'secret-jwt', {
          storageType: 'local',
          serializer: 'json',
        });

        // Writing null with removeOnNull: true deletes instead of writing "null"
        (mockTransport.write as ReturnType<typeof vi.fn>).mockClear();
        sig.set(null);
        await new Promise((r) => setTimeout(r, 0));
        expect(mockTransport.write).not.toHaveBeenCalled();
        expect(mockTransport.delete).toHaveBeenCalledWith('token', {
          storageType: 'local',
          serializer: 'json',
        });
        expect(sig()).toBe('anon');

        // update() returning null also deletes
        sig.set('jwt-2');
        sig.update(() => null);
        await new Promise((r) => setTimeout(r, 0));
        expect(mockTransport.delete).toHaveBeenCalledTimes(2);
        expect(sig()).toBe('anon');

        // Explicit remove() and reset()
        sig.set('jwt-3');
        await sig.remove();
        expect(mockTransport.delete).toHaveBeenCalledTimes(3);
        expect(sig()).toBe('anon');

        sig.set('jwt-4');
        await sig.reset();
        expect(mockTransport.delete).toHaveBeenCalledTimes(4);
        expect(sig()).toBe('anon');
      });
    });

    it('should enable onChange sync by default for all storage types in browser, allow opt-out, and validate/merge/reset onChange values', async () => {
      let changeHandler: ((val: unknown) => void) | null = null;
      mockTransport.onChange = vi.fn().mockImplementation((_key, cb) => {
        changeHandler = cb;
        return vi.fn();
      });

      await TestBed.runInInjectionContext(async () => {
        // Default local -> onChange sync enabled
        const sig = injectStorageSignal(
          'auto-sync',
          { theme: 'light', fontSize: 14 },
          {
            mergeDefaults: true,
            validator: (d): d is { theme: string; fontSize: number } =>
              typeof d === 'object' && d !== null && typeof (d as any).theme === 'string',
          },
        );
        expect(mockTransport.onChange).toHaveBeenCalledTimes(1);

        // Valid cross-tab update merges defaults
        changeHandler?.({ theme: 'dark' });
        expect(sig()).toEqual({ theme: 'dark', fontSize: 14 });
        expect(sig.error()).toBeNull();

        // Invalid cross-tab update fails validator and reverts to defaultValue
        changeHandler?.({ invalid: true });
        expect(sig()).toEqual({ theme: 'light', fontSize: 14 });
        expect(sig.error()).toBeInstanceOf(Error);

        // Valid update again, then deletion (undefined) reverts to defaultValue and clears error
        changeHandler?.({ theme: 'solarized' });
        expect(sig()).toEqual({ theme: 'solarized', fontSize: 14 });
        changeHandler?.(undefined);
        expect(sig()).toEqual({ theme: 'light', fontSize: 14 });
        expect(sig.error()).toBeNull();

        // Opt-out with crossTabSync: false
        (mockTransport.onChange as ReturnType<typeof vi.fn>).mockClear();
        injectStorageSignal('opt-out', 'v', { storageType: 'local', crossTabSync: false });
        expect(mockTransport.onChange).not.toHaveBeenCalled();

        // Non-local ('session', 'memory', 'indexeddb', 'cacheapi') also subscribe by default in browser
        injectStorageSignal('session-key', 'v', { storageType: 'session' });
        injectStorageSignal('memory-key', 'v', { storageType: 'memory' });
        injectStorageSignal('idb-key', 'v', { storageType: 'indexeddb' });
        injectStorageSignal('cache-key', 'v', { storageType: 'cacheapi' });
        expect(mockTransport.onChange).toHaveBeenCalledTimes(4);
      });

      // SSR must not subscribe to window storage events even for storageType: 'local'
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          { provide: STORAGE_TRANSPORT, useValue: mockTransport },
        ],
      });
      (mockTransport.onChange as ReturnType<typeof vi.fn>).mockClear();
      await TestBed.runInInjectionContext(async () => {
        injectStorageSignal('ssr-local', 'v', { storageType: 'local' });
        expect(mockTransport.onChange).not.toHaveBeenCalled();
      });
    });

    it('should decrypt encrypted TOON cross-tab events, ignore sessionStorage, run validator, and reset on deletion or clear', async () => {
      const localStore: Record<string, string> = {};
      const sessionStore: Record<string, string> = {};
      const mockWindow = new EventTarget();
      const mockLocalStorage = {
        getItem: (k: string) => localStore[k] ?? null,
        setItem: (k: string, v: string) => {
          localStore[k] = v;
        },
        removeItem: (k: string) => {
          delete localStore[k];
        },
        clear: () => {
          for (const k of Object.keys(localStore)) delete localStore[k];
        },
      } as unknown as Storage;
      const mockSessionStorage = {
        getItem: (k: string) => sessionStore[k] ?? null,
        setItem: (k: string, v: string) => {
          sessionStore[k] = v;
        },
        removeItem: (k: string) => {
          delete sessionStore[k];
        },
        clear: () => {
          for (const k of Object.keys(sessionStore)) delete sessionStore[k];
        },
      } as unknown as Storage;

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          { provide: WINDOW, useValue: mockWindow },
          { provide: LOCAL_STORAGE, useValue: mockLocalStorage },
          { provide: SESSION_STORAGE, useValue: mockSessionStorage },
          provideStorage(withWebStorage(), withCrypto('cross-tab-secret-key'), withToon()),
        ],
      });

      const transport = TestBed.inject(STORAGE_TRANSPORT);

      await TestBed.runInInjectionContext(async () => {
        const sig = injectStorageSignal(
          'secure-prefs',
          { role: 'guest', level: 1 },
          {
            storageType: 'local',
            serializer: 'toon',
            encrypt: true,
            mergeDefaults: true,
            validator: (d): d is { role: string; level: number } =>
              typeof d === 'object' && d !== null && typeof (d as any).role === 'string',
          },
        );
        await new Promise((r) => setTimeout(r, 10));

        // Write an encrypted TOON payload under a scratch key to get the exact ciphertext
        // without triggering same-tab notification on 'secure-prefs' before testing StorageEvent
        await transport.write(
          'secure-prefs-fixture',
          { role: 'admin' },
          { storageType: 'local', serializer: 'toon', encrypt: true },
        );
        const encryptedCiphertext = localStore['secure-prefs-fixture'];
        expect(encryptedCiphertext).toBeDefined();

        // Dispatch a sessionStorage event for the same key -> MUST be ignored
        const sessionEvt = new Event('storage') as any;
        sessionEvt.key = 'secure-prefs';
        sessionEvt.newValue = encryptedCiphertext;
        sessionEvt.storageArea = mockSessionStorage;
        mockWindow.dispatchEvent(sessionEvt);
        await new Promise((r) => setTimeout(r, 30));
        expect(sig()).toEqual({ role: 'guest', level: 1 });

        // Dispatch a localStorage event with encrypted TOON payload -> decrypts, deserializes, validates, merges defaults
        const localEvt = new Event('storage') as any;
        localEvt.key = 'secure-prefs';
        localEvt.newValue = encryptedCiphertext;
        localEvt.storageArea = mockLocalStorage;
        mockWindow.dispatchEvent(localEvt);
        await vi.waitFor(
          () => {
            expect(sig()).toEqual({ role: 'admin', level: 1 });
          },
          { timeout: 3000 },
        );

        // Cross-tab deletion (newValue: null) -> resets to defaultValue
        const deleteEvt = new Event('storage') as any;
        deleteEvt.key = 'secure-prefs';
        deleteEvt.newValue = null;
        deleteEvt.storageArea = mockLocalStorage;
        mockWindow.dispatchEvent(deleteEvt);
        expect(sig()).toEqual({ role: 'guest', level: 1 });

        // Re-apply and test storage clear (key: null) -> resets to defaultValue
        mockWindow.dispatchEvent(localEvt);
        await vi.waitFor(
          () => {
            expect(sig()).toEqual({ role: 'admin', level: 1 });
          },
          { timeout: 3000 },
        );

        const clearEvt = new Event('storage') as any;
        clearEvt.key = null;
        clearEvt.newValue = null;
        clearEvt.storageArea = mockLocalStorage;
        mockWindow.dispatchEvent(clearEvt);
        expect(sig()).toEqual({ role: 'guest', level: 1 });
      });
    });

    it('should update error() when CacheApiTransport cache.put or cache.delete rejects', async () => {
      const mockCache = {
        match: vi.fn().mockResolvedValue(undefined),
        put: vi.fn().mockRejectedValue(new Error('QuotaExceededError')),
        delete: vi.fn().mockRejectedValue(new Error('Cache delete failed')),
      };
      vi.stubGlobal('caches', { open: vi.fn().mockResolvedValue(mockCache) });

      try {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
          providers: [provideStorage(withCacheApi())],
        });

        await TestBed.runInInjectionContext(async () => {
          const sig = injectStorageSignal('user#1', 'initial', {
            storageType: 'cacheapi',
          });

          await vi.waitFor(() => {
            expect(sig.loading()).toBe(false);
          });

          sig.set('updated');
          await vi.waitFor(() => {
            expect(sig.error()?.message).toBe('QuotaExceededError');
          });

          await sig.remove();
          expect(sig.error()?.message).toBe('Cache delete failed');
        });
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });

  describe('TTL envelope and version migrations', () => {
    it('should migrate legacy un-enveloped payloads from v0 to v2, persist upgraded envelope, and skip migration on subsequent reads', async () => {
      interface UserPrefsV2 {
        displayName: string;
        theme: string;
      }

      const store = new Map<string, unknown>([['prefs', { username: 'alice' }]]);
      mockTransport.read = vi.fn(async (k: string) => store.get(k) as any);
      mockTransport.write = vi.fn(async (k: string, val: unknown) => {
        store.set(k, val);
      });

      const migrate = vi.fn((raw: unknown, fromVersion: number): UserPrefsV2 => {
        expect(fromVersion).toBe(0);
        const legacy = raw as { username: string };
        return { displayName: legacy.username, theme: 'dark' };
      });

      const sig = TestBed.runInInjectionContext(() =>
        injectStorageSignal<UserPrefsV2>(
          'prefs',
          { displayName: 'guest', theme: 'light' },
          {
            version: 2,
            migrate,
            validator: (d): d is UserPrefsV2 =>
              typeof d === 'object' &&
              d !== null &&
              typeof (d as UserPrefsV2).displayName === 'string' &&
              typeof (d as UserPrefsV2).theme === 'string',
          },
        ),
      );

      await vi.waitFor(() => {
        expect(sig()).toEqual({ displayName: 'alice', theme: 'dark' });
      });
      expect(sig.error()).toBeNull();
      expect(migrate).toHaveBeenCalledTimes(1);
      expect(store.get('prefs')).toEqual({
        __ah_storage_envelope__: 1,
        v: 2,
        data: { displayName: 'alice', theme: 'dark' },
      });

      // Second signal reading the persisted v2 envelope must NOT re-run migrate
      const sig2 = TestBed.runInInjectionContext(() =>
        injectStorageSignal<UserPrefsV2>(
          'prefs',
          { displayName: 'guest', theme: 'light' },
          { version: 2, migrate },
        ),
      );
      await vi.waitFor(() => {
        expect(sig2()).toEqual({ displayName: 'alice', theme: 'dark' });
      });
      expect(migrate).toHaveBeenCalledTimes(1);
    });

    it('should delete expired TTL entries on read and return defaultValue with error() remaining null', async () => {
      let now = 10_000;
      const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => now);
      const store = new Map<string, unknown>();
      mockTransport.read = vi.fn(async (k: string) => store.get(k) as any);
      mockTransport.write = vi.fn(async (k: string, val: unknown) => {
        store.set(k, val);
      });
      mockTransport.delete = vi.fn(async (k: string) => {
        store.delete(k);
      });

      try {
        const writerSig = TestBed.runInInjectionContext(() =>
          injectStorageSignal('session-meta', 'none', { ttl: 5_000 }),
        );
        await new Promise((r) => setTimeout(r, 0));
        writerSig.set('cached-meta');
        await new Promise((r) => setTimeout(r, 0));

        // Before expiration: returns cached value
        now = 14_999;
        const activeSig = TestBed.runInInjectionContext(() =>
          injectStorageSignal('session-meta', 'none', { ttl: 5_000 }),
        );
        await vi.waitFor(() => {
          expect(activeSig()).toBe('cached-meta');
        });
        expect(activeSig.error()).toBeNull();

        // After expiration: deletes key and returns defaultValue with error() === null
        now = 15_000;
        const expiredSig = TestBed.runInInjectionContext(() =>
          injectStorageSignal('session-meta', 'none', { ttl: 5_000 }),
        );
        await vi.waitFor(() => {
          expect(mockTransport.delete).toHaveBeenCalledWith('session-meta', {
            storageType: 'local',
            serializer: 'json',
          });
        });
        expect(expiredSig()).toBe('none');
        expect(expiredSig.error()).toBeNull();
        expect(store.has('session-meta')).toBe(false);
      } finally {
        nowSpy.mockRestore();
      }
    });

    it('should unwrap envelopes and handle expired and migrated payloads on cross-tab onChange', async () => {
      let now = 50_000;
      const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => now);
      let changeHandler: ((val: unknown) => void) | undefined;
      mockTransport.onChange = vi.fn().mockImplementation((_k, cb) => {
        changeHandler = cb;
        return vi.fn();
      });

      try {
        await TestBed.runInInjectionContext(async () => {
          const sig = injectStorageSignal(
            'sync-ver',
            { label: 'default' },
            {
              version: 2,
              ttl: 10_000,
              migrate: async (raw, v) => {
                expect(v).toBe(1);
                return { label: `${(raw as { name: string }).name}-v2` };
              },
              validator: (d): d is { label: string } =>
                typeof d === 'object' &&
                d !== null &&
                typeof (d as { label: unknown }).label === 'string',
            },
          );
          await new Promise((r) => setTimeout(r, 0));

          // Valid v2 envelope from Tab A
          changeHandler?.({
            __ah_storage_envelope__: 1,
            v: 2,
            data: { label: 'from-tab-a' },
            expiresAt: 60_000,
          });
          expect(sig()).toEqual({ label: 'from-tab-a' });
          expect(sig.error()).toBeNull();

          // Lower-version v1 envelope from Tab A -> migrates async & persists v2
          changeHandler?.({
            __ah_storage_envelope__: 1,
            v: 1,
            data: { name: 'legacy' },
            expiresAt: 60_000,
          });
          await vi.waitFor(() => {
            expect(sig()).toEqual({ label: 'legacy-v2' });
          });
          expect(sig.error()).toBeNull();
          expect(mockTransport.write).toHaveBeenCalledWith(
            'sync-ver',
            expect.objectContaining({
              __ah_storage_envelope__: 1,
              v: 2,
              data: { label: 'legacy-v2' },
            }),
            expect.objectContaining({ storageType: 'local', serializer: 'json' }),
          );

          // Expired envelope from Tab A -> deletes key and resets to defaultValue without drift error
          now = 70_000;
          changeHandler?.({
            __ah_storage_envelope__: 1,
            v: 2,
            data: { label: 'stale' },
            expiresAt: 65_000,
          });
          expect(sig()).toEqual({ label: 'default' });
          expect(sig.error()).toBeNull();
          expect(mockTransport.delete).toHaveBeenCalledWith(
            'sync-ver',
            expect.objectContaining({ storageType: 'local', serializer: 'json' }),
          );
        });
      } finally {
        nowSpy.mockRestore();
      }
    });

    it('should report structured error and preserve persisted data when migrate is missing, throws, or fails validator', async () => {
      mockTransport.read = vi.fn().mockResolvedValue({ legacy: true });

      const missingSig = TestBed.runInInjectionContext(() =>
        injectStorageSignal('mig-missing', { ok: true }, { version: 2 }),
      );
      await vi.waitFor(() => {
        expect(missingSig.error()).not.toBeNull();
      });
      expect(missingSig()).toEqual({ ok: true });
      expect((missingSig.error() as { code?: string })?.code).toBe('MIGRATION_MISSING');
      expect(mockTransport.write).not.toHaveBeenCalled();

      const throwingSig = TestBed.runInInjectionContext(() =>
        injectStorageSignal(
          'mig-throw',
          { ok: true },
          {
            version: 2,
            migrate: () => {
              throw new Error('boom');
            },
          },
        ),
      );
      await vi.waitFor(() => {
        expect(throwingSig.error()).not.toBeNull();
      });
      expect(throwingSig()).toEqual({ ok: true });
      expect((throwingSig.error() as { code?: string })?.code).toBe('MIGRATION_FAILED');
      expect(mockTransport.write).not.toHaveBeenCalled();

      const invalidMigSig = TestBed.runInInjectionContext(() =>
        injectStorageSignal(
          'mig-invalid',
          { ok: true },
          {
            version: 2,
            migrate: () => ({ ok: 'nope' }) as unknown as { ok: boolean },
            validator: (d): d is { ok: boolean } =>
              typeof d === 'object' && d !== null && typeof (d as { ok: unknown }).ok === 'boolean',
          },
        ),
      );
      await vi.waitFor(() => {
        expect(invalidMigSig.error()).not.toBeNull();
      });
      expect(invalidMigSig()).toEqual({ ok: true });
      expect((invalidMigSig.error() as { code?: string })?.code).toBe('VALIDATION_FAILED');
      expect(mockTransport.write).not.toHaveBeenCalled();
    });

    it('should support TTL and version envelopes with encrypt: true, TOON serializer, and inline serializers', async () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [provideStorage(withCrypto('ttl-secret-key'), withToon())],
      });

      const encSig1 = TestBed.runInInjectionContext(() =>
        injectStorageSignal(
          'enc-toon-ttl',
          { role: 'guest' },
          {
            storageType: 'memory',
            serializer: 'toon',
            encrypt: true,
            version: 1,
            ttl: 60_000,
          },
        ),
      );
      await new Promise((r) => setTimeout(r, 10));
      encSig1.set({ role: 'admin' });
      await new Promise((r) => setTimeout(r, 450));

      const encSig2 = TestBed.runInInjectionContext(() =>
        injectStorageSignal(
          'enc-toon-ttl',
          { role: 'guest' },
          {
            storageType: 'memory',
            serializer: 'toon',
            encrypt: true,
            version: 1,
            ttl: 60_000,
          },
        ),
      );
      await vi.waitFor(
        () => {
          expect(encSig2()).toEqual({ role: 'admin' });
        },
        { timeout: 3000 },
      );
      expect(encSig2.error()).toBeNull();
    });

    it('should behave consistently across all five storageType values and with inline serializers', async () => {
      const storageTypes = ['local', 'session', 'indexeddb', 'cacheapi', 'memory'] as const;

      for (const storageType of storageTypes) {
        const backing = new Map<string, unknown>([[`key-${storageType}`, { old: storageType }]]);
        mockTransport.read = vi.fn(async (k: string) => backing.get(k) as any);
        mockTransport.write = vi.fn(async (k: string, val: unknown) => {
          backing.set(k, val);
        });

        await TestBed.runInInjectionContext(async () => {
          const sig = injectStorageSignal(
            `key-${storageType}`,
            { current: 'default' },
            {
              storageType,
              version: 1,
              ttl: 30_000,
              migrate: (raw) => ({ current: (raw as { old: string }).old }),
            },
          );

          await vi.waitFor(() => {
            expect(sig()).toEqual({ current: storageType });
          });
          expect(sig.error()).toBeNull();
          expect(backing.get(`key-${storageType}`)).toEqual(
            expect.objectContaining({
              __ah_storage_envelope__: 1,
              v: 1,
              data: { current: storageType },
              expiresAt: expect.any(Number),
            }),
          );
        });
      }
    });
  });

  describe('same-tab multi-consumer synchronization', () => {
    it('should synchronize two injectStorageSignal consumers on set, update, remove, and reset across local, session, and memory storage', async () => {
      const localStore: Record<string, string> = {};
      const sessionStore: Record<string, string> = {};
      const mockWindow = new EventTarget();
      const createStorage = (backing: Record<string, string>) =>
        ({
          getItem: (k: string) => backing[k] ?? null,
          setItem: (k: string, v: string) => {
            backing[k] = v;
          },
          removeItem: (k: string) => {
            delete backing[k];
          },
          clear: () => {
            for (const k of Object.keys(backing)) delete backing[k];
          },
        }) as unknown as Storage;

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          { provide: WINDOW, useValue: mockWindow },
          { provide: LOCAL_STORAGE, useValue: createStorage(localStore) },
          { provide: SESSION_STORAGE, useValue: createStorage(sessionStore) },
          provideStorage(withWebStorage()),
        ],
      });

      for (const storageType of ['local', 'session', 'memory'] as const) {
        await TestBed.runInInjectionContext(async () => {
          const key = `same-tab-sig-${storageType}`;
          const sigA = injectStorageSignal(key, { count: 0 }, { storageType });
          const sigB = injectStorageSignal(key, { count: 0 }, { storageType });
          const optedOut = injectStorageSignal(
            key,
            { count: 0 },
            { storageType, crossTabSync: false },
          );

          await new Promise((r) => setTimeout(r, 10));

          sigA.set({ count: 1 });
          await vi.waitFor(() => {
            expect(sigB()).toEqual({ count: 1 });
          });
          expect(optedOut()).toEqual({ count: 0 });

          sigB.update((curr) => ({ count: curr.count + 4 }));
          await vi.waitFor(() => {
            expect(sigA()).toEqual({ count: 5 });
          });

          await sigA.remove();
          await vi.waitFor(() => {
            expect(sigB()).toEqual({ count: 0 });
          });

          sigB.set({ count: 9 });
          await vi.waitFor(() => {
            expect(sigA()).toEqual({ count: 9 });
          });

          await sigB.reset();
          await vi.waitFor(() => {
            expect(sigA()).toEqual({ count: 0 });
          });
        });
      }
    });

    it('should not cause feedback loops when migrating or expiring payloads with multiple same-tab consumers', async () => {
      const localStore: Record<string, string> = {};
      const mockWindow = new EventTarget();
      const mockLocalStorage = {
        getItem: (k: string) => localStore[k] ?? null,
        setItem: vi.fn((k: string, v: string) => {
          localStore[k] = v;
        }),
        removeItem: vi.fn((k: string) => {
          delete localStore[k];
        }),
        clear: vi.fn(),
      } as unknown as Storage;

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          { provide: WINDOW, useValue: mockWindow },
          { provide: LOCAL_STORAGE, useValue: mockLocalStorage },
          { provide: SESSION_STORAGE, useValue: mockLocalStorage },
          provideStorage(withWebStorage()),
        ],
      });

      const migrate = vi.fn((raw: unknown) => ({
        displayName: (raw as { username: string }).username,
      }));
      localStore['mig-same-tab'] = JSON.stringify({ username: 'alice' });

      await TestBed.runInInjectionContext(async () => {
        const sigA = injectStorageSignal(
          'mig-same-tab',
          { displayName: 'guest' },
          { version: 2, migrate },
        );
        const sigB = injectStorageSignal(
          'mig-same-tab',
          { displayName: 'guest' },
          { version: 2, migrate },
        );

        await vi.waitFor(() => {
          expect(sigA()).toEqual({ displayName: 'alice' });
          expect(sigB()).toEqual({ displayName: 'alice' });
        });
        await new Promise((r) => setTimeout(r, 20));

        // Must terminate without repeated migration writes
        expect(
          (mockLocalStorage.setItem as ReturnType<typeof vi.fn>).mock.calls.length,
        ).toBeLessThanOrEqual(2);
      });
    });
  });
});
