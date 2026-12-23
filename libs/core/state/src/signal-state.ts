import { signal, type WritableSignal } from '@angular/core';
import { type DeepSignal, toDeepSignal } from './deep-signal';

/**
 * Internal symbol linking a `SignalState` to its underlying `WritableSignal`.
 * Used by `patchState` and `withStorageSync` so state stays readonly to direct callers.
 */
export const STATE_SOURCE: unique symbol = Symbol('STATE_SOURCE');

/**
 * Contract for any state container writable through `patchState`.
 */
export interface WritableStateSource<T extends object> {
  readonly [STATE_SOURCE]: WritableSignal<T>;
}

/**
 * Deeply reactive, readonly signal state container created by `signalState`.
 * Update via `patchState(state, ...)`.
 */
export type SignalState<T extends object> = DeepSignal<T> & WritableStateSource<T>;

/**
 * Creates a lightweight reactive state container exposing deeply typed readonly signals
 * for each property of `initialState`.
 *
 * Updates are applied immutably and atomically via `patchState`.
 *
 * @example
 * ```ts
 * const state = signalState({ user: { name: 'Ada' }, count: 0 });
 * state.user.name(); // 'Ada'
 * patchState(state, { count: 1 });
 * ```
 */
export function signalState<T extends object>(initialState: T): SignalState<T> {
  const internalSignal = signal<T>(initialState);
  const deepSignal = toDeepSignal(internalSignal.asReadonly());

  return new Proxy(deepSignal, {
    get(target, prop) {
      if (prop === STATE_SOURCE) {
        return internalSignal;
      }
      return Reflect.get(target, prop, target);
    },
    has(target, prop) {
      if (prop === STATE_SOURCE) {
        return true;
      }
      return Reflect.has(target, prop);
    },
    ownKeys(target) {
      return Reflect.ownKeys(target);
    },
    getOwnPropertyDescriptor(target, prop) {
      if (prop === STATE_SOURCE) {
        return {
          value: internalSignal,
          enumerable: false,
          configurable: true,
        };
      }
      return Reflect.getOwnPropertyDescriptor(target, prop);
    },
  }) as SignalState<T>;
}
