import { describe, it, expect, beforeEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DestroyRef, Injector, PLATFORM_ID, signal } from '@angular/core';
import { LOCAL_STORAGE, SESSION_STORAGE, WINDOW } from '@angular-helpers/core';
import { injectStorageResource } from './inject-storage-resource';
import { StorageTransport } from '../services/storage-transport';
import { STORAGE_LOGGER, STORAGE_TRANSPORT } from '../tokens/storage.tokens';
import { StorageSerializers } from '../utils/storage-serializers';
import { DefaultStorageTransport } from '@angular-helpers/storage/transports';
import { provideStorage } from '../providers';
import { withWebStorage } from '../features';

describe('injectStorageResource', () => {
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
    expect(() => injectStorageResource('user-pref', 'light-mode', opts)).toThrow(
      /injectStorageResource/,
    );
  });

  it('should fallback to DefaultStorageTransport if STORAGE_TRANSPORT is not provided', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [DefaultStorageTransport],
    });

    await TestBed.runInInjectionContext(async () => {
      const opts = { storageType: 'local', serializer: 'json' } as const;
      const { resource } = injectStorageResource('fallback-key', 'default-val', opts);

      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(resource.value()).toBe('default-val');
    });
  });

  it('should initialize with default value if transport has no persisted data', async () => {
    await TestBed.runInInjectionContext(async () => {
      const { resource } = injectStorageResource('user-pref', 'light-mode');

      // Wait for the resource to resolve the loader
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(mockTransport.read).toHaveBeenCalledWith('user-pref', {
        storageType: 'local',
        serializer: 'json',
      });
      expect(resource.value()).toBe('light-mode');
    });
  });

  it('should restore persisted value asynchronously from L2 transport', async () => {
    mockTransport.read = vi.fn().mockResolvedValue('dark-mode');

    await TestBed.runInInjectionContext(async () => {
      const { resource } = injectStorageResource('user-pref', 'light-mode', {
        storageType: 'local',
        serializer: 'json',
      });

      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(resource.value()).toBe('dark-mode');
      expect(resource.error()).toBeUndefined();
    });
  });

  it('should validate restored data and auto-repair schema drift when validator fails', async () => {
    const invalidData = { corrupted: true };
    mockTransport.read = vi.fn().mockResolvedValue(invalidData);
    const consoleWarnSpy = vi
      .spyOn(TestBed.inject(STORAGE_LOGGER), 'warn')
      .mockImplementation(() => {});

    const defaultVal = { valid: true, version: 2 };
    const validator = (data: any): data is typeof defaultVal =>
      Boolean(data?.valid && data?.version === 2);

    await TestBed.runInInjectionContext(async () => {
      const opts = { storageType: 'local', serializer: 'json' as const, validator };
      const { resource } = injectStorageResource('drift-key', defaultVal, opts);

      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(consoleWarnSpy).toHaveBeenCalledWith(
        expect.stringContaining('[injectStorageResource] Schema drift detected for key: drift-key'),
      );
      expect(mockTransport.write).toHaveBeenCalledWith('drift-key', defaultVal, opts);
      expect(resource.value()).toEqual(defaultVal);
    });

    consoleWarnSpy.mockRestore();
  });

  it('should persist changes reactively when using set and handle undefined values', async () => {
    await TestBed.runInInjectionContext(async () => {
      const opts = { storageType: 'local', serializer: 'json' } as const;
      const { resource, set } = injectStorageResource<string | undefined>(
        'user-pref',
        'light-mode',
        opts,
      );

      set('dark-mode');
      expect(resource.value()).toBe('dark-mode');
      expect(mockTransport.write).toHaveBeenCalledWith('user-pref', 'dark-mode', opts);

      // Set undefined
      set(undefined);
      expect(resource.value()).toBeUndefined();
      expect(mockTransport.write).toHaveBeenCalledWith('user-pref', undefined, opts);
    });
  });

  it('should update resource reactively using update function', async () => {
    await TestBed.runInInjectionContext(async () => {
      const opts = { storageType: 'local', serializer: 'json' } as const;
      const { resource, update } = injectStorageResource('counter', 10, opts);

      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(resource.value()).toBe(10);

      update((curr) => (curr ? curr + 5 : 5));
      expect(resource.value()).toBe(15);
      expect(mockTransport.write).toHaveBeenCalledWith('counter', 15, opts);
    });
  });

  it('should catch, log, and expose writeError if transport.write fails', async () => {
    const consoleErrorSpy = vi
      .spyOn(TestBed.inject(STORAGE_LOGGER), 'error')
      .mockImplementation(() => {});
    const quotaError = new DOMException('Quota exceeded', 'QuotaExceededError');
    mockTransport.write = vi.fn().mockRejectedValue(quotaError);

    await TestBed.runInInjectionContext(async () => {
      const opts = { storageType: 'local', serializer: 'json' } as const;
      const { set, writeError } = injectStorageResource('write-err', 'val', opts);

      expect(writeError()).toBeNull();
      set('new-val');
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('[injectStorageResource] Error writing key: write-err'),
        quotaError,
      );
      expect(writeError()).toBe(quotaError);
    });

    consoleErrorSpy.mockRestore();
  });

  it('should wrap non-Error write rejections, clear on next write, and ignore stale write failures', async () => {
    let rejectFirstWrite!: (err: unknown) => void;
    mockTransport.write = vi
      .fn()
      .mockRejectedValueOnce('raw resource write error')
      .mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectFirstWrite = reject;
          }),
      )
      .mockResolvedValueOnce(undefined);

    await TestBed.runInInjectionContext(async () => {
      const { set, update, writeError } = injectStorageResource('write-err-race', 'v0');

      update(() => 'v1');
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(writeError()).toBeInstanceOf(Error);
      expect(writeError()?.message).toBe('raw resource write error');

      set('v2');
      expect(writeError()).toBeNull();
      set('v3');
      rejectFirstWrite(new Error('Stale failure'));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(writeError()).toBeNull();
    });
  });

  it('should handle transport read failures gracefully', async () => {
    const error = new Error('IndexedDB blocked');
    mockTransport.read = vi.fn().mockRejectedValue(error);

    await TestBed.runInInjectionContext(async () => {
      const { resource } = injectStorageResource('secure-data', 'default-value', {
        storageType: 'indexeddb',
        serializer: 'json',
      });

      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(resource.error()).toEqual(error);
    });
  });

  it('should subscribe to multi-tab onChange and cleanup on DestroyRef destruction', async () => {
    let changeHandler: ((val: any) => void) | null = null;
    const unsubSpy = vi.fn();
    mockTransport.onChange = vi.fn().mockImplementation((_key, cb) => {
      changeHandler = cb;
      return unsubSpy;
    });

    await TestBed.runInInjectionContext(async () => {
      const destroyRef = TestBed.inject(DestroyRef);
      const onDestroySpy = vi.spyOn(destroyRef, 'onDestroy');

      const { resource } = injectStorageResource('sync-key', 'init', {
        storageType: 'local',
        serializer: 'json',
        crossTabSync: true,
      });

      expect(mockTransport.onChange).toHaveBeenCalledWith('sync-key', expect.any(Function), {
        storageType: 'local',
        serializer: 'json',
        crossTabSync: true,
      });
      expect(onDestroySpy).toHaveBeenCalled();

      // Trigger change
      changeHandler?.('remotely-updated');
      expect(resource.value()).toBe('remotely-updated');

      // Call all registered destroy callbacks
      for (const call of onDestroySpy.mock.calls) {
        call[0]();
      }
      expect(unsubSpy).toHaveBeenCalled();
    });
  });

  it('should work outside an injection context with an explicit injector for a static key and strip injector from transport options', async () => {
    const injector = TestBed.inject(Injector);
    const { resource, set } = injectStorageResource('explicit-res-key', 'init', {
      storageType: 'local',
      serializer: 'json',
      injector,
    });

    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(resource.value()).toBe('init');

    const readOpts = (mockTransport.read as ReturnType<typeof vi.fn>).mock.calls[0][1];
    expect(readOpts).toEqual({ storageType: 'local', serializer: 'json' });
    expect('injector' in readOpts).toBe(false);

    set('updated');
    const writeOpts = (mockTransport.write as ReturnType<typeof vi.fn>).mock.calls[0][2];
    expect(writeOpts).toEqual({ storageType: 'local', serializer: 'json' });
    expect('injector' in writeOpts).toBe(false);
  });

  it('should work outside an injection context with an explicit injector for a reactive Signal<string> key', async () => {
    const injector = TestBed.inject(Injector);
    const keySig = signal('res-a');
    mockTransport.read = vi.fn().mockImplementation(async (k: string) => `val-${k}`);

    const { resource } = injectStorageResource(keySig, 'default', {
      storageType: 'local',
      serializer: 'json',
      injector,
    });

    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(resource.value()).toBe('val-res-a');

    keySig.set('res-b');
    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(resource.value()).toBe('val-res-b');

    const lastReadOpts = (mockTransport.read as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[1];
    expect('injector' in lastReadOpts).toBe(false);
  });

  it('should support inline serializers, prefix, mergeDefaults, remove/reset, removeOnNull, and validated cross-tab sync', async () => {
    let changeHandler: ((val: unknown) => void) | null = null;
    mockTransport.onChange = vi.fn().mockImplementation((_key, cb) => {
      changeHandler = cb;
      return vi.fn();
    });
    mockTransport.read = vi.fn().mockResolvedValue({ theme: 'dark' });

    await TestBed.runInInjectionContext(async () => {
      const res = injectStorageResource(
        'settings',
        { theme: 'light', compact: false },
        {
          prefix: 'app',
          mergeDefaults: true,
          removeOnNull: true,
          validator: (d): d is { theme: string; compact: boolean } =>
            typeof d === 'object' && d !== null && typeof (d as any).theme === 'string',
        },
      );

      await new Promise((r) => setTimeout(r, 10));
      expect(mockTransport.read).toHaveBeenCalledWith('app:settings', {
        storageType: 'local',
        serializer: 'json',
        prefix: 'app',
        validator: expect.any(Function),
      });
      expect(res.resource.value()).toEqual({ theme: 'dark', compact: false });

      // Cross-tab update merges defaults
      changeHandler?.({ theme: 'contrast' });
      expect(res.resource.value()).toEqual({ theme: 'contrast', compact: false });

      // Invalid cross-tab update reverts to defaultValue
      changeHandler?.('invalid');
      expect(res.resource.value()).toEqual({ theme: 'light', compact: false });

      // Cross-tab deletion reverts to defaultValue
      changeHandler?.({ theme: 'dark' });
      changeHandler?.(undefined);
      expect(res.resource.value()).toEqual({ theme: 'light', compact: false });

      // remove() and reset()
      await res.remove();
      expect(mockTransport.delete).toHaveBeenCalledWith('app:settings', expect.any(Object));
      await res.reset();
      expect(mockTransport.delete).toHaveBeenCalledTimes(2);

      // removeOnNull: true deletes on set(undefined)
      (mockTransport.write as ReturnType<typeof vi.fn>).mockClear();
      res.set(undefined);
      await new Promise((r) => setTimeout(r, 0));
      expect(mockTransport.write).not.toHaveBeenCalled();
      expect(mockTransport.delete).toHaveBeenCalledTimes(3);
      expect(res.resource.value()).toEqual({ theme: 'light', compact: false });
    });

    // Inline Date serializer round-trip
    const d = new Date('2026-08-15T10:00:00.000Z');
    mockTransport.read = vi.fn().mockResolvedValue(d.toISOString());
    await TestBed.runInInjectionContext(async () => {
      const res = injectStorageResource('last-login', new Date(0), {
        serializer: StorageSerializers.date,
      });
      await new Promise((r) => setTimeout(r, 10));
      expect(res.resource.value()).toEqual(d);

      const nextDate = new Date('2026-09-01T00:00:00.000Z');
      res.set(nextDate);
      expect(mockTransport.write).toHaveBeenCalledWith('last-login', nextDate.toISOString(), {
        storageType: 'local',
        serializer: 'json',
      });
    });

    // SSR does not register onChange
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: STORAGE_TRANSPORT, useValue: mockTransport },
      ],
    });
    (mockTransport.onChange as ReturnType<typeof vi.fn>).mockClear();
    await TestBed.runInInjectionContext(async () => {
      injectStorageResource('ssr-res', 'init');
      expect(mockTransport.onChange).not.toHaveBeenCalled();
    });
  });

  describe('TTL envelope and version migrations', () => {
    it('should migrate legacy un-enveloped payloads from v0 to vN and persist the upgraded envelope', async () => {
      interface PrefsV2 {
        displayName: string;
        theme: string;
      }

      mockTransport.read = vi.fn().mockResolvedValue({ username: 'alice' });

      await TestBed.runInInjectionContext(async () => {
        const res = injectStorageResource<PrefsV2>(
          'prefs',
          { displayName: 'guest', theme: 'light' },
          {
            version: 2,
            mergeDefaults: true,
            migrate: async (raw, version) => {
              expect(version).toBe(0);
              const old = raw as { username: string };
              return { displayName: old.username } as PrefsV2;
            },
            validator: (d): d is PrefsV2 =>
              typeof d === 'object' && d !== null && typeof (d as PrefsV2).displayName === 'string',
          },
        );

        await vi.waitFor(() => {
          expect(res.resource.value()).toEqual({ displayName: 'alice', theme: 'light' });
        });

        expect(res.writeError()).toBeNull();
        expect(mockTransport.write).toHaveBeenCalledWith(
          'prefs',
          expect.objectContaining({
            __ah_storage_envelope__: 1,
            v: 2,
            data: { displayName: 'alice', theme: 'light' },
          }),
          expect.objectContaining({ storageType: 'local', serializer: 'json' }),
        );
      });
    });

    it('should delete expired entries on read and return defaultValue without errors', async () => {
      const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(20_000);
      mockTransport.read = vi.fn().mockResolvedValue({
        __ah_storage_envelope__: 1,
        v: 0,
        data: 'stale-token',
        expiresAt: 10_000,
      });

      try {
        await TestBed.runInInjectionContext(async () => {
          const res = injectStorageResource('session-token', 'empty', { ttl: 5_000 });
          await vi.waitFor(() => {
            expect(res.resource.value()).toBe('empty');
          });
          expect(mockTransport.delete).toHaveBeenCalledWith('session-token', {
            storageType: 'local',
            serializer: 'json',
          });
          expect(res.resource.error()).toBeUndefined();
          expect(res.writeError()).toBeNull();
        });
      } finally {
        nowSpy.mockRestore();
      }
    });

    it('should fall back to defaultValue and report structured error when migration fails', async () => {
      mockTransport.read = vi.fn().mockResolvedValue({ legacy: true });
      const warnSpy = vi.spyOn(TestBed.inject(STORAGE_LOGGER), 'warn').mockImplementation(() => {});

      try {
        await TestBed.runInInjectionContext(async () => {
          const res = injectStorageResource(
            'broken-mig',
            { count: 0 },
            {
              version: 2,
              migrate: () => {
                throw new Error('migration exploded');
              },
            },
          );

          await vi.waitFor(() => {
            expect(res.resource.value()).toEqual({ count: 0 });
          });

          expect(res.writeError()?.name).toBe('StorageMigrationError');
          expect(mockTransport.write).not.toHaveBeenCalled();
          expect(warnSpy).toHaveBeenCalled();
        });
      } finally {
        warnSpy.mockRestore();
      }
    });

    it('should clear stale writeError on valid reload, valid key switch, and empty key switch', async () => {
      const warnSpy = vi.spyOn(TestBed.inject(STORAGE_LOGGER), 'warn').mockImplementation(() => {});
      let badPayload: unknown = { legacy: true };
      mockTransport.read = vi.fn().mockImplementation(async (k: string) => {
        if (k === 'bad-key') return badPayload;
        if (k === 'good-key') {
          return { __ah_storage_envelope__: 1, v: 2, data: { count: 9 } };
        }
        return undefined;
      });

      try {
        const keySig = signal('bad-key');
        await TestBed.runInInjectionContext(async () => {
          const res = injectStorageResource(
            keySig,
            { count: 0 },
            {
              version: 2,
              migrate: () => {
                throw new Error('migration exploded');
              },
            },
          );

          await vi.waitFor(() => {
            expect(res.writeError()?.name).toBe('StorageMigrationError');
          });

          // Switch to valid key -> clears writeError
          keySig.set('good-key');
          await vi.waitFor(() => {
            expect(res.resource.value()).toEqual({ count: 9 });
          });
          expect(res.writeError()).toBeNull();

          // Switch back to failing key -> sets writeError again
          keySig.set('bad-key');
          await vi.waitFor(() => {
            expect(res.writeError()?.name).toBe('StorageMigrationError');
          });

          // Switch to empty key -> clears writeError
          keySig.set('empty-key');
          await vi.waitFor(() => {
            expect(res.writeError()).toBeNull();
          });
          expect(res.resource.value()).toEqual({ count: 0 });

          // Switch back to failing key, then fix stored payload and reload -> clears writeError
          keySig.set('bad-key');
          await vi.waitFor(() => {
            expect(res.writeError()?.name).toBe('StorageMigrationError');
          });

          badPayload = { __ah_storage_envelope__: 1, v: 2, data: { count: 12 } };
          res.resource.reload();
          await vi.waitFor(() => {
            expect(res.resource.value()).toEqual({ count: 12 });
          });
          expect(res.writeError()).toBeNull();
        });
      } finally {
        warnSpy.mockRestore();
      }
    });

    it('should not let an aborted read from a previous key overwrite writeError for the active key', async () => {
      const warnSpy = vi.spyOn(TestBed.inject(STORAGE_LOGGER), 'warn').mockImplementation(() => {});
      let resolveSlowRead!: (val: unknown) => void;
      mockTransport.read = vi.fn().mockImplementation((k: string) => {
        if (k === 'slow-bad') {
          return new Promise((resolve) => {
            resolveSlowRead = resolve;
          });
        }
        return Promise.resolve({
          __ah_storage_envelope__: 1,
          v: 2,
          data: { count: 5 },
        });
      });

      try {
        const keySig = signal('slow-bad');
        await TestBed.runInInjectionContext(async () => {
          const res = injectStorageResource(
            keySig,
            { count: 0 },
            {
              version: 2,
              migrate: () => {
                throw new Error('stale migration failure');
              },
            },
          );

          await new Promise((r) => setTimeout(r, 10));
          keySig.set('fast-good');

          await vi.waitFor(() => {
            expect(res.resource.value()).toEqual({ count: 5 });
          });
          expect(res.writeError()).toBeNull();

          resolveSlowRead({ legacy: true });
          await new Promise((r) => setTimeout(r, 15));

          expect(res.resource.value()).toEqual({ count: 5 });
          expect(res.writeError()).toBeNull();
        });
      } finally {
        warnSpy.mockRestore();
      }
    });

    it('should catch and warn on expiry delete, drift repair, and migration writeback rejections without failing resource load', async () => {
      const warnSpy = vi.spyOn(TestBed.inject(STORAGE_LOGGER), 'warn').mockImplementation(() => {});
      const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(20_000);
      const storageErr = new Error('Storage write/delete blocked');

      try {
        // 1. Expired key delete rejection
        mockTransport.read = vi.fn().mockResolvedValue({
          __ah_storage_envelope__: 1,
          v: 0,
          data: 'expired-val',
          expiresAt: 10_000,
        });
        mockTransport.delete = vi.fn().mockRejectedValue(storageErr);

        await TestBed.runInInjectionContext(async () => {
          const res = injectStorageResource('expired-del-fail', 'default-val', { ttl: 5_000 });
          await vi.waitFor(() => {
            expect(res.resource.value()).toBe('default-val');
          });
          expect(res.resource.error()).toBeUndefined();
          expect(res.writeError()).toBeNull();
          expect(warnSpy).toHaveBeenCalledWith(
            expect.stringContaining('expired-del-fail'),
            storageErr,
          );
        });

        // 2. Drift repair write rejection
        warnSpy.mockClear();
        mockTransport.read = vi.fn().mockResolvedValue('corrupted');
        mockTransport.write = vi.fn().mockRejectedValue(storageErr);

        await TestBed.runInInjectionContext(async () => {
          const res = injectStorageResource('drift-write-fail', 'default-val', {
            validator: (v): v is string => v === 'valid-only',
          });
          await vi.waitFor(() => {
            expect(res.resource.value()).toBe('default-val');
          });
          expect(res.resource.error()).toBeUndefined();
          expect(res.writeError()).toBeNull();
          expect(warnSpy).toHaveBeenCalledWith(
            expect.stringContaining('drift-write-fail'),
            storageErr,
          );
        });

        // 3. Migration writeback rejection
        warnSpy.mockClear();
        mockTransport.read = vi.fn().mockResolvedValue({ legacyName: 'Grace' });
        mockTransport.write = vi.fn().mockRejectedValue(storageErr);

        await TestBed.runInInjectionContext(async () => {
          const res = injectStorageResource(
            'mig-write-fail',
            { name: 'guest' },
            {
              version: 2,
              migrate: (raw) => ({ name: (raw as { legacyName: string }).legacyName }),
            },
          );
          await vi.waitFor(() => {
            expect(res.resource.value()).toEqual({ name: 'Grace' });
          });
          expect(res.resource.error()).toBeUndefined();
          expect(res.writeError()).toBeNull();
          expect(warnSpy).toHaveBeenCalledWith(
            expect.stringContaining('mig-write-fail'),
            storageErr,
          );
        });
      } finally {
        nowSpy.mockRestore();
        warnSpy.mockRestore();
      }
    });
  });

  describe('same-tab multi-consumer synchronization', () => {
    it('should synchronize two injectStorageResource instances on set, update, remove, and reset and honor crossTabSync: false', async () => {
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

      for (const storageType of ['local', 'session'] as const) {
        await TestBed.runInInjectionContext(async () => {
          const key = `isr-same-tab-${storageType}`;
          const resA = injectStorageResource(key, { count: 0 }, { storageType });
          const resB = injectStorageResource(key, { count: 0 }, { storageType });
          const optedOut = injectStorageResource(
            key,
            { count: 0 },
            { storageType, crossTabSync: false },
          );

          await vi.waitFor(() => {
            expect(resA.resource.value()).toEqual({ count: 0 });
            expect(resB.resource.value()).toEqual({ count: 0 });
          });

          resA.set({ count: 3 });
          await vi.waitFor(() => {
            expect(resB.resource.value()).toEqual({ count: 3 });
          });
          expect(optedOut.resource.value()).toEqual({ count: 0 });

          resB.update((curr) => ({ count: (curr?.count ?? 0) + 7 }));
          await vi.waitFor(() => {
            expect(resA.resource.value()).toEqual({ count: 10 });
          });

          await resA.remove();
          await vi.waitFor(() => {
            expect(resB.resource.value()).toEqual({ count: 0 });
          });

          resB.set({ count: 12 });
          await vi.waitFor(() => {
            expect(resA.resource.value()).toEqual({ count: 12 });
          });

          await resB.reset();
          await vi.waitFor(() => {
            expect(resA.resource.value()).toEqual({ count: 0 });
          });
        });
      }
    });
  });
});
