import { DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions, NAVIGATOR } from '@angular-helpers/core';

export interface WebLockOptions {
  mode?: 'exclusive' | 'shared';
  ifAvailable?: boolean;
  steal?: boolean;
  signal?: AbortSignal;
}

export interface WebLockInfo {
  name: string;
  mode: 'exclusive' | 'shared';
  clientId: string;
}

export interface WebLockManagerSnapshot {
  held: WebLockInfo[];
  pending: WebLockInfo[];
}

interface LockManagerLike {
  request<T>(name: string, callback: (lock: unknown) => Promise<T> | T): Promise<T>;
  request<T>(
    name: string,
    options: WebLockOptions,
    callback: (lock: unknown) => Promise<T> | T,
  ): Promise<T>;
  query(): Promise<WebLockManagerSnapshot>;
}

interface NavigatorWithLocks {
  locks?: LockManagerLike;
}

export interface WebLocksRef {
  /** True when the Web Locks API (`navigator.locks`) is available. */
  readonly isSupported: Signal<boolean>;
  /** Names of locks currently held through this `injectWebLocks` ref. */
  readonly activeLocks: Signal<string[]>;
  /** Last error message from a failed lock operation, or `null`. */
  readonly error: Signal<string | null>;
  acquire<T>(name: string, callback: () => Promise<T> | T, options?: WebLockOptions): Promise<T>;
  query(): Promise<WebLockManagerSnapshot>;
}

/**
 * Signal-first injection primitive for the Web Locks API (`navigator.locks`).
 * SSR-safe: reports `isSupported() === false` on the server.
 */
export function injectWebLocks(options?: InjectorOptions): WebLocksRef {
  return assertInjector(injectWebLocks, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const nav = inject(NAVIGATOR);
    const destroyRef = inject(DestroyRef);
    const isBrowser = isPlatformBrowser(platformId);

    const lockManager = isBrowser ? (nav as unknown as NavigatorWithLocks)?.locks : undefined;
    const supported = Boolean(lockManager && typeof lockManager.request === 'function');

    const isSupported = signal<boolean>(supported);
    const activeLocks = signal<string[]>([]);
    const error = signal<string | null>(null);
    let disposed = false;

    destroyRef.onDestroy(() => {
      disposed = true;
    });

    const acquire = async <T>(
      name: string,
      callback: () => Promise<T> | T,
      lockOptions: WebLockOptions = {},
    ): Promise<T> => {
      if (!supported || !lockManager) {
        const message = 'Web Locks API not supported in this browser';
        if (!disposed) error.set(message);
        throw new Error(message);
      }

      if (!disposed) {
        error.set(null);
      }

      const wrapped = async (): Promise<T> => {
        if (!disposed) {
          activeLocks.update((locks) => [...locks, name]);
        }
        try {
          return await callback();
        } finally {
          if (!disposed) {
            activeLocks.update((locks) => {
              const idx = locks.indexOf(name);
              if (idx === -1) return locks;
              return [...locks.slice(0, idx), ...locks.slice(idx + 1)];
            });
          }
        }
      };

      try {
        if (Object.keys(lockOptions).length === 0) {
          return await lockManager.request<T>(name, () => wrapped());
        }
        return await lockManager.request<T>(name, lockOptions, () => wrapped());
      } catch (err) {
        if (!disposed) {
          error.set(err instanceof Error ? err.message : 'Web Lock acquisition failed');
        }
        throw err;
      }
    };

    const query = async (): Promise<WebLockManagerSnapshot> => {
      if (!supported || !lockManager) {
        const message = 'Web Locks API not supported in this browser';
        if (!disposed) error.set(message);
        throw new Error(message);
      }
      try {
        if (!disposed) error.set(null);
        return await lockManager.query();
      } catch (err) {
        if (!disposed) {
          error.set(err instanceof Error ? err.message : 'Web Lock query failed');
        }
        throw err;
      }
    };

    return {
      isSupported: isSupported.asReadonly(),
      activeLocks: activeLocks.asReadonly(),
      error: error.asReadonly(),
      acquire,
      query,
    };
  });
}
