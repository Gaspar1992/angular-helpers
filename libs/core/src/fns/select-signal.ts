import { computed, type Signal, type ValueEqualityFn } from '@angular/core';

export interface SelectSignalOptions<R> {
  /** Optional equality comparator used to memoize the derived slice. */
  equal?: ValueEqualityFn<R>;
}

type SignalValues<T extends readonly Signal<unknown>[]> = {
  [K in keyof T]: T[K] extends Signal<infer V> ? V : never;
};

/**
 * Derives a memoized readonly slice from a single `Signal<T>` with an optional
 * `ValueEqualityFn<R>` comparator.
 */
export function selectSignal<T, R>(
  source: Signal<T>,
  projector: (value: T) => R,
  options?: SelectSignalOptions<R>,
): Signal<R>;

/**
 * Derives a memoized readonly slice from multiple signals with an optional
 * `ValueEqualityFn<R>` comparator.
 */
export function selectSignal<
  const Sources extends readonly [Signal<unknown>, ...Signal<unknown>[]],
  R,
>(
  sources: Sources,
  projector: (...values: SignalValues<Sources>) => R,
  options?: SelectSignalOptions<R>,
): Signal<R>;

export function selectSignal<T, R>(
  sourceOrSources: Signal<T> | readonly Signal<unknown>[],
  projector: (...args: unknown[]) => R,
  options?: SelectSignalOptions<R>,
): Signal<R> {
  const computedOptions = options?.equal ? { equal: options.equal } : undefined;

  if (Array.isArray(sourceOrSources)) {
    return computed(() => {
      const values = sourceOrSources.map((source) => source());
      return projector(...values);
    }, computedOptions);
  }

  const singleSource = sourceOrSources as Signal<T>;
  return computed(() => projector(singleSource()), computedOptions);
}
