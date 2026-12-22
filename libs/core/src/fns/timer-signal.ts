import { DestroyRef, inject, type Signal, signal } from '@angular/core';
import { injectPlatform } from '../utils/platform';
import { assertInjector, type InjectorOptions } from './assert-injector';

export function timerSignal(
  delay: number,
  interval?: number,
  options?: InjectorOptions,
): Signal<number> {
  return assertInjector(timerSignal, options?.injector, () => {
    const platform = injectPlatform();
    const timer = signal<number>(0);

    if (!platform.isBrowser) {
      // SSR context: return 0 immediately (no scheduling)
      return timer.asReadonly();
    }

    const destroyRef = inject(DestroyRef);

    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let intervalId: ReturnType<typeof setInterval> | null = null;

    const cleanup = () => {
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      if (intervalId !== null) {
        clearInterval(intervalId);
        intervalId = null;
      }
    };

    destroyRef.onDestroy(() => {
      cleanup();
    });

    timeoutId = setTimeout(() => {
      timeoutId = null;
      timer.set(1);

      if (interval !== undefined && interval > 0) {
        intervalId = setInterval(() => {
          timer.update((val) => val + 1);
        }, interval);
      }
    }, delay);

    return timer.asReadonly();
  });
}
