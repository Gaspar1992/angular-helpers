import { computed } from '@angular/core';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  addEntity,
  type CallState,
  type CallStateSlice,
  initialCallState,
  initialEntityState,
  patchState,
  resetCallState,
  selectCallStateError,
  selectEntities,
  selectHasError,
  selectIsFulfilled,
  selectIsPending,
  setError,
  setFulfilled,
  setPending,
  signalState,
} from '../index';

describe('call-state helpers', () => {
  it('initializes with idle callState and derived selector defaults', () => {
    const state = signalState({
      ...initialCallState(),
      count: 0,
    });

    expect(state.callState()).toBe('idle');
    expectTypeOf(state.callState()).toEqualTypeOf<CallState<string>>();

    const isPending = selectIsPending(state);
    const isFulfilled = selectIsFulfilled(state);
    const error = selectCallStateError(state);
    const hasError = selectHasError(state);

    expect(isPending()).toBe(false);
    expect(isFulfilled()).toBe(false);
    expect(error()).toBeNull();
    expect(hasError()).toBe(false);
    expectTypeOf(error()).toEqualTypeOf<string | null>();
  });

  it('transitions across pending, fulfilled, error, and idle via pure updaters', () => {
    const state = signalState({
      ...initialCallState(),
      data: null as string | null,
    });

    const isPending = selectIsPending(state);
    const isFulfilled = selectIsFulfilled(state);
    const error = selectCallStateError(state);
    const hasError = selectHasError(state);

    patchState(state, setPending());
    expect(state.callState()).toBe('pending');
    expect(isPending()).toBe(true);
    expect(isFulfilled()).toBe(false);
    expect(error()).toBeNull();
    expect(hasError()).toBe(false);

    patchState(state, { data: 'ok' }, setFulfilled());
    expect(state.callState()).toBe('fulfilled');
    expect(state.data()).toBe('ok');
    expect(isPending()).toBe(false);
    expect(isFulfilled()).toBe(true);
    expect(error()).toBeNull();
    expect(hasError()).toBe(false);

    patchState(state, setError('Request failed'));
    expect(state.callState()).toEqual({ error: 'Request failed' });
    expect(isPending()).toBe(false);
    expect(isFulfilled()).toBe(false);
    expect(error()).toBe('Request failed');
    expect(hasError()).toBe(true);

    // Setting the same Object.is-equal error preserves state reference stability
    const refBefore = state();
    patchState(state, setError('Request failed'));
    expect(state()).toBe(refBefore);

    patchState(state, resetCallState());
    expect(state.callState()).toBe('idle');
    expect(isPending()).toBe(false);
    expect(isFulfilled()).toBe(false);
    expect(error()).toBeNull();
    expect(hasError()).toBe(false);
  });

  it('supports custom structured error types with full TypeScript inference', () => {
    interface ApiError {
      readonly code: number;
      readonly message: string;
    }

    const state = signalState({
      ...initialCallState<ApiError>(),
      items: [] as string[],
    });

    const error = selectCallStateError(state);
    expectTypeOf(error()).toEqualTypeOf<ApiError | null>();

    patchState(state, setPending());
    expect(selectIsPending(state)()).toBe(true);

    const apiError: ApiError = { code: 503, message: 'Service Unavailable' };
    patchState(state, setError(apiError));

    expect(error()).toEqual(apiError);
    expect(selectHasError(state)()).toBe(true);

    patchState(state, setFulfilled());
    expect(error()).toBeNull();
    expect(selectIsFulfilled(state)()).toBe(true);
  });

  it('composes cleanly with entity state and avoids recomputing selectors on unrelated changes', () => {
    interface Task {
      id: string;
      title: string;
    }

    const state = signalState({
      ...initialEntityState<Task>(),
      ...initialCallState(),
      filter: '',
    });

    const tasks = selectEntities(state);
    const isPending = selectIsPending(state);
    let derivedRuns = 0;
    const statusLabel = computed(() => {
      derivedRuns++;
      return isPending() ? 'loading' : 'ready';
    });

    expect(statusLabel()).toBe('ready');
    expect(derivedRuns).toBe(1);

    // Updating an unrelated field does not re-evaluate statusLabel
    patchState(state, { filter: 'urgent' });
    expect(statusLabel()).toBe('ready');
    expect(derivedRuns).toBe(1);

    // Composing entity + call-state updaters in one atomic patchState
    patchState(state, addEntity({ id: '1', title: 'Ship helpers' }), setFulfilled());
    expect(tasks()).toEqual([{ id: '1', title: 'Ship helpers' }]);
    expect(selectIsFulfilled(state)()).toBe(true);
  });

  it('works with plain Signal<CallStateSlice> inputs as well as SignalState', () => {
    const state = signalState({ ...initialCallState() });
    const plainSignal = computed<CallStateSlice>(() => state());

    const isPending = selectIsPending(plainSignal);
    const isFulfilled = selectIsFulfilled(plainSignal);
    const error = selectCallStateError(plainSignal);
    const hasError = selectHasError(plainSignal);

    expect(isPending()).toBe(false);
    patchState(state, setPending());
    expect(isPending()).toBe(true);

    patchState(state, setError('boom'));
    expect(hasError()).toBe(true);
    expect(error()).toBe('boom');

    patchState(state, setFulfilled());
    expect(isFulfilled()).toBe(true);
  });
});
