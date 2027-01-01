import {
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  isSignal,
  NgZone,
  PLATFORM_ID,
  signal,
  untracked,
  type EffectRef,
  type Signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import {
  assertInjector,
  createPausable,
  type InjectorOptions,
  type MaybeSignal,
  type Pausable,
  type PausableOptions,
  WINDOW,
} from '@angular-helpers/core';
import type { ElementInput } from '@angular-helpers/browser-web-apis/common';

const ARRIVED_STATE_THRESHOLD_PIXELS = 1;

/**
 * Resolved scrollable DOM target accepted by `injectScroll` and `injectInfiniteScroll`.
 */
export type ScrollResolvedTarget = HTMLElement | SVGElement | Element | Window | Document;

/**
 * Static target input accepted by `injectScroll` and `injectInfiniteScroll`.
 */
export type ScrollTarget = ScrollResolvedTarget | ElementRef<Element> | null | undefined;

/**
 * Reactive or static target input accepted by `injectScroll` and `injectInfiniteScroll`.
 * Supports `ElementInput` (`Element`, `ElementRef`, deferred `Signal`), `Window`, and `Document`.
 */
export type ScrollTargetInput = ElementInput | ScrollTarget | Signal<ScrollTarget>;

/**
 * Directional boolean flags for scroll edges (`arrivedState`) or movement (`directions`).
 */
export interface ScrollEdges {
  readonly top: boolean;
  readonly bottom: boolean;
  readonly left: boolean;
  readonly right: boolean;
}

/**
 * Pixel threshold offsets for `arrivedState` edge detection.
 */
export interface ScrollOffset {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
}

/**
 * Coordinates and optional scroll behavior for programmatic scrolling via `ScrollRef.scrollTo`.
 */
export interface ScrollToPositionOptions {
  x?: number;
  y?: number;
  behavior?: ScrollBehavior;
}

/**
 * Configuration options for `injectScroll`.
 */
export interface ScrollOptions extends InjectorOptions, PausableOptions {
  /**
   * Throttle interval in milliseconds for scroll updates (leading + trailing).
   * When `> 0`, scroll updates are throttled to at most once per `throttle` ms.
   * When `0` (default), scroll updates use `requestAnimationFrame` coalescing (when `coalesce` is `true`)
   * or synchronous flushing (when `coalesce` is `false`).
   */
  throttle?: number;
  /**
   * Coalesce rapid scroll bursts to at most one update per animation frame when `throttle` is not set.
   * Defaults to `true`. Set to `false` for synchronous updates inside each scroll event tick.
   */
  coalesce?: boolean;
  /**
   * Idle timeout in milliseconds after the last scroll event before `isScrolling` becomes `false`,
   * `directions` resets, and `onStop` is invoked. Defaults to `200`.
   */
  idle?: number;
  /**
   * Pixel threshold offsets for `arrivedState` edge detection.
   * Defaults to `{ top: 0, bottom: 0, left: 0, right: 0 }`.
   */
  offset?: ScrollOffset;
  /**
   * Default scroll behavior for programmatic scrolling via `scrollTo()`.
   * Accepts a static `ScrollBehavior` or reactive `Signal<ScrollBehavior>`. Defaults to `'auto'`.
   */
  behavior?: MaybeSignal<ScrollBehavior>;
  /**
   * Callback invoked on each processed scroll update.
   */
  onScroll?: (event: Event) => void;
  /**
   * Callback invoked when scrolling stops after the configured `idle` period.
   */
  onStop?: (event: Event) => void;
  /**
   * Register passive `scroll` listeners and schedule animation frames / timers outside `NgZone`
   * when `NgZone` is available, re-entering `NgZone` once per flushed update when state changes.
   * Defaults to `true`.
   */
  runOutsideAngular?: boolean;
}

/**
 * Reactive scroll state, measurement, programmatic positioning, and `Pausable` lifecycle controls
 * returned by `injectScroll`.
 */
export interface ScrollRef extends Pausable {
  /** Horizontal scroll offset in pixels. */
  readonly x: Signal<number>;
  /** Vertical scroll offset in pixels. */
  readonly y: Signal<number>;
  /** Whether the target is currently scrolling. */
  readonly isScrolling: Signal<boolean>;
  /** Whether the scroll position has arrived at each edge (accounting for `offset`). */
  readonly arrivedState: Signal<ScrollEdges>;
  /** Direction of the most recent scroll movement. */
  readonly directions: Signal<ScrollEdges>;
  /** Synchronously re-measures scroll position and `arrivedState` from the current target. */
  readonly measure: () => void;
  /** Programmatically scrolls the target using the configured `behavior`. */
  readonly scrollTo: (options: ScrollToPositionOptions) => void;
}

interface ScrollMetrics {
  readonly scrollLeft: number;
  readonly scrollTop: number;
  readonly scrollWidth: number;
  readonly scrollHeight: number;
  readonly clientWidth: number;
  readonly clientHeight: number;
  readonly styleElement: Element | null;
}

const DEFAULT_ARRIVED_STATE: ScrollEdges = {
  left: true,
  right: false,
  top: true,
  bottom: false,
};

const ZERO_DIRECTIONS: ScrollEdges = {
  left: false,
  right: false,
  top: false,
  bottom: false,
};

function edgesEqual(a: ScrollEdges, b: ScrollEdges): boolean {
  return a.top === b.top && a.bottom === b.bottom && a.left === b.left && a.right === b.right;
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

/**
 * Resolves a static or signal `ScrollTargetInput` to a DOM `Element`, `Window`, `Document`, or `null`.
 */
export function resolveScrollTarget(input: ScrollTargetInput): ScrollResolvedTarget | null {
  const raw = isSignal(input) ? input() : input;
  if (!raw) {
    return null;
  }
  if (raw instanceof ElementRef) {
    return raw.nativeElement ?? null;
  }
  return raw;
}

function readScrollMetrics(target: ScrollResolvedTarget): ScrollMetrics {
  if (isWindowTarget(target)) {
    const doc = target.document;
    const scrollingEl = doc?.scrollingElement ?? doc?.documentElement ?? null;
    const scrollLeft =
      target.scrollX !== undefined
        ? target.scrollX
        : (target.pageXOffset ?? scrollingEl?.scrollLeft ?? 0);
    const scrollTop =
      target.scrollY !== undefined
        ? target.scrollY
        : (target.pageYOffset ?? scrollingEl?.scrollTop ?? 0);
    return {
      scrollLeft,
      scrollTop,
      scrollWidth: scrollingEl?.scrollWidth ?? 0,
      scrollHeight: scrollingEl?.scrollHeight ?? 0,
      clientWidth: scrollingEl?.clientWidth ?? target.innerWidth ?? 0,
      clientHeight: scrollingEl?.clientHeight ?? target.innerHeight ?? 0,
      styleElement: doc?.documentElement ?? null,
    };
  }

  if (isDocumentTarget(target)) {
    const scrollingEl = target.scrollingElement ?? target.documentElement ?? null;
    return {
      scrollLeft: scrollingEl?.scrollLeft ?? 0,
      scrollTop: scrollingEl?.scrollTop ?? 0,
      scrollWidth: scrollingEl?.scrollWidth ?? 0,
      scrollHeight: scrollingEl?.scrollHeight ?? 0,
      clientWidth: scrollingEl?.clientWidth ?? 0,
      clientHeight: scrollingEl?.clientHeight ?? 0,
      styleElement: target.documentElement ?? null,
    };
  }

  return {
    scrollLeft: target.scrollLeft ?? 0,
    scrollTop: target.scrollTop ?? 0,
    scrollWidth: target.scrollWidth ?? 0,
    scrollHeight: target.scrollHeight ?? 0,
    clientWidth: target.clientWidth ?? 0,
    clientHeight: target.clientHeight ?? 0,
    styleElement: target,
  };
}

interface LayoutOrientation {
  readonly isRtl: boolean;
  readonly isRowReverse: boolean;
  readonly isColumnReverse: boolean;
}

const DEFAULT_LAYOUT_ORIENTATION: LayoutOrientation = {
  isRtl: false,
  isRowReverse: false,
  isColumnReverse: false,
};

function resolveLayoutOrientation(
  styleElement: Element | null,
  win: Window | null,
): LayoutOrientation {
  if (!styleElement || !win || typeof win.getComputedStyle !== 'function') {
    return DEFAULT_LAYOUT_ORIENTATION;
  }

  try {
    const style = win.getComputedStyle(styleElement);
    const isRtl = style.direction === 'rtl';
    const isFlex = style.display === 'flex' || style.display === 'inline-flex';
    if (isFlex) {
      return {
        isRtl,
        isRowReverse: style.flexDirection === 'row-reverse',
        isColumnReverse: style.flexDirection === 'column-reverse',
      };
    }
    return {
      isRtl,
      isRowReverse: false,
      isColumnReverse: false,
    };
  } catch {
    // Ignore getComputedStyle failures in restricted environments.
    return DEFAULT_LAYOUT_ORIENTATION;
  }
}

function computeArrivedState(
  metrics: ScrollMetrics,
  offset: ScrollOffset,
  orientation: LayoutOrientation,
): ScrollEdges {
  const { isRtl, isRowReverse, isColumnReverse } = orientation;

  const offsetTop = offset.top ?? 0;
  const offsetBottom = offset.bottom ?? 0;
  const offsetLeft = offset.left ?? 0;
  const offsetRight = offset.right ?? 0;

  let left: boolean;
  let right: boolean;
  if (isRtl || isRowReverse) {
    right = Math.abs(metrics.scrollLeft) <= offsetRight;
    left =
      Math.abs(metrics.scrollLeft) + metrics.clientWidth >=
      metrics.scrollWidth - offsetLeft - ARRIVED_STATE_THRESHOLD_PIXELS;
  } else {
    left = metrics.scrollLeft <= offsetLeft;
    right =
      Math.abs(metrics.scrollLeft) + metrics.clientWidth >=
      metrics.scrollWidth - offsetRight - ARRIVED_STATE_THRESHOLD_PIXELS;
  }

  let top: boolean;
  let bottom: boolean;
  if (isColumnReverse) {
    bottom = Math.abs(metrics.scrollTop) <= offsetBottom;
    top =
      Math.abs(metrics.scrollTop) + metrics.clientHeight >=
      metrics.scrollHeight - offsetTop - ARRIVED_STATE_THRESHOLD_PIXELS;
  } else {
    top = metrics.scrollTop <= offsetTop;
    bottom =
      Math.abs(metrics.scrollTop) + metrics.clientHeight >=
      metrics.scrollHeight - offsetBottom - ARRIVED_STATE_THRESHOLD_PIXELS;
  }

  return { left, right, top, bottom };
}

function scheduleAnimationFrame(win: Window | null, callback: FrameRequestCallback): number | null {
  if (win && typeof win.requestAnimationFrame === 'function') {
    return win.requestAnimationFrame(callback);
  }
  if (typeof globalThis.requestAnimationFrame === 'function') {
    return globalThis.requestAnimationFrame(callback);
  }
  return null;
}

function cancelScheduledAnimationFrame(win: Window | null, id: number): void {
  if (win && typeof win.cancelAnimationFrame === 'function') {
    win.cancelAnimationFrame(id);
    return;
  }
  if (typeof globalThis.cancelAnimationFrame === 'function') {
    globalThis.cancelAnimationFrame(id);
  }
}

/**
 * Tracks reactive scroll coordinates, scrolling activity, edge arrival state, and movement
 * directions for an `HTMLElement`, `SVGElement`, `Window`, `Document`, `ElementRef`, or deferred
 * `Signal` target.
 *
 * By default, passive `scroll` listeners and animation-frame coalescing run outside `NgZone`,
 * re-entering `NgZone` at most once per flushed frame when state changes.
 *
 * SSR-safe: returns safe default signals and no-op controls on the server without accessing
 * browser globals.
 */
export function injectScroll(target: ScrollTargetInput, options?: ScrollOptions): ScrollRef {
  return assertInjector(injectScroll, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const win = inject(WINDOW);
    const destroyRef = inject(DestroyRef);
    const injector = inject(Injector);
    const isBrowser = isPlatformBrowser(platformId);
    const ngZone = isBrowser ? inject(NgZone, { optional: true }) : null;

    const throttle = Math.max(0, options?.throttle ?? 0);
    const coalesce = options?.coalesce !== false;
    const idle = Math.max(0, options?.idle ?? 200);
    const offset: ScrollOffset = options?.offset ?? {};
    const behaviorOption = options?.behavior ?? 'auto';
    const onScroll = options?.onScroll;
    const onStop = options?.onStop;
    const runOutsideAngular = options?.runOutsideAngular !== false;
    const immediate = options?.immediate ?? true;

    const xSig = signal<number>(0);
    const ySig = signal<number>(0);
    const isScrollingSig = signal<boolean>(false);
    const arrivedStateSig = signal<ScrollEdges>(DEFAULT_ARRIVED_STATE);
    const directionsSig = signal<ScrollEdges>(ZERO_DIRECTIONS);

    let internalX = 0;
    let internalY = 0;
    let lastArrivedState: ScrollEdges = DEFAULT_ARRIVED_STATE;
    let lastDirections: ScrollEdges = ZERO_DIRECTIONS;
    let lastIsScrolling = false;
    let cachedStyleElement: Element | null = null;
    let cachedLayoutOrientation: LayoutOrientation | null = null;

    const clearLayoutOrientationCache = (): void => {
      cachedStyleElement = null;
      cachedLayoutOrientation = null;
    };

    const runOutside = (fn: () => void): void => {
      if (runOutsideAngular && ngZone) {
        ngZone.runOutsideAngular(fn);
      } else {
        fn();
      }
    };

    const runInside = (fn: () => void): void => {
      if (runOutsideAngular && ngZone) {
        ngZone.run(fn);
      } else {
        fn();
      }
    };

    const measureTarget = (resolved: ScrollResolvedTarget | null): void => {
      if (!isBrowser || !resolved) {
        return;
      }

      const metrics = readScrollMetrics(resolved);
      const orientation = resolveLayoutOrientation(metrics.styleElement, win);
      if (lastIsScrolling) {
        cachedStyleElement = metrics.styleElement;
        cachedLayoutOrientation = orientation;
      } else {
        clearLayoutOrientationCache();
      }
      const nextArrived = computeArrivedState(metrics, offset, orientation);

      const xChanged = metrics.scrollLeft !== internalX;
      const yChanged = metrics.scrollTop !== internalY;
      const arrivedChanged = !edgesEqual(nextArrived, lastArrivedState);

      if (!xChanged && !yChanged && !arrivedChanged) {
        return;
      }

      internalX = metrics.scrollLeft;
      internalY = metrics.scrollTop;
      lastArrivedState = nextArrived;

      if (xChanged) {
        xSig.set(internalX);
      }
      if (yChanged) {
        ySig.set(internalY);
      }
      if (arrivedChanged) {
        arrivedStateSig.set(nextArrived);
      }
    };

    const measure = (): void => {
      if (!isBrowser) {
        return;
      }
      const resolved = untracked(() => resolveScrollTarget(target));
      measureTarget(resolved);
    };

    const scrollTo = (scrollOptions: ScrollToPositionOptions): void => {
      if (!isBrowser) {
        return;
      }
      const resolved = untracked(() => resolveScrollTarget(target));
      if (!resolved) {
        return;
      }

      const resolvedBehavior: ScrollBehavior =
        scrollOptions.behavior ??
        (isSignal(behaviorOption) ? untracked(() => behaviorOption()) : behaviorOption);

      if (isWindowTarget(resolved)) {
        if (typeof resolved.scrollTo === 'function') {
          resolved.scrollTo({
            left: scrollOptions.x,
            top: scrollOptions.y,
            behavior: resolvedBehavior,
          });
        } else {
          const scrollingEl =
            resolved.document?.scrollingElement ?? resolved.document?.documentElement;
          if (scrollingEl) {
            if (scrollOptions.x !== undefined) {
              scrollingEl.scrollLeft = scrollOptions.x;
            }
            if (scrollOptions.y !== undefined) {
              scrollingEl.scrollTop = scrollOptions.y;
            }
          }
        }
        return;
      }

      const scrollEl: Element | null = isDocumentTarget(resolved)
        ? (resolved.scrollingElement ?? resolved.documentElement)
        : resolved;

      if (!scrollEl) {
        return;
      }

      if (typeof scrollEl.scrollTo === 'function') {
        scrollEl.scrollTo({
          left: scrollOptions.x,
          top: scrollOptions.y,
          behavior: resolvedBehavior,
        });
      } else {
        if (scrollOptions.x !== undefined) {
          scrollEl.scrollLeft = scrollOptions.x;
        }
        if (scrollOptions.y !== undefined) {
          scrollEl.scrollTop = scrollOptions.y;
        }
      }
    };

    const attachToTarget = (resolved: ScrollResolvedTarget): (() => void) => {
      let rafId: number | null = null;
      let throttleTimerId: ReturnType<typeof setTimeout> | null = null;
      let idleTimerId: ReturnType<typeof setTimeout> | null = null;
      let lastThrottleTime = 0;
      let pendingEvent: Event | null = null;
      let lastScrollEvent: Event | null = null;
      let detached = false;

      const clearTimers = (): void => {
        if (rafId !== null) {
          cancelScheduledAnimationFrame(win, rafId);
          rafId = null;
        }
        if (throttleTimerId !== null) {
          clearTimeout(throttleTimerId);
          throttleTimerId = null;
        }
        if (idleTimerId !== null) {
          clearTimeout(idleTimerId);
          idleTimerId = null;
        }
      };

      const scheduleIdleStop = (): void => {
        if (idleTimerId !== null) {
          clearTimeout(idleTimerId);
        }
        runOutside(() => {
          if (detached) {
            return;
          }
          idleTimerId = setTimeout(() => {
            idleTimerId = null;
            if (detached) {
              return;
            }
            clearLayoutOrientationCache();
            const directionsChanged = !edgesEqual(ZERO_DIRECTIONS, lastDirections);
            const scrollingChanged = lastIsScrolling;
            const stopEvent = lastScrollEvent;
            if (!scrollingChanged && !directionsChanged && !onStop) {
              return;
            }
            runInside(() => {
              if (scrollingChanged) {
                lastIsScrolling = false;
                isScrollingSig.set(false);
              }
              if (directionsChanged) {
                lastDirections = ZERO_DIRECTIONS;
                directionsSig.set(ZERO_DIRECTIONS);
              }
              if (onStop && stopEvent) {
                onStop(stopEvent);
              }
            });
          }, idle);
        });
      };

      const flush = (event: Event): void => {
        if (detached) {
          return;
        }

        lastScrollEvent = event;
        const metrics = readScrollMetrics(resolved);
        const nextX = metrics.scrollLeft;
        const nextY = metrics.scrollTop;
        const orientation =
          lastIsScrolling &&
          cachedLayoutOrientation !== null &&
          cachedStyleElement === metrics.styleElement
            ? cachedLayoutOrientation
            : resolveLayoutOrientation(metrics.styleElement, win);
        cachedStyleElement = metrics.styleElement;
        cachedLayoutOrientation = orientation;
        const nextArrived = computeArrivedState(metrics, offset, orientation);
        const nextDirections: ScrollEdges = {
          left: nextX < internalX,
          right: nextX > internalX,
          top: nextY < internalY,
          bottom: nextY > internalY,
        };

        const xChanged = nextX !== internalX;
        const yChanged = nextY !== internalY;
        const arrivedChanged = !edgesEqual(nextArrived, lastArrivedState);
        const directionsChanged = !edgesEqual(nextDirections, lastDirections);
        const scrollingChanged = !lastIsScrolling;

        scheduleIdleStop();

        if (
          !xChanged &&
          !yChanged &&
          !arrivedChanged &&
          !directionsChanged &&
          !scrollingChanged &&
          !onScroll
        ) {
          return;
        }

        internalX = nextX;
        internalY = nextY;
        lastArrivedState = nextArrived;
        lastDirections = nextDirections;
        lastIsScrolling = true;

        runInside(() => {
          if (xChanged) {
            xSig.set(nextX);
          }
          if (yChanged) {
            ySig.set(nextY);
          }
          if (arrivedChanged) {
            arrivedStateSig.set(nextArrived);
          }
          if (directionsChanged) {
            directionsSig.set(nextDirections);
          }
          if (scrollingChanged) {
            isScrollingSig.set(true);
          }
          onScroll?.(event);
        });
      };

      const listener: EventListener = (event: Event) => {
        if (detached) {
          return;
        }
        pendingEvent = event;

        if (throttle > 0) {
          const now = Date.now();
          const remaining = throttle - (now - lastThrottleTime);
          if (remaining <= 0) {
            if (throttleTimerId !== null) {
              clearTimeout(throttleTimerId);
              throttleTimerId = null;
            }
            lastThrottleTime = now;
            const currentEvent = pendingEvent;
            pendingEvent = null;
            flush(currentEvent);
          } else if (throttleTimerId === null) {
            runOutside(() => {
              if (detached || throttleTimerId !== null) {
                return;
              }
              throttleTimerId = setTimeout(() => {
                throttleTimerId = null;
                if (detached || !pendingEvent) {
                  return;
                }
                lastThrottleTime = Date.now();
                const trailingEvent = pendingEvent;
                pendingEvent = null;
                flush(trailingEvent);
              }, remaining);
            });
          }
          return;
        }

        if (!coalesce) {
          const currentEvent = pendingEvent;
          pendingEvent = null;
          flush(currentEvent);
          return;
        }

        if (rafId === null) {
          runOutside(() => {
            if (detached || rafId !== null) {
              return;
            }
            const scheduledId = scheduleAnimationFrame(win, () => {
              rafId = null;
              if (detached || !pendingEvent) {
                return;
              }
              const frameEvent = pendingEvent;
              pendingEvent = null;
              flush(frameEvent);
            });
            if (scheduledId === null) {
              const fallbackEvent = pendingEvent;
              pendingEvent = null;
              if (fallbackEvent) {
                flush(fallbackEvent);
              }
            } else {
              rafId = scheduledId;
            }
          });
        }
      };

      if (typeof resolved.addEventListener === 'function') {
        runOutside(() => {
          resolved.addEventListener('scroll', listener, { passive: true });
        });
      }

      measureTarget(resolved);

      return () => {
        detached = true;
        clearTimers();
        clearLayoutOrientationCache();
        if (typeof resolved.removeEventListener === 'function') {
          resolved.removeEventListener('scroll', listener);
        }
        if (lastIsScrolling) {
          lastIsScrolling = false;
          isScrollingSig.set(false);
        }
        if (!edgesEqual(ZERO_DIRECTIONS, lastDirections)) {
          lastDirections = ZERO_DIRECTIONS;
          directionsSig.set(ZERO_DIRECTIONS);
        }
      };
    };

    const controller = createPausable({
      enabled: isBrowser,
      immediate,
      destroyRef,
      onStart: () => {
        if (isSignal(target)) {
          let activeCleanup: (() => void) | null = null;
          const effectRef: EffectRef = effect(
            (onCleanup) => {
              const resolved = resolveScrollTarget(target);
              activeCleanup?.();
              activeCleanup = null;

              if (resolved) {
                activeCleanup = attachToTarget(resolved);
              }

              onCleanup(() => {
                activeCleanup?.();
                activeCleanup = null;
              });
            },
            { injector },
          );

          return () => {
            effectRef.destroy();
            activeCleanup?.();
            activeCleanup = null;
          };
        }

        const resolved = resolveScrollTarget(target);
        if (!resolved) {
          return undefined;
        }
        return attachToTarget(resolved);
      },
    });

    return {
      x: xSig.asReadonly(),
      y: ySig.asReadonly(),
      isScrolling: isScrollingSig.asReadonly(),
      arrivedState: arrivedStateSig.asReadonly(),
      directions: directionsSig.asReadonly(),
      measure,
      scrollTo,
      isActive: controller.isActive,
      pause: controller.pause,
      resume: controller.resume,
      stop: controller.stop,
    };
  });
}
