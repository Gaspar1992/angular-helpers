import { signal, type Signal, type ValueEqualityFn } from '@angular/core';
import type { InjectorOptions } from '@angular-helpers/core';
import { FormResetEvent, ValueChangeEvent, type AbstractControl } from '@angular/forms';
import { withControlEvents } from './form-signal.internal';

/**
 * Configuration options for {@link controlValueSignal}.
 */
export interface ControlValueSignalOptions<T> extends InjectorOptions {
  /**
   * When `true`, reads `control.getRawValue()` (including disabled descendant controls)
   * instead of `control.value`. Defaults to `false`.
   */
  readonly raw?: boolean;
  /**
   * Optional equality comparator passed to the underlying Angular `signal()`.
   */
  readonly equal?: ValueEqualityFn<T>;
}

/**
 * Creates a readonly `Signal` synchronized with `control.getRawValue()` (including disabled
 * descendant controls). Initializes synchronously and unsubscribes on `DestroyRef`.
 */
export function controlValueSignal<TValue, TRawValue extends TValue>(
  control: AbstractControl<TValue, TRawValue>,
  options: ControlValueSignalOptions<TRawValue> & { readonly raw: true },
): Signal<TRawValue>;

/**
 * Creates a readonly `Signal` synchronized with `control.value`.
 * Initializes synchronously and unsubscribes on `DestroyRef`.
 */
export function controlValueSignal<TValue, TRawValue extends TValue>(
  control: AbstractControl<TValue, TRawValue>,
  options?: ControlValueSignalOptions<TValue> & { readonly raw?: false },
): Signal<TValue>;

/**
 * Creates a readonly `Signal` synchronized with either `control.value` or `control.getRawValue()`
 * depending on `options.raw`.
 */
export function controlValueSignal<TValue, TRawValue extends TValue>(
  control: AbstractControl<TValue, TRawValue>,
  options?: ControlValueSignalOptions<TValue | TRawValue>,
): Signal<TValue | TRawValue>;

export function controlValueSignal<TValue, TRawValue extends TValue>(
  control: AbstractControl<TValue, TRawValue>,
  options?: ControlValueSignalOptions<TValue | TRawValue>,
): Signal<TValue | TRawValue> {
  return withControlEvents(controlValueSignal, control, options?.injector, (subscribe) => {
    const useRaw = options?.raw === true;
    const readValue = (): TValue | TRawValue => (useRaw ? control.getRawValue() : control.value);
    const signalOptions = options?.equal ? { equal: options.equal } : undefined;
    const state = signal<TValue | TRawValue>(readValue(), signalOptions);

    subscribe((event) => {
      if (event instanceof ValueChangeEvent || event instanceof FormResetEvent) {
        state.set(readValue());
      }
    });

    return state.asReadonly();
  });
}
