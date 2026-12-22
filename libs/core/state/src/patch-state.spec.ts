import { effect } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { patchState, signalState } from './index';

describe('patchState', () => {
  it('applies partial object updates immutably', () => {
    const initial = { query: '', page: 1, sort: 'asc' as 'asc' | 'desc' };
    const state = signalState(initial);

    patchState(state, { query: 'signals', page: 2 });

    expect(state()).toEqual({ query: 'signals', page: 2, sort: 'asc' });
    // Original object reference is not mutated
    expect(initial).toEqual({ query: '', page: 1, sort: 'asc' });
    expect(state()).not.toBe(initial);
  });

  it('applies updater functions using the latest state', () => {
    const state = signalState({ count: 10, history: [10] });

    patchState(state, (current) => ({
      count: current.count + 5,
      history: [...current.history, current.count + 5],
    }));

    expect(state.count()).toBe(15);
    expect(state.history()).toEqual([10, 15]);
  });

  it('applies multiple updaters sequentially and atomically in a single signal notification', () => {
    TestBed.configureTestingModule({});

    const state = signalState({ firstName: 'Ada', lastName: 'Byron', version: 0 });
    const snapshots: string[] = [];

    TestBed.runInInjectionContext(() => {
      effect(() => {
        snapshots.push(`${state.firstName()} ${state.lastName()} (v${state.version()})`);
      });
    });

    TestBed.flushEffects();
    expect(snapshots).toEqual(['Ada Byron (v0)']);

    patchState(
      state,
      { lastName: 'Lovelace' },
      (s) => ({ version: s.version + 1 }),
      (s) => ({ version: s.version + 1 }),
    );

    TestBed.flushEffects();
    expect(snapshots).toEqual(['Ada Byron (v0)', 'Ada Lovelace (v2)']);
  });

  it('is a no-op when called with no updaters or unchanged property values', () => {
    const state = signalState({ count: 1, label: 'same' });
    const before = state();

    patchState(state);
    expect(state()).toBe(before);

    patchState(state, { count: 1, label: 'same' });
    expect(state()).toBe(before);

    patchState(state, () => ({ count: 1 }));
    expect(state()).toBe(before);
  });

  it('handles adding optional keys that were not originally present', () => {
    const state = signalState<{ name: string; nickname?: string }>({ name: 'Ada' });
    const before = state();

    patchState(state, { nickname: undefined });
    expect(state()).not.toBe(before);
    expect('nickname' in state()).toBe(true);
  });

  it('ignores nullish partial values returned at runtime without throwing', () => {
    const state = signalState({ count: 1 });
    const before = state();

    patchState(state, undefined as unknown as Partial<{ count: number }>, { count: 2 });
    expect(state()).not.toBe(before);
    expect(state.count()).toBe(2);
  });
});
