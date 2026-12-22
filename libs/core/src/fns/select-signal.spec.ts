import { computed, signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { selectSignal } from './select-signal';

describe('selectSignal', () => {
  it('should derive a memoized slice from a single signal', () => {
    const user = signal({ id: 1, name: 'Ada', role: 'admin' });
    const name = selectSignal(user, (u) => u.name);

    expect(name()).toBe('Ada');

    user.set({ id: 1, name: 'Ada', role: 'editor' });
    expect(name()).toBe('Ada');

    user.set({ id: 1, name: 'Grace', role: 'editor' });
    expect(name()).toBe('Grace');
  });

  it('should respect custom equal comparator to suppress redundant downstream recomputations', () => {
    const state = signal({ items: ['a', 'b'], version: 1 });
    const itemsCopy = selectSignal(state, (s) => [...s.items], {
      equal: (a, b) => a.length === b.length && a.every((item, idx) => item === b[idx]),
    });

    const consumer = vi.fn(() => itemsCopy().join(','));
    const derived = computed(consumer);

    expect(derived()).toBe('a,b');
    expect(consumer).toHaveBeenCalledTimes(1);

    // Version changed, items identical -> equal returns true -> consumer does NOT recompute
    state.set({ items: ['a', 'b'], version: 2 });
    expect(derived()).toBe('a,b');
    expect(consumer).toHaveBeenCalledTimes(1);

    // Items changed -> consumer recomputes
    state.set({ items: ['a', 'b', 'c'], version: 3 });
    expect(derived()).toBe('a,b,c');
    expect(consumer).toHaveBeenCalledTimes(2);
  });

  it('should derive a memoized slice from multiple signals with strict tuple typing', () => {
    const firstName = signal('Ada');
    const lastName = signal('Lovelace');
    const age = signal(36);

    const summary = selectSignal(
      [firstName, lastName, age],
      (first, last, years) => `${first} ${last} (${years})`,
    );

    expect(summary()).toBe('Ada Lovelace (36)');

    firstName.set('Augusta');
    expect(summary()).toBe('Augusta Lovelace (36)');

    age.set(37);
    expect(summary()).toBe('Augusta Lovelace (37)');
  });

  it('should support custom equal comparator with multiple source signals', () => {
    const a = signal(1);
    const b = signal(2);

    const parity = selectSignal([a, b], (x, y) => ({ sum: x + y, even: (x + y) % 2 === 0 }), {
      equal: (prev, next) => prev.even === next.even,
    });

    const consumer = vi.fn(() => parity().even);
    const isEven = computed(consumer);

    expect(isEven()).toBe(false);
    expect(consumer).toHaveBeenCalledTimes(1);

    // 2 + 3 = 5 (still odd) -> equal returns true
    a.set(2);
    b.set(3);
    expect(isEven()).toBe(false);
    expect(consumer).toHaveBeenCalledTimes(1);

    // 2 + 4 = 6 (now even) -> recomputes
    b.set(4);
    expect(isEven()).toBe(true);
    expect(consumer).toHaveBeenCalledTimes(2);
  });
});
