import {
  DestroyRef,
  effect,
  inject,
  Injector,
  NgZone,
  PLATFORM_ID,
  signal,
  untracked,
  type Signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type Pausable } from '@angular-helpers/core';

import {
  injectScroll,
  resolveScrollTarget,
  type ScrollOptions,
  type ScrollRef,
  type ScrollResolvedTarget,
  type ScrollTargetInput,
} from './inject-scroll';

/**
 * Scroll edge direction monitored by `injectInfiniteScroll`.
 */
export type InfiniteScrollDirection = 'top' | 'bottom' | 'left' | 'right';

/**
 * Configuration options for `injectInfiniteScroll`.
 */
export interface InfiniteScrollOptions extends Omit<ScrollOptions, 'offset'> {
  /**
   * Minimum distance in pixels from the configured `direction` edge to trigger `onLoadMore`.
   * Defaults to `0`.
   */
  distance?: number;
  /**
   * Edge direction that triggers loading more items. Defaults to `'bottom'`.
   */
  direction?: InfiniteScrollDirection;
  /**
   * Minimum cooldown interval in milliseconds between consecutive `onLoadMore` invocations.
   * Defaults to `100`.
   */
  interval?: number;
  /**
   * Guard predicate evaluated before invoking `onLoadMore`.
   * Return `false` when no more data is available or loading should be suppressed.
   * Defaults to `() => true`.
   */
  canLoadMore?: (el: ScrollResolvedTarget) => boolean;
}

/**
 * Reactive loading state, reset trigger, underlying `ScrollRef`, and `Pausable` lifecycle
 * controls returned by `injectInfiniteScroll`.
 */
export interface InfiniteScrollRef extends Pausable {
  /** Whether an `onLoadMore` async call (or its cooldown interval) is currently in progress. */
  readonly isLoading: Signal<boolean>;
  /** Re-measures scroll state and re-evaluates whether more items should be loaded. */
  readonly reset: () => void;
  /** Underlying `ScrollRef` state for the observed scroll container. */
  readonly scroll: ScrollRef;
}

function isWindowTarget(target: ScrollResolvedTarget): target is Window {
  return (
    typeof target === 'object' &&
    target !== null &&
    (('window' in target && (target as Window).window === target) ||
      (!('nodeType' in target) && 'scrollX' in target))
  );
}

function isDocumentTarget(target: ScrollResolvedTarget): target is Document {
  return (
    typeof target === 'object' &&
    target !== null &&
    'nodeType' in target &&
    (target as Node).nodeType === 9
  );
}

function isContentShorterThanContainer(
  target: ScrollResolvedTarget,
  direction: InfiniteScrollDirection,
): boolean {
  let scrollWidth = 0;
  let scrollHeight = 0;
  let clientWidth = 0;
  let clientHeight = 0;

  if (isWindowTarget(target)) {
    const scrollingEl = target.document?.scrollingElement ?? target.document?.documentElement;
    scrollWidth = scrollingEl?.scrollWidth ?? 0;
    scrollHeight = scrollingEl?.scrollHeight ?? 0;
    clientWidth = scrollingEl?.clientWidth ?? target.innerWidth ?? 0;
    clientHeight = scrollingEl?.clientHeight ?? target.innerHeight ?? 0;
  } else if (isDocumentTarget(target)) {
    const scrollingEl = target.scrollingElement ?? target.documentElement;
    scrollWidth = scrollingEl?.scrollWidth ?? 0;
    scrollHeight = scrollingEl?.scrollHeight ?? 0;
    clientWidth = scrollingEl?.clientWidth ?? 0;
    clientHeight = scrollingEl?.clientHeight ?? 0;
  } else {
    scrollWidth = target.scrollWidth ?? 0;
    scrollHeight = target.scrollHeight ?? 0;
    clientWidth = target.clientWidth ?? 0;
    clientHeight = target.clientHeight ?? 0;
  }

  if (direction === 'top' || direction === 'bottom') {
    return clientHeight > 0 && scrollHeight <= clientHeight;
  }
  return clientWidth > 0 && scrollWidth <= clientWidth;
}

/**
 * Triggers an async `onLoadMore` callback when a scrollable container approaches the configured
 * edge within `distance` pixels, layered on top of `injectScroll`.
 *
 * Tracks `isLoading`, prevents overlapping concurrent calls, honors `canLoadMore` and `interval`
 * cooldowns, re-checks after a load completes when content still does not fill the container,
 * and exposes `reset()` and `Pausable` lifecycle controls.
 *
 * SSR-safe: never invokes `onLoadMore` or accesses browser globals on the server.
 */
export function injectInfiniteScroll(
  target: ScrollTargetInput,
  onLoadMore: (state: ScrollRef) => void | Promise<void>,
  options?: InfiniteScrollOptions,
): InfiniteScrollRef {
  return assertInjector(injectInfiniteScroll, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const destroyRef = inject(DestroyRef);
    const injector = inject(Injector);
    const isBrowser = isPlatformBrowser(platformId);
    const ngZone = isBrowser ? inject(NgZone, { optional: true }) : null;

    const {
      distance = 0,
      direction = 'bottom',
      interval = 100,
      canLoadMore = () => true,
      ...scrollOptions
    } = options ?? {};

    const runOutsideAngular = scrollOptions.runOutsideAngular !== false;

    const scroll = injectScroll(target, {
      ...scrollOptions,
      injector,
      offset: { [direction]: distance },
    });

    const isLoadingSig = signal<boolean>(false);
    let loading = false;
    let disposed = false;
    let cooldownTimerId: ReturnType<typeof setTimeout> | null = null;
    let recheckScheduled = false;

    const clearCooldownTimer = (): void => {
      if (cooldownTimerId !== null) {
        clearTimeout(cooldownTimerId);
        cooldownTimerId = null;
      }
    };

    const waitCooldown = (): Promise<void> => {
      const delayMs = Math.max(0, interval);
      if (delayMs <= 0) {
        return Promise.resolve();
      }
      return new Promise<void>((resolve) => {
        const schedule = (): void => {
          cooldownTimerId = setTimeout(() => {
            cooldownTimerId = null;
            if (runOutsideAngular && ngZone) {
              ngZone.run(resolve);
            } else {
              resolve();
            }
          }, delayMs);
        };

        if (runOutsideAngular && ngZone) {
          ngZone.runOutsideAngular(schedule);
        } else {
          schedule();
        }
      });
    };

    const shouldLoad = (resolved: ScrollResolvedTarget): boolean => {
      if (disposed || loading || !scroll.isActive()) {
        return false;
      }
      const arrived = scroll.arrivedState()[direction];
      const shorter = isContentShorterThanContainer(resolved, direction);
      if (!arrived && !shorter) {
        return false;
      }
      return canLoadMore(resolved);
    };

    const checkAndLoad = (): void => {
      if (!isBrowser || disposed || loading || !scroll.isActive()) {
        return;
      }
      const resolved = untracked(() => resolveScrollTarget(target));
      if (!resolved) {
        return;
      }
      if (!shouldLoad(resolved)) {
        return;
      }

      loading = true;
      isLoadingSig.set(true);

      let loadSucceeded = true;
      let loadPromise: Promise<void>;
      try {
        loadPromise = Promise.resolve(onLoadMore(scroll)).catch(() => {
          loadSucceeded = false;
        });
      } catch {
        loadSucceeded = false;
        loadPromise = Promise.resolve();
      }

      const cooldownPromise = waitCooldown();

      void Promise.all([loadPromise, cooldownPromise]).finally(() => {
        loading = false;
        if (!disposed) {
          isLoadingSig.set(false);
        }

        if (disposed || !loadSucceeded || !scroll.isActive()) {
          return;
        }

        scroll.measure();
        const currentTarget = untracked(() => resolveScrollTarget(target));
        if (
          currentTarget &&
          isContentShorterThanContainer(currentTarget, direction) &&
          !recheckScheduled
        ) {
          recheckScheduled = true;
          queueMicrotask(() => {
            recheckScheduled = false;
            if (!disposed && scroll.isActive()) {
              scroll.measure();
              checkAndLoad();
            }
          });
        }
      });
    };

    if (isBrowser) {
      effect(
        () => {
          const active = scroll.isActive();
          const arrived = scroll.arrivedState()[direction];
          const resolved = resolveScrollTarget(target);

          if (!active || !resolved) {
            return;
          }

          if (arrived || isContentShorterThanContainer(resolved, direction)) {
            if (canLoadMore(resolved)) {
              untracked(() => {
                checkAndLoad();
              });
            }
          }
        },
        { injector },
      );
    }

    const reset = (): void => {
      if (!isBrowser || disposed) {
        return;
      }
      scroll.measure();
      checkAndLoad();
    };

    const stop = (): void => {
      disposed = true;
      clearCooldownTimer();
      scroll.stop();
    };

    destroyRef.onDestroy(() => {
      disposed = true;
      clearCooldownTimer();
    });

    return {
      isLoading: isLoadingSig.asReadonly(),
      reset,
      scroll,
      isActive: scroll.isActive,
      pause: scroll.pause,
      resume: scroll.resume,
      stop,
    };
  });
}
