import { HttpParams, type HttpResourceRequest } from '@angular/common/http';
import type { Observable, Subscription } from 'rxjs';

import type {
  WorkerHttpResourceDefaults,
  WorkerHttpResourceRefetchOptions,
} from './worker-http-backend.types';

/**
 * Snapshot of the most recent request metadata tracked by a worker HTTP resource
 * for cache invalidation matching.
 */
export interface TrackedResourceRequest {
  readonly rawUrl: string;
  readonly canonicalUrl: string;
  readonly worker: string | null;
  readonly tags: readonly string[];
}

/**
 * Fully resolved refetch options after applying per-resource overrides and
 * `WORKER_HTTP_RESOURCE_DEFAULTS_TOKEN` fallbacks.
 */
export interface ResolvedResourceRefetchOptions {
  readonly refetchOnInvalidate: boolean;
  readonly refetchOnWindowFocus: boolean;
  readonly refetchOnReconnect: boolean;
  readonly refetchInterval: number | false;
  readonly refetchIntervalInBackground: boolean;
}

/**
 * Parameters for `registerBrowserRefetchTriggers`.
 */
export interface RegisterBrowserRefetchTriggersOptions {
  readonly isServer: boolean;
  readonly refetchOptions: ResolvedResourceRefetchOptions;
  readonly isBusy: () => boolean;
  readonly onTrigger: () => boolean;
}

/**
 * Discriminated result returned by `observableFirstToPromise`.
 */
export type ObservableFirstResult<T> =
  | { readonly aborted: true }
  | { readonly aborted: false; readonly value: T };

/**
 * Options for `observableFirstToPromise`.
 */
export interface ObservableFirstToPromiseOptions {
  /**
   * When `true`, an Observable `error` notification emitted while
   * `abortSignal.aborted` is already `true` resolves to `{ aborted: true }`
   * instead of rejecting.
   * @default false
   */
  readonly ignoreErrorWhenAborted?: boolean;
}

/**
 * Normalizes `HttpResourceRequest['params']` (`HttpParams` or plain record)
 * into a string-array map compatible with `buildCanonicalRequestUrl`.
 */
export function normalizeRequestParams(
  params: HttpResourceRequest['params'],
): Record<string, readonly string[]> | undefined {
  if (!params) {
    return undefined;
  }

  const normalized: Record<string, string[]> = {};
  if (params instanceof HttpParams) {
    for (const key of params.keys()) {
      const values = params.getAll(key);
      if (values) {
        normalized[key] = values;
      }
    }
    return normalized;
  }

  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) {
      normalized[key] = value.map(String);
    } else {
      normalized[key] = [String(value)];
    }
  }
  return normalized;
}

/**
 * Resolves declarative refetch options by combining per-resource options with
 * `WORKER_HTTP_RESOURCE_DEFAULTS_TOKEN` defaults and built-in fallbacks.
 */
export function resolveResourceRefetchOptions(
  options: WorkerHttpResourceRefetchOptions | undefined,
  defaults: WorkerHttpResourceDefaults | null | undefined,
): ResolvedResourceRefetchOptions {
  return {
    refetchOnInvalidate: options?.refetchOnInvalidate ?? defaults?.refetchOnInvalidate ?? true,
    refetchOnWindowFocus: options?.refetchOnWindowFocus ?? defaults?.refetchOnWindowFocus ?? false,
    refetchOnReconnect: options?.refetchOnReconnect ?? defaults?.refetchOnReconnect ?? false,
    refetchInterval: options?.refetchInterval ?? defaults?.refetchInterval ?? false,
    refetchIntervalInBackground:
      options?.refetchIntervalInBackground ?? defaults?.refetchIntervalInBackground ?? false,
  };
}

/**
 * Wires SSR-guarded browser refetch triggers (`focus`, `blur`, `visibilitychange`,
 * `online`, and background-aware `setInterval`) with `focusRefetchPending`
 * deduplication and returns cleanup callbacks to remove all listeners/timers.
 */
export function registerBrowserRefetchTriggers(
  options: RegisterBrowserRefetchTriggersOptions,
): Array<() => void> {
  const { isServer, refetchOptions, isBusy, onTrigger } = options;
  if (isServer) {
    return [];
  }

  const cleanups: Array<() => void> = [];
  const win = typeof window !== 'undefined' ? window : null;
  const doc = typeof document !== 'undefined' ? document : null;

  if (refetchOptions.refetchOnWindowFocus) {
    let focusRefetchPending = false;

    const triggerFocusReload = (): void => {
      if (focusRefetchPending) {
        if (isBusy()) {
          return;
        }
        focusRefetchPending = false;
      }
      if (onTrigger()) {
        focusRefetchPending = true;
      }
    };

    if (win && typeof win.addEventListener === 'function') {
      const onFocus = (): void => {
        triggerFocusReload();
      };
      const onBlur = (): void => {
        focusRefetchPending = false;
      };
      win.addEventListener('focus', onFocus);
      win.addEventListener('blur', onBlur);
      cleanups.push(() => {
        win.removeEventListener('focus', onFocus);
        win.removeEventListener('blur', onBlur);
      });
    }

    if (doc && typeof doc.addEventListener === 'function') {
      const onVisibilityChange = (): void => {
        if (doc.visibilityState === 'hidden') {
          focusRefetchPending = false;
          return;
        }
        if (doc.visibilityState === 'visible') {
          triggerFocusReload();
        }
      };
      doc.addEventListener('visibilitychange', onVisibilityChange);
      cleanups.push(() => doc.removeEventListener('visibilitychange', onVisibilityChange));
    }
  }

  if (refetchOptions.refetchOnReconnect && win && typeof win.addEventListener === 'function') {
    const onOnline = (): void => {
      onTrigger();
    };
    win.addEventListener('online', onOnline);
    cleanups.push(() => win.removeEventListener('online', onOnline));
  }

  const { refetchInterval, refetchIntervalInBackground } = refetchOptions;
  if (
    typeof refetchInterval === 'number' &&
    Number.isFinite(refetchInterval) &&
    refetchInterval > 0
  ) {
    const timerId = setInterval(() => {
      if (!refetchIntervalInBackground && doc?.visibilityState === 'hidden') {
        return;
      }
      onTrigger();
    }, refetchInterval);
    cleanups.push(() => clearInterval(timerId));
  }

  return cleanups;
}

/**
 * Bridges a single-emission Observable to a Promise with `AbortSignal` support
 * and synchronous-settlement unsubscribe cleanup.
 */
export function observableFirstToPromise<T>(
  source: Observable<T>,
  abortSignal: AbortSignal,
  options?: ObservableFirstToPromiseOptions,
): Promise<ObservableFirstResult<T>> {
  if (abortSignal.aborted) {
    return Promise.resolve({ aborted: true });
  }

  const ignoreErrorWhenAborted = options?.ignoreErrorWhenAborted ?? false;

  return new Promise<ObservableFirstResult<T>>((resolve, reject) => {
    let settled = false;
    let subscription: Subscription | null = null;

    const finish = (cb: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      abortSignal.removeEventListener('abort', onAbort);
      const activeSub = subscription;
      subscription = null;
      activeSub?.unsubscribe();
      cb();
    };

    const onAbort = (): void => {
      finish(() => resolve({ aborted: true }));
    };

    abortSignal.addEventListener('abort', onAbort, { once: true });

    const sub = source.subscribe({
      next: (value) => finish(() => resolve({ aborted: false, value })),
      error: (err: unknown) => {
        if (ignoreErrorWhenAborted && abortSignal.aborted) {
          finish(() => resolve({ aborted: true }));
          return;
        }
        finish(() => reject(err));
      },
      complete: () => finish(() => resolve({ aborted: true })),
    });

    if (settled) {
      sub.unsubscribe();
    } else {
      subscription = sub;
    }
  });
}
