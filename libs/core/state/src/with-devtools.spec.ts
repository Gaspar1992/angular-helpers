import { createEnvironmentInjector, EnvironmentInjector, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  patchState,
  type ReduxDevtoolsConnection,
  type ReduxDevtoolsExtension,
  type ReduxDevtoolsMessage,
  signalState,
  withDevtools,
} from './index';

interface MockDevtools {
  extension: ReduxDevtoolsExtension;
  connection: ReduxDevtoolsConnection;
  connect: ReturnType<typeof vi.fn>;
  init: ReturnType<typeof vi.fn>;
  send: ReturnType<typeof vi.fn>;
  unsubscribe: ReturnType<typeof vi.fn>;
  emit: (message: ReduxDevtoolsMessage) => void;
}

function createMockDevtools(useConnectionUnsubscribe = false): MockDevtools {
  let listener: ((message: ReduxDevtoolsMessage) => void) | null = null;
  const init = vi.fn();
  const send = vi.fn();
  const unsubscribe = vi.fn();

  const connection: ReduxDevtoolsConnection = {
    init,
    send,
    subscribe: vi.fn((cb: (message: ReduxDevtoolsMessage) => void) => {
      listener = cb;
      return useConnectionUnsubscribe ? undefined : unsubscribe;
    }),
    ...(useConnectionUnsubscribe ? { unsubscribe } : {}),
  };

  const connect = vi.fn(() => connection);
  const extension: ReduxDevtoolsExtension = { connect };

  return {
    extension,
    connection,
    connect,
    init,
    send,
    unsubscribe,
    emit: (message: ReduxDevtoolsMessage) => {
      listener?.(message);
    },
  };
}

function setGlobalDevtools(extension: ReduxDevtoolsExtension | undefined): void {
  const target = globalThis as unknown as {
    __REDUX_DEVTOOLS_EXTENSION__?: ReduxDevtoolsExtension;
  };
  if (extension === undefined) {
    delete target.__REDUX_DEVTOOLS_EXTENSION__;
  } else {
    target.__REDUX_DEVTOOLS_EXTENSION__ = extension;
  }
}

describe('withDevtools', () => {
  afterEach(() => {
    setGlobalDevtools(undefined);
  });

  it('throws when called outside an injection context without an injector option', () => {
    const state = signalState({ count: 0 });
    expect(() => withDevtools(state, { name: 'Counter' })).toThrow();
  });

  it('acts as a safe no-op during SSR even when the global extension is present', () => {
    const mock = createMockDevtools();
    setGlobalDevtools(mock.extension);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const state = signalState({ count: 0 });
    const ref = TestBed.runInInjectionContext(() => withDevtools(state, { name: 'SSRStore' }));

    expect(mock.connect).not.toHaveBeenCalled();
    patchState(state, { count: 1 });
    TestBed.tick();
    expect(mock.send).not.toHaveBeenCalled();

    expect(() => {
      ref.send('manual');
      ref.destroy();
    }).not.toThrow();
  });

  it('acts as a safe no-op when the Redux DevTools extension is missing or enabled is false', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const state = signalState({ count: 0 });

    // Extension missing
    const refMissing = TestBed.runInInjectionContext(() =>
      withDevtools(state, { name: 'MissingExt' }),
    );
    patchState(state, { count: 1 });
    TestBed.tick();
    expect(() => {
      refMissing.send('manual');
      refMissing.destroy();
    }).not.toThrow();

    // Extension present but enabled: false
    const mock = createMockDevtools();
    setGlobalDevtools(mock.extension);
    const refDisabled = TestBed.runInInjectionContext(() =>
      withDevtools(state, { name: 'DisabledStore', enabled: false }),
    );
    expect(mock.connect).not.toHaveBeenCalled();
    refDisabled.destroy();

    // Extension connect() returns null/undefined
    setGlobalDevtools({ connect: () => undefined as unknown as ReduxDevtoolsConnection });
    const refNoConn = TestBed.runInInjectionContext(() =>
      withDevtools(state, { name: 'NullConnStore' }),
    );
    expect(() => {
      refNoConn.send();
      refNoConn.destroy();
    }).not.toThrow();
  });

  it('connects with custom name, initializes, syncs updates, and applies stateSanitizer and actionName', () => {
    const mock = createMockDevtools();
    setGlobalDevtools(mock.extension);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const state = signalState({ count: 0, secret: 'token-123' });

    const ref = TestBed.runInInjectionContext(() =>
      withDevtools(state, {
        name: 'AuthStore',
        stateSanitizer: (s) => ({ ...s, secret: '[REDACTED]' }),
        actionName: (s) => `Count -> ${s.count}`,
      }),
    );

    expect(mock.connect).toHaveBeenCalledWith({ name: 'AuthStore' });
    expect(mock.init).toHaveBeenCalledWith({ count: 0, secret: '[REDACTED]' });

    // Initial effect tick does not redundantly send initial state
    TestBed.tick();
    expect(mock.send).not.toHaveBeenCalled();

    patchState(state, { count: 1 });
    TestBed.tick();
    expect(mock.send).toHaveBeenCalledTimes(1);
    expect(mock.send).toHaveBeenCalledWith(
      { type: 'Count -> 1' },
      { count: 1, secret: '[REDACTED]' },
    );

    // Manual send with explicit action label
    ref.send('Manual Snapshot');
    expect(mock.send).toHaveBeenCalledTimes(2);
    expect(mock.send).toHaveBeenLastCalledWith(
      { type: 'Manual Snapshot' },
      { count: 1, secret: '[REDACTED]' },
    );
  });

  it('handles JUMP_TO_STATE, JUMP_TO_ACTION, RESET, COMMIT, and ROLLBACK without echoing back', () => {
    const mock = createMockDevtools();
    setGlobalDevtools(mock.extension);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const state = signalState({ count: 0, label: 'init' });

    TestBed.runInInjectionContext(() =>
      withDevtools(state, { name: 'TimeTravelStore', actionName: 'Update' }),
    );

    patchState(state, { count: 5, label: 'five' });
    TestBed.tick();
    expect(mock.send).toHaveBeenCalledTimes(1);

    // JUMP_TO_STATE applies snapshot via patchState without sending back to DevTools
    mock.emit({
      type: 'DISPATCH',
      payload: { type: 'JUMP_TO_STATE' },
      state: JSON.stringify({ count: 2, label: 'two' }),
    });
    TestBed.tick();
    expect(state()).toEqual({ count: 2, label: 'two' });
    expect(mock.send).toHaveBeenCalledTimes(1);

    // JUMP_TO_ACTION works identically
    mock.emit({
      type: 'DISPATCH',
      payload: { type: 'JUMP_TO_ACTION' },
      state: JSON.stringify({ count: 3, label: 'three' }),
    });
    TestBed.tick();
    expect(state()).toEqual({ count: 3, label: 'three' });
    expect(mock.send).toHaveBeenCalledTimes(1);

    // Malformed or non-object state payloads are safely ignored
    mock.emit({
      type: 'DISPATCH',
      payload: { type: 'JUMP_TO_STATE' },
      state: '{not-json',
    });
    mock.emit({
      type: 'DISPATCH',
      payload: { type: 'JUMP_TO_STATE' },
      state: JSON.stringify([1, 2, 3]),
    });
    expect(state()).toEqual({ count: 3, label: 'three' });

    // COMMIT re-initializes DevTools with current state
    mock.emit({ type: 'DISPATCH', payload: { type: 'COMMIT' } });
    expect(mock.init).toHaveBeenLastCalledWith({ count: 3, label: 'three' });

    // ROLLBACK restores provided state and re-initializes
    mock.emit({
      type: 'DISPATCH',
      payload: { type: 'ROLLBACK' },
      state: JSON.stringify({ count: 1, label: 'rolled-back' }),
    });
    TestBed.tick();
    expect(state()).toEqual({ count: 1, label: 'rolled-back' });
    expect(mock.init).toHaveBeenLastCalledWith({ count: 1, label: 'rolled-back' });
    expect(mock.send).toHaveBeenCalledTimes(1);

    // RESET restores initial state and re-initializes
    mock.emit({ type: 'DISPATCH', payload: { type: 'RESET' } });
    TestBed.tick();
    expect(state()).toEqual({ count: 0, label: 'init' });
    expect(mock.init).toHaveBeenLastCalledWith({ count: 0, label: 'init' });
    expect(mock.send).toHaveBeenCalledTimes(1);
  });

  it('removes optional keys on JUMP_TO_STATE and JUMP_TO_ACTION without echoing back', () => {
    const mock = createMockDevtools();
    setGlobalDevtools(mock.extension);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    interface SelectionState {
      count: number;
      selectedId?: string;
      filter?: { query: string };
    }

    const state = signalState<SelectionState>({ count: 0 });

    TestBed.runInInjectionContext(() =>
      withDevtools(state, { name: 'OptionalKeyStore', actionName: 'Update' }),
    );

    patchState(state, { count: 1, selectedId: 'item-1', filter: { query: 'ng' } });
    TestBed.tick();
    expect(mock.send).toHaveBeenCalledTimes(1);
    expect(state.selectedId()).toBe('item-1');
    expect(state.filter()).toEqual({ query: 'ng' });

    // JUMP_TO_STATE to snapshot without optional keys removes them completely
    mock.emit({
      type: 'DISPATCH',
      payload: { type: 'JUMP_TO_STATE' },
      state: JSON.stringify({ count: 0 }),
    });
    TestBed.tick();
    expect(state()).toEqual({ count: 0 });
    expect(Object.keys(state())).toEqual(['count']);
    expect('selectedId' in state()).toBe(false);
    expect('filter' in state()).toBe(false);
    expect(state.selectedId()).toBeUndefined();
    expect(state.filter()).toBeUndefined();
    expect(mock.send).toHaveBeenCalledTimes(1);

    // Re-add optional key, then JUMP_TO_ACTION to snapshot without it
    patchState(state, { count: 2, selectedId: 'item-2' });
    TestBed.tick();
    expect(mock.send).toHaveBeenCalledTimes(2);
    expect(state.selectedId()).toBe('item-2');

    mock.emit({
      type: 'DISPATCH',
      payload: { type: 'JUMP_TO_ACTION' },
      state: JSON.stringify({ count: 2 }),
    });
    TestBed.tick();
    expect(state()).toEqual({ count: 2 });
    expect(Object.keys(state())).toEqual(['count']);
    expect('selectedId' in state()).toBe(false);
    expect(state.selectedId()).toBeUndefined();
    expect(mock.send).toHaveBeenCalledTimes(2);

    // Malformed or non-plain-object payloads leave current state untouched
    for (const invalidState of [undefined, '{bad', 'null', '"text"', '42', '[1,2]']) {
      mock.emit({
        type: 'DISPATCH',
        payload: { type: 'JUMP_TO_STATE' },
        state: invalidState,
      });
    }
    TestBed.tick();
    expect(state()).toEqual({ count: 2 });
    expect(Object.keys(state())).toEqual(['count']);
    expect(mock.send).toHaveBeenCalledTimes(2);
  });

  it('removes dynamic keys on ROLLBACK and RESET and re-initializes DevTools cleanly', () => {
    const mock = createMockDevtools();
    setGlobalDevtools(mock.extension);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const state = signalState<Record<string, number>>({ base: 1 });

    TestBed.runInInjectionContext(() =>
      withDevtools(state, { name: 'DynamicKeyStore', actionName: 'Update' }),
    );

    patchState(state, { addedA: 2, addedB: 3 });
    TestBed.tick();
    expect(mock.send).toHaveBeenCalledTimes(1);
    expect(Object.keys(state())).toEqual(['base', 'addedA', 'addedB']);

    // ROLLBACK to snapshot containing only base and addedA removes addedB
    mock.emit({
      type: 'DISPATCH',
      payload: { type: 'ROLLBACK' },
      state: JSON.stringify({ base: 1, addedA: 2 }),
    });
    TestBed.tick();
    expect(state()).toEqual({ base: 1, addedA: 2 });
    expect(Object.keys(state())).toEqual(['base', 'addedA']);
    expect('addedB' in state()).toBe(false);
    expect(mock.init).toHaveBeenLastCalledWith({ base: 1, addedA: 2 });
    expect(mock.send).toHaveBeenCalledTimes(1);

    // Malformed ROLLBACK payload is a safe no-op
    const initCallsBeforeInvalidRollback = mock.init.mock.calls.length;
    mock.emit({
      type: 'DISPATCH',
      payload: { type: 'ROLLBACK' },
      state: 'null',
    });
    TestBed.tick();
    expect(state()).toEqual({ base: 1, addedA: 2 });
    expect(mock.init).toHaveBeenCalledTimes(initCallsBeforeInvalidRollback);

    // RESET restores exact initialState key set and re-initializes DevTools cleanly
    mock.emit({ type: 'DISPATCH', payload: { type: 'RESET' } });
    TestBed.tick();
    expect(state()).toEqual({ base: 1 });
    expect(Object.keys(state())).toEqual(['base']);
    expect('addedA' in state()).toBe(false);
    expect('addedB' in state()).toBe(false);
    expect(mock.init).toHaveBeenLastCalledWith({ base: 1 });
    expect(mock.send).toHaveBeenCalledTimes(1);
  });

  it('cleans up effect and DevTools subscription on destroy() and DestroyRef', () => {
    const mock = createMockDevtools();
    setGlobalDevtools(mock.extension);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const state = signalState({ count: 0 });
    const ref = TestBed.runInInjectionContext(() => withDevtools(state, { name: 'ManualDestroy' }));

    ref.destroy();
    ref.destroy(); // idempotent
    expect(mock.unsubscribe).toHaveBeenCalledTimes(1);

    // Subsequent state changes and DevTools messages are ignored
    patchState(state, { count: 10 });
    TestBed.tick();
    expect(mock.send).not.toHaveBeenCalled();

    ref.send('ignored');
    expect(mock.send).not.toHaveBeenCalled();

    mock.emit({
      type: 'DISPATCH',
      payload: { type: 'JUMP_TO_STATE' },
      state: JSON.stringify({ count: 99 }),
    });
    expect(state.count()).toBe(10);

    // Automatic cleanup via explicit child EnvironmentInjector DestroyRef (using connection.unsubscribe fallback)
    const mock2 = createMockDevtools(true);
    setGlobalDevtools(mock2.extension);

    const parent = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parent);
    const state2 = signalState({ count: 0 });

    withDevtools(state2, { name: 'AutoDestroy', injector: childInjector });

    childInjector.destroy();
    expect(mock2.unsubscribe).toHaveBeenCalledTimes(1);

    patchState(state2, { count: 5 });
    TestBed.tick();
    expect(mock2.send).not.toHaveBeenCalled();
  });
});
