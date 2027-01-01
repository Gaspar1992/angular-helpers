import { computed, DestroyRef, inject, signal, type Signal } from '@angular/core';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import {
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationSkipped,
  NavigationStart,
  Router,
} from '@angular/router';
import type { SubscribableStream } from './router-signal.internal';

/**
 * Lifecycle status of Angular Router navigation.
 */
export type NavigationStatus =
  | 'idle'
  | 'navigating'
  | 'succeeded'
  | 'cancelled'
  | 'errored'
  | 'skipped';

/**
 * Union of Angular Router navigation lifecycle events tracked by `injectNavigationState`.
 */
export type NavigationStateEvent =
  | NavigationStart
  | NavigationEnd
  | NavigationCancel
  | NavigationError
  | NavigationSkipped;

export type InjectNavigationStateOptions = InjectorOptions;

/**
 * Readonly signal state describing the active and latest Angular Router navigation lifecycle.
 *
 * Designed for zoneless components and WCAG 2.2 accessibility bindings such as
 * `[attr.aria-busy]="nav.isNavigating()"` and `aria-live` error announcements.
 */
export interface NavigationState {
  /** Current navigation lifecycle status. */
  readonly status: Signal<NavigationStatus>;
  /** Whether a navigation is currently in flight (`status() === 'navigating'`). */
  readonly isNavigating: Signal<boolean>;
  /** Last settled active router URL, or `null` when unavailable. */
  readonly url: Signal<string | null>;
  /** Destination URL of the in-flight navigation, or `null` when not navigating. */
  readonly targetUrl: Signal<string | null>;
  /** Error payload from the latest `NavigationError`, or `null` when none is active. */
  readonly error: Signal<unknown>;
  /** Latest tracked router lifecycle event, or `null` before any tracked event has fired. */
  readonly event: Signal<NavigationStateEvent | null>;
}

/**
 * Tracks Angular `Router.events` across `NavigationStart`, `NavigationEnd`, `NavigationCancel`,
 * `NavigationError`, and `NavigationSkipped` as readonly signals.
 *
 * When `Router` or `Router.events` is absent (e.g. under SSR or tests without `provideRouter`),
 * returns stable readonly signals in the `'idle'` state.
 */
export function injectNavigationState(options?: InjectNavigationStateOptions): NavigationState {
  return assertInjector(injectNavigationState, options?.injector, () => {
    const router = inject(Router, { optional: true });
    const initialUrl =
      router && typeof router.url === 'string' && router.url.length > 0 ? router.url : null;

    const status = signal<NavigationStatus>('idle');
    const isNavigating = computed(() => status() === 'navigating');
    const url = signal<string | null>(initialUrl);
    const targetUrl = signal<string | null>(null);
    const error = signal<unknown>(null);
    const event = signal<NavigationStateEvent | null>(null);

    const events = router?.events as SubscribableStream<unknown> | undefined;
    if (events) {
      const destroyRef = inject(DestroyRef, { optional: true });
      const subscription = events.subscribe((nextEvent) => {
        if (nextEvent instanceof NavigationStart) {
          status.set('navigating');
          targetUrl.set(nextEvent.url);
          error.set(null);
          event.set(nextEvent);
        } else if (nextEvent instanceof NavigationEnd) {
          status.set('succeeded');
          url.set(nextEvent.urlAfterRedirects || nextEvent.url);
          targetUrl.set(null);
          error.set(null);
          event.set(nextEvent);
        } else if (nextEvent instanceof NavigationCancel) {
          status.set('cancelled');
          targetUrl.set(null);
          error.set(null);
          event.set(nextEvent);
        } else if (nextEvent instanceof NavigationError) {
          status.set('errored');
          targetUrl.set(null);
          error.set(nextEvent.error);
          event.set(nextEvent);
        } else if (nextEvent instanceof NavigationSkipped) {
          status.set('skipped');
          targetUrl.set(null);
          error.set(null);
          event.set(nextEvent);
        }
      });

      destroyRef?.onDestroy(() => {
        subscription.unsubscribe();
      });
    }

    return {
      status: status.asReadonly(),
      isNavigating,
      url: url.asReadonly(),
      targetUrl: targetUrl.asReadonly(),
      error: error.asReadonly(),
      event: event.asReadonly(),
    };
  });
}
