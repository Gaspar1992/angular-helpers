import { STATE_SOURCE, type WritableStateSource } from './signal-state';

/**
 * Pure updater function deriving a partial state patch from the current state.
 */
export type PartialStateUpdater<T extends object> = (state: T) => Partial<T>;

/**
 * Either a partial state object or a `PartialStateUpdater` function.
 */
export type StateUpdater<T extends object> = Partial<T> | PartialStateUpdater<T>;

/**
 * Applies one or more partial state objects or updater functions to a `SignalState`
 * immutably and atomically in a single signal update.
 *
 * If no updaters are supplied or all patched properties are `Object.is`-equal to the
 * current state, no new state reference is emitted.
 *
 * @example
 * ```ts
 * patchState(state, { count: 1 }, (s) => ({ count: s.count + 1 }));
 * ```
 */
export function patchState<T extends object>(
  state: WritableStateSource<T>,
  ...updaters: ReadonlyArray<StateUpdater<NoInfer<T>>>
): void {
  if (updaters.length === 0) {
    return;
  }

  state[STATE_SOURCE].update((currentState) => {
    let nextState = currentState;

    for (const updater of updaters) {
      const partial = typeof updater === 'function' ? updater(nextState) : updater;
      if (!partial) {
        continue;
      }

      const entries = Object.entries(partial);
      let hasChange = false;
      for (const [key, value] of entries) {
        if (
          !Object.prototype.hasOwnProperty.call(nextState, key) ||
          !Object.is((nextState as Record<string, unknown>)[key], value)
        ) {
          hasChange = true;
          break;
        }
      }

      if (hasChange) {
        nextState = { ...nextState, ...partial };
      }
    }

    return nextState;
  });
}
