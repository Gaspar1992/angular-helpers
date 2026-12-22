import {
  assertInInjectionContext,
  computed,
  DestroyRef,
  effect,
  inject,
  Injector,
  isSignal,
  runInInjectionContext,
  type Signal,
  signal,
  type ValueEqualityFn,
} from '@angular/core';
import { injectPlatform } from '../utils/platform';

export interface ThrottledSignalOptions<T> {
  leading?: boolean;
  trailing?: boolean;
  /** Optional injector used when called outside an injection context. */
  injector?: Injector;
  /** Custom equality comparator to ignore redundant updates (default: `Object.is`). */
  equal?: ValueEqualityFn<T>;
}

export function throttledSignal<T>(
  source: Signal<T>,
  timeMs: number | Signal<number>,
  options?: ThrottledSignalOptions<T>,
): Signal<T> {
  const injector = options?.injector;
  if (!injector) {
    assertInInjectionContext(throttledSignal);
  }

  const executeInContext = <R>(fn: () => R): R => {
    if (injector) {
      return runInInjectionContext(injector, fn);
    }
    return fn();
  };

  const platform = executeInContext(() => injectPlatform());
  const equal = options?.equal ?? Object.is;
  const signalOptions = options?.equal ? { equal: options.equal } : undefined;

  if (!platform.isBrowser) {
    // SSR context: reflect latest source value without scheduling timers
    return computed(() => source(), signalOptions);
  }

  const destroyRef = executeInContext(() => inject(DestroyRef));
  const throttled = signal<T>(source(), signalOptions);

  const leading = options?.leading ?? true;
  const trailing = options?.trailing ?? true;

  const getDelay = (): number => (isSignal(timeMs) ? timeMs() : timeMs);

  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let currentDelay = getDelay();
  let inCooldown = false;
  let hasTrailingVal = false;
  let trailingVal: T;
  let lastValue = source();

  const cleanup = () => {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
  };

  const cooldownExpired = () => {
    timeoutId = null;
    inCooldown = false;
    if (trailing && hasTrailingVal) {
      const nextVal = trailingVal;
      hasTrailingVal = false;
      throttled.set(nextVal);
      startCooldown();
    }
  };

  const startCooldown = () => {
    inCooldown = true;
    timeoutId = setTimeout(cooldownExpired, currentDelay);
  };

  destroyRef.onDestroy(() => {
    cleanup();
  });

  executeInContext(() => {
    effect(
      () => {
        const val = source();
        const delay = getDelay();

        if (!Object.is(delay, currentDelay)) {
          currentDelay = delay;
          if (inCooldown) {
            cleanup();
            timeoutId = setTimeout(cooldownExpired, currentDelay);
          }
        }

        if (equal(val, lastValue)) {
          return;
        }
        lastValue = val;

        if (inCooldown) {
          if (trailing) {
            hasTrailingVal = true;
            trailingVal = val;
          }
        } else {
          if (leading) {
            throttled.set(val);
            startCooldown();
          } else if (trailing) {
            hasTrailingVal = true;
            trailingVal = val;
            startCooldown();
          }
        }
      },
      { injector },
    );
  });

  return throttled.asReadonly();
}
