import { computed, DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import {
  assertInjector,
  createPausable,
  type InjectorOptions,
  type Pausable,
  type PausableOptions,
} from '@angular-helpers/core';

import { type PerformanceObserverConfig } from '../services/performance-observer.service';
import {
  isPerformanceObserverSupported,
  performanceObserverStream,
} from '../utils/performance-observer.utils';

const DEFAULT_MAX_ENTRIES = 500;

export interface PerformanceObserverOptions extends PerformanceObserverConfig, PausableOptions {
  /**
   * Maximum number of recent entries retained in the `entries` signal.
   * Set to `0` to skip retaining entries in memory (useful with `onEntries`).
   * Defaults to `500`.
   */
  maxEntries?: number;
  /**
   * Synchronous callback invoked for each raw batch emitted by the observer,
   * enabling incremental aggregation without retaining entry history.
   */
  onEntries?: (entries: PerformanceEntryList) => void;
}

export interface PerformanceObserverRef extends Pausable {
  readonly entries: Signal<PerformanceEntryList>;
  readonly entryCount: Signal<number>;
  readonly latestEntry: Signal<PerformanceEntry | undefined>;
  readonly isSupported: Signal<boolean>;
}

function resolveMaxEntries(maxEntries: number | undefined): number {
  if (maxEntries === undefined || Number.isNaN(maxEntries)) {
    return DEFAULT_MAX_ENTRIES;
  }
  if (!Number.isFinite(maxEntries)) {
    return maxEntries > 0 ? Number.POSITIVE_INFINITY : 0;
  }
  return Math.max(0, Math.floor(maxEntries));
}

export function injectPerformanceObserver(
  config: PerformanceObserverOptions,
  options?: InjectorOptions & PausableOptions,
): PerformanceObserverRef {
  return assertInjector(injectPerformanceObserver, options?.injector, () => {
    const destroyRef = inject(DestroyRef);
    const platformId = inject(PLATFORM_ID);

    const supported = isPlatformBrowser(platformId) && isPerformanceObserverSupported();
    const isSupported = signal<boolean>(supported);
    const maxEntries = resolveMaxEntries(config.maxEntries);
    const entries = signal<PerformanceEntryList>([]);
    const latestEntry = signal<PerformanceEntry | undefined>(undefined);

    const immediate = options?.immediate ?? config.immediate ?? true;

    const controller = createPausable({
      enabled: supported,
      immediate,
      destroyRef,
      onStart: () => {
        const sub = performanceObserverStream(config).subscribe((batch) => {
          config.onEntries?.(batch);

          if (batch.length === 0) {
            return;
          }

          latestEntry.set(batch[batch.length - 1]);

          if (maxEntries === 0) {
            return;
          }

          if (batch.length >= maxEntries) {
            entries.set(batch.slice(-maxEntries));
            return;
          }

          entries.update((prev) => {
            const overflow = prev.length + batch.length - maxEntries;
            return overflow > 0 ? [...prev.slice(overflow), ...batch] : [...prev, ...batch];
          });
        });

        return () => sub.unsubscribe();
      },
    });

    return {
      entries: entries.asReadonly(),
      entryCount: computed(() => entries().length),
      latestEntry: latestEntry.asReadonly(),
      isSupported: isSupported.asReadonly(),
      isActive: controller.isActive,
      pause: controller.pause,
      resume: controller.resume,
      stop: controller.stop,
    };
  });
}
