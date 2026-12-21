import { computed, DestroyRef, effect, inject, type Signal, signal } from '@angular/core';
import { injectPlatform } from '../utils/platform';
import { assertInjector, type InjectorOptions } from './assert-injector';

export function debouncedSignal<T>(
  source: Signal<T>,
  timeMs: number,
  options?: InjectorOptions,
): Signal<T> {
  return assertInjector(debouncedSignal, options?.injector, () => {
    const platform = injectPlatform();

    if (!platform.isBrowser) {
      // SSR context: reflect latest source value without scheduling timers
      return computed(() => source());
    }

    const destroyRef = inject(DestroyRef);
    const debounced = signal<T>(source());
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
    };

    destroyRef.onDestroy(() => {
      cleanup();
    });

    let lastValue = source();

    effect((onCleanup) => {
      const val = source();
      if (Object.is(val, lastValue)) {
        return;
      }
      lastValue = val;

      cleanup();

      timeoutId = setTimeout(() => {
        debounced.set(val);
      }, timeMs);

      onCleanup(() => {
        cleanup();
      });
    });

    return debounced.asReadonly();
  });
}
