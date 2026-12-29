/**
 * Error state wrapper carrying the failure payload `E`.
 */
export interface CallStateError<E = string> {
  readonly error: E;
}

/**
 * Discriminated union representing the lifecycle status of an async operation:
 * - `'idle'`: no operation has started (or state was reset)
 * - `'pending'`: an operation is currently in flight
 * - `'fulfilled'`: the latest operation succeeded
 * - `{ readonly error: E }`: the latest operation failed with error `E`
 */
export type CallState<E = string> = 'idle' | 'pending' | 'fulfilled' | CallStateError<E>;

/**
 * State slice carrying a `callState` property for tracking async request status.
 */
export interface CallStateSlice<E = string> {
  callState: CallState<E>;
}

/**
 * Creates an initial call-state slice (`{ callState: 'idle' }`) ready to spread
 * into `signalState(...)`.
 *
 * @example
 * ```ts
 * const state = signalState({
 *   ...initialCallState(),
 *   items: [] as string[],
 * });
 * ```
 */
export function initialCallState<E = string>(): CallStateSlice<E> {
  return { callState: 'idle' };
}

/**
 * @internal Type guard checking whether a `CallState` holds an error payload.
 */
export function isCallStateError<E>(callState: CallState<E>): callState is CallStateError<E> {
  return typeof callState === 'object' && callState !== null && 'error' in callState;
}
