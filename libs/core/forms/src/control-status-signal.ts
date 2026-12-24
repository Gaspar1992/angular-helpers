import { signal, type Signal } from '@angular/core';
import type { InjectorOptions } from '@angular-helpers/core';
import {
  FormResetEvent,
  StatusChangeEvent,
  type AbstractControl,
  type FormControlStatus,
} from '@angular/forms';
import { withControlEvents } from './form-signal.internal';

/**
 * Configuration options for {@link controlStatusSignal}.
 */
export type ControlStatusSignalOptions = InjectorOptions;

/**
 * Creates a readonly `Signal<FormControlStatus>` initialized synchronously from
 * `control.status` and updated whenever the control's validation or disabled status changes.
 * Automatically unsubscribes via `DestroyRef`.
 */
export function controlStatusSignal<TValue, TRawValue extends TValue>(
  control: AbstractControl<TValue, TRawValue>,
  options?: ControlStatusSignalOptions,
): Signal<FormControlStatus> {
  return withControlEvents(controlStatusSignal, control, options?.injector, (subscribe) => {
    const status = signal<FormControlStatus>(control.status);

    subscribe((event) => {
      if (event instanceof StatusChangeEvent || event instanceof FormResetEvent) {
        status.set(control.status);
      }
    });

    return status.asReadonly();
  });
}
