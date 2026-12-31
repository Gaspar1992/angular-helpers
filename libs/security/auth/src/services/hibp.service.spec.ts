import '@angular/compiler';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { PLATFORM_ID } from '@angular/core';
import { HibpService, HIBP_CONFIG } from './hibp.service';
import { WebCryptoService } from '@angular-helpers/security/crypto';

describe('HibpService', () => {
  let service: HibpService;
  let mockWebCrypto: {
    hash: ReturnType<typeof vi.fn>;
    isSupported: ReturnType<typeof vi.fn>;
  };
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn();

    mockWebCrypto = {
      hash: vi.fn().mockResolvedValue('5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8'), // SHA-1 of 'password'
      isSupported: vi.fn().mockReturnValue(true),
    };

    TestBed.configureTestingModule({
      providers: [
        HibpService,
        { provide: WebCryptoService, useValue: mockWebCrypto },
        { provide: PLATFORM_ID, useValue: 'browser' },
      ],
    });
    service = TestBed.inject(HibpService);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    TestBed.resetTestingModule();
  });

  describe('isSupported', () => {
    it('returns true when in browser, fetch is available, and webCrypto is supported', () => {
      expect(service.isSupported()).toBe(true);
    });

    it('returns false when in SSR', () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          HibpService,
          { provide: WebCryptoService, useValue: mockWebCrypto },
          { provide: PLATFORM_ID, useValue: 'server' },
        ],
      });
      const ssrService = TestBed.inject(HibpService);
      expect(ssrService.isSupported()).toBe(false);
    });

    it('returns false when webCrypto is not supported', () => {
      mockWebCrypto.isSupported.mockReturnValue(false);
      expect(service.isSupported()).toBe(false);
    });
  });

  describe('isPasswordLeaked', () => {
    it('returns unsupported error when environment is not supported', async () => {
      mockWebCrypto.isSupported.mockReturnValue(false);
      const res = await service.isPasswordLeaked('password');
      expect(res).toEqual({ leaked: false, count: 0, error: 'unsupported' });
    });

    it('returns leaked: false when password is empty', async () => {
      const res = await service.isPasswordLeaked('');
      expect(res).toEqual({ leaked: false, count: 0 });
    });

    it('returns unsupported error when hashing throws', async () => {
      mockWebCrypto.hash.mockRejectedValue(new Error('Crypto failure'));
      const res = await service.isPasswordLeaked('mypassword');
      expect(res).toEqual({ leaked: false, count: 0, error: 'unsupported' });
    });

    it('calls HIBP range endpoint with 5-character prefix and Add-Padding header', async () => {
      // Hash: 5BAA6 1E4C9B93F3F0682250B6CF8331B7EE68FD8
      (globalThis.fetch as any).mockResolvedValue({
        ok: true,
        status: 200,
        text: () =>
          Promise.resolve(
            '1E4C9B93F3F0682250B6CF8331B7EE68FD8:3861493\r\n0018A45C4D63AE5D13F7154DE63D06151E9:2',
          ),
      });

      const res = await service.isPasswordLeaked('password');

      expect(globalThis.fetch).toHaveBeenCalledWith('https://api.pwnedpasswords.com/range/5BAA6', {
        method: 'GET',
        headers: { 'Add-Padding': 'true' },
      });
      expect(res).toEqual({ leaked: true, count: 3861493 });
    });

    it('returns leaked: false when suffix is not found in response', async () => {
      (globalThis.fetch as any).mockResolvedValue({
        ok: true,
        status: 200,
        text: () => Promise.resolve('OTHER_SUFFIX:100\r\nANOTHER_SUFFIX:5'),
      });

      const res = await service.isPasswordLeaked('password');
      expect(res).toEqual({ leaked: false, count: 0 });
    });

    it('handles padding rows (count: 0) as not leaked', async () => {
      (globalThis.fetch as any).mockResolvedValue({
        ok: true,
        status: 200,
        text: () =>
          Promise.resolve('1E4C9B93F3F0682250B6CF8331B7EE68FD8:0\r\nINVALID_LINE_WITHOUT_COLON'),
      });

      const res = await service.isPasswordLeaked('password');
      expect(res).toEqual({ leaked: false, count: 0 });
    });

    it('returns leaked: false on 404 response', async () => {
      (globalThis.fetch as any).mockResolvedValue({
        ok: false,
        status: 404,
      });

      const res = await service.isPasswordLeaked('password');
      expect(res).toEqual({ leaked: false, count: 0 });
    });

    it('returns network error fail-open on non-200 and fetch rejection', async () => {
      (globalThis.fetch as any).mockResolvedValue({
        ok: false,
        status: 500,
      });

      let res = await service.isPasswordLeaked('password');
      expect(res).toEqual({ leaked: false, count: 0, error: 'network' });

      (globalThis.fetch as any).mockRejectedValue(new Error('Network error'));
      res = await service.isPasswordLeaked('password');
      expect(res).toEqual({ leaked: false, count: 0, error: 'network' });
    });

    it('supports custom endpoint via HIBP_CONFIG', async () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          HibpService,
          { provide: WebCryptoService, useValue: mockWebCrypto },
          { provide: PLATFORM_ID, useValue: 'browser' },
          {
            provide: HIBP_CONFIG,
            useValue: { endpoint: 'https://proxy.internal.com/hibp/' },
          },
        ],
      });
      const customService = TestBed.inject(HibpService);

      (globalThis.fetch as any).mockResolvedValue({
        ok: true,
        status: 200,
        text: () => Promise.resolve(''),
      });

      await customService.isPasswordLeaked('password');
      expect(globalThis.fetch).toHaveBeenCalledWith(
        'https://proxy.internal.com/hibp/5BAA6',
        expect.any(Object),
      );
    });

    it('forwards an AbortSignal to fetch when provided and short-circuits when already aborted', async () => {
      const preAborted = new AbortController();
      preAborted.abort();

      const preAbortedRes = await service.isPasswordLeaked('password', {
        signal: preAborted.signal,
      });
      expect(preAbortedRes).toEqual({ leaked: false, count: 0, error: 'network' });
      expect(globalThis.fetch).not.toHaveBeenCalled();

      let observedSignal: AbortSignal | undefined;
      (globalThis.fetch as any).mockImplementation((_url: string, init?: RequestInit) => {
        observedSignal = init?.signal ?? undefined;
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        });
      });

      const controller = new AbortController();
      const pending = service.isPasswordLeaked('password', { signal: controller.signal });
      await vi.waitFor(() => {
        expect(globalThis.fetch).toHaveBeenCalledTimes(1);
      });
      expect(observedSignal).toBeInstanceOf(AbortSignal);
      expect(observedSignal?.aborted).toBe(false);

      controller.abort();
      const abortedRes = await pending;
      expect(observedSignal?.aborted).toBe(true);
      expect(abortedRes).toEqual({ leaked: false, count: 0, error: 'network' });
    });

    it('deduplicates concurrent in-flight fetches for the same prefix and aborts fetch only when all callers abort', async () => {
      // Two different passwords sharing the same 5-char SHA-1 prefix 5BAA6
      const hashA = '5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8';
      const hashB = '5BAA6AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
      mockWebCrypto.hash.mockImplementation(async (pw: string) =>
        pw === 'passwordA' ? hashA : hashB,
      );

      let resolveFetch!: (val: unknown) => void;
      let underlyingSignal: AbortSignal | undefined;
      (globalThis.fetch as any).mockImplementation((_url: string, init?: RequestInit) => {
        underlyingSignal = init?.signal ?? undefined;
        return new Promise((resolve) => {
          resolveFetch = resolve;
        });
      });

      const controllerA = new AbortController();
      const controllerB = new AbortController();

      const promiseA = service.isPasswordLeaked('passwordA', { signal: controllerA.signal });
      const promiseB = service.isPasswordLeaked('passwordB', { signal: controllerB.signal });

      await vi.waitFor(() => {
        expect(globalThis.fetch).toHaveBeenCalledTimes(1);
      });

      // Aborting only caller A settles A immediately without aborting the shared fetch
      controllerA.abort();
      const resA = await promiseA;
      expect(resA).toEqual({ leaked: false, count: 0, error: 'network' });
      expect(underlyingSignal?.aborted).toBe(false);

      // Resolving the shared fetch still completes caller B accurately
      resolveFetch({
        ok: true,
        status: 200,
        text: () => Promise.resolve('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA:77'),
      });
      const resB = await promiseB;
      expect(resB).toEqual({ leaked: true, count: 77 });
      expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    });

    it('aborts the underlying shared fetch when the last active caller aborts', async () => {
      const hashA = '5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8';
      const hashB = '5BAA6BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
      mockWebCrypto.hash.mockImplementation(async (pw: string) =>
        pw === 'passwordA' ? hashA : hashB,
      );

      let underlyingSignal: AbortSignal | undefined;
      (globalThis.fetch as any).mockImplementation((_url: string, init?: RequestInit) => {
        underlyingSignal = init?.signal ?? undefined;
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        });
      });

      const controllerA = new AbortController();
      const controllerB = new AbortController();

      const promiseA = service.isPasswordLeaked('passwordA', { signal: controllerA.signal });
      const promiseB = service.isPasswordLeaked('passwordB', { signal: controllerB.signal });

      await vi.waitFor(() => {
        expect(globalThis.fetch).toHaveBeenCalledTimes(1);
      });

      controllerA.abort();
      await promiseA;
      expect(underlyingSignal?.aborted).toBe(false);

      controllerB.abort();
      await promiseB;
      expect(underlyingSignal?.aborted).toBe(true);
    });

    it('caches prefix responses within TTL, expires after TTL, and evicts LRU entries at capacity', async () => {
      vi.useFakeTimers();
      try {
        vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));

        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
          providers: [
            HibpService,
            { provide: WebCryptoService, useValue: mockWebCrypto },
            { provide: PLATFORM_ID, useValue: 'browser' },
            {
              provide: HIBP_CONFIG,
              useValue: { cacheMaxEntries: 2, cacheTtlMs: 1000 },
            },
          ],
        });
        const cachedService = TestBed.inject(HibpService);

        const hashes: Record<string, string> = {
          pw1: 'AAAAA11111111111111111111111111111111111',
          pw2: 'BBBBB22222222222222222222222222222222222',
          pw3: 'CCCCC33333333333333333333333333333333333',
        };
        mockWebCrypto.hash.mockImplementation(async (pw: string) => hashes[pw]);

        (globalThis.fetch as any).mockImplementation(async (url: string) => {
          const suffix = url.endsWith('AAAAA')
            ? '11111111111111111111111111111111111:10'
            : url.endsWith('BBBBB')
              ? '22222222222222222222222222222222222:20'
              : '33333333333333333333333333333333333:30';
          return { ok: true, status: 200, text: () => Promise.resolve(suffix) };
        });

        // Fetch AAAAA and BBBBB (cache: [AAAAA, BBBBB])
        expect(await cachedService.isPasswordLeaked('pw1')).toEqual({ leaked: true, count: 10 });
        expect(await cachedService.isPasswordLeaked('pw2')).toEqual({ leaked: true, count: 20 });
        expect(globalThis.fetch).toHaveBeenCalledTimes(2);

        // Cache hit on AAAAA refreshes its recency (cache: [BBBBB, AAAAA])
        expect(await cachedService.isPasswordLeaked('pw1')).toEqual({ leaked: true, count: 10 });
        expect(globalThis.fetch).toHaveBeenCalledTimes(2);

        // Fetch CCCCC evicts LRU BBBBB (cache: [AAAAA, CCCCC])
        expect(await cachedService.isPasswordLeaked('pw3')).toEqual({ leaked: true, count: 30 });
        expect(globalThis.fetch).toHaveBeenCalledTimes(3);

        // AAAAA is still cached (0 extra fetch), BBBBB was evicted (triggers fetch)
        expect(await cachedService.isPasswordLeaked('pw1')).toEqual({ leaked: true, count: 10 });
        expect(globalThis.fetch).toHaveBeenCalledTimes(3);
        expect(await cachedService.isPasswordLeaked('pw2')).toEqual({ leaked: true, count: 20 });
        expect(globalThis.fetch).toHaveBeenCalledTimes(4);

        // Advance past TTL -> AAAAA expires and fetches fresh data
        vi.advanceTimersByTime(1001);
        expect(await cachedService.isPasswordLeaked('pw1')).toEqual({ leaked: true, count: 10 });
        expect(globalThis.fetch).toHaveBeenCalledTimes(5);
      } finally {
        vi.useRealTimers();
      }
    });

    it('disables caching when cacheMaxEntries or cacheTtlMs is 0 and never caches 404 or errors', async () => {
      // 404 and 500 must not be cached even with default cache settings
      (globalThis.fetch as any)
        .mockResolvedValueOnce({ ok: false, status: 404 })
        .mockResolvedValueOnce({ ok: false, status: 500 })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: () => Promise.resolve('1E4C9B93F3F0682250B6CF8331B7EE68FD8:5'),
        });

      expect(await service.isPasswordLeaked('password')).toEqual({ leaked: false, count: 0 });
      expect(await service.isPasswordLeaked('password')).toEqual({
        leaked: false,
        count: 0,
        error: 'network',
      });
      expect(await service.isPasswordLeaked('password')).toEqual({ leaked: true, count: 5 });
      expect(globalThis.fetch).toHaveBeenCalledTimes(3);

      // Explicitly disabled cache via cacheMaxEntries: 0
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          HibpService,
          { provide: WebCryptoService, useValue: mockWebCrypto },
          { provide: PLATFORM_ID, useValue: 'browser' },
          { provide: HIBP_CONFIG, useValue: { cacheMaxEntries: 0 } },
        ],
      });
      const uncachedService = TestBed.inject(HibpService);
      (globalThis.fetch as any).mockClear();
      (globalThis.fetch as any).mockResolvedValue({
        ok: true,
        status: 200,
        text: () => Promise.resolve('1E4C9B93F3F0682250B6CF8331B7EE68FD8:5'),
      });

      await uncachedService.isPasswordLeaked('password');
      await uncachedService.isPasswordLeaked('password');
      expect(globalThis.fetch).toHaveBeenCalledTimes(2);
    });

    it('matches suffixes across CRLF/LF, lowercase hex, whitespace, malformed lines, and excludes count: 0 padding', async () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          HibpService,
          { provide: WebCryptoService, useValue: mockWebCrypto },
          { provide: PLATFORM_ID, useValue: 'browser' },
          { provide: HIBP_CONFIG, useValue: { cacheMaxEntries: 0 } },
        ],
      });
      const scanService = TestBed.inject(HibpService);

      // LF line endings + malformed line + lowercase hex with whitespace
      (globalThis.fetch as any).mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: () =>
          Promise.resolve(
            'MALFORMED_NO_COLON\n\n  1e4c9b93f3f0682250b6cf8331b7ee68fd8 : 1234  \nOTHER:9',
          ),
      });
      expect(await scanService.isPasswordLeaked('password')).toEqual({
        leaked: true,
        count: 1234,
      });

      // Match on final line without trailing newline (CRLF)
      (globalThis.fetch as any).mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: () =>
          Promise.resolve('OTHER:9\r\nNO_COLON_LINE\r\n1E4C9B93F3F0682250B6CF8331B7EE68FD8:42'),
      });
      expect(await scanService.isPasswordLeaked('password')).toEqual({
        leaked: true,
        count: 42,
      });

      // Padding row count: 0 excluded
      (globalThis.fetch as any).mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: () => Promise.resolve('1e4c9b93f3f0682250b6cf8331b7ee68fd8:0\r\n'),
      });
      expect(await scanService.isPasswordLeaked('password')).toEqual({
        leaked: false,
        count: 0,
      });

      // Miss across multiple lines
      (globalThis.fetch as any).mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: () => Promise.resolve('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA0001:5\nBBBB:10\r\nNO_COLON'),
      });
      expect(await scanService.isPasswordLeaked('password')).toEqual({
        leaked: false,
        count: 0,
      });
    });
  });
});
