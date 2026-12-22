import { computed, linkedSignal, type Signal, type ValueEqualityFn } from '@angular/core';

export interface PreviousSignalOptions<T> {
  /** Custom equality comparator to ignore redundant consecutive updates (default: `Object.is`). */
  equal?: ValueEqualityFn<T>;
}

export interface PreviousSignalOptionsWithInitial<T> extends PreviousSignalOptions<T> {
  /** Initial previous value returned before the source signal changes. */
  initialValue: T;
}

/**
 * Tracks the previous emitted value of a source `Signal<T>` without `effect()`.
 * Returns `initialValue` until the source signal changes from its initial value.
 */
export function previousSignal<T>(
  source: Signal<T>,
  options: PreviousSignalOptionsWithInitial<T>,
): Signal<T>;

/**
 * Tracks the previous emitted value of a source `Signal<T>` without `effect()`.
 * Returns `undefined` until the source signal changes from its initial value.
 */
export function previousSignal<T>(
  source: Signal<T>,
  options?: PreviousSignalOptions<T>,
): Signal<T | undefined>;

export function previousSignal<T>(
  source: Signal<T>,
  options?: PreviousSignalOptions<T> & { initialValue?: T },
): Signal<T | undefined> {
  const equal = options?.equal ?? Object.is;
  const hasInitialValue = options !== undefined && 'initialValue' in options;
  const initialValue = options?.initialValue;
  const customEqual = options?.equal;

  const state = linkedSignal<{ value: T }, { current: T; previous: T | undefined }>({
    source: () => ({ value: source() }),
    computation: (next, previous) => {
      if (!previous) {
        return {
          current: next.value,
          previous: hasInitialValue ? initialValue : undefined,
        };
      }
      if (equal(next.value, previous.value.current)) {
        return previous.value;
      }
      return {
        current: next.value,
        previous: previous.value.current,
      };
    },
  });

  return computed(
    () => state().previous,
    customEqual
      ? {
          equal: (a, b) => {
            if (a === undefined || b === undefined) {
              return Object.is(a, b);
            }
            return customEqual(a, b);
          },
        }
      : undefined,
  );
}
