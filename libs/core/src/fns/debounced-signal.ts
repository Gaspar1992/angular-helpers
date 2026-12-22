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

export interface DebouncedSignalOptions<T> {
  /** Optional injector used when called outside an injection context. */
  injector?: Injector;
  /** Custom equality comparator to ignore redundant updates (default: `Object.is`). */
  equal?: ValueEqualityFn<T>;
}

export function debouncedSignal<T>(
  source: Signal<T>,
  timeMs: number | Signal<number>,
  options?: DebouncedSignalOptions<T>,
): Signal<T> {
  const injector = options?.injector;
  if (!injector) {
    assertInInjectionContext(debouncedSignal);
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
  const debounced = signal<T>(source(), signalOptions);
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

  const getDelay = (): number => (isSignal(timeMs) ? timeMs() : timeMs);

  let lastValue = source();
  let hasPendingUpdate = false;

  executeInContext(() => {
    effect(
      (onCleanup) => {
        const val = source();
        const delay = getDelay();

        const valueChanged = !equal(val, lastValue);
        if (!valueChanged && !hasPendingUpdate) {
          return;
        }
        lastValue = val;
        hasPendingUpdate = true;

        cleanup();

        timeoutId = setTimeout(() => {
          timeoutId = null;
          hasPendingUpdate = false;
          debounced.set(val);
        }, delay);

        onCleanup(() => {
          cleanup();
        });
      },
      { injector },
    );
  });

  return debounced.asReadonly();
}
