import { TestBed } from '@angular/core/testing';
import { createEnvironmentInjector, EnvironmentInjector, PLATFORM_ID } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NAVIGATOR } from '@angular-helpers/core';
import { injectWebLocks, type WebLockHandle } from './inject-web-locks';

describe('injectWebLocks', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should throw when called outside injection context', () => {
    expect(() => injectWebLocks()).toThrow(/injectWebLocks/);
  });

  it('should acquire locks, track activeLocks signal, and query lock state', async () => {
    const requestMock = vi.fn(
      async (
        name: string,
        optsOrCb: unknown,
        maybeCb?: (lock: unknown) => Promise<unknown> | unknown,
      ) => {
        const cb = typeof optsOrCb === 'function' ? optsOrCb : maybeCb!;
        return cb({ name, mode: 'exclusive' });
      },
    );
    const queryMock = vi.fn().mockResolvedValue({
      held: [{ name: 'sync', mode: 'exclusive', clientId: 'c1' }],
      pending: [],
    });

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: { locks: { request: requestMock, query: queryMock } } },
      ],
    });

    await TestBed.runInInjectionContext(async () => {
      const locks = injectWebLocks();
      expect(locks.isSupported()).toBe(true);
      expect(locks.activeLocks()).toEqual([]);
      expect(locks.error()).toBeNull();

      let observedInside: string[] = [];
      const result = await locks.acquire('cache-lock', async () => {
        observedInside = locks.activeLocks();
        return 42;
      });

      expect(result).toBe(42);
      expect(observedInside).toEqual(['cache-lock']);
      expect(locks.activeLocks()).toEqual([]);
      expect(requestMock).toHaveBeenCalledWith('cache-lock', expect.any(Function));

      await locks.acquire('shared-lock', () => 'ok', { mode: 'shared' });
      expect(requestMock).toHaveBeenCalledWith(
        'shared-lock',
        { mode: 'shared' },
        expect.any(Function),
      );

      const snapshot = await locks.query();
      expect(snapshot.held).toHaveLength(1);
    });
  });

  it('should release activeLocks and record error when callback or request rejects', async () => {
    const requestMock = vi.fn(async (_name: string, cb: (lock: unknown) => Promise<unknown>) =>
      cb({}),
    );
    const queryMock = vi.fn().mockRejectedValue(new Error('query failed'));

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: { locks: { request: requestMock, query: queryMock } } },
      ],
    });

    await TestBed.runInInjectionContext(async () => {
      const locks = injectWebLocks();
      await expect(
        locks.acquire('failing-lock', async () => {
          throw new Error('critical section error');
        }),
      ).rejects.toThrow('critical section error');

      expect(locks.activeLocks()).toEqual([]);
      expect(locks.error()).toBe('critical section error');

      await expect(locks.query()).rejects.toThrow('query failed');
      expect(locks.error()).toBe('query failed');
    });
  });

  it('should be SSR-safe on server platform and support custom injector', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const parent = TestBed.inject(EnvironmentInjector);
    const child = createEnvironmentInjector([], parent);

    const locks = injectWebLocks({ injector: child });
    expect(locks.isSupported()).toBe(false);
    await expect(locks.acquire('a', () => 1)).rejects.toThrow(/not supported/);
    expect(locks.error()).toContain('not supported');
    await expect(locks.query()).rejects.toThrow(/not supported/);

    child.destroy();
  });

  it('should skip callback and activeLocks updates when ifAvailable lock is unavailable (null)', async () => {
    const requestMock = vi.fn(
      async (
        _name: string,
        optsOrCb: unknown,
        maybeCb?: (lock: WebLockHandle | null) => Promise<unknown> | unknown,
      ) => {
        const cb =
          typeof optsOrCb === 'function'
            ? (optsOrCb as (lock: WebLockHandle | null) => Promise<unknown> | unknown)
            : maybeCb!;
        return cb(null);
      },
    );

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: { locks: { request: requestMock, query: vi.fn() } } },
      ],
    });

    await TestBed.runInInjectionContext(async () => {
      const locks = injectWebLocks();
      const callback = vi.fn(() => 'should-not-run');

      const result: string | null = await locks.acquire('busy-lock', callback, {
        ifAvailable: true,
      });

      expect(result).toBeNull();
      expect(callback).not.toHaveBeenCalled();
      expect(locks.activeLocks()).toEqual([]);
      expect(locks.error()).toBeNull();
      expect(requestMock).toHaveBeenCalledWith(
        'busy-lock',
        { ifAvailable: true },
        expect.any(Function),
      );
    });
  });

  it('should forward granted WebLockHandle and handle null/undefined callback results', async () => {
    const requestMock = vi.fn(
      async (
        name: string,
        optsOrCb: unknown,
        maybeCb?: (lock: WebLockHandle | null) => Promise<unknown> | unknown,
      ) => {
        const opts =
          typeof optsOrCb === 'function' ? {} : (optsOrCb as { mode?: 'exclusive' | 'shared' });
        const cb =
          typeof optsOrCb === 'function'
            ? (optsOrCb as (lock: WebLockHandle | null) => Promise<unknown> | unknown)
            : maybeCb!;
        return cb({ name, mode: opts.mode ?? 'exclusive' });
      },
    );

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: { locks: { request: requestMock, query: vi.fn() } } },
      ],
    });

    await TestBed.runInInjectionContext(async () => {
      const locks = injectWebLocks();

      const received = await locks.acquire(
        'shared-resource',
        (lock: WebLockHandle) => ({ name: lock.name, mode: lock.mode }),
        { mode: 'shared', ifAvailable: true },
      );
      expect(received).toEqual({ name: 'shared-resource', mode: 'shared' });
      expect(locks.activeLocks()).toEqual([]);

      const syncNull = await locks.acquire('sync-null', () => null);
      expect(syncNull).toBeNull();
      expect(locks.activeLocks()).toEqual([]);

      const asyncNull = await locks.acquire('async-null', async () => null);
      expect(asyncNull).toBeNull();
      expect(locks.activeLocks()).toEqual([]);

      const syncUndef = await locks.acquire('sync-undef', () => undefined);
      expect(syncUndef).toBeUndefined();
      expect(locks.activeLocks()).toEqual([]);

      const asyncUndef = await locks.acquire('async-undef', async () => undefined);
      expect(asyncUndef).toBeUndefined();
      expect(locks.activeLocks()).toEqual([]);
    });
  });
});
