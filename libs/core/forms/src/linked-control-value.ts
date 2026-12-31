import { signal, untracked, type ValueEqualityFn, type WritableSignal } from '@angular/core';
import type { InjectorOptions } from '@angular-helpers/core';
import { FormResetEvent, ValueChangeEvent, type AbstractControl } from '@angular/forms';
import { withControlEvents } from './form-signal.internal';

/**
 * Strategy used by {@link linkedControlValue} when writing signal updates back to the control.
 *
 * - `'set'`: calls `control.setValue(value, options)` (default).
 * - `'patch'`: calls `control.patchValue(value, options)`.
 */
export type LinkedControlValueWriteMode = 'set' | 'patch';

/**
 * Configuration options for {@link linkedControlValue}.
 */
export interface LinkedControlValueOptions<T> extends InjectorOptions {
  /**
   * When `true`, reads `control.getRawValue()` (including disabled descendant controls)
   * instead of `control.value`. Defaults to `false`.
   */
  readonly raw?: boolean;
  /**
   * Strategy used to write signal updates back to the `AbstractControl`.
   * Defaults to `'set'` (`control.setValue`). Use `'patch'` to call `control.patchValue`.
   */
  readonly writeMode?: LinkedControlValueWriteMode;
  /**
   * Forwarded to `control.setValue` / `control.patchValue` as `options.emitEvent`.
   * When omitted, Angular Forms' default (`true`) applies.
   */
  readonly emitEvent?: boolean;
  /**
   * Forwarded to `control.setValue` / `control.patchValue` as `options.onlySelf`.
   * When omitted, Angular Forms' default (`false`) applies.
   */
  readonly onlySelf?: boolean;
  /**
   * Optional equality comparator passed to the underlying Angular `signal()` and used
   * to skip redundant signal-to-control writes.
   */
  readonly equal?: ValueEqualityFn<T>;
}

/**
 * Creates a writable `WritableSignal` bidirectionally synchronized with
 * `control.getRawValue()` (including disabled descendant controls).
 * Initializes synchronously and unsubscribes on `DestroyRef`.
 */
export function linkedControlValue<TValue, TRawValue extends TValue>(
  control: AbstractControl<TValue, TRawValue>,
  options: LinkedControlValueOptions<TRawValue> & { readonly raw: true },
): WritableSignal<TRawValue>;

/**
 * Creates a writable `WritableSignal` bidirectionally synchronized with `control.value`.
 * Initializes synchronously and unsubscribes on `DestroyRef`.
 */
export function linkedControlValue<TValue, TRawValue extends TValue>(
  control: AbstractControl<TValue, TRawValue>,
  options?: LinkedControlValueOptions<TValue> & { readonly raw?: false },
): WritableSignal<TValue>;

/**
 * Creates a writable `WritableSignal` bidirectionally synchronized with either
 * `control.value` or `control.getRawValue()` depending on `options.raw`.
 */
export function linkedControlValue<TValue, TRawValue extends TValue>(
  control: AbstractControl<TValue, TRawValue>,
  options?: LinkedControlValueOptions<TValue | TRawValue>,
): WritableSignal<TValue | TRawValue>;

export function linkedControlValue<TValue, TRawValue extends TValue>(
  control: AbstractControl<TValue, TRawValue>,
  options?: LinkedControlValueOptions<TValue | TRawValue>,
): WritableSignal<TValue | TRawValue> {
  return withControlEvents(linkedControlValue, control, options?.injector, (subscribe) => {
    const useRaw = options?.raw === true;
    const writeMode: LinkedControlValueWriteMode = options?.writeMode ?? 'set';
    const isEqual: ValueEqualityFn<TValue | TRawValue> = options?.equal ?? Object.is;
    const readValue = (): TValue | TRawValue => (useRaw ? control.getRawValue() : control.value);

    const writeOptions: { onlySelf?: boolean; emitEvent?: boolean } | undefined =
      options?.onlySelf !== undefined || options?.emitEvent !== undefined
        ? {
            ...(options.onlySelf !== undefined ? { onlySelf: options.onlySelf } : {}),
            ...(options.emitEvent !== undefined ? { emitEvent: options.emitEvent } : {}),
          }
        : undefined;

    const signalOptions = options?.equal ? { equal: options.equal } : undefined;
    const state = signal<TValue | TRawValue>(readValue(), signalOptions);
    const originalSet = state.set.bind(state);

    let isWritingToControl = false;

    subscribe((event) => {
      if (isWritingToControl) {
        return;
      }
      if (event instanceof ValueChangeEvent || event instanceof FormResetEvent) {
        originalSet(readValue());
      }
    });

    const writeToControl = (nextValue: TValue | TRawValue): void => {
      if (isWritingToControl || isEqual(untracked(state), nextValue)) {
        return;
      }

      isWritingToControl = true;
      try {
        if (writeMode === 'patch') {
          control.patchValue(nextValue as TValue, writeOptions);
        } else {
          control.setValue(nextValue as TRawValue, writeOptions);
        }
        originalSet(readValue());
      } finally {
        isWritingToControl = false;
      }
    };

    state.set = (value: TValue | TRawValue): void => {
      writeToControl(value);
    };

    state.update = (updater: (value: TValue | TRawValue) => TValue | TRawValue): void => {
      writeToControl(updater(untracked(state)));
    };

    return state;
  });
}
