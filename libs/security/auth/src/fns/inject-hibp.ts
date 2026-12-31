import { DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { HibpService, type HibpResult } from '../services/hibp.service';

export interface HibpRef {
  /** Latest k-anonymity breach lookup result, or `null` before any check completes. */
  readonly result: Signal<HibpResult | null>;
  /** `true` while a HIBP range lookup is in flight. */
  readonly loading: Signal<boolean>;
  /** `true` when Fetch and Web Crypto APIs are available in the current environment. */
  readonly isSupported: Signal<boolean>;
  /** Checks whether `password` appears in the HIBP breach corpus using k-anonymity. */
  check: (password: string) => Promise<HibpResult>;
  /** Clears the current result and ignores any in-flight lookup response. */
  reset: () => void;
}

/**
 * Signal-first injection primitive for {@link HibpService}.
 *
 * Uses the provided {@link HibpService} when registered, or creates a scoped fallback
 * instance in the current injection context. Safe to use in SSR and zoneless apps.
 */
export function injectHibp(options?: InjectorOptions): HibpRef {
  return assertInjector(injectHibp, options?.injector, () => {
    const service = inject(HibpService, { optional: true }) ?? new HibpService();
    const destroyRef = inject(DestroyRef);
    const platformId = inject(PLATFORM_ID);
    const isBrowser = isPlatformBrowser(platformId);

    const result = signal<HibpResult | null>(null);
    const loading = signal<boolean>(false);
    const isSupported = signal<boolean>(isBrowser && service.isSupported());

    let disposed = false;
    let latestRequestId = 0;
    let activeController: AbortController | null = null;

    const abortActive = (): void => {
      if (activeController) {
        activeController.abort();
        activeController = null;
      }
    };

    destroyRef.onDestroy(() => {
      disposed = true;
      latestRequestId++;
      abortActive();
    });

    const check = async (password: string): Promise<HibpResult> => {
      const requestId = ++latestRequestId;
      abortActive();

      if (!isBrowser || !service.isSupported()) {
        const unsupported: HibpResult = { leaked: false, count: 0, error: 'unsupported' };
        if (!disposed && requestId === latestRequestId) {
          result.set(unsupported);
          loading.set(false);
        }
        return unsupported;
      }

      if (disposed) {
        return { leaked: false, count: 0, error: 'network' };
      }

      const controller = new AbortController();
      activeController = controller;
      loading.set(true);

      try {
        const res = await service.isPasswordLeaked(password, { signal: controller.signal });
        if (!disposed && requestId === latestRequestId) {
          result.set(res);
          loading.set(false);
        }
        return res;
      } finally {
        if (activeController === controller) {
          activeController = null;
        }
      }
    };

    const reset = (): void => {
      latestRequestId++;
      abortActive();
      if (!disposed) {
        result.set(null);
        loading.set(false);
      }
    };

    return {
      result: result.asReadonly(),
      loading: loading.asReadonly(),
      isSupported: isSupported.asReadonly(),
      check,
      reset,
    };
  });
}
