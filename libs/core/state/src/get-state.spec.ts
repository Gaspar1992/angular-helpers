import { computed, effect, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { getState, patchState, signalState } from './index';

describe('getState', () => {
  it('returns the current state snapshot with full type inference', () => {
    const state = signalState({ count: 0, user: { name: 'Ada' } });

    const initial = getState(state);
    expect(initial).toEqual({ count: 0, user: { name: 'Ada' } });
    expectTypeOf(initial).toEqualTypeOf<{ count: number; user: { name: string } }>();

    patchState(state, { count: 42 });
    expect(getState(state)).toEqual({ count: 42, user: { name: 'Ada' } });
  });

  it('does not track reactive dependencies inside computed()', () => {
    const state = signalState({ count: 1 });
    const trigger = signal(0);
    let computations = 0;

    const derived = computed(() => {
      computations++;
      const t = trigger();
      return `${t}:${getState(state).count}`;
    });

    expect(derived()).toBe('0:1');
    expect(computations).toBe(1);

    // Updating state alone does not invalidate the computed signal
    patchState(state, { count: 2 });
    expect(derived()).toBe('0:1');
    expect(computations).toBe(1);

    // Updating the tracked trigger reads the latest untracked snapshot
    trigger.set(1);
    expect(derived()).toBe('1:2');
    expect(computations).toBe(2);
  });

  it('does not track reactive dependencies inside effect()', () => {
    TestBed.configureTestingModule({});

    const state = signalState({ count: 0 });
    const trigger = signal(0);
    const seen: string[] = [];

    TestBed.runInInjectionContext(() => {
      effect(() => {
        seen.push(`${trigger()}:${getState(state).count}`);
      });
    });

    TestBed.tick();
    expect(seen).toEqual(['0:0']);

    patchState(state, { count: 5 });
    TestBed.tick();
    expect(seen).toEqual(['0:0']);

    trigger.set(1);
    TestBed.tick();
    expect(seen).toEqual(['0:0', '1:5']);
  });
});
