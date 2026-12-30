import { DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions, NAVIGATOR } from '@angular-helpers/core';
import type { StorageQuotaEstimate } from '../services/storage-manager.service';

interface StorageManagerLike {
  estimate?: () => Promise<StorageEstimate>;
  persist?: () => Promise<boolean>;
  persisted?: () => Promise<boolean>;
}

interface NavigatorWithStorageManager {
  storage?: StorageManagerLike;
}

export interface StorageManagerRef {
  /** True when `navigator.storage` (StorageManager API) is available. */
  readonly isSupported: Signal<boolean>;
  /** Most recent storage usage/quota estimate, or `null` before the first refresh. */
  readonly estimate: Signal<StorageQuotaEstimate | null>;
  /** Most recent persistence state (`true`/`false`), or `null` before checking. */
  readonly isPersisted: Signal<boolean | null>;
  /** True while an estimate/persist/persisted request is in flight. */
  readonly busy: Signal<boolean>;
  /** Last error message from a failed operation, or `null`. */
  readonly error: Signal<string | null>;
  /** Fetches a fresh storage quota estimate and updates `estimate()`. */
  refresh(): Promise<StorageQuotaEstimate | null>;
  /** Requests persistent storage for the origin and updates `isPersisted()`. */
  persist(): Promise<boolean>;
  /** Checks whether storage is currently persistent and updates `isPersisted()`. */
  checkPersisted(): Promise<boolean>;
}

/**
 * Signal-first injection primitive for the StorageManager API (`navigator.storage`).
 * SSR-safe: reports `isSupported() === false` on the server.
 */
export function injectStorageManager(options?: InjectorOptions): StorageManagerRef {
  return assertInjector(injectStorageManager, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const nav = inject(NAVIGATOR);
    const destroyRef = inject(DestroyRef);
    const isBrowser = isPlatformBrowser(platformId);

    const storageManager = isBrowser
      ? (nav as unknown as NavigatorWithStorageManager)?.storage
      : undefined;
    const supported = Boolean(storageManager && typeof storageManager.estimate === 'function');

    const isSupported = signal<boolean>(supported);
    const estimate = signal<StorageQuotaEstimate | null>(null);
    const isPersisted = signal<boolean | null>(null);
    const busy = signal<boolean>(false);
    const error = signal<string | null>(null);
    let disposed = false;

    destroyRef.onDestroy(() => {
      disposed = true;
    });

    const refresh = async (): Promise<StorageQuotaEstimate | null> => {
      if (!supported || !storageManager?.estimate || disposed) {
        if (!disposed) error.set('StorageManager API not supported in this browser');
        return null;
      }
      busy.set(true);
      error.set(null);
      try {
        const result = await storageManager.estimate();
        const quotaEstimate: StorageQuotaEstimate = {
          usage: result.usage ?? 0,
          quota: result.quota ?? 0,
          usageDetails: (result as StorageEstimate & { usageDetails?: Record<string, number> })
            .usageDetails,
        };
        if (!disposed) {
          estimate.set(quotaEstimate);
        }
        return quotaEstimate;
      } catch (err) {
        if (!disposed) {
          error.set(err instanceof Error ? err.message : 'Storage estimate failed');
        }
        return null;
      } finally {
        if (!disposed) busy.set(false);
      }
    };

    const persist = async (): Promise<boolean> => {
      if (!supported || !storageManager || disposed) {
        if (!disposed) error.set('StorageManager API not supported in this browser');
        return false;
      }
      if (typeof storageManager.persist !== 'function') {
        if (!disposed) isPersisted.set(false);
        return false;
      }
      busy.set(true);
      error.set(null);
      try {
        const granted = await storageManager.persist();
        if (!disposed) {
          isPersisted.set(granted);
        }
        return granted;
      } catch (err) {
        if (!disposed) {
          error.set(err instanceof Error ? err.message : 'Storage persist failed');
        }
        return false;
      } finally {
        if (!disposed) busy.set(false);
      }
    };

    const checkPersisted = async (): Promise<boolean> => {
      if (!supported || !storageManager || disposed) {
        if (!disposed) error.set('StorageManager API not supported in this browser');
        return false;
      }
      if (typeof storageManager.persisted !== 'function') {
        if (!disposed) isPersisted.set(false);
        return false;
      }
      busy.set(true);
      error.set(null);
      try {
        const persisted = await storageManager.persisted();
        if (!disposed) {
          isPersisted.set(persisted);
        }
        return persisted;
      } catch (err) {
        if (!disposed) {
          error.set(err instanceof Error ? err.message : 'Storage persisted check failed');
        }
        return false;
      } finally {
        if (!disposed) busy.set(false);
      }
    };

    return {
      isSupported: isSupported.asReadonly(),
      estimate: estimate.asReadonly(),
      isPersisted: isPersisted.asReadonly(),
      busy: busy.asReadonly(),
      error: error.asReadonly(),
      refresh,
      persist,
      checkPersisted,
    };
  });
}
