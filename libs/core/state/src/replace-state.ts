import { STATE_SOURCE, type WritableStateSource } from './signal-state';

/**
 * Replaces the entire state snapshot atomically via `STATE_SOURCE`.
 *
 * Internal helper used by state primitives such as `withDevtools` and `withStorageSync`
 * when full state replacement is required without shallow merging.
 */
export function replaceState<T extends object>(state: WritableStateSource<T>, nextState: T): void {
  state[STATE_SOURCE].set(nextState);
}
