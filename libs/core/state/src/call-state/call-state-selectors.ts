import { computed, isSignal, type Signal } from '@angular/core';
import { type CallState, type CallStateSlice, isCallStateError } from './call-state-models';

function readCallStateSignal<E>(state: Signal<CallStateSlice<E>>): () => CallState<E> {
  const candidate = (state as unknown as Record<string, unknown>)['callState'];
  if (isSignal(candidate)) {
    return candidate as Signal<CallState<E>>;
  }
  return () => state().callState;
}

/**
 * Creates a memoized `Signal<boolean>` that is `true` while `callState` is `'pending'`.
 *
 * When passed a `SignalState`, tracks only the `callState` leaf signal so unrelated
 * state updates do not trigger recomputation.
 */
export function selectIsPending(state: Signal<CallStateSlice<unknown>>): Signal<boolean> {
  const readCallState = readCallStateSignal(state);
  return computed(() => readCallState() === 'pending');
}

/**
 * Creates a memoized `Signal<boolean>` that is `true` when `callState` is `'fulfilled'`.
 *
 * When passed a `SignalState`, tracks only the `callState` leaf signal so unrelated
 * state updates do not trigger recomputation.
 */
export function selectIsFulfilled(state: Signal<CallStateSlice<unknown>>): Signal<boolean> {
  const readCallState = readCallStateSignal(state);
  return computed(() => readCallState() === 'fulfilled');
}

/**
 * Creates a memoized `Signal<E | null>` returning the current error payload when
 * `callState` is `{ error: E }`, or `null` otherwise.
 *
 * When passed a `SignalState`, tracks only the `callState` leaf signal so unrelated
 * state updates do not trigger recomputation.
 */
export function selectCallStateError<E>(state: Signal<CallStateSlice<E>>): Signal<E | null> {
  const readCallState = readCallStateSignal(state);
  return computed(() => {
    const current = readCallState();
    return isCallStateError(current) ? current.error : null;
  });
}

/**
 * Creates a memoized `Signal<boolean>` that is `true` when `callState` holds an error payload.
 *
 * When passed a `SignalState`, tracks only the `callState` leaf signal so unrelated
 * state updates do not trigger recomputation.
 */
export function selectHasError(state: Signal<CallStateSlice<unknown>>): Signal<boolean> {
  const readCallState = readCallStateSignal(state);
  return computed(() => isCallStateError(readCallState()));
}
