import { TestBed } from '@angular/core/testing';
import { createEnvironmentInjector, EnvironmentInjector, PLATFORM_ID } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NAVIGATOR } from '@angular-helpers/core';
import { injectWebLocks } from './inject-web-locks';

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
});
