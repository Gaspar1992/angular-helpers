import {
  assertInInjectionContext,
  computed,
  effect,
  Injector,
  runInInjectionContext,
  type Signal,
  signal,
  type ValueEqualityFn,
  type WritableSignal,
} from '@angular/core';
import { injectPlatform } from '../utils/platform';

const DEFAULT_MAX_HISTORY_SIZE = 100;

export interface HistorySignalOptions<T> {
  /** Maximum number of entries retained in the undo and redo stacks (default: 100). */
  maxSize?: number;
  /** Custom equality comparator to ignore redundant updates (default: `Object.is`). */
  equal?: ValueEqualityFn<T>;
  /** Optional injector used when called outside an injection context. */
  injector?: Injector;
}

export interface HistorySignal<T> {
  /** Readonly view of the underlying signal value. */
  readonly value: Signal<T>;
  /** Whether at least one undo step is available. */
  readonly canUndo: Signal<boolean>;
  /** Whether at least one redo step is available. */
  readonly canRedo: Signal<boolean>;
  /** Current number of entries in the undo stack. */
  readonly undoSize: Signal<number>;
  /** Current number of entries in the redo stack. */
  readonly redoSize: Signal<number>;
  /** Updates the signal value and records the previous value in the undo stack. */
  set(value: T): void;
  /** Updates the signal value via an updater function and records history. */
  update(updateFn: (value: T) => T): void;
  /** Reverts to the most recent value in the undo stack. */
  undo(): void;
  /** Re-applies the most recently undone value from the redo stack. */
  redo(): void;
  /** Clears both undo and redo stacks without altering the current value. */
  clear(): void;
}

function pushBounded<T>(stack: readonly T[], item: T, maxSize: number): readonly T[] {
  if (maxSize <= 0) {
    return [];
  }
  const start = stack.length >= maxSize ? stack.length - maxSize + 1 : 0;
  return [...stack.slice(start), item];
}

/**
 * Wraps a `WritableSignal<T>` with bounded local undo and redo history stacks without
 * requiring external CRDT dependencies.
 *
 * Tracks both direct `set()`/`update()` calls on the returned handle and external writes
 * to `source` via an Angular `effect()` in browser environments.
 */
export function historySignal<T>(
  source: WritableSignal<T>,
  options?: HistorySignalOptions<T>,
): HistorySignal<T> {
  const injector = options?.injector;
  if (!injector) {
    assertInInjectionContext(historySignal);
  }

  const executeInContext = <R>(fn: () => R): R => {
    if (injector) {
      return runInInjectionContext(injector, fn);
    }
    return fn();
  };

  const platform = executeInContext(() => injectPlatform());
  const maxSize = Math.max(0, options?.maxSize ?? DEFAULT_MAX_HISTORY_SIZE);
  const equal = options?.equal ?? Object.is;

  const undoStack = signal<readonly T[]>([]);
  const redoStack = signal<readonly T[]>([]);

  const undoSize = computed(() => undoStack().length);
  const redoSize = computed(() => redoStack().length);
  const canUndo = computed(() => undoStack().length > 0);
  const canRedo = computed(() => redoStack().length > 0);

  let lastTrackedValue = source();

  const recordTransition = (previousValue: T, nextValue: T): void => {
    undoStack.update((stack) => pushBounded(stack, previousValue, maxSize));
    redoStack.set([]);
    lastTrackedValue = nextValue;
  };

  if (platform.isBrowser) {
    executeInContext(() => {
      effect(
        () => {
          const currentValue = source();
          if (equal(currentValue, lastTrackedValue)) {
            return;
          }
          recordTransition(lastTrackedValue, currentValue);
        },
        { injector },
      );
    });
  }

  const set = (nextValue: T): void => {
    const currentValue = source();
    if (equal(nextValue, currentValue)) {
      return;
    }
    recordTransition(currentValue, nextValue);
    source.set(nextValue);
  };

  const update = (updateFn: (value: T) => T): void => {
    set(updateFn(source()));
  };

  const undo = (): void => {
    const stack = undoStack();
    if (stack.length === 0) {
      return;
    }

    const previousValue = stack[stack.length - 1];
    const currentValue = source();

    undoStack.set(stack.slice(0, -1));
    redoStack.update((redoItems) => pushBounded(redoItems, currentValue, maxSize));
    lastTrackedValue = previousValue;
    source.set(previousValue);
  };

  const redo = (): void => {
    const stack = redoStack();
    if (stack.length === 0) {
      return;
    }

    const nextValue = stack[stack.length - 1];
    const currentValue = source();

    redoStack.set(stack.slice(0, -1));
    undoStack.update((undoItems) => pushBounded(undoItems, currentValue, maxSize));
    lastTrackedValue = nextValue;
    source.set(nextValue);
  };

  const clear = (): void => {
    undoStack.set([]);
    redoStack.set([]);
    lastTrackedValue = source();
  };

  return {
    value: source.asReadonly(),
    canUndo,
    canRedo,
    undoSize,
    redoSize,
    set,
    update,
    undo,
    redo,
    clear,
  };
}
