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

  const localStateSig = signal<TState | null>(
    initialLocalState ?? (awareness.getLocalState() as TState | null),
  );
  const usersSig = signal<AwarenessUser<TState>[]>([]);
  const remoteUsersSig = signal<AwarenessUser<TState>[]>([]);

  if (initialLocalState !== undefined) {
    awareness.setLocalState(initialLocalState);
  }

  const syncUsers = () => {
    const states = awareness.getStates();
    const localId = awareness.clientID;
    const allUsers: AwarenessUser<TState>[] = [];
    const remoteUsers: AwarenessUser<TState>[] = [];

    states.forEach((state, clientID) => {
      if (state && Object.keys(state).length > 0) {
        const user: AwarenessUser<TState> = {
          clientID,
          state: state as TState,
          isLocal: clientID === localId,
        };
        allUsers.push(user);
        if (!user.isLocal) {
          remoteUsers.push(user);
        }
      }
    });

    usersSig.set(allUsers);
    remoteUsersSig.set(remoteUsers);
    localStateSig.set((awareness.getLocalState() as TState | null) ?? null);
  };

  syncUsers();

  const handleUpdate = () => {
    syncUsers();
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
      localStateSig.set(state);
    },
    patchLocalState(patch: Partial<TState>) {
      const current = (awareness.getLocalState() as TState | null) ?? ({} as TState);
      const updated = { ...current, ...patch };
      awareness.setLocalState(updated);
      localStateSig.set(updated);
    },
  };
}
