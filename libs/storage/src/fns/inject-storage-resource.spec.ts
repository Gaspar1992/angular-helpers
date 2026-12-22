import { describe, it, expect, beforeEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DestroyRef, Injector, signal } from '@angular/core';
import { injectStorageResource } from './inject-storage-resource';
import { StorageTransport } from '../services/storage-transport';
import { STORAGE_LOGGER, STORAGE_TRANSPORT } from '../tokens/storage.tokens';
import { DefaultStorageTransport } from '@angular-helpers/storage/transports';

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

      expect(mockTransport.onChange).toHaveBeenCalledWith('sync-key', expect.any(Function));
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
});
