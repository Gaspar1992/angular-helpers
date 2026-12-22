import { computed, DestroyRef, effect, inject, type Signal, signal } from '@angular/core';
import { injectPlatform } from '../utils/platform';
import { assertInjector, type InjectorOptions } from './assert-injector';

export interface ThrottledSignalOptions extends InjectorOptions {
  leading?: boolean;
  trailing?: boolean;
}

export function throttledSignal<T>(
  source: Signal<T>,
  timeMs: number,
  options?: ThrottledSignalOptions,
): Signal<T> {
  return assertInjector(throttledSignal, options?.injector, () => {
    const platform = injectPlatform();

    if (!platform.isBrowser) {
      // SSR context: reflect latest source value without scheduling timers
      return computed(() => source());
    }

    const destroyRef = inject(DestroyRef);
    const throttled = signal<T>(source());

    const leading = options?.leading ?? true;
    const trailing = options?.trailing ?? true;

    let timeoutId: ReturnType<typeof setTimeout> | null = null;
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
      timeoutId = setTimeout(cooldownExpired, timeMs);
    };

    destroyRef.onDestroy(() => {
      cleanup();
    });

    effect(() => {
      const val = source();
      if (Object.is(val, lastValue)) {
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
    });

    return throttled.asReadonly();
  });
}
