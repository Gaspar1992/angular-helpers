import type { PartialStateUpdater } from '../patch-state';
import {
  type CallState,
  type CallStateConfig,
  type CallStateError,
  type CallStateSlice,
  getCallStateKey,
  isCallStateError,
  type NamedCallStateSlice,
} from './call-state-models';

/**
 * Pure updater transitioning `callState` (or `${Collection}CallState`) to `'pending'`.
 */
export function setPending(): PartialStateUpdater<CallStateSlice<unknown>> &
  ((state: CallStateSlice<unknown>) => { readonly callState: 'pending' });
export function setPending<Collection extends string>(
  config: CallStateConfig<Collection>,
): PartialStateUpdater<NamedCallStateSlice<Collection, unknown>> &
  ((state: NamedCallStateSlice<Collection, unknown>) => {
    readonly [K in `${Collection}CallState`]: 'pending';
  });
export function setPending<Collection extends string>(
  config?: CallStateConfig<Collection>,
):
  | (PartialStateUpdater<CallStateSlice<unknown>> &
      ((state: CallStateSlice<unknown>) => { readonly callState: 'pending' }))
  | (PartialStateUpdater<NamedCallStateSlice<Collection, unknown>> &
      ((state: NamedCallStateSlice<Collection, unknown>) => {
        readonly [K in `${Collection}CallState`]: 'pending';
      })) {
  const key = getCallStateKey(config);
  return () => ({ [key]: 'pending' }) as unknown as { readonly callState: 'pending' };
}

/**
 * Pure updater transitioning `callState` (or `${Collection}CallState`) to `'fulfilled'`.
 */
export function setFulfilled(): PartialStateUpdater<CallStateSlice<unknown>> &
  ((state: CallStateSlice<unknown>) => { readonly callState: 'fulfilled' });
export function setFulfilled<Collection extends string>(
  config: CallStateConfig<Collection>,
): PartialStateUpdater<NamedCallStateSlice<Collection, unknown>> &
  ((state: NamedCallStateSlice<Collection, unknown>) => {
    readonly [K in `${Collection}CallState`]: 'fulfilled';
  });
export function setFulfilled<Collection extends string>(
  config?: CallStateConfig<Collection>,
):
  | (PartialStateUpdater<CallStateSlice<unknown>> &
      ((state: CallStateSlice<unknown>) => { readonly callState: 'fulfilled' }))
  | (PartialStateUpdater<NamedCallStateSlice<Collection, unknown>> &
      ((state: NamedCallStateSlice<Collection, unknown>) => {
        readonly [K in `${Collection}CallState`]: 'fulfilled';
      })) {
  const key = getCallStateKey(config);
  return () => ({ [key]: 'fulfilled' }) as unknown as { readonly callState: 'fulfilled' };
}

/**
 * Pure updater transitioning `callState` (or `${Collection}CallState`) to `{ error }`.
 * Returns an empty patch when the current call-state already carries an
 * `Object.is`-equal error value, preserving reference stability.
 */
export function setError<E = string>(
  error: E,
): (state: CallStateSlice<unknown>) => Partial<{ readonly callState: CallStateError<E> }>;
export function setError<E = string, Collection extends string = string>(
  error: E,
  config: CallStateConfig<Collection>,
): (
  state: NamedCallStateSlice<Collection, unknown>,
) => Partial<{ readonly [K in `${Collection}CallState`]: CallStateError<E> }>;
export function setError<E = string, Collection extends string = string>(
  error: E,
  config?: CallStateConfig<Collection>,
):
  | ((state: CallStateSlice<unknown>) => Partial<{ readonly callState: CallStateError<E> }>)
  | ((
      state: NamedCallStateSlice<Collection, unknown>,
    ) => Partial<{ readonly [K in `${Collection}CallState`]: CallStateError<E> }>) {
  const key = getCallStateKey(config);
  return (state: object) => {
    const current = (state as Record<string, CallState<unknown>>)[key];
    if (isCallStateError(current) && Object.is(current.error, error)) {
      return {};
    }
    return { [key]: { error } } as Partial<{ readonly callState: CallStateError<E> }>;
  };
}

/**
 * Pure updater resetting `callState` (or `${Collection}CallState`) back to `'idle'`.
 */
export function resetCallState(): PartialStateUpdater<CallStateSlice<unknown>> &
  ((state: CallStateSlice<unknown>) => { readonly callState: 'idle' });
export function resetCallState<Collection extends string>(
  config: CallStateConfig<Collection>,
): PartialStateUpdater<NamedCallStateSlice<Collection, unknown>> &
  ((state: NamedCallStateSlice<Collection, unknown>) => {
    readonly [K in `${Collection}CallState`]: 'idle';
  });
export function resetCallState<Collection extends string>(
  config?: CallStateConfig<Collection>,
):
  | (PartialStateUpdater<CallStateSlice<unknown>> &
      ((state: CallStateSlice<unknown>) => { readonly callState: 'idle' }))
  | (PartialStateUpdater<NamedCallStateSlice<Collection, unknown>> &
      ((state: NamedCallStateSlice<Collection, unknown>) => {
        readonly [K in `${Collection}CallState`]: 'idle';
      })) {
  const key = getCallStateKey(config);
  return () => ({ [key]: 'idle' }) as unknown as { readonly callState: 'idle' };
}
