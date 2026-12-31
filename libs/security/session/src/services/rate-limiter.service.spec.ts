import '@angular/compiler';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NgZone, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RateLimiterService, RateLimitExceededError } from './rate-limiter.service';
import { SecureStorageService } from '@angular-helpers/security/crypto';
import { injectRateLimiter } from '../fns/inject-rate-limiter';

describe('RateLimiterService', () => {
  let service: RateLimiterService;

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [RateLimiterService],
    });
    service = TestBed.inject(RateLimiterService);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should create correctly', () => {
    expect(service).toBeTruthy();
  });

  describe('Token Bucket Policy', () => {
    it('should consume tokens and update signals reactively', async () => {
      service.configure('tb-key', { type: 'token-bucket', capacity: 3, refillPerSecond: 1 });

      const canExec = service.canExecute('tb-key');
      const remaining = service.remaining('tb-key');

      expect(canExec()).toBe(true);
      expect(remaining()).toBe(3);

      await service.consume('tb-key', 2);
      expect(remaining()).toBe(1);
      expect(canExec()).toBe(true);

      await service.consume('tb-key', 1);
      expect(remaining()).toBe(0);
      expect(canExec()).toBe(false);
    });

    it('should reload tokens automatically over time and revive reactivity', async () => {
      service.configure('tb-key', { type: 'token-bucket', capacity: 3, refillPerSecond: 1 });

      const canExec = service.canExecute('tb-key');
      const remaining = service.remaining('tb-key');

      // Agotar la capacidad
      await service.consume('tb-key', 3);
      expect(remaining()).toBe(0);
      expect(canExec()).toBe(false);

      // Avanzar el tiempo 1050ms para permitir que se rellene 1 token completo (tasa = 1 por segundo)
      vi.advanceTimersByTime(1050);

      // The token bucket should have reloaded and the signal should have updated to 1 automatically
      expect(remaining()).toBe(1);
      expect(canExec()).toBe(true);

      // Avanzar otros 2000ms para llenar el bucket completamente
      vi.advanceTimersByTime(2000);
      expect(remaining()).toBe(3);
      expect(canExec()).toBe(true);
    });
  });

  describe('Sliding Window Policy', () => {
    it('should consume units and update signals reactively', async () => {
      service.configure('sw-key', { type: 'sliding-window', max: 2, windowMs: 2000 });

      const canExec = service.canExecute('sw-key');
      const remaining = service.remaining('sw-key');

      expect(canExec()).toBe(true);
      expect(remaining()).toBe(2);

      await service.consume('sw-key', 1);
      expect(remaining()).toBe(1);
      expect(canExec()).toBe(true);

      await service.consume('sw-key', 1);
      expect(remaining()).toBe(0);
      expect(canExec()).toBe(false);
    });

    it('should auto-release the sliding window lock when cooldown expires reactively', async () => {
      service.configure('sw-key', { type: 'sliding-window', max: 2, windowMs: 2000 });

      const canExec = service.canExecute('sw-key');
      const remaining = service.remaining('sw-key');

      // Agotar la capacidad
      await service.consume('sw-key', 2);
      expect(remaining()).toBe(0);
      expect(canExec()).toBe(false);

      // Avanzar el tiempo 2050ms para que expire el cooldown de la ventana de 2000ms
      vi.advanceTimersByTime(2050);

      // Los elementos de la ventana expiran y el signal se actualiza automáticamente a 2
      expect(remaining()).toBe(2);
      expect(canExec()).toBe(true);
    });
  });

  describe('Persistence Support', () => {
    beforeEach(() => {
      localStorage.clear();
      sessionStorage.clear();
      vi.restoreAllMocks();
    });

    afterEach(() => {
      localStorage.clear();
      sessionStorage.clear();
    });

    it('should persist and load token-bucket state in localStorage', async () => {
      const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
      const getItemSpy = vi.spyOn(Storage.prototype, 'getItem');

      await service.configure('local-tb', {
        type: 'token-bucket',
        capacity: 5,
        refillPerSecond: 1,
        storage: 'local',
      });

      // Initially, loads state (will be null/empty)
      expect(getItemSpy).toHaveBeenCalledWith('rate-limit:local-tb');

      await service.consume('local-tb', 2);

      // Should save state to localStorage
      expect(setItemSpy).toHaveBeenCalledWith(
        'rate-limit:local-tb',
        expect.stringContaining('"tokens":3'),
      );

      // Create a new service instance to simulate page reload / new service
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [RateLimiterService],
      });
      const newService = TestBed.inject(RateLimiterService);

      await newService.configure('local-tb', {
        type: 'token-bucket',
        capacity: 5,
        refillPerSecond: 1,
        storage: 'local',
      });

      expect(newService.remaining('local-tb')()).toBe(3);
    });

    it('should persist and load sliding-window state in sessionStorage', async () => {
      const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');

      await service.configure('session-sw', {
        type: 'sliding-window',
        max: 3,
        windowMs: 10000,
        storage: 'session',
      });

      await service.consume('session-sw', 1);

      expect(setItemSpy).toHaveBeenCalledWith(
        'rate-limit:session-sw',
        expect.stringContaining('"timestamps"'),
      );

      // Reload state in a new configuration
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [RateLimiterService],
      });
      const newService = TestBed.inject(RateLimiterService);

      await newService.configure('session-sw', {
        type: 'sliding-window',
        max: 3,
        windowMs: 10000,
        storage: 'session',
      });

      expect(newService.remaining('session-sw')()).toBe(2);
    });

    it('should clear persisted state from storage on reset', async () => {
      const removeItemSpy = vi.spyOn(Storage.prototype, 'removeItem');

      await service.configure('local-tb', {
        type: 'token-bucket',
        capacity: 5,
        refillPerSecond: 1,
        storage: 'local',
      });

      await service.consume('local-tb', 1);
      expect(localStorage.getItem('rate-limit:local-tb')).toBeTruthy();

      await service.reset('local-tb');
      expect(removeItemSpy).toHaveBeenCalledWith('rate-limit:local-tb');
      expect(localStorage.getItem('rate-limit:local-tb')).toBeNull();
    });

    it('should use SecureStorageService when storage is secure', async () => {
      const mockSecureStorage = {
        get: vi.fn().mockResolvedValue({ tokens: 2, lastRefillAt: Date.now() }),
        set: vi.fn().mockResolvedValue(undefined),
        remove: vi.fn().mockResolvedValue(undefined),
      };

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          RateLimiterService,
          { provide: SecureStorageService, useValue: mockSecureStorage },
        ],
      });
      const secureService = TestBed.inject(RateLimiterService);

      await secureService.configure('secure-tb', {
        type: 'token-bucket',
        capacity: 5,
        refillPerSecond: 1,
        storage: 'secure',
      });

      expect(mockSecureStorage.get).toHaveBeenCalledWith('rate-limit:secure-tb');
      expect(secureService.remaining('secure-tb')()).toBe(2);

      await secureService.consume('secure-tb', 1);
      expect(mockSecureStorage.set).toHaveBeenCalledWith(
        'rate-limit:secure-tb',
        expect.objectContaining({ tokens: 1 }),
      );

      await secureService.reset('secure-tb');
      expect(mockSecureStorage.remove).toHaveBeenCalledWith('rate-limit:secure-tb');
    });

    it('throws RangeError when configured with invalid parameters', async () => {
      await expect(
        service.configure('invalid-tb', { type: 'token-bucket', capacity: 0, refillPerSecond: 1 }),
      ).rejects.toThrow(RangeError);

      await expect(
        service.configure('invalid-tb', { type: 'token-bucket', capacity: 5, refillPerSecond: 0 }),
      ).rejects.toThrow(RangeError);

      await expect(
        service.configure('invalid-sw', { type: 'sliding-window', max: 0, windowMs: 1000 }),
      ).rejects.toThrow(RangeError);

      await expect(
        service.configure('invalid-sw', { type: 'sliding-window', max: 5, windowMs: 0 }),
      ).rejects.toThrow(RangeError);
    });
  });

  describe('Single Hydration and Coalesced Writes', () => {
    beforeEach(() => {
      localStorage.clear();
      sessionStorage.clear();
      vi.restoreAllMocks();
    });

    afterEach(() => {
      localStorage.clear();
      sessionStorage.clear();
    });

    it('reads localStorage once on configure and zero times across subsequent consume bursts', async () => {
      const getItemSpy = vi.spyOn(Storage.prototype, 'getItem');
      const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');

      await service.configure('local-burst', {
        type: 'token-bucket',
        capacity: 20,
        refillPerSecond: 1,
        storage: 'local',
      });

      expect(getItemSpy).toHaveBeenCalledTimes(1);
      expect(getItemSpy).toHaveBeenCalledWith('rate-limit:local-burst');

      const results = await Promise.allSettled(
        Array.from({ length: 100 }, () => service.consume('local-burst')),
      );
      await service.flush('local-burst');

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');

      expect(fulfilled).toHaveLength(20);
      expect(rejected).toHaveLength(80);
      expect(service.remaining('local-burst')()).toBe(0);
      expect(getItemSpy).toHaveBeenCalledTimes(1);
      expect(setItemSpy).toHaveBeenCalledTimes(1);
      expect(setItemSpy).toHaveBeenCalledWith(
        'rate-limit:local-burst',
        expect.stringContaining('"tokens":0'),
      );
    });

    it('reads SecureStorageService once on configure and coalesces concurrent bursts to 1 write', async () => {
      const mockSecureStorage = {
        get: vi.fn().mockResolvedValue(null),
        set: vi.fn().mockResolvedValue(undefined),
        remove: vi.fn().mockResolvedValue(undefined),
      };

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          RateLimiterService,
          { provide: SecureStorageService, useValue: mockSecureStorage },
        ],
      });
      const secureService = TestBed.inject(RateLimiterService);

      await secureService.configure('secure-burst', {
        type: 'token-bucket',
        capacity: 20,
        refillPerSecond: 1,
        storage: 'secure',
      });

      expect(mockSecureStorage.get).toHaveBeenCalledTimes(1);

      const results = await Promise.allSettled(
        Array.from({ length: 100 }, () => secureService.consume('secure-burst')),
      );
      await secureService.flush('secure-burst');

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');

      expect(fulfilled).toHaveLength(20);
      expect(rejected).toHaveLength(80);
      expect(secureService.remaining('secure-burst')()).toBe(0);
      expect(mockSecureStorage.get).toHaveBeenCalledTimes(1);
      expect(mockSecureStorage.set).toHaveBeenCalledTimes(1);
      expect(mockSecureStorage.set).toHaveBeenCalledWith(
        'rate-limit:secure-burst',
        expect.objectContaining({ tokens: 0 }),
      );
    });

    it('performs zero storage reads and zero writes on rejected calls and undeclared keys', async () => {
      const getItemSpy = vi.spyOn(Storage.prototype, 'getItem');
      const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');

      // Undeclared key (fail-open)
      await service.consume('undeclared-key');
      expect(getItemSpy).not.toHaveBeenCalled();
      expect(setItemSpy).not.toHaveBeenCalled();

      // Token bucket rejected path
      await service.configure('reject-tb', {
        type: 'token-bucket',
        capacity: 1,
        refillPerSecond: 0.1,
        storage: 'local',
      });
      await service.consume('reject-tb', 1);
      await service.flush('reject-tb');

      getItemSpy.mockClear();
      setItemSpy.mockClear();

      await expect(service.consume('reject-tb', 1)).rejects.toThrow(RateLimitExceededError);
      await service.flush('reject-tb');
      expect(getItemSpy).not.toHaveBeenCalled();
      expect(setItemSpy).not.toHaveBeenCalled();

      // Sliding window rejected path with secure storage
      const mockSecureStorage = {
        get: vi.fn().mockResolvedValue(null),
        set: vi.fn().mockResolvedValue(undefined),
        remove: vi.fn().mockResolvedValue(undefined),
      };
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          RateLimiterService,
          { provide: SecureStorageService, useValue: mockSecureStorage },
        ],
      });
      const secureService = TestBed.inject(RateLimiterService);

      await secureService.configure('reject-sw', {
        type: 'sliding-window',
        max: 1,
        windowMs: 10_000,
        storage: 'secure',
      });
      await secureService.consume('reject-sw', 1);
      await secureService.flush('reject-sw');

      mockSecureStorage.get.mockClear();
      mockSecureStorage.set.mockClear();

      await expect(secureService.consume('reject-sw', 1)).rejects.toThrow(RateLimitExceededError);
      await secureService.flush('reject-sw');
      expect(mockSecureStorage.get).not.toHaveBeenCalled();
      expect(mockSecureStorage.set).not.toHaveBeenCalled();
    });

    it('awaits in-flight hydration when consume() starts before configure() resolves', async () => {
      let resolveGet!: (value: { tokens: number; lastRefillAt: number } | null) => void;
      const getPromise = new Promise<{ tokens: number; lastRefillAt: number } | null>((resolve) => {
        resolveGet = resolve;
      });

      const mockSecureStorage = {
        get: vi.fn().mockReturnValue(getPromise),
        set: vi.fn().mockResolvedValue(undefined),
        remove: vi.fn().mockResolvedValue(undefined),
      };

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          RateLimiterService,
          { provide: SecureStorageService, useValue: mockSecureStorage },
        ],
      });
      const secureService = TestBed.inject(RateLimiterService);

      // Fire-and-forget configure
      const configurePromise = secureService.configure('deferred-hydration', {
        type: 'token-bucket',
        capacity: 5,
        refillPerSecond: 0.01,
        storage: 'secure',
      });

      // Consume before hydration resolves (only 1 token left in persisted storage)
      const c1 = secureService.consume('deferred-hydration', 1);
      const c2 = secureService.consume('deferred-hydration', 1);

      resolveGet({ tokens: 1, lastRefillAt: Date.now() });

      await configurePromise;
      await expect(c1).resolves.toBeUndefined();
      await expect(c2).rejects.toThrow(RateLimitExceededError);
      await secureService.flush('deferred-hydration');

      expect(secureService.remaining('deferred-hydration')()).toBe(0);
      expect(mockSecureStorage.get).toHaveBeenCalledTimes(1);
      expect(mockSecureStorage.set).toHaveBeenCalledTimes(1);
      expect(mockSecureStorage.set).toHaveBeenCalledWith(
        'rate-limit:deferred-hydration',
        expect.objectContaining({ tokens: 0 }),
      );
    });

    it('does not resurrect stale state when reset() is called during an in-flight secure write', async () => {
      const backingStore = new Map<string, unknown>();
      let resolveFirstSet!: () => void;
      let setCallCount = 0;

      const mockSecureStorage = {
        get: vi.fn().mockImplementation(async (key: string) => backingStore.get(key) ?? null),
        set: vi.fn().mockImplementation((key: string, value: unknown) => {
          setCallCount++;
          if (setCallCount === 1) {
            return new Promise<void>((resolve) => {
              resolveFirstSet = () => {
                backingStore.set(key, value);
                resolve();
              };
            });
          }
          backingStore.set(key, value);
          return Promise.resolve();
        }),
        remove: vi.fn().mockImplementation((key: string) => {
          backingStore.delete(key);
        }),
      };

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          RateLimiterService,
          { provide: SecureStorageService, useValue: mockSecureStorage },
        ],
      });
      const secureService = TestBed.inject(RateLimiterService);

      await secureService.configure('race-key', {
        type: 'token-bucket',
        capacity: 5,
        refillPerSecond: 1,
        storage: 'secure',
      });

      await secureService.consume('race-key', 2);
      // First write is now in flight (unresolved)
      expect(mockSecureStorage.set).toHaveBeenCalledTimes(1);
      expect(backingStore.has('rate-limit:race-key')).toBe(false);

      // Call reset() while the first write is still in flight
      const resetPromise = secureService.reset('race-key');
      expect(secureService.remaining('race-key')()).toBe(5);
      // Remove must not have run before the in-flight write settles
      expect(mockSecureStorage.remove).not.toHaveBeenCalled();

      // Complete the stale in-flight write
      resolveFirstSet();
      await resetPromise;

      expect(mockSecureStorage.remove).toHaveBeenCalledTimes(1);
      expect(backingStore.has('rate-limit:race-key')).toBe(false);
    });

    it('re-runs at most one follow-up write when mutations arrive while a write is in flight', async () => {
      const writtenTokens: number[] = [];
      let resolveFirstSet!: () => void;

      const mockSecureStorage = {
        get: vi.fn().mockResolvedValue(null),
        set: vi.fn().mockImplementation((_key: string, value: { tokens: number }) => {
          if (writtenTokens.length === 0) {
            return new Promise<void>((resolve) => {
              resolveFirstSet = () => {
                writtenTokens.push(value.tokens);
                resolve();
              };
            });
          }
          writtenTokens.push(value.tokens);
          return Promise.resolve();
        }),
        remove: vi.fn().mockResolvedValue(undefined),
      };

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          RateLimiterService,
          { provide: SecureStorageService, useValue: mockSecureStorage },
        ],
      });
      const secureService = TestBed.inject(RateLimiterService);

      await secureService.configure('coalesce-inflight', {
        type: 'token-bucket',
        capacity: 10,
        refillPerSecond: 1,
        storage: 'secure',
      });

      await secureService.consume('coalesce-inflight', 1); // tokens: 9, starts write 1
      expect(mockSecureStorage.set).toHaveBeenCalledTimes(1);

      // Mutate multiple times while write 1 is still in flight
      await secureService.consume('coalesce-inflight', 2); // tokens: 7
      await secureService.consume('coalesce-inflight', 3); // tokens: 4
      expect(mockSecureStorage.set).toHaveBeenCalledTimes(1);

      resolveFirstSet();
      await secureService.flush('coalesce-inflight');

      expect(mockSecureStorage.set).toHaveBeenCalledTimes(2);
      expect(writtenTokens).toEqual([9, 4]);
    });

    it('guarantees durability across reload after flush() and exposes flush() via injectRateLimiter', async () => {
      const backingStore = new Map<string, unknown>();
      const mockSecureStorage = {
        get: vi.fn().mockImplementation(async (key: string) => backingStore.get(key) ?? null),
        set: vi.fn().mockImplementation(
          (key: string, value: unknown) =>
            new Promise<void>((resolve) => {
              queueMicrotask(() => {
                backingStore.set(key, value);
                resolve();
              });
            }),
        ),
        remove: vi.fn().mockImplementation((key: string) => {
          backingStore.delete(key);
        }),
      };

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          RateLimiterService,
          { provide: SecureStorageService, useValue: mockSecureStorage },
        ],
      });

      const limiter = TestBed.runInInjectionContext(() => injectRateLimiter());

      await limiter.configure('flush-key', {
        type: 'token-bucket',
        capacity: 10,
        refillPerSecond: 0.01,
        storage: 'secure',
      });

      await limiter.consume('flush-key', 4);
      await limiter.flush('flush-key');
      // Flushing unknown key or all keys should also succeed cleanly
      await limiter.flush('unknown-key');
      await limiter.flush();

      // Simulate reload with a fresh RateLimiterService instance
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          RateLimiterService,
          { provide: SecureStorageService, useValue: mockSecureStorage },
        ],
      });
      const reloaded = TestBed.inject(RateLimiterService);

      await reloaded.configure('flush-key', {
        type: 'token-bucket',
        capacity: 10,
        refillPerSecond: 0.01,
        storage: 'secure',
      });

      expect(reloaded.remaining('flush-key')()).toBe(6);
    });

    it('triggers a best-effort flush of dirty buckets on destroy and swallows storage write errors', async () => {
      const mockSecureStorage = {
        get: vi.fn().mockResolvedValue(null),
        set: vi.fn().mockRejectedValue(new Error('QuotaExceededError')),
        remove: vi.fn().mockResolvedValue(undefined),
      };

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          RateLimiterService,
          { provide: SecureStorageService, useValue: mockSecureStorage },
        ],
      });
      const secureService = TestBed.inject(RateLimiterService);

      await secureService.configure('destroy-key', {
        type: 'token-bucket',
        capacity: 5,
        refillPerSecond: 1,
        storage: 'secure',
      });

      // Fire consume without awaiting microtask, then immediately destroy injector
      void secureService.consume('destroy-key', 2);
      TestBed.resetTestingModule();

      // Best-effort write should have been attempted synchronously on destroy without unhandled rejection
      expect(mockSecureStorage.set).toHaveBeenCalledTimes(1);
      expect(mockSecureStorage.set).toHaveBeenCalledWith(
        'rate-limit:destroy-key',
        expect.objectContaining({ tokens: 3 }),
      );
    });
  });

  describe('SSR and NgZone Guards', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('skips scheduling refill timers on server platform while preserving on-demand token-bucket refills', async () => {
      const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [RateLimiterService, { provide: PLATFORM_ID, useValue: 'server' }],
      });
      const ssrService = TestBed.inject(RateLimiterService);

      await ssrService.configure('ssr-tb', {
        type: 'token-bucket',
        capacity: 2,
        refillPerSecond: 1,
      });

      const remaining = ssrService.remaining('ssr-tb');
      const canExec = ssrService.canExecute('ssr-tb');

      await ssrService.consume('ssr-tb', 2);
      expect(remaining()).toBe(0);
      expect(canExec()).toBe(false);
      expect(setTimeoutSpy).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);

      await expect(ssrService.consume('ssr-tb', 1)).rejects.toThrow(RateLimitExceededError);

      // Advance time without any background refill timer running
      vi.advanceTimersByTime(1050);
      expect(setTimeoutSpy).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);

      // On-demand consume refills 1 token and consumes it
      await expect(ssrService.consume('ssr-tb', 1)).resolves.toBeUndefined();
      expect(remaining()).toBe(0);

      // Advance enough time to refill full capacity, then consume 1 leaving 1 remaining
      vi.advanceTimersByTime(2100);
      await expect(ssrService.consume('ssr-tb', 1)).resolves.toBeUndefined();
      expect(remaining()).toBe(1);
      expect(canExec()).toBe(true);
      expect(setTimeoutSpy).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    });

    it('skips scheduling refill timers on server platform while preserving on-demand sliding-window expiration', async () => {
      const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [RateLimiterService, { provide: PLATFORM_ID, useValue: 'server' }],
      });
      const ssrService = TestBed.inject(RateLimiterService);

      await ssrService.configure('ssr-sw', {
        type: 'sliding-window',
        max: 2,
        windowMs: 2000,
      });

      const remaining = ssrService.remaining('ssr-sw');
      const canExec = ssrService.canExecute('ssr-sw');

      await ssrService.consume('ssr-sw', 2);
      expect(remaining()).toBe(0);
      expect(canExec()).toBe(false);
      expect(setTimeoutSpy).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);

      await expect(ssrService.consume('ssr-sw', 1)).rejects.toThrow(RateLimitExceededError);

      // Advance past window expiry without any background timer running
      vi.advanceTimersByTime(2050);
      expect(setTimeoutSpy).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);

      // On-demand consume prunes expired timestamps and succeeds
      await expect(ssrService.consume('ssr-sw', 1)).resolves.toBeUndefined();
      expect(remaining()).toBe(1);
      expect(canExec()).toBe(true);
      expect(setTimeoutSpy).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    });

    it('schedules browser refill timers via ngZone.runOutsideAngular and updates signals reactively', async () => {
      const ngZone = TestBed.inject(NgZone);
      const runOutsideSpy = vi.spyOn(ngZone, 'runOutsideAngular');
      const runSpy = vi.spyOn(ngZone, 'run');

      await service.configure('zone-tb', {
        type: 'token-bucket',
        capacity: 2,
        refillPerSecond: 1,
      });
      await service.configure('zone-sw', {
        type: 'sliding-window',
        max: 2,
        windowMs: 2000,
      });

      const tbRemaining = service.remaining('zone-tb');
      const tbCanExec = service.canExecute('zone-tb');
      const swRemaining = service.remaining('zone-sw');
      const swCanExec = service.canExecute('zone-sw');

      await service.consume('zone-tb', 2);
      expect(tbRemaining()).toBe(0);
      expect(tbCanExec()).toBe(false);
      expect(runOutsideSpy).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(1050);
      expect(tbRemaining()).toBe(1);
      expect(tbCanExec()).toBe(true);
      expect(runOutsideSpy).toHaveBeenCalledTimes(2);

      vi.advanceTimersByTime(1050);
      expect(tbRemaining()).toBe(2);
      expect(tbCanExec()).toBe(true);

      runOutsideSpy.mockClear();

      await service.consume('zone-sw', 2);
      expect(swRemaining()).toBe(0);
      expect(swCanExec()).toBe(false);
      expect(runOutsideSpy).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(2050);
      expect(swRemaining()).toBe(2);
      expect(swCanExec()).toBe(true);
      expect(runSpy).not.toHaveBeenCalled();
    });

    it('schedules browser refill timers and updates signals when NgZone is absent', async () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [RateLimiterService, { provide: NgZone, useValue: null }],
      });
      const zonelessService = TestBed.inject(RateLimiterService);

      await zonelessService.configure('zoneless-tb', {
        type: 'token-bucket',
        capacity: 2,
        refillPerSecond: 1,
      });
      await zonelessService.configure('zoneless-sw', {
        type: 'sliding-window',
        max: 2,
        windowMs: 2000,
      });

      const tbRemaining = zonelessService.remaining('zoneless-tb');
      const tbCanExec = zonelessService.canExecute('zoneless-tb');
      const swRemaining = zonelessService.remaining('zoneless-sw');
      const swCanExec = zonelessService.canExecute('zoneless-sw');

      await zonelessService.consume('zoneless-tb', 2);
      expect(tbRemaining()).toBe(0);
      expect(tbCanExec()).toBe(false);

      vi.advanceTimersByTime(1050);
      expect(tbRemaining()).toBe(1);
      expect(tbCanExec()).toBe(true);

      vi.advanceTimersByTime(1050);
      expect(tbRemaining()).toBe(2);
      expect(tbCanExec()).toBe(true);

      await zonelessService.consume('zoneless-sw', 2);
      expect(swRemaining()).toBe(0);
      expect(swCanExec()).toBe(false);

      vi.advanceTimersByTime(2050);
      expect(swRemaining()).toBe(2);
      expect(swCanExec()).toBe(true);
    });
  });
});
