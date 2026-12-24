import { signal, type Signal } from '@angular/core';
import type { InjectorOptions } from '@angular-helpers/core';
import type { AbstractControl, ControlEvent } from '@angular/forms';
import { withControlEvents } from './form-signal.internal';

/**
 * Configuration options for {@link controlEventsSignal}.
 */
export type ControlEventsSignalOptions = InjectorOptions;

/**
 * Creates a readonly `Signal` emitting the latest `ControlEvent` from `control.events`,
 * initialized to `undefined`. Automatically unsubscribes via `DestroyRef`.
 */
export function controlEventsSignal<TValue, TRawValue extends TValue>(
  control: AbstractControl<TValue, TRawValue>,
  options?: ControlEventsSignalOptions,
): Signal<ControlEvent<TValue> | undefined> {
  return withControlEvents(controlEventsSignal, control, options?.injector, (subscribe) => {
    const latestEvent = signal<ControlEvent<TValue> | undefined>(undefined);

    subscribe((event) => {
      latestEvent.set(event);
    });

    return latestEvent.asReadonly();
  });
}
