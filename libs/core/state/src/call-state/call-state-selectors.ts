import { computed, isSignal, type Signal } from '@angular/core';
import {
  type CallState,
  type CallStateConfig,
  type CallStateSlice,
  getCallStateKey,
  isCallStateError,
  type NamedCallStateSlice,
} from './call-state-models';

function readCallStateSignal<E>(state: Signal<object>, key: string): () => CallState<E> {
  const candidate = (state as unknown as Record<string, unknown>)[key];
  if (isSignal(candidate)) {
    return candidate as Signal<CallState<E>>;
  }
  return () => (state() as Record<string, unknown>)[key] as CallState<E>;
}

/**
 * Creates a memoized `Signal<boolean>` that is `true` while `callState`
 * (or `${Collection}CallState`) is `'pending'`.
 *
 * When passed a `SignalState`, tracks only the call-state leaf signal so unrelated
 * state updates do not trigger recomputation.
 */
export function selectIsPending(state: Signal<CallStateSlice<unknown>>): Signal<boolean>;
export function selectIsPending<Collection extends string>(
  state: Signal<NamedCallStateSlice<Collection, unknown>>,
  config: CallStateConfig<Collection>,
): Signal<boolean>;
export function selectIsPending<Collection extends string>(
  state: Signal<CallStateSlice<unknown> | NamedCallStateSlice<Collection, unknown>>,
  config?: CallStateConfig<Collection>,
): Signal<boolean> {
  const readCallState = readCallStateSignal<unknown>(state, getCallStateKey(config));
  return computed(() => readCallState() === 'pending');
}

/**
 * Creates a memoized `Signal<boolean>` that is `true` when `callState`
 * (or `${Collection}CallState`) is `'fulfilled'`.
 *
 * When passed a `SignalState`, tracks only the call-state leaf signal so unrelated
 * state updates do not trigger recomputation.
 */
export function selectIsFulfilled(state: Signal<CallStateSlice<unknown>>): Signal<boolean>;
export function selectIsFulfilled<Collection extends string>(
  state: Signal<NamedCallStateSlice<Collection, unknown>>,
  config: CallStateConfig<Collection>,
): Signal<boolean>;
export function selectIsFulfilled<Collection extends string>(
  state: Signal<CallStateSlice<unknown> | NamedCallStateSlice<Collection, unknown>>,
  config?: CallStateConfig<Collection>,
): Signal<boolean> {
  const readCallState = readCallStateSignal<unknown>(state, getCallStateKey(config));
  return computed(() => readCallState() === 'fulfilled');
}

/**
 * Creates a memoized `Signal<E | null>` returning the current error payload when
 * `callState` (or `${Collection}CallState`) is `{ error: E }`, or `null` otherwise.
 *
 * When passed a `SignalState`, tracks only the call-state leaf signal so unrelated
 * state updates do not trigger recomputation.
 */
export function selectCallStateError<E>(state: Signal<CallStateSlice<E>>): Signal<E | null>;
export function selectCallStateError<E, Collection extends string>(
  state: Signal<NamedCallStateSlice<Collection, E>>,
  config: CallStateConfig<Collection>,
): Signal<E | null>;
export function selectCallStateError<E, Collection extends string>(
  state: Signal<CallStateSlice<E> | NamedCallStateSlice<Collection, E>>,
  config?: CallStateConfig<Collection>,
): Signal<E | null> {
  const readCallState = readCallStateSignal<E>(state, getCallStateKey(config));
  return computed(() => {
    const current = readCallState();
    return isCallStateError(current) ? current.error : null;
  });
}

/**
 * Creates a memoized `Signal<boolean>` that is `true` when `callState`
 * (or `${Collection}CallState`) holds an error payload.
 *
 * When passed a `SignalState`, tracks only the call-state leaf signal so unrelated
 * state updates do not trigger recomputation.
 */
export function selectHasError(state: Signal<CallStateSlice<unknown>>): Signal<boolean>;
export function selectHasError<Collection extends string>(
  state: Signal<NamedCallStateSlice<Collection, unknown>>,
  config: CallStateConfig<Collection>,
): Signal<boolean>;
export function selectHasError<Collection extends string>(
  state: Signal<CallStateSlice<unknown> | NamedCallStateSlice<Collection, unknown>>,
  config?: CallStateConfig<Collection>,
): Signal<boolean> {
  const readCallState = readCallStateSignal<unknown>(state, getCallStateKey(config));
  return computed(() => isCallStateError(readCallState()));
}
