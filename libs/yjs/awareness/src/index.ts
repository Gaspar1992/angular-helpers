import {
  DestroyRef,
  effect,
  inject,
  PLATFORM_ID,
  signal,
  untracked,
  type Signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import type { YjsBatchingMode } from '@angular-helpers/yjs';
import type { Awareness } from 'y-protocols/awareness';

const DEFAULT_THROTTLE_MS = 100;
const MIN_THROTTLE_MS = 16;
const MAX_THROTTLE_MS = 1000;

export type YjsAwarenessReactiveInput<T> = T | Signal<T> | (() => T);

export interface AwarenessUser<TState = Record<string, any>> {
  clientID: number;
  state: TState;
  isLocal: boolean;
}

export interface YjsAwarenessOptions {
  /**
   * Whether to automatically clear local presence state (set to null) when host component destroys (default: true).
   */
  clearOnDestroy?: boolean;

  /**
   * Whether to automatically re-announce local presence state when the browser tab regains visibility (default: true).
   */
  autoResyncOnVisibility?: boolean;

  /**
   * Outbound presence throttle interval in milliseconds (default: 100).
   * Positive values are clamped to 16–1000 ms; pass 0 to disable throttling and send updates synchronously.
   */
  throttleMs?: number;

  /**
   * Inbound signal update batching strategy to coalesce rapid awareness events.
   * Defaults to 'animationFrame' when requestAnimationFrame is available, otherwise 'microtask'.
   * Pass 'none' for synchronous signal updates.
   */
  batching?: YjsBatchingMode;
}

export interface YjsAwarenessRef<TState extends Record<string, any> = Record<string, any>> {
  /** Signal emitting the current local user state */
  readonly localState: Signal<TState | null>;
  /** Signal emitting list of all active users (local & remote) with non-null states */
  readonly users: Signal<AwarenessUser<TState>[]>;
  /** Signal emitting list of active remote users (excluding local user) */
  readonly remoteUsers: Signal<AwarenessUser<TState>[]>;
  /** Replace the entire local user awareness state */
  setLocalState(state: TState | null): void;
  /** Update specific fields in the local awareness state */
  patchLocalState(patch: Partial<TState>): void;
  /** Immediately send any queued outbound state and apply any queued inbound peer updates */
  flush(): void;
}

interface AwarenessChange {
  added: number[];
  updated: number[];
  removed: number[];
}

function resolveThrottleMs(throttleMs?: number): number {
  if (throttleMs === undefined || typeof throttleMs !== 'number' || !Number.isFinite(throttleMs)) {
    return DEFAULT_THROTTLE_MS;
  }
  if (throttleMs <= 0) {
    return 0;
  }
  return Math.min(MAX_THROTTLE_MS, Math.max(MIN_THROTTLE_MS, throttleMs));
}

function hasOwnKeys(state: Record<string, unknown> | null | undefined): boolean {
  if (!state) {
    return false;
  }
  for (const key in state) {
    if (Object.prototype.hasOwnProperty.call(state, key)) {
      return true;
    }
  }
  return false;
}

function resolveInput<T>(input: YjsAwarenessReactiveInput<T>): T {
  return typeof input === 'function' ? (input as () => T)() : input;
}

/**
 * Connects an Angular component or service to a Yjs Awareness protocol instance.
 * Supports static Awareness instances or reactive Signals/getters for room switching.
 * SSR-safe: returns an inert ref when `awareness` is nullish or when running outside a browser.
 */
export function injectYjsAwareness<TState extends Record<string, any> = Record<string, any>>(
  awareness: YjsAwarenessReactiveInput<Awareness | null | undefined>,
  initialLocalState?: TState,
  options?: YjsAwarenessOptions,
): YjsAwarenessRef<TState> {
  const destroyRef = inject(DestroyRef);
  const platformId = inject(PLATFORM_ID, { optional: true });
  const isBrowser = platformId ? isPlatformBrowser(platformId) : typeof window !== 'undefined';
  const isReactive = typeof awareness === 'function';

  if (!isBrowser || (!isReactive && !awareness)) {
    const localStateSig = signal<TState | null>(initialLocalState ?? null);
    const usersSig = signal<AwarenessUser<TState>[]>([]);
    const remoteUsersSig = signal<AwarenessUser<TState>[]>([]);

    return {
      localState: localStateSig.asReadonly(),
      users: usersSig.asReadonly(),
      remoteUsers: remoteUsersSig.asReadonly(),
      setLocalState(state: TState | null) {
        localStateSig.set(state);
      },
      patchLocalState(patch: Partial<TState>) {
        const current = localStateSig() ?? ({} as TState);
        localStateSig.set({ ...current, ...patch });
      },
      flush() {
        // Inert ref allocates no timers and performs no awareness calls.
      },
    };
  }

  const autoResync = options?.autoResyncOnVisibility !== false;
  const clearOnDestroy = options?.clearOnDestroy !== false;
  const throttleMs = resolveThrottleMs(options?.throttleMs);
  const batching: YjsBatchingMode =
    options?.batching ??
    (typeof requestAnimationFrame !== 'undefined' ? 'animationFrame' : 'microtask');

  const peers = new Map<number, AwarenessUser<TState>>();

  const buildRemoteUsers = (): AwarenessUser<TState>[] => {
    const remoteUsers: AwarenessUser<TState>[] = [];
    for (const user of peers.values()) {
      if (!user.isLocal) {
        remoteUsers.push(user);
      }
    }
    return remoteUsers;
  };

  let currentAwareness: Awareness | null = null;
  let localId = -1;
  let hasInitialized = false;
  let hasExplicitLocalState = initialLocalState !== undefined;
  let latestLocalState: TState | null = initialLocalState ?? null;

  const localStateSig = signal<TState | null>(latestLocalState);
  const usersSig = signal<AwarenessUser<TState>[]>([]);
  const remoteUsersSig = signal<AwarenessUser<TState>[]>([]);

  let destroyed = false;

  // Outbound leading-plus-trailing throttle state
  let outboundTimerId: ReturnType<typeof setTimeout> | null = null;
  let pendingOutboundState: TState | null = null;
  let hasPendingOutbound = false;

  // Inbound batching state
  const pendingClientIds = new Set<number>();
  let isInboundBatchPending = false;
  let rafId: number | null = null;
  let inboundTimeoutId: ReturnType<typeof setTimeout> | null = null;
  let microtaskToken = 0;

  const clearOutboundTimer = () => {
    if (outboundTimerId !== null) {
      clearTimeout(outboundTimerId);
      outboundTimerId = null;
    }
  };

  const cancelInboundSchedule = () => {
    microtaskToken++;
    isInboundBatchPending = false;
    if (inboundTimeoutId !== null) {
      clearTimeout(inboundTimeoutId);
      inboundTimeoutId = null;
    }
    if (rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const sendOutboundWithCooldown = (state: TState | null) => {
    if (destroyed || !currentAwareness) {
      return;
    }
    currentAwareness.setLocalState(state);
    outboundTimerId = setTimeout(() => {
      outboundTimerId = null;
      if (destroyed || !currentAwareness) {
        return;
      }
      if (hasPendingOutbound) {
        const nextState = pendingOutboundState;
        pendingOutboundState = null;
        hasPendingOutbound = false;
        sendOutboundWithCooldown(nextState);
      }
    }, throttleMs);
  };

  const scheduleOutbound = (state: TState) => {
    if (!currentAwareness) {
      return;
    }
    if (throttleMs === 0) {
      currentAwareness.setLocalState(state);
      return;
    }
    if (outboundTimerId === null) {
      sendOutboundWithCooldown(state);
    } else {
      pendingOutboundState = state;
      hasPendingOutbound = true;
    }
  };

  const flushInbound = () => {
    if (destroyed || !currentAwareness || pendingClientIds.size === 0) {
      return;
    }

    const activeAwareness = currentAwareness;
    const clientIds = Array.from(pendingClientIds);
    pendingClientIds.clear();

    const states = activeAwareness.getStates();
    let localChanged = false;
    let remoteChanged = false;
    let usersChanged = false;

    for (const clientID of clientIds) {
      const isLocal = clientID === localId;
      const state = isLocal && hasPendingOutbound ? latestLocalState : states.get(clientID);

      if (hasOwnKeys(state)) {
        peers.set(clientID, {
          clientID,
          state: state as TState,
          isLocal,
        });
        usersChanged = true;
        if (isLocal) {
          localChanged = true;
        } else {
          remoteChanged = true;
        }
      } else {
        const deleted = peers.delete(clientID);
        if (deleted) {
          usersChanged = true;
        }
        if (isLocal) {
          localChanged = true;
        } else if (deleted) {
          remoteChanged = true;
        }
      }
    }

    if (usersChanged) {
      usersSig.set(Array.from(peers.values()));
    }
    if (remoteChanged) {
      remoteUsersSig.set(buildRemoteUsers());
    }
    if (localChanged) {
      const nextLocal = hasPendingOutbound
        ? latestLocalState
        : ((activeAwareness.getLocalState() as TState | null) ?? null);
      if (!hasPendingOutbound) {
        latestLocalState = nextLocal;
      }
      localStateSig.set(nextLocal);
    }
  };

  const scheduleInboundReconcile = () => {
    if (destroyed || !currentAwareness) {
      return;
    }
    if (batching === 'none') {
      flushInbound();
    } else if (batching === 'animationFrame' && typeof requestAnimationFrame !== 'undefined') {
      if (!isInboundBatchPending) {
        isInboundBatchPending = true;
        rafId = requestAnimationFrame(() => {
          rafId = null;
          isInboundBatchPending = false;
          flushInbound();
        });
      }
    } else if (batching === 'microtask' || batching === 'animationFrame') {
      if (!isInboundBatchPending) {
        isInboundBatchPending = true;
        const token = microtaskToken;
        queueMicrotask(() => {
          if (token !== microtaskToken) {
            return;
          }
          isInboundBatchPending = false;
          flushInbound();
        });
      }
    } else if (typeof batching === 'number' && batching > 0) {
      if (inboundTimeoutId !== null) {
        clearTimeout(inboundTimeoutId);
      }
      inboundTimeoutId = setTimeout(() => {
        inboundTimeoutId = null;
        flushInbound();
      }, batching);
    } else {
      flushInbound();
    }
  };

  const handleUpdate = (changes: AwarenessChange) => {
    if (destroyed || !currentAwareness) {
      return;
    }
    for (const clientID of changes.added) {
      pendingClientIds.add(clientID);
    }
    for (const clientID of changes.updated) {
      pendingClientIds.add(clientID);
    }
    for (const clientID of changes.removed) {
      pendingClientIds.add(clientID);
    }
    if (pendingClientIds.size === 0) {
      return;
    }
    scheduleInboundReconcile();
  };

  const detachAwareness = () => {
    clearOutboundTimer();
    pendingOutboundState = null;
    hasPendingOutbound = false;
    cancelInboundSchedule();
    pendingClientIds.clear();

    if (currentAwareness) {
      const previousAwareness = currentAwareness;
      currentAwareness = null;
      localId = -1;
      previousAwareness.off('change', handleUpdate);
      if (clearOnDestroy) {
        previousAwareness.setLocalState(null);
      }
    }
  };

  const reconcile = (nextAwareness: Awareness | null | undefined) => {
    if (destroyed) {
      return;
    }
    const normalized = nextAwareness ?? null;
    if (hasInitialized && normalized === currentAwareness) {
      return;
    }

    detachAwareness();
    peers.clear();
    hasInitialized = true;

    if (!normalized) {
      usersSig.set([]);
      remoteUsersSig.set([]);
      return;
    }

    currentAwareness = normalized;
    localId = normalized.clientID;

    if (hasExplicitLocalState) {
      normalized.setLocalState(latestLocalState);
    } else {
      latestLocalState = (normalized.getLocalState() as TState | null) ?? null;
      localStateSig.set(latestLocalState);
    }

    normalized.getStates().forEach((state, clientID) => {
      if (hasOwnKeys(state)) {
        peers.set(clientID, {
          clientID,
          state: state as TState,
          isLocal: clientID === localId,
        });
      }
    });

    usersSig.set(Array.from(peers.values()));
    remoteUsersSig.set(buildRemoteUsers());

    normalized.on('change', handleUpdate);
  };

  reconcile(resolveInput(awareness));

  if (isReactive) {
    effect(() => {
      const nextAwareness = resolveInput(awareness);
      untracked(() => {
        reconcile(nextAwareness);
      });
    });
  }

  const handleVisibilityChange = () => {
    if (destroyed || !currentAwareness) {
      return;
    }
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      clearOutboundTimer();
      if (hasPendingOutbound) {
        const nextState = pendingOutboundState;
        pendingOutboundState = null;
        hasPendingOutbound = false;
        currentAwareness.setLocalState(nextState);
      } else {
        const current = currentAwareness.getLocalState();
        if (current) {
          currentAwareness.setLocalState(current);
        }
      }
    }
  };

  if (autoResync && typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }

  destroyRef.onDestroy(() => {
    destroyed = true;
    if (autoResync && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    }
    detachAwareness();
  });

  return {
    localState: localStateSig.asReadonly(),
    users: usersSig.asReadonly(),
    remoteUsers: remoteUsersSig.asReadonly(),
    setLocalState(state: TState | null) {
      if (destroyed) {
        return;
      }
      hasExplicitLocalState = true;
      latestLocalState = state;
      localStateSig.set(state);
      if (state === null) {
        clearOutboundTimer();
        pendingOutboundState = null;
        hasPendingOutbound = false;
        currentAwareness?.setLocalState(null);
        return;
      }
      scheduleOutbound(state);
    },
    patchLocalState(patch: Partial<TState>) {
      if (destroyed) {
        return;
      }
      hasExplicitLocalState = true;
      const current = latestLocalState ?? ({} as TState);
      const updated = { ...current, ...patch };
      latestLocalState = updated;
      localStateSig.set(updated);
      scheduleOutbound(updated);
    },
    flush() {
      if (destroyed) {
        return;
      }
      clearOutboundTimer();
      if (hasPendingOutbound) {
        const nextState = pendingOutboundState;
        pendingOutboundState = null;
        hasPendingOutbound = false;
        currentAwareness?.setLocalState(nextState);
      }
      cancelInboundSchedule();
      flushInbound();
    },
  };
}
