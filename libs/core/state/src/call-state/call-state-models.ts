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
 * State slice carrying a named `${Collection}CallState` property so multiple
 * independent async lifecycles can coexist in a single `SignalState`.
 */
export type NamedCallStateSlice<Collection extends string, E = string> = {
  [K in `${Collection}CallState`]: CallState<E>;
};

/**
 * Configuration specifying a named call-state collection prefix.
 */
export interface CallStateConfig<Collection extends string = string> {
  readonly collection: Collection;
}

/**
 * Defines a reusable, strongly typed call-state configuration targeting
 * the `${Collection}CallState` property in a `SignalState`.
 *
 * @example
 * ```ts
 * const saveConfig = callStateConfig({ collection: 'save' });
 * const state = signalState({
 *   ...initialCallState(saveConfig),
 * });
 * ```
 */
export function callStateConfig<Collection extends string>(
  config: CallStateConfig<Collection>,
): CallStateConfig<Collection> {
  return config;
}

/**
 * Creates an initial call-state slice (`{ callState: 'idle' }`) or its named
 * equivalent (`{ [collection]CallState: 'idle' }`) ready to spread into `signalState(...)`.
 *
 * @example
 * ```ts
 * const state = signalState({
 *   ...initialCallState(),
 *   items: [] as string[],
 * });
 * ```
 */
export function initialCallState<E = string>(): CallStateSlice<E>;
export function initialCallState<E = string, Collection extends string = string>(
  config: CallStateConfig<Collection>,
): NamedCallStateSlice<Collection, E>;
export function initialCallState<E = string, Collection extends string = string>(
  config?: CallStateConfig<Collection>,
): CallStateSlice<E> | NamedCallStateSlice<Collection, E> {
  const key = getCallStateKey(config);
  return { [key]: 'idle' } as CallStateSlice<E> | NamedCallStateSlice<Collection, E>;
}

/**
 * @internal Resolves the call-state property key for default or named call-state slices.
 */
export function getCallStateKey(config?: { readonly collection?: string }): string {
  const collection = config?.collection;
  return collection ? `${collection}CallState` : 'callState';
}

/**
 * @internal Type guard checking whether a `CallState` holds an error payload.
 */
export function isCallStateError<E>(callState: CallState<E>): callState is CallStateError<E> {
  return typeof callState === 'object' && callState !== null && 'error' in callState;
}
