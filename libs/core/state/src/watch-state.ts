import {
  assertInInjectionContext,
  DestroyRef,
  effect,
  inject,
  type Injector,
  runInInjectionContext,
  untracked,
} from '@angular/core';
import { STATE_SOURCE, type WritableStateSource } from './signal-state';

/**
 * Configuration options for `watchState`.
 */
export interface WatchStateOptions {
  /**
   * Optional Angular `Injector` when calling `watchState` outside an injection context.
   */
  readonly injector?: Injector;
}

/**
 * Handle returned by `watchState` allowing manual disposal of the watcher.
 */
export interface WatchStateRef {
  /**
   * Stops watching state changes and destroys the underlying Angular `effect()`.
   */
  readonly destroy: () => void;
}

/**
 * Reactively observes a `SignalState` (or any `WritableStateSource`) via an Angular `effect()`
 * and invokes `callback` with the latest state snapshot whenever the state changes.
 *
 * The callback runs inside `untracked()` so signal reads inside the listener do not
 * introduce unintended reactive dependencies. Cleanup happens automatically when the
 * owning `DestroyRef` is destroyed, or manually via the returned `WatchStateRef.destroy()`.
 *
 * Zoneless and SSR-safe.
 *
 * @example
 * ```ts
 * @Injectable({ providedIn: 'root' })
 * export class AuditService {
 *   readonly state = signalState({ count: 0 });
 *   readonly watcher = watchState(this.state, (snapshot) => {
 *     console.log('Count changed:', snapshot.count);
 *   });
 * }
 * ```
 */
export function watchState<T extends object>(
  state: WritableStateSource<T>,
  callback: (state: T) => void,
  options?: WatchStateOptions,
): WatchStateRef {
  const injector = options?.injector;

  if (!injector) {
    assertInInjectionContext(watchState);
  }

  const executeInContext = <R>(fn: () => R): R =>
    injector ? runInInjectionContext(injector, fn) : fn();

  let destroyed = false;

  const effectRef = executeInContext(() =>
    effect(
      () => {
        const currentState = state[STATE_SOURCE]();
        if (destroyed) {
          return;
        }
        untracked(() => callback(currentState));
      },
      { injector },
    ),
  );

  const destroy = (): void => {
    if (destroyed) {
      return;
    }
    destroyed = true;
    effectRef.destroy();
  };

  const destroyRef = executeInContext(() => inject(DestroyRef, { optional: true }));
  destroyRef?.onDestroy(destroy);

  return { destroy };
}
