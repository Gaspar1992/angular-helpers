import { DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import type { Awareness } from 'y-protocols/awareness';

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
}

interface AwarenessChange {
  added: number[];
  updated: number[];
  removed: number[];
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

/**
 * Connects an Angular component or service to a Yjs Awareness protocol instance.
 * SSR-safe: returns an inert ref when `awareness` is nullish or when running outside a browser.
 */
export function injectYjsAwareness<TState extends Record<string, any> = Record<string, any>>(
  awareness: Awareness | null | undefined,
  initialLocalState?: TState,
  options?: YjsAwarenessOptions,
): YjsAwarenessRef<TState> {
  const destroyRef = inject(DestroyRef);
  const platformId = inject(PLATFORM_ID, { optional: true });
  const isBrowser = platformId ? isPlatformBrowser(platformId) : typeof window !== 'undefined';

  if (!awareness || !isBrowser) {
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
    };
  }

  const autoResync = options?.autoResyncOnVisibility !== false;

  if (initialLocalState !== undefined) {
    awareness.setLocalState(initialLocalState);
  }

  const localId = awareness.clientID;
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

  awareness.getStates().forEach((state, clientID) => {
    if (hasOwnKeys(state)) {
      peers.set(clientID, {
        clientID,
        state: state as TState,
        isLocal: clientID === localId,
      });
    }
  });

  const localStateSig = signal<TState | null>((awareness.getLocalState() as TState | null) ?? null);
  const usersSig = signal<AwarenessUser<TState>[]>(Array.from(peers.values()));
  const remoteUsersSig = signal<AwarenessUser<TState>[]>(buildRemoteUsers());

  const handleUpdate = (changes: AwarenessChange) => {
    const states = awareness.getStates();
    let localChanged = false;
    let remoteChanged = false;
    let usersChanged = false;

    const reconcileClient = (clientID: number) => {
      const state = states.get(clientID);
      const isLocal = clientID === localId;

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
    };

    for (const clientID of changes.added) {
      reconcileClient(clientID);
    }
    for (const clientID of changes.updated) {
      reconcileClient(clientID);
    }
    for (const clientID of changes.removed) {
      reconcileClient(clientID);
    }

    if (usersChanged) {
      usersSig.set(Array.from(peers.values()));
    }
    if (remoteChanged) {
      remoteUsersSig.set(buildRemoteUsers());
    }
    if (localChanged) {
      localStateSig.set((awareness.getLocalState() as TState | null) ?? null);
    }
  };

  awareness.on('change', handleUpdate);

  const handleVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      const current = awareness.getLocalState();
      if (current) {
        awareness.setLocalState(current);
      }
    }
  };

  if (autoResync && typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }

  destroyRef.onDestroy(() => {
    if (autoResync && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    }
    awareness.off('change', handleUpdate);
    if (options?.clearOnDestroy !== false) {
      awareness.setLocalState(null);
    }
  });

  return {
    localState: localStateSig.asReadonly(),
    users: usersSig.asReadonly(),
    remoteUsers: remoteUsersSig.asReadonly(),
    setLocalState(state: TState | null) {
      awareness.setLocalState(state);
    },
    patchLocalState(patch: Partial<TState>) {
      const current = (awareness.getLocalState() as TState | null) ?? ({} as TState);
      const updated = { ...current, ...patch };
      awareness.setLocalState(updated);
    },
  };
}
