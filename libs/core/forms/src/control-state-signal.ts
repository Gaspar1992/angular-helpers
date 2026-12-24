import { computed, signal, type Signal, type ValueEqualityFn } from '@angular/core';
import type { InjectorOptions } from '@angular-helpers/core';
import {
  FormResetEvent,
  FormSubmittedEvent,
  PristineChangeEvent,
  StatusChangeEvent,
  TouchedChangeEvent,
  ValueChangeEvent,
  type AbstractControl,
  type FormControlStatus,
  type ValidationErrors,
} from '@angular/forms';
import { withControlEvents } from './form-signal.internal';

/**
 * Configuration options for {@link controlStateSignal}.
 */
export interface ControlStateSignalOptions<
  TValue,
  TRawValue extends TValue = TValue,
> extends InjectorOptions {
  /** Optional equality comparator for the `value` signal. */
  readonly equal?: ValueEqualityFn<TValue>;
  /** Optional equality comparator for the `rawValue` signal. */
  readonly rawValueEqual?: ValueEqualityFn<TRawValue>;
}

/**
 * Readonly signal bundle reflecting the complete reactive state of an Angular `AbstractControl`.
 */
export interface ControlStateSignal<TValue, TRawValue extends TValue = TValue> {
  readonly value: Signal<TValue>;
  readonly rawValue: Signal<TRawValue>;
  readonly status: Signal<FormControlStatus>;
  readonly valid: Signal<boolean>;
  readonly invalid: Signal<boolean>;
  readonly pending: Signal<boolean>;
  readonly disabled: Signal<boolean>;
  readonly enabled: Signal<boolean>;
  readonly dirty: Signal<boolean>;
  readonly pristine: Signal<boolean>;
  readonly touched: Signal<boolean>;
  readonly untouched: Signal<boolean>;
  readonly errors: Signal<ValidationErrors | null>;
  readonly resetCount: Signal<number>;
  readonly submittedCount: Signal<number>;
}

/**
 * Creates a readonly signal bundle exposing value, raw value, status, validity flags,
 * interaction flags, errors, and reset/submit counters backed by a single
 * `control.events` subscription. Automatically unsubscribes via `DestroyRef`.
 */
export function controlStateSignal<TValue, TRawValue extends TValue>(
  control: AbstractControl<TValue, TRawValue>,
  options?: ControlStateSignalOptions<TValue, TRawValue>,
): ControlStateSignal<TValue, TRawValue> {
  return withControlEvents(controlStateSignal, control, options?.injector, (subscribe) => {
    const value = signal<TValue>(
      control.value,
      options?.equal ? { equal: options.equal } : undefined,
    );
    const rawValue = signal<TRawValue>(
      control.getRawValue(),
      options?.rawValueEqual ? { equal: options.rawValueEqual } : undefined,
    );
    const status = signal<FormControlStatus>(control.status);
    const dirty = signal<boolean>(control.dirty);
    const touched = signal<boolean>(control.touched);
    const errors = signal<ValidationErrors | null>(control.errors);
    const resetCount = signal<number>(0);
    const submittedCount = signal<number>(0);

    subscribe((event) => {
      if (event instanceof ValueChangeEvent) {
        value.set(control.value);
        rawValue.set(control.getRawValue());
        errors.set(control.errors);
      } else if (event instanceof StatusChangeEvent) {
        status.set(control.status);
        errors.set(control.errors);
      } else if (event instanceof PristineChangeEvent) {
        dirty.set(control.dirty);
      } else if (event instanceof TouchedChangeEvent) {
        touched.set(control.touched);
      } else if (event instanceof FormResetEvent) {
        value.set(control.value);
        rawValue.set(control.getRawValue());
        status.set(control.status);
        dirty.set(control.dirty);
        touched.set(control.touched);
        errors.set(control.errors);
        resetCount.update((count) => count + 1);
      } else if (event instanceof FormSubmittedEvent) {
        submittedCount.update((count) => count + 1);
      }
    });

    const readonlyStatus = status.asReadonly();
    const readonlyDirty = dirty.asReadonly();
    const readonlyTouched = touched.asReadonly();

    return {
      value: value.asReadonly(),
      rawValue: rawValue.asReadonly(),
      status: readonlyStatus,
      valid: computed(() => readonlyStatus() === 'VALID'),
      invalid: computed(() => readonlyStatus() === 'INVALID'),
      pending: computed(() => readonlyStatus() === 'PENDING'),
      disabled: computed(() => readonlyStatus() === 'DISABLED'),
      enabled: computed(() => readonlyStatus() !== 'DISABLED'),
      dirty: readonlyDirty,
      pristine: computed(() => !readonlyDirty()),
      touched: readonlyTouched,
      untouched: computed(() => !readonlyTouched()),
      errors: errors.asReadonly(),
      resetCount: resetCount.asReadonly(),
      submittedCount: submittedCount.asReadonly(),
    };
  });
}
