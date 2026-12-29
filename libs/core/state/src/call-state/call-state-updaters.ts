import type { PartialStateUpdater } from '../patch-state';
import { type CallStateError, type CallStateSlice, isCallStateError } from './call-state-models';

/**
 * Pure updater transitioning `callState` to `'pending'`.
 */
export function setPending(): PartialStateUpdater<CallStateSlice<unknown>> &
  ((state: CallStateSlice<unknown>) => { readonly callState: 'pending' }) {
  return () => ({ callState: 'pending' as const });
}

/**
 * Pure updater transitioning `callState` to `'fulfilled'`.
 */
export function setFulfilled(): PartialStateUpdater<CallStateSlice<unknown>> &
  ((state: CallStateSlice<unknown>) => { readonly callState: 'fulfilled' }) {
  return () => ({ callState: 'fulfilled' as const });
}

/**
 * Pure updater transitioning `callState` to `{ error }`.
 * Returns an empty patch when the current `callState` already carries an
 * `Object.is`-equal error value, preserving reference stability.
 */
export function setError<E = string>(
  error: E,
): (state: CallStateSlice<unknown>) => Partial<{ readonly callState: CallStateError<E> }> {
  return (state) => {
    if (isCallStateError(state.callState) && Object.is(state.callState.error, error)) {
      return {};
    }
    return { callState: { error } };
  };
}

/**
 * Pure updater resetting `callState` back to `'idle'`.
 */
export function resetCallState(): PartialStateUpdater<CallStateSlice<unknown>> &
  ((state: CallStateSlice<unknown>) => { readonly callState: 'idle' }) {
  return () => ({ callState: 'idle' as const });
}
