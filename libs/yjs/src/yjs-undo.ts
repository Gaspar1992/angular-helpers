import {
  DestroyRef,
  effect,
  inject,
  PLATFORM_ID,
  signal,
  untracked,
  type Signal,
} from '@angular/core';
import * as Y from 'yjs';

const DEFAULT_CAPTURE_TIMEOUT_MS = 500;

export type YjsUndoScope = Y.AbstractType<any> | Array<Y.AbstractType<any>>;
export type YjsUndoReactiveInput<T> = T | Signal<T> | (() => T);

export interface YjsUndoOptions {
  /** Specify transaction origins to track for undo/redo */
  trackedOrigins?: Set<any>;
  /** Specify transaction origins to ignore */
  ignoredOrigins?: Set<any>;
  /** Capture timeout in milliseconds (default: 500) */
  captureTimeout?: number;
}

export interface YjsUndoRef<TManager extends Y.UndoManager | null = Y.UndoManager | null> {
  /** Signal indicating whether an undo operation is available */
  readonly canUndo: Signal<boolean>;
  /** Signal indicating whether a redo operation is available */
  readonly canRedo: Signal<boolean>;
  /** Signal indicating whether undo history batching is currently paused */
  readonly isPaused: Signal<boolean>;
  /** Reactive signal holding the current active Y.UndoManager instance, or null */
  readonly undoManagerSignal: Signal<Y.UndoManager | null>;
  /** The underlying Y.UndoManager instance (or null when scope is nullish or during SSR) */
  readonly undoManager: TManager;
  /** Perform undo operation */
  undo(): void;
  /** Perform redo operation */
  redo(): void;
  /** Clear both undo and redo stacks */
  clear(): void;
  /** Stop capturing current stack item */
  stopCapturing(): void;
  /** Pause undo stack splitting so subsequent mutations merge into a single undo entry until resume() */
  pause(): void;
  /** Resume normal undo stack capturing and finalize the paused batch */
  resume(): void;
}

function resolveInput<T>(input: YjsUndoReactiveInput<T>): T {
  return typeof input === 'function' ? (input as () => T)() : input;
}

function isSameScope(
  a: YjsUndoScope | null | undefined,
  b: YjsUndoScope | null | undefined,
): boolean {
  if (a === b) {
    return true;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) {
      return false;
    }
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) {
        return false;
      }
    }
    return true;
  }
  return false;
}

function isEmptyScope(scope: YjsUndoScope | null | undefined): scope is null | undefined {
  return !scope || (Array.isArray(scope) && scope.length === 0);
}

/**
 * Creates a reactive Angular adapter for Yjs UndoManager.
 * Exposes canUndo, canRedo, isPaused, and undoManagerSignal for binding undo/redo UI actions.
 * Supports static types or reactive Signals/getters for room switching, plus pause()/resume() batching.
 * SSR-safe: returns an inert ref when running on the server.
 *
 * @param typeScope The Yjs type, array of types, or reactive Signal/getter resolving to them
 * @param options Optional UndoManager configuration options
 */
export function injectYjsUndoManager(
  typeScope: YjsUndoScope,
  options?: YjsUndoOptions,
): YjsUndoRef<Y.UndoManager>;
export function injectYjsUndoManager(
  typeScope: YjsUndoReactiveInput<YjsUndoScope | null | undefined>,
  options?: YjsUndoOptions,
): YjsUndoRef<Y.UndoManager | null>;
export function injectYjsUndoManager(
  typeScope: YjsUndoReactiveInput<YjsUndoScope | null | undefined>,
  options?: YjsUndoOptions,
): YjsUndoRef<Y.UndoManager | null> {
  const destroyRef = inject(DestroyRef);
  const platformId = inject(PLATFORM_ID, { optional: true });
  const isBrowser = platformId !== null ? platformId === 'browser' : typeof window !== 'undefined';

  if (!isBrowser) {
    const canUndoSig = signal<boolean>(false);
    const canRedoSig = signal<boolean>(false);
    const isPausedSig = signal<boolean>(false);
    const undoManagerSig = signal<Y.UndoManager | null>(null);

    return {
      canUndo: canUndoSig.asReadonly(),
      canRedo: canRedoSig.asReadonly(),
      isPaused: isPausedSig.asReadonly(),
      undoManagerSignal: undoManagerSig.asReadonly(),
      undoManager: null,
      undo() {},
      redo() {},
      clear() {},
      stopCapturing() {},
      pause() {},
      resume() {},
    };
  }

  const baseCaptureTimeout = options?.captureTimeout ?? DEFAULT_CAPTURE_TIMEOUT_MS;

  const canUndoSig = signal<boolean>(false);
  const canRedoSig = signal<boolean>(false);
  const isPausedSig = signal<boolean>(false);
  const undoManagerSig = signal<Y.UndoManager | null>(null);

  let currentManager: Y.UndoManager | null = null;
  let currentScope: YjsUndoScope | null | undefined = undefined;
  let hasInitialized = false;

  const syncState = () => {
    canUndoSig.set(currentManager ? currentManager.canUndo() : false);
    canRedoSig.set(currentManager ? currentManager.canRedo() : false);
  };

  const handleStackChange = () => {
    syncState();
  };

  const teardownManager = () => {
    isPausedSig.set(false);
    if (currentManager) {
      const managerToDestroy = currentManager;
      currentManager = null;
      undoManagerSig.set(null);
      managerToDestroy.off('stack-item-added', handleStackChange);
      managerToDestroy.off('stack-item-popped', handleStackChange);
      managerToDestroy.off('stack-cleared', handleStackChange);
      managerToDestroy.destroy();
    }
    canUndoSig.set(false);
    canRedoSig.set(false);
  };

  const reconcile = (nextScope: YjsUndoScope | null | undefined) => {
    const normalized = isEmptyScope(nextScope) ? null : nextScope;
    if (hasInitialized && isSameScope(normalized, currentScope)) {
      return;
    }

    teardownManager();
    currentScope = normalized;
    hasInitialized = true;

    if (!normalized) {
      return;
    }

    const trackedOrigins = options?.trackedOrigins
      ? new Set<any>(options.trackedOrigins)
      : new Set<any>([null, undefined, 'yjs-signal', 'yjs-text-directive']);

    const manager = new Y.UndoManager(normalized, {
      trackedOrigins,
      captureTimeout: options?.captureTimeout,
    });

    if (options?.ignoredOrigins) {
      for (const origin of options.ignoredOrigins) {
        manager.trackedOrigins.delete(origin);
      }
    }

    currentManager = manager;
    undoManagerSig.set(manager);
    syncState();

    manager.on('stack-item-added', handleStackChange);
    manager.on('stack-item-popped', handleStackChange);
    manager.on('stack-cleared', handleStackChange);
  };

  reconcile(resolveInput(typeScope));

  if (typeof typeScope === 'function') {
    effect(() => {
      const nextScope = resolveInput(typeScope);
      untracked(() => {
        reconcile(nextScope);
      });
    });
  }

  destroyRef.onDestroy(() => {
    teardownManager();
  });

  return {
    canUndo: canUndoSig.asReadonly(),
    canRedo: canRedoSig.asReadonly(),
    isPaused: isPausedSig.asReadonly(),
    undoManagerSignal: undoManagerSig.asReadonly(),
    get undoManager(): Y.UndoManager | null {
      return currentManager;
    },
    undo() {
      if (!currentManager) {
        return;
      }
      currentManager.undo();
      syncState();
    },
    redo() {
      if (!currentManager) {
        return;
      }
      currentManager.redo();
      syncState();
    },
    clear() {
      if (!currentManager) {
        return;
      }
      currentManager.clear();
      syncState();
    },
    stopCapturing() {
      currentManager?.stopCapturing();
    },
    pause() {
      if (!currentManager || isPausedSig()) {
        return;
      }
      currentManager.stopCapturing();
      currentManager.captureTimeout = Number.POSITIVE_INFINITY;
      isPausedSig.set(true);
    },
    resume() {
      if (!currentManager || !isPausedSig()) {
        return;
      }
      currentManager.captureTimeout = baseCaptureTimeout;
      currentManager.stopCapturing();
      isPausedSig.set(false);
    },
  };
}
