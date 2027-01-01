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
  /**
   * Clone snapshots when recording and restoring history entries (`true` uses `structuredClone`,
   * or provide a custom clone function; default: `false`).
   */
  clone?: boolean | ((value: T) => T);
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
  /** Whether history changes are currently being tracked. */
  readonly isTracking: Signal<boolean>;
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
  /** Pauses history tracking while still allowing writes to update the underlying signal. */
  pause(): void;
  /**
   * Resumes history tracking. When `commit` is `true`, records accumulated changes since
   * pausing as a single undo entry; otherwise syncs the tracked baseline without recording.
   */
  resume(commit?: boolean): void;
  /** Manually records a single history transition if the current value differs from the last tracked value. */
  commit(): void;
  /**
   * Pauses tracking while executing `fn`, then commits all mutations as a single history entry
   * on outer exit unless `cancel()` is called or `fn` throws. Supports nesting.
   */
  batch(fn: (cancel: () => void) => void): void;
}

function pushBounded<T>(stack: readonly T[], item: T, maxSize: number): readonly T[] {
  if (maxSize <= 0) {
    return [];
  }
  const start = stack.length >= maxSize ? stack.length - maxSize + 1 : 0;
  return [...stack.slice(start), item];
}

function resolveClone<T>(clone?: boolean | ((value: T) => T)): (value: T) => T {
  if (typeof clone === 'function') {
    return clone;
  }
  if (clone === true) {
    return (value: T) => structuredClone(value);
  }
  return (value: T) => value;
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
  const cloneValue = resolveClone(options?.clone);

  const undoStack = signal<readonly T[]>([]);
  const redoStack = signal<readonly T[]>([]);
  const tracking = signal(true);

  const undoSize = computed(() => undoStack().length);
  const redoSize = computed(() => redoStack().length);
  const canUndo = computed(() => undoStack().length > 0);
  const canRedo = computed(() => redoStack().length > 0);

  let lastSourceValue = source();
  let lastSnapshot = cloneValue(lastSourceValue);
  let batchDepth = 0;
  let batchCanceled = false;
  let batchWasTracking = false;

  const syncTrackedValue = (value: T): void => {
    lastSourceValue = value;
    lastSnapshot = cloneValue(value);
  };

  const recordTransition = (previousSnapshot: T, nextSourceValue: T): void => {
    undoStack.update((stack) => pushBounded(stack, cloneValue(previousSnapshot), maxSize));
    redoStack.set([]);
    syncTrackedValue(nextSourceValue);
  };

  if (platform.isBrowser) {
    executeInContext(() => {
      effect(
        () => {
          const currentValue = source();
          if (!tracking()) {
            return;
          }
          if (equal(currentValue, lastSourceValue)) {
            return;
          }
          recordTransition(lastSnapshot, currentValue);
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
    if (tracking()) {
      const previousSnapshot = equal(currentValue, lastSourceValue) ? lastSnapshot : currentValue;
      recordTransition(previousSnapshot, nextValue);
    }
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
    redoStack.update((redoItems) => pushBounded(redoItems, cloneValue(currentValue), maxSize));
    const restoredValue = cloneValue(previousValue);
    lastSourceValue = restoredValue;
    lastSnapshot = previousValue;
    source.set(restoredValue);
  };

  const redo = (): void => {
    const stack = redoStack();
    if (stack.length === 0) {
      return;
    }

    const nextValue = stack[stack.length - 1];
    const currentValue = source();

    redoStack.set(stack.slice(0, -1));
    undoStack.update((undoItems) => pushBounded(undoItems, cloneValue(currentValue), maxSize));
    const restoredValue = cloneValue(nextValue);
    lastSourceValue = restoredValue;
    lastSnapshot = nextValue;
    source.set(restoredValue);
  };

  const clear = (): void => {
    undoStack.set([]);
    redoStack.set([]);
    syncTrackedValue(source());
  };

  const commit = (): void => {
    const currentValue = source();
    if (equal(currentValue, lastSourceValue)) {
      return;
    }
    recordTransition(lastSnapshot, currentValue);
  };

  const pause = (): void => {
    if (!tracking()) {
      return;
    }
    tracking.set(false);
  };

  const resume = (shouldCommit = false): void => {
    if (tracking()) {
      return;
    }
    if (shouldCommit) {
      commit();
    } else {
      syncTrackedValue(source());
    }
    tracking.set(true);
  };

  const batch = (fn: (cancel: () => void) => void): void => {
    const isOuterBatch = batchDepth === 0;
    if (isOuterBatch) {
      batchWasTracking = tracking();
      batchCanceled = false;
      if (batchWasTracking) {
        tracking.set(false);
      }
    }

    batchDepth += 1;
    let threw = false;

    const cancel = (): void => {
      batchCanceled = true;
    };

    try {
      fn(cancel);
    } catch (error) {
      threw = true;
      throw error;
    } finally {
      batchDepth -= 1;
      if (isOuterBatch) {
        if (threw || batchCanceled) {
          if (batchWasTracking) {
            syncTrackedValue(source());
            tracking.set(true);
          }
        } else {
          commit();
          if (batchWasTracking) {
            tracking.set(true);
          }
        }
        batchCanceled = false;
        batchWasTracking = false;
      }
    }
  };

  return {
    value: source.asReadonly(),
    canUndo,
    canRedo,
    undoSize,
    redoSize,
    isTracking: tracking.asReadonly(),
    set,
    update,
    undo,
    redo,
    clear,
    pause,
    resume,
    commit,
    batch,
  };
}
