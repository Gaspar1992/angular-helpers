import { computed, signal, type Signal } from '@angular/core';
import { describe, it, expect, vi } from 'vitest';
import { previousSignal } from './previous-signal';

describe('previousSignal', () => {
  it('returns undefined initially and tracks previous values on change', () => {
    const count = signal(1);
    const prev: Signal<number | undefined> = previousSignal(count);

    expect(prev()).toBeUndefined();

    count.set(2);
    expect(prev()).toBe(1);

    count.set(5);
    expect(prev()).toBe(2);
  });

  it('returns non-undefined Signal<T> when initialValue is provided', () => {
    const count = signal(1);
    // Explicitly typed as Signal<number> (no undefined)
    const prev: Signal<number> = previousSignal(count, { initialValue: 0 });

    expect(prev()).toBe(0);

    count.set(2);
    expect(prev()).toBe(1);

    count.set(5);
    expect(prev()).toBe(2);
  });

  it('respects custom equal comparator and ignores equal consecutive updates', () => {
    const item = signal({ id: 1, label: 'a' });
    const prev = previousSignal(item, {
      equal: (a, b) => a.id === b.id,
    });

    const consumer = vi.fn(() => prev()?.id);
    const derived = computed(consumer);

    expect(derived()).toBeUndefined();
    expect(consumer).toHaveBeenCalledTimes(1);

    // Same id -> ignored, previous remains undefined
    item.set({ id: 1, label: 'a-updated' });
    expect(derived()).toBeUndefined();
    expect(consumer).toHaveBeenCalledTimes(1);

    // Different id -> previous becomes { id: 1, label: 'a' }
    item.set({ id: 2, label: 'b' });
    expect(prev()).toEqual({ id: 1, label: 'a' });
    expect(derived()).toBe(1);
    expect(consumer).toHaveBeenCalledTimes(2);

    // Another equal update on id: 2 -> previous stays id: 1
    item.set({ id: 2, label: 'b-updated' });
    expect(prev()).toEqual({ id: 1, label: 'a' });

    // Switch back to id: 1 -> previous becomes id: 2
    item.set({ id: 1, label: 'a-again' });
    expect(prev()).toEqual({ id: 2, label: 'b' });
    expect(derived()).toBe(2);
    expect(consumer).toHaveBeenCalledTimes(3);
  });
});
