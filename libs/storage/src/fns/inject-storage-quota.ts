import { computed, DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions, NAVIGATOR } from '@angular-helpers/core';
import { STORAGE_QUOTA_NOTIFIER } from '@angular-helpers/storage/transports';

interface StorageManagerLike {
  estimate?: () => Promise<StorageEstimate>;
  persist?: () => Promise<boolean>;
  persisted?: () => Promise<boolean>;
}

interface NavigatorWithStorageManager {
  storage?: StorageManagerLike;
}

export interface StorageQuotaSnapshot {
  readonly usage: number;
  readonly quota: number;
  readonly percentUsed: number;
  readonly usageDetails?: Record<string, number>;
}

export interface InjectStorageQuotaOptions extends InjectorOptions {
  /**
   * When `true`, automatically calls `refresh()` once during initialization in browser environments.
   * Defaults to `false`.
   */
  readonly immediate?: boolean;
  /**
   * When `true` (default), automatically refreshes quota signals when `StorageTransportRouter`
   * evicts keys via `withQuotaEviction()`.
   */
  readonly refreshOnEvict?: boolean;
}

export interface StorageQuotaRef {
  /** True when `navigator.storage.estimate` is available in the current browser environment. */
  readonly isSupported: Signal<boolean>;
  /** Estimated bytes currently used by the origin (defaults to `0`). */
  readonly usage: Signal<number>;
  /** Estimated total quota in bytes available to the origin (defaults to `0`). */
  readonly quota: Signal<number>;
  /** Computed percentage of quota used (`0`–`100`). */
  readonly percentUsed: Signal<number>;
  /** Most recent persistence state (`true` / `false`), or `null` before checking. */
  readonly isPersisted: Signal<boolean | null>;
  /** True while an `estimate()`, `persist()`, or `persisted()` request is in flight. */
  readonly busy: Signal<boolean>;
  /** Last error message from a failed StorageManager operation, or `null`. */
  readonly error: Signal<string | null>;
  /** Fetches a fresh storage estimate and updates `usage`, `quota`, and `percentUsed`. */
  refresh(): Promise<StorageQuotaSnapshot | null>;
  /** Requests persistent storage for the origin and updates `isPersisted`. */
  persist(): Promise<boolean>;
  /** Checks whether storage is currently persistent and updates `isPersisted`. */
  checkPersisted(): Promise<boolean>;
}

/**
 * Signal-first, SSR-safe reactive primitive for monitoring browser storage quota
 * (`navigator.storage`) and requesting persistent storage directly from `@angular-helpers/storage`.
 */
export function injectStorageQuota(options?: InjectStorageQuotaOptions): StorageQuotaRef {
  return assertInjector(injectStorageQuota, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const nav = inject(NAVIGATOR);
    const destroyRef = inject(DestroyRef);
    const quotaNotifier = inject(STORAGE_QUOTA_NOTIFIER, { optional: true });
    const isBrowser = isPlatformBrowser(platformId);

    const storageManager = isBrowser
      ? (nav as unknown as NavigatorWithStorageManager)?.storage
      : undefined;
    const supported = Boolean(storageManager && typeof storageManager.estimate === 'function');

    const isSupported = signal<boolean>(supported);
    const usage = signal<number>(0);
    const quota = signal<number>(0);
    const percentUsed = computed<number>(() => {
      const currentQuota = quota();
      if (currentQuota <= 0) {
        return 0;
      }
      return Math.min(100, Math.max(0, (usage() / currentQuota) * 100));
    });
    const isPersisted = signal<boolean | null>(null);
    const busy = signal<boolean>(false);
    const error = signal<string | null>(null);
    let disposed = false;

    const refresh = async (): Promise<StorageQuotaSnapshot | null> => {
      if (!supported || !storageManager?.estimate || disposed) {
        if (!disposed) {
          error.set('StorageManager API not supported in this environment');
        }
        return null;
      }

      busy.set(true);
      error.set(null);
      try {
        const result = await storageManager.estimate();
        const nextUsage = result.usage ?? 0;
        const nextQuota = result.quota ?? 0;
        const nextPercent =
          nextQuota > 0 ? Math.min(100, Math.max(0, (nextUsage / nextQuota) * 100)) : 0;
        const usageDetails = (result as StorageEstimate & { usageDetails?: Record<string, number> })
          .usageDetails;

        if (!disposed) {
          usage.set(nextUsage);
          quota.set(nextQuota);
        }

        return {
          usage: nextUsage,
          quota: nextQuota,
          percentUsed: nextPercent,
          ...(usageDetails !== undefined ? { usageDetails } : {}),
        };
      } catch (err) {
        if (!disposed) {
          error.set(err instanceof Error ? err.message : 'Storage estimate failed');
        }
        return null;
      } finally {
        if (!disposed) {
          busy.set(false);
        }
      }
    };

    const persist = async (): Promise<boolean> => {
      if (!supported || !storageManager || disposed) {
        if (!disposed) {
          error.set('StorageManager API not supported in this environment');
        }
        return false;
      }
      if (typeof storageManager.persist !== 'function') {
        if (!disposed) {
          isPersisted.set(false);
        }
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
        if (!disposed) {
          busy.set(false);
        }
      }
    };

    const checkPersisted = async (): Promise<boolean> => {
      if (!supported || !storageManager || disposed) {
        if (!disposed) {
          error.set('StorageManager API not supported in this environment');
        }
        return false;
      }
      if (typeof storageManager.persisted !== 'function') {
        if (!disposed) {
          isPersisted.set(false);
        }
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
        if (!disposed) {
          busy.set(false);
        }
      }
    };

    const unsubscribeEviction =
      supported && options?.refreshOnEvict !== false && quotaNotifier
        ? quotaNotifier.subscribe(() => {
            if (!disposed) {
              void refresh();
            }
          })
        : undefined;

    destroyRef.onDestroy(() => {
      disposed = true;
      unsubscribeEviction?.();
    });

    if (supported && options?.immediate) {
      void refresh();
    }

    return {
      isSupported: isSupported.asReadonly(),
      usage: usage.asReadonly(),
      quota: quota.asReadonly(),
      percentUsed,
      isPersisted: isPersisted.asReadonly(),
      busy: busy.asReadonly(),
      error: error.asReadonly(),
      refresh,
      persist,
      checkPersisted,
    };
  });
}
