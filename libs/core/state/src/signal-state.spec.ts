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

  it('returns cached reactive computed signals for omitted optional keys', () => {
    interface ProfileState {
      id: number;
      nickname?: string;
      metadata?: { version: number };
    }

    const state = signalState<ProfileState>({ id: 1 });

    // Omitted optional keys return cached signals initially holding undefined
    expect(isSignal(state.nickname)).toBe(true);
    expect(isSignal(state.metadata)).toBe(true);
    expect(state.nickname).toBe(state.nickname);
    expect(state.metadata).toBe(state.metadata);
    expect(state.nickname()).toBeUndefined();
    expect(state.metadata()).toBeUndefined();

    // Computed signals depending on omitted optional keys update reactively
    let nicknameRuns = 0;
    const upperNickname = computed(() => {
      nicknameRuns++;
      return state.nickname()?.toUpperCase();
    });
    const metaVersion = computed(() => state.metadata()?.version ?? 0);

    expect(upperNickname()).toBeUndefined();
    expect(metaVersion()).toBe(0);
    expect(nicknameRuns).toBe(1);

    patchState(state, { nickname: 'Ada', metadata: { version: 3 } });
    expect(state.nickname()).toBe('Ada');
    expect(state.metadata()).toEqual({ version: 3 });
    expect(upperNickname()).toBe('ADA');
    expect(metaVersion()).toBe(3);
    expect(nicknameRuns).toBe(2);

    expectTypeOf(state.nickname).toEqualTypeOf<Signal<string | undefined>>();
    expectTypeOf(state.metadata).toEqualTypeOf<Signal<{ version: number } | undefined>>();
  });

  it('does not leak Function.prototype properties for omitted optional keys named "name" or "length"', () => {
    interface NamedItemState {
      id: number;
      name?: string;
      length?: number;
    }

    const state = signalState<NamedItemState>({ id: 1 });

    expect(isSignal(state.name)).toBe(true);
    expect(isSignal(state.length)).toBe(true);
    expect(state.name()).toBeUndefined();
    expect(state.length()).toBeUndefined();

    const label = computed(() => `${state.name() ?? 'unnamed'}:${state.length() ?? 0}`);
    expect(label()).toBe('unnamed:0');

    patchState(state, { name: 'Widget', length: 12 });
    expect(state.name()).toBe('Widget');
    expect(state.length()).toBe(12);
    expect(label()).toBe('Widget:12');
  });

  it('preserves reserved protocol keys and stays non-thenable in async functions', async () => {
    const state = signalState({ count: 1 });

    expect((state as unknown as Record<string, unknown>)['then']).toBeUndefined();
    expect(typeof state.toString).toBe('function');

    const getStateAsync = async () => state;
    const resolved = await getStateAsync();
    expect(resolved).toBe(state);
    expect(resolved.count()).toBe(1);

    // If a reserved key is an own state property, it resolves as a child signal
    const shadowed = signalState({ toString: 'custom-value' });
    expect(isSignal(shadowed.toString)).toBe(true);
    expect(shadowed.toString()).toBe('custom-value');
  });

  it('enumerates state keys accurately via Object.keys, for..in, Object.entries, and spread', () => {
    interface EnumState {
      user: { name: string; role: string };
      count: number;
      nickname?: string;
    }

    const state = signalState<EnumState>({
      user: { name: 'Ada', role: 'admin' },
      count: 1,
    });

    expect(Object.keys(state)).toEqual(['user', 'count']);
    expect(Object.keys(state.user)).toEqual(['name', 'role']);

    const forInKeys: string[] = [];
    for (const key in state) {
      forInKeys.push(key);
    }
    expect(forInKeys).toEqual(['user', 'count']);

    const spread = { ...state };
    expect(Object.keys(spread)).toEqual(['user', 'count']);
    expect(spread.user).toBe(state.user);
    expect(spread.count).toBe(state.count);

    const nestedSpread = { ...state.user };
    expect(Object.keys(nestedSpread)).toEqual(['name', 'role']);
    expect(nestedSpread.name).toBe(state.user.name);

    const entries = Object.entries(state);
    expect(entries.map(([k]) => k)).toEqual(['user', 'count']);
    expect(entries[1][1]).toBe(state.count);

    // Non-state signal properties like toString are not enumerable
    const toStringDesc = Object.getOwnPropertyDescriptor(state, 'toString');
    expect(toStringDesc?.enumerable ?? false).toBe(false);
    expect(Object.keys(state)).not.toContain('toString');

    const countDesc = Object.getOwnPropertyDescriptor(state, 'count');
    expect(countDesc?.enumerable).toBe(true);
    expect(countDesc?.configurable).toBe(true);

    // Dynamically patched optional keys appear in enumeration
    patchState(state, { nickname: 'Lovelace' });
    expect(Object.keys(state)).toEqual(['user', 'count', 'nickname']);
  });
});
