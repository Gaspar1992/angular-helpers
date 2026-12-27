import { DestroyRef, inject, type Injector } from '@angular/core';
import { assertInjector } from '@angular-helpers/core';
import type { AbstractControl, ControlEvent } from '@angular/forms';

/**
 * Minimal subscribable contract matching Angular Forms' `AbstractControl.events`
 * Observable without importing `rxjs` as a direct dependency of `@angular-helpers/core`.
 */
export interface SubscribableStream<T> {
  subscribe(observer: (value: T) => void): { unsubscribe(): void };
}

/**
 * Runs `factory` inside the resolved Angular injection context and subscribes
 * to `control.events`, automatically unsubscribing when the owning `DestroyRef`
 * is destroyed.
 */
export function withControlEvents<TValue, TRawValue extends TValue, TResult>(
  fn: Function,
  control: AbstractControl<TValue, TRawValue>,
  injector: Injector | undefined,
  factory: (subscribe: (onEvent: (event: ControlEvent<TValue>) => void) => void) => TResult,
): TResult {
  return assertInjector(fn, injector, () => {
    const destroyRef = inject(DestroyRef, { optional: true });
    const stream = control.events as unknown as SubscribableStream<ControlEvent<TValue>>;

    return factory((onEvent) => {
      const subscription = stream.subscribe(onEvent);
      destroyRef?.onDestroy(() => {
        subscription.unsubscribe();
      });
    });
  });
}
