import { computed, effect, isSignal, type Signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { type DeepSignal, patchState, signalState, STATE_SOURCE } from './index';

interface UserProfile {
  firstName: string;
  lastName: string;
  address: {
    city: string;
    zip: string;
  };
}

interface AppState {
  user: UserProfile;
  tags: string[];
  createdAt: Date;
  count: number;
  metadata?: {
    version: number;
  };
}

describe('signalState', () => {
  it('exposes root and deeply nested readonly signals for plain objects', () => {
    const state = signalState({
      user: {
        name: 'Ada',
        address: {
          city: 'London',
          zip: 'SW1A',
        },
      },
      count: 0,
    });

    expect(isSignal(state)).toBe(true);
    expect(isSignal(state.user)).toBe(true);
    expect(isSignal(state.user.name)).toBe(true);
    expect(isSignal(state.user.address)).toBe(true);
    expect(isSignal(state.user.address.city)).toBe(true);
    expect(isSignal(state.count)).toBe(true);

    expect(state()).toEqual({
      user: { name: 'Ada', address: { city: 'London', zip: 'SW1A' } },
      count: 0,
    });
    expect(state.user.name()).toBe('Ada');
    expect(state.user.address.city()).toBe('London');
    expect(state.count()).toBe(0);

    // State is readonly: .set and .update are not exposed directly
    expect('set' in state).toBe(false);
    expect('update' in state).toBe(false);
    expect(STATE_SOURCE in state).toBe(true);
    expect('user' in state).toBe(true);
    expect('name' in state.user).toBe(true);
    expect('nonExistent' in state).toBe(false);
  });

  it('maintains referential stability for cached nested signals', () => {
    const state = signalState({ nested: { value: 1 }, other: 'a' });

    expect(state.nested).toBe(state.nested);
    expect(state.nested.value).toBe(state.nested.value);
    expect(state.other).toBe(state.other);
  });

  it('tracks fine-grained nested signal reactivity without re-triggering unrelated siblings', () => {
    const state = signalState({
      user: { name: 'Ada', role: 'admin' },
      count: 0,
    });

    let nameRuns = 0;
    let countRuns = 0;

    const upperName = computed(() => {
      nameRuns++;
      return state.user.name().toUpperCase();
    });
    const doubledCount = computed(() => {
      countRuns++;
      return state.count() * 2;
    });

    expect(upperName()).toBe('ADA');
    expect(doubledCount()).toBe(0);
    expect(nameRuns).toBe(1);
    expect(countRuns).toBe(1);

    // Updating count should not recompute upperName
    patchState(state, { count: 5 });
    expect(doubledCount()).toBe(10);
    expect(upperName()).toBe('ADA');
    expect(countRuns).toBe(2);
    expect(nameRuns).toBe(1);

    // Updating user with same name but different role should not recompute upperName
    patchState(state, (s) => ({ user: { ...s.user, role: 'owner' } }));
    expect(upperName()).toBe('ADA');
    expect(nameRuns).toBe(1);

    // Updating user.name recomputes upperName but not doubledCount
    patchState(state, (s) => ({ user: { ...s.user, name: 'Grace' } }));
    expect(upperName()).toBe('GRACE');
    expect(doubledCount()).toBe(10);
    expect(nameRuns).toBe(2);
    expect(countRuns).toBe(2);
  });

  it('notifies Angular effects reactively on nested updates', () => {
    TestBed.configureTestingModule({});

    const observed: string[] = [];
    const state = signalState({ filter: { query: 'init' } });

    TestBed.runInInjectionContext(() => {
      effect(() => {
        observed.push(state.filter.query());
      });
    });

    TestBed.flushEffects();
    expect(observed).toEqual(['init']);

    patchState(state, { filter: { query: 'angular' } });
    TestBed.flushEffects();
    expect(observed).toEqual(['init', 'angular']);
  });

  it('supports properties named "name" and "length" that collide with Function properties', () => {
    const state = signalState({ name: 'Widget', length: 42 });

    expect(state.name()).toBe('Widget');
    expect(state.length()).toBe(42);

    patchState(state, { name: 'Gadget', length: 99 });
    expect(state.name()).toBe('Gadget');
    expect(state.length()).toBe(99);
  });

  it('treats arrays, Dates, Maps, Sets, RegExps, null, and undefined as leaf signals', () => {
    const createdAt = new Date('2026-01-01T00:00:00Z');
    const pattern = /abc/g;
    const map = new Map([['a', 1]]);
    const set = new Set(['x']);

    const state = signalState({
      items: [1, 2, 3],
      createdAt,
      pattern,
      map,
      set,
      nullable: null as string | null,
      optional: undefined as number | undefined,
    });

    expect(state.items()).toEqual([1, 2, 3]);
    expect(state.createdAt()).toBe(createdAt);
    expect(state.pattern()).toBe(pattern);
    expect(state.map()).toBe(map);
    expect(state.set()).toBe(set);
    expect(state.nullable()).toBeNull();
    expect(state.optional()).toBeUndefined();
  });

  it('supports null-prototype plain objects and handles parent becoming non-plain safely', () => {
    const nullProto = Object.create(null) as { key: string };
    nullProto.key = 'val';

    const state = signalState<{ nested: { key: string } | null }>({
      nested: nullProto,
    });

    const nestedSig = state.nested as DeepSignal<{ key: string }>;
    expect(nestedSig.key()).toBe('val');

    // If parent transitions to null at runtime, nested child signal safely returns undefined
    patchState(state, { nested: null });
    expect(nestedSig.key()).toBeUndefined();
  });

  it('preserves strict TypeScript inference for interfaces and type literals', () => {
    const state = signalState<AppState>({
      user: {
        firstName: 'Ada',
        lastName: 'Lovelace',
        address: { city: 'London', zip: 'SW1A' },
      },
      tags: ['math'],
      createdAt: new Date(),
      count: 1,
      metadata: { version: 2 },
    });

    expectTypeOf(state()).toEqualTypeOf<AppState>();
    expectTypeOf(state.user).toEqualTypeOf<DeepSignal<UserProfile>>();
    expectTypeOf(state.user.firstName).toEqualTypeOf<Signal<string>>();
    expectTypeOf(state.user.address.city).toEqualTypeOf<Signal<string>>();
    expectTypeOf(state.tags).toEqualTypeOf<Signal<string[]>>();
    expectTypeOf(state.createdAt).toEqualTypeOf<Signal<Date>>();
    expectTypeOf(state.count).toEqualTypeOf<Signal<number>>();
    expectTypeOf(state.metadata).toEqualTypeOf<Signal<{ version: number } | undefined>>();
  });
});
