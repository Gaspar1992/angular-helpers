import { DestroyRef, inject, signal, type Signal } from '@angular/core';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { NavigationEnd, Router } from '@angular/router';

export type InjectNavigationEndOptions = InjectorOptions;

/**
 * Exposes the latest `NavigationEnd` event from Angular `Router.events` as a readonly signal.
 *
 * When `Router` is available with an active `url`, initializes synchronously with a synthetic
 * `NavigationEnd(0, router.url, router.url)` reflecting the current URL, then updates on every
 * subsequent `NavigationEnd` event. When `Router` is absent (e.g. under SSR or tests without
 * `provideRouter`), returns a stable readonly signal holding `null`.
 */
export function injectNavigationEnd(
  options?: InjectNavigationEndOptions,
): Signal<NavigationEnd | null> {
  return assertInjector(injectNavigationEnd, options?.injector, () => {
    const router = inject(Router, { optional: true });

    const initialEvent =
      router && typeof router.url === 'string' && router.url.length > 0
        ? new NavigationEnd(0, router.url, router.url)
        : null;

    const state = signal<NavigationEnd | null>(initialEvent);

    if (!router?.events) {
      return state.asReadonly();
    }

    const destroyRef = inject(DestroyRef, { optional: true });
    const subscription = router.events.subscribe((event) => {
      if (event instanceof NavigationEnd) {
        state.set(event);
      }
    });
    destroyRef?.onDestroy(() => {
      subscription.unsubscribe();
    });

    return state.asReadonly();
  });
}
