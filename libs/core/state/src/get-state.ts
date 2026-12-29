import { untracked } from '@angular/core';
import { STATE_SOURCE, type WritableStateSource } from './signal-state';

/**
 * Returns an untracked snapshot of the current state from a `SignalState`
 * or any `WritableStateSource`.
 *
 * Reading through `getState` does not register a reactive dependency when called
 * inside `computed()`, `effect()`, or templates.
 *
 * @example
 * ```ts
 * const state = signalState({ count: 0, label: 'Clicks' });
 * const snapshot = getState(state); // { count: 0, label: 'Clicks' }
 * ```
 */
export function getState<T extends object>(state: WritableStateSource<T>): T {
  return untracked(state[STATE_SOURCE]);
}
