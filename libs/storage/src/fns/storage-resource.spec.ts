import { describe, it, expect, beforeEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { makeStateKey, PLATFORM_ID, signal, TransferState } from '@angular/core';
import { LOCAL_STORAGE, SESSION_STORAGE, WINDOW } from '@angular-helpers/core';
import { storageResource, persistedResource } from './storage-resource';
import type { StorageTransport } from '../services/storage-transport';
import { STORAGE_LOGGER, STORAGE_TRANSPORT } from '../tokens/storage.tokens';
import { StorageSerializers } from '../utils/storage-serializers';
import { provideStorage } from '../providers';
import { withCacheApi, withWebStorage } from '../features';

describe('storageResource', () => {
  let mockTransport: StorageTransport & { onChange?: any };

  beforeEach(() => {
    mockTransport = {
      read: vi.fn().mockResolvedValue(undefined),
      write: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(undefined),
      onChange: vi.fn().mockReturnValue(vi.fn()),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: STORAGE_TRANSPORT, useValue: mockTransport },
        { provide: PLATFORM_ID, useValue: 'browser' },
      ],
    });
  });

  it('should throw an error when called outside of an injection context', () => {
    expect(() => storageResource({ key: 'user-pref', defaultValue: 'dark' })).toThrow(
      /storageResource/,
    );
  });

  it('should initialize with default value if storage transport has no data', async () => {
    await TestBed.runInInjectionContext(async () => {
      const res = storageResource({
        key: 'theme',
        defaultValue: 'light',
      });

      await new Promise((r) => setTimeout(r, 10));
      expect(mockTransport.read).toHaveBeenCalledWith('theme', {
        serializer: 'json',
        storageType: 'local',
      });
      expect(res.value()).toBe('light');
    });
  });

  it('should hydrate from storage when cached value exists', async () => {
    mockTransport.read = vi.fn().mockResolvedValue('persisted-theme');

    await TestBed.runInInjectionContext(async () => {
      const res = storageResource({
        key: 'theme',
        defaultValue: 'light',
      });

      await new Promise((r) => setTimeout(r, 10));
      expect(res.value()).toBe('persisted-theme');
    });
  });

  it('should perform optimistic updates and persist to transport', async () => {
    await TestBed.runInInjectionContext(async () => {
      const res = storageResource({
        key: 'theme',
        defaultValue: 'light',
      });

      await new Promise((r) => setTimeout(r, 10));
      expect(res.value()).toBe('light');

      await res.set('dark');
      expect(res.value()).toBe('dark');
      expect(mockTransport.write).toHaveBeenCalledWith('theme', 'dark', {
        serializer: 'json',
        storageType: 'local',
      });

      await res.update((curr) => `${curr}-mode`);
      expect(res.value()).toBe('dark-mode');
      expect(mockTransport.write).toHaveBeenCalledWith('theme', 'dark-mode', {
        serializer: 'json',
        storageType: 'local',
      });
    });
  });

  it('should automatically rollback optimistic update if transport.write fails', async () => {
    mockTransport.read = vi.fn().mockResolvedValue('original-value');
    mockTransport.write = vi.fn().mockRejectedValue(new Error('Quota exceeded'));

    await TestBed.runInInjectionContext(async () => {
      const res = storageResource({
        key: 'settings',
        defaultValue: 'initial',
      });

      await new Promise((r) => setTimeout(r, 10));
      expect(res.value()).toBe('original-value');

      await expect(res.set('failed-value')).rejects.toThrow('Quota exceeded');
      // Verifies linkedSignal rolled back to original-value!
      expect(res.value()).toBe('original-value');
    });
  });

  it('should support stale-while-revalidate strategy with loader and background update', async () => {
    mockTransport.read = vi.fn().mockResolvedValue('cached-profile');
    const loaderFn = vi
      .fn()
      .mockImplementation(
        () => new Promise((resolve) => setTimeout(() => resolve('fresh-profile-from-api'), 25)),
      );

    await TestBed.runInInjectionContext(async () => {
      const res = storageResource({
        key: 'profile',
        strategy: 'stale-while-revalidate',
        loader: loaderFn,
      });

      // Immediate hydration from cache
      await new Promise((r) => setTimeout(r, 10));
      expect(res.value()).toBe('cached-profile');
      expect(loaderFn).toHaveBeenCalled();

      // Wait for background revalidation
      await new Promise((r) => setTimeout(r, 35));
      expect(res.value()).toBe('fresh-profile-from-api');
      expect(mockTransport.write).toHaveBeenCalledWith('profile', 'fresh-profile-from-api', {
        serializer: 'json',
        storageType: 'local',
      });
    });
  });

  it('should support network-first strategy with cache fallback on network failure', async () => {
    mockTransport.read = vi.fn().mockResolvedValue('cached-backup');
    const loaderFn = vi.fn().mockRejectedValue(new Error('Network Offline'));

    await TestBed.runInInjectionContext(async () => {
      const res = storageResource({
        key: 'dashboard',
        strategy: 'network-first',
        loader: loaderFn,
      });

      await new Promise((r) => setTimeout(r, 20));
      expect(loaderFn).toHaveBeenCalled();
      expect(res.value()).toBe('cached-backup');
    });
  });

  it('should compute storage key dynamically when request signal changes', async () => {
    const userId = signal(1);

    await TestBed.runInInjectionContext(async () => {
      storageResource({
        request: () => userId(),
        key: (id) => `user-data-${id}`,
        defaultValue: 'none',
      });

      await new Promise((r) => setTimeout(r, 10));
      expect(mockTransport.read).toHaveBeenCalledWith('user-data-1', {
        serializer: 'json',
        storageType: 'local',
      });

      userId.set(2);
      await new Promise((r) => setTimeout(r, 10));
      expect(mockTransport.read).toHaveBeenCalledWith('user-data-2', {
        serializer: 'json',
        storageType: 'local',
      });
    });
  });

  it('should preserve falsy params values (0, "", false) without invoking params twice', async () => {
    const falsyParam = signal<number | string | boolean>(0);
    const paramsSpy = vi.fn(() => falsyParam());
    const loaderSpy = vi.fn(
      async ({
        request,
        abortSignal,
      }: {
        request: number | string | boolean;
        abortSignal: AbortSignal;
      }) => {
        expect(abortSignal).toBeInstanceOf(AbortSignal);
        return `loaded:${String(request)}`;
      },
    );

    await TestBed.runInInjectionContext(async () => {
      const res = storageResource<string, number | string | boolean>({
        params: paramsSpy,
        key: (value) => `falsy-${typeof value}-${String(value)}`,
        strategy: 'network-first',
        storageOptions: { crossTabSync: false },
        loader: loaderSpy,
      });

      await new Promise((r) => setTimeout(r, 15));
      expect(res.value()).toBe('loaded:0');
      expect(loaderSpy).toHaveBeenLastCalledWith({
        request: 0,
        abortSignal: expect.any(AbortSignal),
      });
      expect(mockTransport.write).toHaveBeenCalledWith(
        'falsy-number-0',
        'loaded:0',
        expect.objectContaining({
          serializer: 'json',
          storageType: 'local',
        }),
      );
      const callsAfterZero = paramsSpy.mock.calls.length;

      falsyParam.set('');
      await new Promise((r) => setTimeout(r, 15));
      expect(res.value()).toBe('loaded:');
      expect(loaderSpy).toHaveBeenLastCalledWith({
        request: '',
        abortSignal: expect.any(AbortSignal),
      });
      expect(mockTransport.write).toHaveBeenCalledWith(
        'falsy-string-',
        'loaded:',
        expect.objectContaining({
          serializer: 'json',
          storageType: 'local',
        }),
      );
      expect(paramsSpy.mock.calls.length).toBe(callsAfterZero + 1);

      falsyParam.set(false);
      await new Promise((r) => setTimeout(r, 15));
      expect(res.value()).toBe('loaded:false');
      expect(loaderSpy).toHaveBeenLastCalledWith({
        request: false,
        abortSignal: expect.any(AbortSignal),
      });
      expect(mockTransport.write).toHaveBeenCalledWith(
        'falsy-boolean-false',
        'loaded:false',
        expect.objectContaining({
          serializer: 'json',
          storageType: 'local',
        }),
      );
      expect(paramsSpy.mock.calls.length).toBe(callsAfterZero + 2);
    });
  });

  it('should degrade cleanly to InMemoryStorageTransport in SSR without touching browser globals', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    await TestBed.runInInjectionContext(async () => {
      const res = storageResource({
        key: 'ssr-key',
        defaultValue: 'ssr-default',
      });

      await new Promise((r) => setTimeout(r, 10));
      expect(res.value()).toBe('ssr-default');

      await res.set('ssr-modified');
      expect(res.value()).toBe('ssr-modified');
    });
  });

  it('should expose persistedResource as an alias', () => {
    expect(persistedResource).toBe(storageResource);
  });

  it('should support custom transport option, reload(), and non-Error persistence failures', async () => {
    const customTransport: StorageTransport = {
      read: vi.fn().mockResolvedValue('custom-val'),
      write: vi.fn().mockRejectedValue('string-failure'),
      delete: vi.fn().mockResolvedValue(undefined),
    };

    await TestBed.runInInjectionContext(async () => {
      const res = storageResource({
        key: () => 'custom-key',
        params: () => ({ id: 1 }),
        transport: customTransport,
      });

      await new Promise((r) => setTimeout(r, 15));
      expect(res.value()).toBe('custom-val');
      expect(res.status()).toBeDefined();
      expect(res.isLoading()).toBe(false);
      expect(res.resource).toBeDefined();

      await expect(res.set('bad')).rejects.toThrow('string-failure');
      expect(res.error()?.message).toBe('string-failure');

      expect(typeof res.reload()).toBe('boolean');
    });
  });

  it('should support network-first success and rethrow when cache is empty on network failure', async () => {
    const loaderSuccess = vi.fn().mockResolvedValue('network-fresh');
    await TestBed.runInInjectionContext(async () => {
      const res = storageResource({
        key: 'net-ok',
        strategy: 'network-first',
        loader: loaderSuccess,
      });

      await new Promise((r) => setTimeout(r, 15));
      expect(res.value()).toBe('network-fresh');
      expect(mockTransport.write).toHaveBeenCalledWith('net-ok', 'network-fresh', {
        serializer: 'json',
        storageType: 'local',
      });
    });

    mockTransport.read = vi.fn().mockResolvedValue(undefined);
    const loaderFail = vi.fn().mockRejectedValue(new Error('Fatal Net Error'));
    await TestBed.runInInjectionContext(async () => {
      const res = storageResource({
        key: 'net-fail',
        strategy: 'network-first',
        loader: loaderFail,
      });

      await new Promise((r) => setTimeout(r, 15));
      expect(res.status()).toBe('error');
    });
  });

  it('should handle stale-while-revalidate background error and cache-first with loader', async () => {
    const warnSpy = vi.spyOn(TestBed.inject(STORAGE_LOGGER), 'warn').mockImplementation(() => {});
    mockTransport.read = vi.fn().mockResolvedValue('cached-swr');
    const failingBgLoader = vi.fn().mockRejectedValue(new Error('BG fail'));

    await TestBed.runInInjectionContext(async () => {
      const res = storageResource({
        key: 'swr-err',
        strategy: 'stale-while-revalidate',
        loader: failingBgLoader,
      });

      await new Promise((r) => setTimeout(r, 20));
      expect(res.value()).toBe('cached-swr');
      expect(warnSpy).toHaveBeenCalled();
    });
    warnSpy.mockRestore();

    // Cache-first with cache hit
    mockTransport.read = vi.fn().mockResolvedValue('cf-hit');
    const cfLoader = vi.fn().mockResolvedValue('cf-remote');
    await TestBed.runInInjectionContext(async () => {
      const res = storageResource({
        key: 'cf-key-hit',
        strategy: 'cache-first',
        loader: cfLoader,
      });

      await new Promise((r) => setTimeout(r, 15));
      expect(res.value()).toBe('cf-hit');
      expect(cfLoader).not.toHaveBeenCalled();
    });

    // Cache-first with cache miss
    mockTransport.read = vi.fn().mockResolvedValue(undefined);
    await TestBed.runInInjectionContext(async () => {
      const res = storageResource({
        key: 'cf-key-miss',
        strategy: 'cache-first',
        loader: cfLoader,
      });

      await new Promise((r) => setTimeout(r, 15));
      expect(res.value()).toBe('cf-remote');
      expect(cfLoader).toHaveBeenCalled();
    });
  });

  it('should auto-repair schema drift when validator returns false and support crossTabSync', async () => {
    mockTransport.read = vi.fn().mockResolvedValue('corrupted-data');
    let onChangeCallback: ((val: string | undefined) => void) | undefined;
    const unsubscribeSpy = vi.fn();
    mockTransport.onChange = vi.fn().mockImplementation((_key, cb) => {
      onChangeCallback = cb;
      return unsubscribeSpy;
    });

    await TestBed.runInInjectionContext(async () => {
      const res = storageResource<string, number>({
        params: () => 7,
        key: (id) => `validated-${id}`,
        defaultValue: 'repaired-default',
        storageOptions: {
          validator: (val): val is string => val === 'valid-data',
          crossTabSync: true,
        },
      });

      await new Promise((r) => setTimeout(r, 15));
      expect(res.value()).toBe('repaired-default');
      expect(mockTransport.write).toHaveBeenCalledWith(
        'validated-7',
        'repaired-default',
        expect.objectContaining({ crossTabSync: true }),
      );

      expect(mockTransport.onChange).toHaveBeenCalledWith(
        'validated-7',
        expect.any(Function),
        expect.objectContaining({ crossTabSync: true }),
      );
      onChangeCallback?.('valid-data');
      expect(res.value()).toBe('valid-data');

      // Invalid cross-tab payload fails validator and reverts to defaultValue
      onChangeCallback?.('synced-from-other-tab');
      expect(res.value()).toBe('repaired-default');
    });
  });

  it('should execute zero transport.read calls on successful network-first load', async () => {
    const loaderFn = vi.fn().mockResolvedValue('remote-data');

    await TestBed.runInInjectionContext(async () => {
      const res = storageResource({
        key: 'net-first-no-read',
        strategy: 'network-first',
        loader: loaderFn,
      });

      await new Promise((r) => setTimeout(r, 15));
      expect(res.status()).toBe('resolved');
      expect(res.value()).toBe('remote-data');
      expect(loaderFn).toHaveBeenCalledTimes(1);
      expect(mockTransport.read).not.toHaveBeenCalled();
    });
  });

  it('should resolve network-first value before delayed transport.write finishes', async () => {
    let resolveWrite!: () => void;
    mockTransport.write = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveWrite = resolve;
        }),
    );
    const loaderFn = vi.fn().mockResolvedValue('fast-remote');

    await TestBed.runInInjectionContext(async () => {
      const res = storageResource({
        key: 'net-first-non-blocking-write',
        strategy: 'network-first',
        loader: loaderFn,
      });

      await new Promise((r) => setTimeout(r, 15));
      // Resource must already be resolved while write promise is still pending
      expect(res.status()).toBe('resolved');
      expect(res.value()).toBe('fast-remote');
      expect(mockTransport.read).not.toHaveBeenCalled();
      expect(mockTransport.write).toHaveBeenCalledWith(
        'net-first-non-blocking-write',
        'fast-remote',
        {
          serializer: 'json',
          storageType: 'local',
        },
      );

      resolveWrite();
      await Promise.resolve();
    });
  });

  it('should skip background write when network-first request is aborted before loader resolves', async () => {
    const requestId = signal(1);
    let resolveFirst!: (val: string) => void;
    let firstAbortSignal: AbortSignal | undefined;

    const loaderFn = vi.fn(
      ({ request, abortSignal }: { request: number; abortSignal: AbortSignal }) => {
        if (request === 1) {
          firstAbortSignal = abortSignal;
          return new Promise<string>((resolve) => {
            resolveFirst = resolve;
          });
        }
        return Promise.resolve(`fresh-${request}`);
      },
    );

    await TestBed.runInInjectionContext(async () => {
      const res = storageResource<string, number>({
        params: () => requestId(),
        key: (id) => `net-first-abort-${id}`,
        strategy: 'network-first',
        loader: loaderFn,
      });

      await new Promise((r) => setTimeout(r, 15));
      expect(firstAbortSignal).toBeDefined();

      // Supersede first request before it resolves
      requestId.set(2);
      await new Promise((r) => setTimeout(r, 15));
      expect(firstAbortSignal?.aborted).toBe(true);

      // Resolve stale request after abort
      resolveFirst('stale-1');
      await new Promise((r) => setTimeout(r, 15));

      expect(res.value()).toBe('fresh-2');
      expect(mockTransport.write).toHaveBeenCalledWith('net-first-abort-2', 'fresh-2', {
        serializer: 'json',
        storageType: 'local',
      });
      expect(mockTransport.write).not.toHaveBeenCalledWith(
        'net-first-abort-1',
        'stale-1',
        expect.anything(),
      );
    });
  });

  it('should log background write rejections via logger.warn without rejecting the resource', async () => {
    const warnSpy = vi.spyOn(TestBed.inject(STORAGE_LOGGER), 'warn').mockImplementation(() => {});
    const writeErr = new Error('IndexedDB write failed');
    mockTransport.write = vi.fn().mockRejectedValue(writeErr);
    const loaderFn = vi.fn().mockResolvedValue('remote-value');

    await TestBed.runInInjectionContext(async () => {
      const res = storageResource({
        key: 'net-first-write-err',
        strategy: 'network-first',
        loader: loaderFn,
      });

      await new Promise((r) => setTimeout(r, 15));
      expect(res.status()).toBe('resolved');
      expect(res.value()).toBe('remote-value');
      expect(res.error()).toBeNull();
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('net-first-write-err'),
        writeErr,
      );
    });
    warnSpy.mockRestore();
  });

  it('should defer transport.read until loader rejects and rethrow original error if fallback read throws', async () => {
    const callOrder: string[] = [];
    mockTransport.read = vi.fn().mockImplementation(async () => {
      callOrder.push('read');
      return 'cached-fallback';
    });
    const failingLoader = vi.fn().mockImplementation(async () => {
      callOrder.push('loader');
      throw new Error('Network Down');
    });

    await TestBed.runInInjectionContext(async () => {
      const res = storageResource({
        key: 'net-first-deferred-fallback',
        strategy: 'network-first',
        loader: failingLoader,
      });

      await new Promise((r) => setTimeout(r, 15));
      expect(callOrder).toEqual(['loader', 'read']);
      expect(res.value()).toBe('cached-fallback');
    });

    // When both loader and fallback read reject, original network error must be surfaced
    mockTransport.read = vi.fn().mockRejectedValue(new Error('Storage Read Failed'));
    const netFailLoader = vi.fn().mockRejectedValue(new Error('Original Network Error'));

    await TestBed.runInInjectionContext(async () => {
      const res = storageResource({
        key: 'net-first-double-fail',
        strategy: 'network-first',
        loader: netFailLoader,
      });

      await new Promise((r) => setTimeout(r, 15));
      expect(res.status()).toBe('error');
      expect(res.error()?.message).toBe('Original Network Error');
    });
  });

  it('should resolve cache-first miss before delayed transport.write finishes', async () => {
    let resolveWrite!: () => void;
    mockTransport.read = vi.fn().mockResolvedValue(undefined);
    mockTransport.write = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveWrite = resolve;
        }),
    );
    const loaderFn = vi.fn().mockResolvedValue('cf-fast-remote');

    await TestBed.runInInjectionContext(async () => {
      const res = storageResource({
        key: 'cf-miss-non-blocking-write',
        strategy: 'cache-first',
        loader: loaderFn,
      });

      await new Promise((r) => setTimeout(r, 15));
      expect(res.status()).toBe('resolved');
      expect(res.value()).toBe('cf-fast-remote');
      expect(mockTransport.write).toHaveBeenCalledWith(
        'cf-miss-non-blocking-write',
        'cf-fast-remote',
        {
          serializer: 'json',
          storageType: 'local',
        },
      );

      resolveWrite();
      await Promise.resolve();
    });
  });

  it('should resolve stale-while-revalidate miss before delayed transport.write finishes', async () => {
    let resolveWrite!: () => void;
    mockTransport.read = vi.fn().mockResolvedValue(undefined);
    mockTransport.write = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveWrite = resolve;
        }),
    );
    const loaderFn = vi.fn().mockResolvedValue('swr-fast-remote');

    await TestBed.runInInjectionContext(async () => {
      const res = storageResource({
        key: 'swr-miss-non-blocking-write',
        strategy: 'stale-while-revalidate',
        loader: loaderFn,
      });

      await new Promise((r) => setTimeout(r, 15));
      expect(res.status()).toBe('resolved');
      expect(res.value()).toBe('swr-fast-remote');
      expect(mockTransport.write).toHaveBeenCalledWith(
        'swr-miss-non-blocking-write',
        'swr-fast-remote',
        {
          serializer: 'json',
          storageType: 'local',
        },
      );

      resolveWrite();
      await Promise.resolve();
    });
  });

  it('should skip background write when cache-miss request is aborted before loader resolves', async () => {
    const requestId = signal(1);
    let resolveFirst!: (val: string) => void;
    let firstAbortSignal: AbortSignal | undefined;
    mockTransport.read = vi.fn().mockResolvedValue(undefined);

    const loaderFn = vi.fn(
      ({ request, abortSignal }: { request: number; abortSignal: AbortSignal }) => {
        if (request === 1) {
          firstAbortSignal = abortSignal;
          return new Promise<string>((resolve) => {
            resolveFirst = resolve;
          });
        }
        return Promise.resolve(`fresh-${request}`);
      },
    );

    await TestBed.runInInjectionContext(async () => {
      const res = storageResource<string, number>({
        params: () => requestId(),
        key: (id) => `cache-miss-abort-${id}`,
        strategy: 'cache-first',
        loader: loaderFn,
      });

      await new Promise((r) => setTimeout(r, 15));
      expect(firstAbortSignal).toBeDefined();

      // Supersede first request before it resolves
      requestId.set(2);
      await new Promise((r) => setTimeout(r, 15));
      expect(firstAbortSignal?.aborted).toBe(true);

      // Resolve stale request after abort
      resolveFirst('stale-1');
      await new Promise((r) => setTimeout(r, 15));

      expect(res.value()).toBe('fresh-2');
      expect(mockTransport.write).toHaveBeenCalledWith('cache-miss-abort-2', 'fresh-2', {
        serializer: 'json',
        storageType: 'local',
      });
      expect(mockTransport.write).not.toHaveBeenCalledWith(
        'cache-miss-abort-1',
        'stale-1',
        expect.anything(),
      );
    });
  });

  it('should log cache-miss background write rejections via logger.warn without failing the resource', async () => {
    const warnSpy = vi.spyOn(TestBed.inject(STORAGE_LOGGER), 'warn').mockImplementation(() => {});
    const quotaErr = Object.assign(new Error('Storage quota exceeded'), {
      name: 'QuotaExceededError',
    });
    mockTransport.read = vi.fn().mockResolvedValue(undefined);
    mockTransport.write = vi.fn().mockRejectedValue(quotaErr);

    await TestBed.runInInjectionContext(async () => {
      const cfRes = storageResource({
        key: 'cf-miss-quota-err',
        strategy: 'cache-first',
        loader: vi.fn().mockResolvedValue('cf-fresh-value'),
      });
      const swrRes = storageResource({
        key: 'swr-miss-quota-err',
        strategy: 'stale-while-revalidate',
        loader: vi.fn().mockResolvedValue('swr-fresh-value'),
      });

      await new Promise((r) => setTimeout(r, 15));
      expect(cfRes.status()).toBe('resolved');
      expect(cfRes.value()).toBe('cf-fresh-value');
      expect(cfRes.error()).toBeNull();
      expect(swrRes.status()).toBe('resolved');
      expect(swrRes.value()).toBe('swr-fresh-value');
      expect(swrRes.error()).toBeNull();
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('cf-miss-quota-err'), quotaErr);
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('swr-miss-quota-err'), quotaErr);
    });
    warnSpy.mockRestore();
  });

  describe('TransferState SSR hydration', () => {
    it('should serialize resolved loader value into TransferState on the server when enabled', async () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      const transferState = TestBed.inject(TransferState);
      const loaderFn = vi.fn().mockResolvedValue({ name: 'Ada', role: 'admin' });

      await TestBed.runInInjectionContext(async () => {
        const res = storageResource<{ name: string; role: string }>({
          key: 'user-profile',
          loader: loaderFn,
          transferState: true,
        });

        await new Promise((r) => setTimeout(r, 15));
        expect(res.value()).toEqual({ name: 'Ada', role: 'admin' });
      });

      const stateKey = makeStateKey<{ name: string; role: string }>(
        'storage-resource:user-profile',
      );
      expect(transferState.hasKey(stateKey)).toBe(true);
      expect(transferState.get(stateKey, null)).toEqual({ name: 'Ada', role: 'admin' });
    });

    it('should serialize resolved loader values with dynamic keys on the server', async () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      const transferState = TestBed.inject(TransferState);
      const userId = signal(42);
      const loaderFn = vi.fn(async ({ request }: { request: number }) => `profile-${request}`);

      await TestBed.runInInjectionContext(async () => {
        const res = storageResource<string, number>({
          params: () => userId(),
          key: (id) => `user-${id}`,
          strategy: 'network-first',
          loader: loaderFn,
          transferState: true,
        });

        await new Promise((r) => setTimeout(r, 15));
        expect(res.value()).toBe('profile-42');
      });

      const stateKey = makeStateKey<string>('storage-resource:user-42');
      expect(transferState.hasKey(stateKey)).toBe(true);
      expect(transferState.get(stateKey, '')).toBe('profile-42');
    });

    it('should hydrate from TransferState in the browser without running loader, remove the key, and persist to transport', async () => {
      const transferState = TestBed.inject(TransferState);
      const stateKey = makeStateKey<{ count: number }>('storage-resource:dashboard-stats');
      transferState.set(stateKey, { count: 99 });

      const loaderFn = vi.fn().mockResolvedValue({ count: 100 });

      await TestBed.runInInjectionContext(async () => {
        const res = storageResource<{ count: number }>({
          key: 'dashboard-stats',
          loader: loaderFn,
          transferState: true,
        });

        await new Promise((r) => setTimeout(r, 15));
        expect(res.value()).toEqual({ count: 99 });
        expect(loaderFn).not.toHaveBeenCalled();
        expect(transferState.hasKey(stateKey)).toBe(false);
        expect(mockTransport.write).toHaveBeenCalledWith(
          'dashboard-stats',
          { count: 99 },
          {
            serializer: 'json',
            storageType: 'local',
          },
        );

        // Subsequent reload after key cleanup should run normal flow (read transport / call loader)
        mockTransport.read = vi.fn().mockResolvedValue({ count: 99 });
        res.reload();
        await new Promise((r) => setTimeout(r, 15));
        expect(loaderFn).toHaveBeenCalledTimes(1);
      });
    });

    it('should not read or write TransferState by default when transferState option is omitted', async () => {
      // Browser: pre-populated TransferState should be ignored
      const browserTransferState = TestBed.inject(TransferState);
      const stateKey = makeStateKey<string>('storage-resource:disabled-key');
      browserTransferState.set(stateKey, 'from-ssr');

      const browserLoader = vi.fn().mockResolvedValue('from-network');
      await TestBed.runInInjectionContext(async () => {
        const res = storageResource<string>({
          key: 'disabled-key',
          loader: browserLoader,
        });

        await new Promise((r) => setTimeout(r, 15));
        expect(res.value()).toBe('from-network');
        expect(browserLoader).toHaveBeenCalledTimes(1);
        expect(browserTransferState.hasKey(stateKey)).toBe(true);
      });

      // Server: resolved loader value should not be written to TransferState
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      const serverTransferState = TestBed.inject(TransferState);
      const serverLoader = vi.fn().mockResolvedValue('server-value');
      await TestBed.runInInjectionContext(async () => {
        const res = storageResource<string>({
          key: 'disabled-server-key',
          loader: serverLoader,
        });

        await new Promise((r) => setTimeout(r, 15));
        expect(res.value()).toBe('server-value');
      });

      expect(
        serverTransferState.hasKey(makeStateKey<string>('storage-resource:disabled-server-key')),
      ).toBe(false);
    });

    it('should fall back silently when TransferState is not provided in the injector', async () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'browser' },
          { provide: STORAGE_TRANSPORT, useValue: mockTransport },
          { provide: TransferState, useValue: null },
        ],
      });

      const loaderFn = vi.fn().mockResolvedValue('fallback-value');

      await TestBed.runInInjectionContext(async () => {
        const res = storageResource<string>({
          key: 'no-transfer-state',
          loader: loaderFn,
          transferState: true,
        });

        await new Promise((r) => setTimeout(r, 15));
        expect(res.value()).toBe('fallback-value');
        expect(loaderFn).toHaveBeenCalledTimes(1);
      });
    });

    it('should skip TransferState writes for undefined and non-serializable values on the server', async () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      const warnSpy = vi.spyOn(TestBed.inject(STORAGE_LOGGER), 'warn').mockImplementation(() => {});
      const transferState = TestBed.inject(TransferState);

      const circular: Record<string, unknown> = { label: 'loop' };
      circular['self'] = circular;

      await TestBed.runInInjectionContext(async () => {
        const undefRes = storageResource<string | undefined>({
          key: 'undef-ssr',
          loader: async () => undefined,
          transferState: true,
        });

        const circularRes = storageResource<Record<string, unknown>>({
          key: 'circular-ssr',
          loader: async () => circular,
          transferState: true,
        });

        await new Promise((r) => setTimeout(r, 15));
        expect(undefRes.value()).toBeUndefined();
        expect(circularRes.value()).toBe(circular);
      });

      expect(transferState.hasKey(makeStateKey('storage-resource:undef-ssr'))).toBe(false);
      expect(transferState.hasKey(makeStateKey('storage-resource:circular-ssr'))).toBe(false);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('circular-ssr'),
        expect.anything(),
      );
      warnSpy.mockRestore();
    });

    it('should resolve TransferState hydration before delayed transport.write finishes', async () => {
      let resolveWrite!: () => void;
      mockTransport.write = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            resolveWrite = resolve;
          }),
      );

      const transferState = TestBed.inject(TransferState);
      const stateKey = makeStateKey<{ count: number }>('storage-resource:hydrated-non-blocking');
      transferState.set(stateKey, { count: 42 });
      const loaderFn = vi.fn().mockResolvedValue({ count: 99 });

      await TestBed.runInInjectionContext(async () => {
        const res = storageResource<{ count: number }>({
          key: 'hydrated-non-blocking',
          loader: loaderFn,
          transferState: true,
        });

        await new Promise((r) => setTimeout(r, 15));
        expect(res.status()).toBe('resolved');
        expect(res.value()).toEqual({ count: 42 });
        expect(res.error()).toBeNull();
        expect(loaderFn).not.toHaveBeenCalled();
        expect(transferState.hasKey(stateKey)).toBe(false);
        expect(mockTransport.write).toHaveBeenCalledWith(
          'hydrated-non-blocking',
          { count: 42 },
          {
            serializer: 'json',
            storageType: 'local',
          },
        );

        resolveWrite();
        await Promise.resolve();
      });
    });

    it('should log TransferState hydration write rejections via logger.warn without failing the resource', async () => {
      const warnSpy = vi.spyOn(TestBed.inject(STORAGE_LOGGER), 'warn').mockImplementation(() => {});
      const quotaErr = Object.assign(new Error('Storage quota exceeded'), {
        name: 'QuotaExceededError',
      });
      mockTransport.write = vi.fn().mockRejectedValue(quotaErr);

      const transferState = TestBed.inject(TransferState);
      const stateKey = makeStateKey<string>('storage-resource:hydrated-quota-err');
      transferState.set(stateKey, 'hydrated-value');

      await TestBed.runInInjectionContext(async () => {
        const res = storageResource<string>({
          key: 'hydrated-quota-err',
          loader: vi.fn().mockResolvedValue('remote-value'),
          transferState: true,
        });

        await new Promise((r) => setTimeout(r, 15));
        expect(res.status()).toBe('resolved');
        expect(res.value()).toBe('hydrated-value');
        expect(res.error()).toBeNull();
        expect(warnSpy).toHaveBeenCalledWith(
          expect.stringContaining('hydrated-quota-err'),
          quotaErr,
        );
      });
      warnSpy.mockRestore();
    });
  });

  describe('inline serializers, prefix, mergeDefaults, remove/reset, removeOnNull, and safe crossTabSync', () => {
    it('should support inline serializers, prefix, mergeDefaults, remove/reset with rollback, and removeOnNull', async () => {
      let changeHandler: ((val: unknown) => void) | undefined;
      mockTransport.onChange = vi.fn().mockImplementation((_key, cb) => {
        changeHandler = cb;
        return vi.fn();
      });
      mockTransport.read = vi.fn().mockResolvedValue({ theme: 'dark' });

      await TestBed.runInInjectionContext(async () => {
        const res = storageResource({
          key: 'prefs',
          defaultValue: { theme: 'light', fontSize: 14 },
          storageOptions: {
            prefix: 'sr',
            mergeDefaults: true,
            removeOnNull: true,
          },
        });

        await new Promise((r) => setTimeout(r, 15));
        expect(mockTransport.read).toHaveBeenCalledWith('sr:prefs', {
          serializer: 'json',
          storageType: 'local',
          prefix: 'sr',
        });
        expect(res.value()).toEqual({ theme: 'dark', fontSize: 14 });

        // Cross-tab deletion resets to defaultValue
        changeHandler?.(undefined);
        expect(res.value()).toEqual({ theme: 'light', fontSize: 14 });

        // remove() deletes key and resets to defaultValue
        await res.set({ theme: 'ocean', fontSize: 16 });
        await res.remove();
        expect(mockTransport.delete).toHaveBeenCalledWith('sr:prefs', {
          serializer: 'json',
          storageType: 'local',
          prefix: 'sr',
        });
        expect(res.value()).toEqual({ theme: 'light', fontSize: 14 });

        // removeOnNull: true delegates set(undefined) to remove()
        (mockTransport.write as ReturnType<typeof vi.fn>).mockClear();
        await res.set(undefined);
        expect(mockTransport.write).not.toHaveBeenCalled();
        expect(mockTransport.delete).toHaveBeenCalledTimes(2);
        expect(res.value()).toEqual({ theme: 'light', fontSize: 14 });

        // reset() rolls back optimistic value if delete fails
        await res.set({ theme: 'custom', fontSize: 18 });
        mockTransport.delete = vi.fn().mockRejectedValueOnce(new Error('Delete failed'));
        await expect(res.reset()).rejects.toThrow('Delete failed');
        expect(res.value()).toEqual({ theme: 'custom', fontSize: 18 });
      });

      // Inline Set serializer
      mockTransport.read = vi.fn().mockResolvedValue(JSON.stringify(['a', 'b']));
      await TestBed.runInInjectionContext(async () => {
        const setRes = storageResource({
          key: 'tags',
          defaultValue: new Set<string>(),
          storageOptions: {
            serializer: StorageSerializers.set,
          },
        });

        await new Promise((r) => setTimeout(r, 15));
        expect(setRes.value()).toEqual(new Set(['a', 'b']));

        await setRes.set(new Set(['x']));
        expect(mockTransport.write).toHaveBeenCalledWith('tags', JSON.stringify(['x']), {
          serializer: 'json',
          storageType: 'local',
        });
      });
    });
  });

  describe('error-state safety and recovery', () => {
    it('should return undefined without throwing when reading value() in error state across all strategies and pure storage', async () => {
      // 1. network-first failure (empty cache)
      mockTransport.read = vi.fn().mockResolvedValue(undefined);
      await TestBed.runInInjectionContext(async () => {
        const res = storageResource<string>({
          key: 'err-net-first',
          strategy: 'network-first',
          loader: vi.fn().mockRejectedValue(new Error('Network first failed')),
        });

        await new Promise((r) => setTimeout(r, 15));
        expect(res.status()).toBe('error');
        expect(res.error()?.message).toBe('Network first failed');
        expect(() => res.value()).not.toThrow();
        expect(res.value()).toBeUndefined();
      });

      // 2. cache-first failure (cache miss + loader rejection)
      mockTransport.read = vi.fn().mockResolvedValue(undefined);
      await TestBed.runInInjectionContext(async () => {
        const res = storageResource<string>({
          key: 'err-cache-first',
          strategy: 'cache-first',
          loader: vi.fn().mockRejectedValue(new Error('Cache first failed')),
        });

        await new Promise((r) => setTimeout(r, 15));
        expect(res.status()).toBe('error');
        expect(res.error()?.message).toBe('Cache first failed');
        expect(() => res.value()).not.toThrow();
        expect(res.value()).toBeUndefined();
      });

      // 3. stale-while-revalidate failure (cache miss + loader rejection)
      mockTransport.read = vi.fn().mockResolvedValue(undefined);
      await TestBed.runInInjectionContext(async () => {
        const res = storageResource<string>({
          key: 'err-swr',
          strategy: 'stale-while-revalidate',
          loader: vi.fn().mockRejectedValue(new Error('SWR failed')),
        });

        await new Promise((r) => setTimeout(r, 15));
        expect(res.status()).toBe('error');
        expect(res.error()?.message).toBe('SWR failed');
        expect(() => res.value()).not.toThrow();
        expect(res.value()).toBeUndefined();
      });

      // 4. pure storage read failure (no loader)
      mockTransport.read = vi.fn().mockRejectedValue(new Error('Storage read failed'));
      await TestBed.runInInjectionContext(async () => {
        const res = storageResource<string>({
          key: 'err-pure-storage',
          defaultValue: 'fallback',
        });

        await new Promise((r) => setTimeout(r, 15));
        expect(res.status()).toBe('error');
        expect(res.error()?.message).toBe('Storage read failed');
        expect(() => res.value()).not.toThrow();
        expect(res.value()).toBeUndefined();
      });
    });

    it('should allow set(), update(), remove(), and reset() recovery mutations while in error state', async () => {
      // Recovery via set() in network-first error state
      mockTransport.read = vi.fn().mockResolvedValue(undefined);
      await TestBed.runInInjectionContext(async () => {
        const res = storageResource<string>({
          key: 'recover-set',
          strategy: 'network-first',
          loader: vi.fn().mockRejectedValue(new Error('Offline')),
        });

        await new Promise((r) => setTimeout(r, 15));
        expect(res.status()).toBe('error');
        expect(res.value()).toBeUndefined();

        await res.set('recovered-via-set');
        expect(res.value()).toBe('recovered-via-set');
        expect(mockTransport.write).toHaveBeenCalledWith('recover-set', 'recovered-via-set', {
          serializer: 'json',
          storageType: 'local',
        });
      });

      // Recovery via update() in cache-first error state
      mockTransport.read = vi.fn().mockResolvedValue(undefined);
      await TestBed.runInInjectionContext(async () => {
        const res = storageResource<string>({
          key: 'recover-update',
          strategy: 'cache-first',
          loader: vi.fn().mockRejectedValue(new Error('API error')),
        });

        await new Promise((r) => setTimeout(r, 15));
        expect(res.status()).toBe('error');

        await res.update((curr) => (curr === undefined ? 'recovered-via-update' : curr));
        expect(res.value()).toBe('recovered-via-update');
        expect(mockTransport.write).toHaveBeenCalledWith('recover-update', 'recovered-via-update', {
          serializer: 'json',
          storageType: 'local',
        });
      });

      // Recovery via remove() in stale-while-revalidate error state
      mockTransport.read = vi.fn().mockResolvedValue(undefined);
      await TestBed.runInInjectionContext(async () => {
        const res = storageResource<string>({
          key: 'recover-remove',
          strategy: 'stale-while-revalidate',
          defaultValue: 'default-after-remove',
          loader: vi.fn().mockRejectedValue(new Error('SWR error')),
        });

        await new Promise((r) => setTimeout(r, 15));
        expect(res.status()).toBe('error');

        await res.remove();
        expect(res.value()).toBe('default-after-remove');
        expect(mockTransport.delete).toHaveBeenCalledWith('recover-remove', {
          serializer: 'json',
          storageType: 'local',
        });
      });

      // Recovery via reset() in pure storage error state
      mockTransport.read = vi.fn().mockRejectedValue(new Error('Corrupt storage'));
      await TestBed.runInInjectionContext(async () => {
        const res = storageResource<string>({
          key: 'recover-reset',
          defaultValue: 'default-after-reset',
        });

        await new Promise((r) => setTimeout(r, 15));
        expect(res.status()).toBe('error');

        await res.reset();
        expect(res.value()).toBe('default-after-reset');
        expect(mockTransport.delete).toHaveBeenCalledWith('recover-reset', {
          serializer: 'json',
          storageType: 'local',
        });
      });
    });

    it('should roll back to undefined and expose persistence error when recovery write or delete fails in error state', async () => {
      // Failed write during set() in error state
      mockTransport.read = vi.fn().mockResolvedValue(undefined);
      mockTransport.write = vi.fn().mockRejectedValue(new Error('Write quota exceeded'));
      await TestBed.runInInjectionContext(async () => {
        const res = storageResource<string>({
          key: 'rollback-set-err',
          strategy: 'network-first',
          loader: vi.fn().mockRejectedValue(new Error('Initial load failed')),
        });

        await new Promise((r) => setTimeout(r, 15));
        expect(res.status()).toBe('error');
        expect(res.error()?.message).toBe('Initial load failed');

        await expect(res.set('optimistic-value')).rejects.toThrow('Write quota exceeded');
        expect(res.value()).toBeUndefined();
        expect(res.error()?.message).toBe('Write quota exceeded');
      });

      // Failed write during update() in error state
      mockTransport.read = vi.fn().mockResolvedValue(undefined);
      mockTransport.write = vi.fn().mockRejectedValue(new Error('Update persist failed'));
      await TestBed.runInInjectionContext(async () => {
        const res = storageResource<string>({
          key: 'rollback-update-err',
          strategy: 'cache-first',
          loader: vi.fn().mockRejectedValue(new Error('Cache miss load failed')),
        });

        await new Promise((r) => setTimeout(r, 15));
        expect(res.status()).toBe('error');

        await expect(res.update(() => 'updated-value')).rejects.toThrow('Update persist failed');
        expect(res.value()).toBeUndefined();
        expect(res.error()?.message).toBe('Update persist failed');
      });

      // Failed delete during remove() in error state
      mockTransport.read = vi.fn().mockRejectedValue(new Error('Storage read error'));
      mockTransport.delete = vi.fn().mockRejectedValue(new Error('Delete transport failed'));
      await TestBed.runInInjectionContext(async () => {
        const res = storageResource<string>({
          key: 'rollback-remove-err',
          defaultValue: 'fallback-default',
        });

        await new Promise((r) => setTimeout(r, 15));
        expect(res.status()).toBe('error');

        await expect(res.remove()).rejects.toThrow('Delete transport failed');
        expect(res.value()).toBeUndefined();
        expect(res.error()?.message).toBe('Delete transport failed');
      });

      // Failed delete during reset() in error state
      mockTransport.read = vi.fn().mockResolvedValue(undefined);
      mockTransport.delete = vi.fn().mockRejectedValue(new Error('Reset transport failed'));
      await TestBed.runInInjectionContext(async () => {
        const res = storageResource<string>({
          key: 'rollback-reset-err',
          strategy: 'stale-while-revalidate',
          defaultValue: 'fallback-default',
          loader: vi.fn().mockRejectedValue(new Error('SWR load failed')),
        });

        await new Promise((r) => setTimeout(r, 15));
        expect(res.status()).toBe('error');

        await expect(res.reset()).rejects.toThrow('Reset transport failed');
        expect(res.value()).toBeUndefined();
        expect(res.error()?.message).toBe('Reset transport failed');
      });
    });

    it('should roll back optimistic state and set error() when CacheApiTransport cache.put or cache.delete rejects', async () => {
      const cacheStore = new Map<string, Response>();
      cacheStore.set(
        'https://angular-helpers.local/storage-cache/user%231',
        new Response(JSON.stringify('persisted')),
      );
      const mockCache = {
        match: vi.fn(async (url: string) => cacheStore.get(url)?.clone()),
        put: vi.fn().mockRejectedValue(new Error('QuotaExceededError')),
        delete: vi.fn().mockRejectedValue(new Error('Cache delete failed')),
      };
      vi.stubGlobal('caches', { open: vi.fn().mockResolvedValue(mockCache) });

      try {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
          providers: [
            provideStorage(withCacheApi()),
            { provide: PLATFORM_ID, useValue: 'browser' },
          ],
        });

        await TestBed.runInInjectionContext(async () => {
          const res = storageResource<string>({
            key: 'user#1',
            defaultValue: 'initial',
            storageType: 'cacheapi',
          });

          await vi.waitFor(() => {
            expect(res.value()).toBe('persisted');
          });

          await expect(res.set('next-value')).rejects.toThrow('QuotaExceededError');
          expect(res.value()).toBe('persisted');
          expect(res.error()?.message).toBe('QuotaExceededError');

          await expect(res.remove()).rejects.toThrow('Cache delete failed');
          expect(res.value()).toBe('persisted');
          expect(res.error()?.message).toBe('Cache delete failed');
        });
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });

  describe('TTL envelope and version migrations', () => {
    it('should migrate legacy v0 payload to vN and persist upgraded envelope in pure storage mode', async () => {
      interface SettingsV2 {
        colorScheme: string;
        dense: boolean;
      }

      mockTransport.read = vi.fn().mockResolvedValue({ theme: 'dark' });

      await TestBed.runInInjectionContext(async () => {
        const res = storageResource<SettingsV2>({
          key: 'sr-settings',
          defaultValue: { colorScheme: 'light', dense: false },
          storageOptions: {
            version: 2,
            mergeDefaults: true,
            migrate: (raw, fromVersion) => {
              expect(fromVersion).toBe(0);
              return { colorScheme: (raw as { theme: string }).theme } as SettingsV2;
            },
            validator: (d): d is SettingsV2 =>
              typeof d === 'object' &&
              d !== null &&
              typeof (d as SettingsV2).colorScheme === 'string',
          },
        });

        await vi.waitFor(() => {
          expect(res.value()).toEqual({ colorScheme: 'dark', dense: false });
        });
        expect(res.error()).toBeNull();
        expect(mockTransport.write).toHaveBeenCalledWith(
          'sr-settings',
          expect.objectContaining({
            __ah_storage_envelope__: 1,
            v: 2,
            data: { colorScheme: 'dark', dense: false },
          }),
          expect.objectContaining({ storageType: 'local', serializer: 'json' }),
        );
      });
    });

    it('should evict expired TTL entries and return defaultValue in pure mode or refetch in remote loader mode', async () => {
      const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(50_000);
      mockTransport.read = vi.fn().mockResolvedValue({
        __ah_storage_envelope__: 1,
        v: 0,
        data: 'stale-cache',
        expiresAt: 40_000,
      });

      try {
        // Pure storage mode
        await TestBed.runInInjectionContext(async () => {
          const res = storageResource<string>({
            key: 'ttl-pure',
            defaultValue: 'default-val',
            storageOptions: { ttl: 10_000 },
          });

          await vi.waitFor(() => {
            expect(res.value()).toBe('default-val');
          });
          expect(res.error()).toBeNull();
          expect(mockTransport.delete).toHaveBeenCalledWith('ttl-pure', {
            storageType: 'local',
            serializer: 'json',
          });
        });

        // Cache-first with remote loader: expired cache triggers fresh loader fetch
        const loader = vi.fn().mockResolvedValue('fresh-from-api');
        await TestBed.runInInjectionContext(async () => {
          const res = storageResource<string>({
            key: 'ttl-remote',
            strategy: 'cache-first',
            loader,
            storageOptions: { ttl: 10_000 },
          });

          await vi.waitFor(() => {
            expect(res.value()).toBe('fresh-from-api');
          });
          expect(loader).toHaveBeenCalledTimes(1);
          expect(res.error()).toBeNull();
        });
      } finally {
        nowSpy.mockRestore();
      }
    });

    it('should fall back to defaultValue and expose structured error when migration fails', async () => {
      mockTransport.read = vi.fn().mockResolvedValue({ old: 1 });

      await TestBed.runInInjectionContext(async () => {
        const res = storageResource<{ next: number }>({
          key: 'sr-mig-fail',
          defaultValue: { next: 0 },
          storageOptions: {
            version: 3,
          },
        });

        await vi.waitFor(() => {
          expect(res.value()).toEqual({ next: 0 });
        });
        expect(res.error()?.name).toBe('StorageMigrationError');
        expect(mockTransport.write).not.toHaveBeenCalled();
      });
    });

    it('should clear codecError when options.loader recovers after a migration error in cache-first and stale-while-revalidate', async () => {
      const warnSpy = vi.spyOn(TestBed.inject(STORAGE_LOGGER), 'warn').mockImplementation(() => {});
      mockTransport.read = vi.fn().mockResolvedValue({ old: 1 });

      try {
        for (const strategy of ['cache-first', 'stale-while-revalidate'] as const) {
          const loader = vi.fn().mockResolvedValue({ next: 42 });
          await TestBed.runInInjectionContext(async () => {
            const res = storageResource<{ next: number }>({
              key: `sr-mig-recover-${strategy}`,
              defaultValue: { next: 0 },
              strategy,
              loader,
              storageOptions: {
                version: 3,
              },
            });

            await vi.waitFor(() => {
              expect(res.value()).toEqual({ next: 42 });
            });
            expect(res.status()).toBe('resolved');
            expect(res.error()).toBeNull();
            expect(loader).toHaveBeenCalledTimes(1);
          });
        }
      } finally {
        warnSpy.mockRestore();
      }
    });

    it('should keep surfacing an error when options.loader fails after a migration error', async () => {
      const warnSpy = vi.spyOn(TestBed.inject(STORAGE_LOGGER), 'warn').mockImplementation(() => {});
      mockTransport.read = vi.fn().mockResolvedValue({ old: 1 });

      try {
        for (const strategy of ['cache-first', 'stale-while-revalidate'] as const) {
          await TestBed.runInInjectionContext(async () => {
            const res = storageResource<{ next: number }>({
              key: `sr-mig-loader-fail-${strategy}`,
              defaultValue: { next: 0 },
              strategy,
              loader: vi.fn().mockRejectedValue(new Error('Remote failed')),
              storageOptions: {
                version: 3,
              },
            });

            await vi.waitFor(() => {
              expect(res.status()).toBe('error');
            });
            expect(res.error()).not.toBeNull();
          });
        }
      } finally {
        warnSpy.mockRestore();
      }
    });

    it('should clear stale codecError when switching params to a TransferState-hydrated or network-first key', async () => {
      const warnSpy = vi.spyOn(TestBed.inject(STORAGE_LOGGER), 'warn').mockImplementation(() => {});

      try {
        // 1. Switch from migration-failed key to TransferState-hydrated key
        const transferState = TestBed.inject(TransferState);
        transferState.set(makeStateKey<{ next: number }>('storage-resource:ts-good'), { next: 99 });
        mockTransport.read = vi.fn().mockImplementation(async (k: string) => {
          if (k === 'ts-bad') return { old: 1 };
          return undefined;
        });

        const tsKey = signal('ts-bad');
        await TestBed.runInInjectionContext(async () => {
          const res = storageResource<{ next: number }, string>({
            params: () => tsKey(),
            key: (k) => k,
            defaultValue: { next: 0 },
            transferState: true,
            storageOptions: { version: 3 },
          });

          await vi.waitFor(() => {
            expect(res.error()?.name).toBe('StorageMigrationError');
          });

          tsKey.set('ts-good');
          await vi.waitFor(() => {
            expect(res.value()).toEqual({ next: 99 });
          });
          expect(res.error()).toBeNull();
        });

        // 2. Switch from network-first failure with migration error to successful network-first key
        const nfKey = signal('nf-bad');
        mockTransport.read = vi.fn().mockResolvedValue({ old: 1 });
        const nfLoader = vi.fn().mockImplementation(async ({ request }: { request: string }) => {
          if (request === 'nf-bad') {
            throw new Error('Network down');
          }
          return { next: 7 };
        });

        await TestBed.runInInjectionContext(async () => {
          const res = storageResource<{ next: number }, string>({
            params: () => nfKey(),
            key: (k) => k,
            defaultValue: { next: 0 },
            strategy: 'network-first',
            loader: nfLoader,
            storageOptions: { version: 3 },
          });

          await vi.waitFor(() => {
            expect(res.status()).toBe('error');
          });
          expect(res.error()).not.toBeNull();

          nfKey.set('nf-good');
          await vi.waitFor(() => {
            expect(res.value()).toEqual({ next: 7 });
          });
          expect(res.status()).toBe('resolved');
          expect(res.error()).toBeNull();
        });
      } finally {
        warnSpy.mockRestore();
      }
    });

    it('should not let an aborted read from a previous key overwrite codecError for the active key', async () => {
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
          data: { next: 5 },
        });
      });

      try {
        const activeKey = signal('slow-bad');
        await TestBed.runInInjectionContext(async () => {
          const res = storageResource<{ next: number }, string>({
            params: () => activeKey(),
            key: (k) => k,
            defaultValue: { next: 0 },
            storageOptions: { version: 2 },
          });

          await new Promise((r) => setTimeout(r, 10));
          activeKey.set('fast-good');

          await vi.waitFor(() => {
            expect(res.value()).toEqual({ next: 5 });
          });
          expect(res.error()).toBeNull();

          // Resolve the aborted read from 'slow-bad' with a payload that fails migration
          resolveSlowRead({ legacy: true });
          await new Promise((r) => setTimeout(r, 15));

          expect(res.value()).toEqual({ next: 5 });
          expect(res.error()).toBeNull();
        });
      } finally {
        warnSpy.mockRestore();
      }
    });

    it('should catch and warn on drift repair and migration writeback rejections without failing resource load', async () => {
      const warnSpy = vi.spyOn(TestBed.inject(STORAGE_LOGGER), 'warn').mockImplementation(() => {});
      const quotaErr = new Error('QuotaExceededError');

      try {
        // 1. Drift repair write rejection
        mockTransport.read = vi.fn().mockResolvedValue('corrupted-value');
        mockTransport.write = vi.fn().mockRejectedValue(quotaErr);

        await TestBed.runInInjectionContext(async () => {
          const res = storageResource<string>({
            key: 'sr-drift-write-fail',
            defaultValue: 'safe-default',
            storageOptions: {
              validator: (v): v is string => v === 'valid-only',
            },
          });

          await vi.waitFor(() => {
            expect(res.status()).toBe('resolved');
          });
          expect(res.value()).toBe('safe-default');
          expect(res.error()).toBeNull();
          expect(warnSpy).toHaveBeenCalledWith(
            expect.stringContaining('sr-drift-write-fail'),
            quotaErr,
          );
        });

        // 2. Migration writeback rejection
        warnSpy.mockClear();
        mockTransport.read = vi.fn().mockResolvedValue({ oldName: 'Ada' });
        mockTransport.write = vi.fn().mockRejectedValue(quotaErr);

        await TestBed.runInInjectionContext(async () => {
          const res = storageResource<{ name: string }>({
            key: 'sr-mig-write-fail',
            defaultValue: { name: 'guest' },
            storageOptions: {
              version: 2,
              migrate: (raw) => ({ name: (raw as { oldName: string }).oldName }),
            },
          });

          await vi.waitFor(() => {
            expect(res.value()).toEqual({ name: 'Ada' });
          });
          expect(res.status()).toBe('resolved');
          expect(res.error()).toBeNull();
          expect(warnSpy).toHaveBeenCalledWith(
            expect.stringContaining('sr-mig-write-fail'),
            quotaErr,
          );
        });
      } finally {
        warnSpy.mockRestore();
      }
    });
  });

  describe('same-tab multi-consumer synchronization', () => {
    it('should synchronize two storageResource instances on set, update, remove, and reset and honor crossTabSync: false', async () => {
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
          { provide: PLATFORM_ID, useValue: 'browser' },
          { provide: WINDOW, useValue: mockWindow },
          { provide: LOCAL_STORAGE, useValue: createStorage(localStore) },
          { provide: SESSION_STORAGE, useValue: createStorage(sessionStore) },
          provideStorage(withWebStorage()),
        ],
      });

      for (const storageType of ['local', 'session'] as const) {
        await TestBed.runInInjectionContext(async () => {
          const key = `sr-same-tab-${storageType}`;
          const resA = storageResource({
            key,
            defaultValue: { count: 0 },
            storageType,
          });
          const resB = storageResource({
            key,
            defaultValue: { count: 0 },
            storageType,
          });
          const optedOut = storageResource({
            key,
            defaultValue: { count: 0 },
            storageType,
            storageOptions: { crossTabSync: false },
          });

          await vi.waitFor(() => {
            expect(resA.value()).toEqual({ count: 0 });
            expect(resB.value()).toEqual({ count: 0 });
          });

          await resA.set({ count: 2 });
          expect(resB.value()).toEqual({ count: 2 });
          expect(optedOut.value()).toEqual({ count: 0 });

          await resB.update((curr) => ({ count: (curr?.count ?? 0) + 3 }));
          expect(resA.value()).toEqual({ count: 5 });

          await resA.remove();
          expect(resB.value()).toEqual({ count: 0 });

          await resB.set({ count: 8 });
          expect(resA.value()).toEqual({ count: 8 });

          await resB.reset();
          expect(resA.value()).toEqual({ count: 0 });
        });
      }
    });
  });
});
