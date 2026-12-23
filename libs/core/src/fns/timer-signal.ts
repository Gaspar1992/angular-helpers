import {
  DestroyRef,
  effect,
  inject,
  Injector,
  isSignal,
  type Signal,
  signal,
  untracked,
} from '@angular/core';
import { injectPlatform } from '../utils/platform';
import { assertInjector, type InjectorOptions } from './assert-injector';
import { createPausable, type MaybeSignal, type Pausable, type PausableOptions } from './pausable';

export interface TimerSignalOptions extends InjectorOptions, PausableOptions {
  /** When `true`, returns a `TimerSignalRef` with `Pausable` controls instead of a plain `Signal<number>`. */
  controls?: boolean;
}

export interface TimerSignalRef extends Pausable {
  /** Readonly signal emitting the elapsed tick count starting from `0`. */
  readonly value: Signal<number>;
}

export function timerSignal(
  delay: MaybeSignal<number>,
  interval: MaybeSignal<number> | undefined,
  options: TimerSignalOptions & { controls: true },
): TimerSignalRef;
export function timerSignal(
  delay: MaybeSignal<number>,
  interval?: MaybeSignal<number>,
  options?: TimerSignalOptions & { controls?: false },
): Signal<number>;
export function timerSignal(
  delay: MaybeSignal<number>,
  interval?: MaybeSignal<number>,
  options?: TimerSignalOptions,
): Signal<number> | TimerSignalRef {
  return assertInjector(timerSignal, options?.injector, () => {
    const platform = injectPlatform();
    const destroyRef = inject(DestroyRef);
    const injector = inject(Injector);
    const timer = signal<number>(0);

    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let intervalId: ReturnType<typeof setInterval> | null = null;
    let lastDelay: number | undefined;
    let lastInterval: number | undefined;

    const getDelay = (): number => (isSignal(delay) ? delay() : delay);
    const getInterval = (): number | undefined => (isSignal(interval) ? interval() : interval);

    const clearTimers = (): void => {
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      if (intervalId !== null) {
        clearInterval(intervalId);
        intervalId = null;
      }
    };

    const startInterval = (period: number | undefined): void => {
      if (intervalId !== null) {
        clearInterval(intervalId);
        intervalId = null;
      }
      if (period !== undefined && period > 0) {
        intervalId = setInterval(() => {
          timer.update((val) => val + 1);
        }, period);
      }
    };

    const schedule = (currentDelay: number, currentInterval: number | undefined): void => {
      clearTimers();
      lastDelay = currentDelay;
      lastInterval = currentInterval;

      timeoutId = setTimeout(() => {
        timeoutId = null;
        timer.update((val) => val + 1);

        const activeInterval = untracked(getInterval);
        lastInterval = activeInterval;
        startInterval(activeInterval);
      }, currentDelay);
    };

    const hasReactiveInput = isSignal(delay) || isSignal(interval);

    const controller = createPausable({
      enabled: platform.isBrowser,
      immediate: options?.immediate ?? true,
      destroyRef,
      onStart: () => {
        schedule(untracked(getDelay), untracked(getInterval));

        const effectRef = hasReactiveInput
          ? effect(
              () => {
                const nextDelay = getDelay();
                const nextInterval = getInterval();

                const delayChanged = !Object.is(nextDelay, lastDelay);
                const intervalChanged = !Object.is(nextInterval, lastInterval);

                if (delayChanged) {
                  schedule(nextDelay, nextInterval);
                } else if (intervalChanged) {
                  lastInterval = nextInterval;
                  if (timeoutId === null) {
                    startInterval(nextInterval);
                  }
                }
              },
              { injector },
            )
          : undefined;

        return () => {
          effectRef?.destroy();
          clearTimers();
        };
      },
    });

    const value = timer.asReadonly();

    if (options?.controls) {
      return {
        value,
        isActive: controller.isActive,
        pause: controller.pause,
        resume: controller.resume,
        stop: controller.stop,
      };
    }

    return value;
  });
}
