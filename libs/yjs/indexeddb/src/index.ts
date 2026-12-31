import {
  computed,
  DestroyRef,
  effect,
  inject,
  signal,
  untracked,
  type Signal,
} from '@angular/core';
import type * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import { YJS_DOC, YjsDocService } from '@angular-helpers/yjs';

export type YjsIndexeddbReactiveInput<T> = T | Signal<T> | (() => T);

export interface YjsIndexeddbRef {
  /** Signal reflecting whether local IndexedDB document hydration has completed */
  readonly synced: Signal<boolean>;
  /** Alias for synced signal, ideal for @defer (when db.isHydrated()) */
  readonly isHydrated: Signal<boolean>;
  /** Signal reflecting whether IndexedDB hydration is currently in progress */
  readonly isHydrating: Signal<boolean>;
  /** Signal reflecting the latest IndexedDB open, quota, upgrade, or transaction error, or null */
  readonly error: Signal<Error | null>;
  /** True if IndexedDB is available in current execution environment */
  readonly isSupported: boolean;
  /** Reactive signal holding the current active IndexeddbPersistence instance, or null */
  readonly providerSignal: Signal<IndexeddbPersistence | null>;
  /** The current active y-indexeddb IndexeddbPersistence instance, or null in SSR / unsupported / paused environments */
  readonly provider: IndexeddbPersistence | null;
  /**
   * Promise helper that resolves when the active database finishes hydration,
   * or rejects if opening fails, the active provider is torn down or paused,
   * or the injection context is destroyed.
   */
  whenSynced(): Promise<void>;
  /** Clear all persisted data for this document in IndexedDB */
  clearData(): Promise<void>;
}

function resolveInput<T>(input: YjsIndexeddbReactiveInput<T>): T {
  return typeof input === 'function' ? (input as () => T)() : input;
}

function normalizeIndexeddbError(err: unknown, fallbackMessage: string): Error {
  if (err instanceof Error) {
    return err;
  }
  if (typeof err === 'object' && err !== null) {
    const maybeTarget = (err as { target?: { error?: unknown } }).target;
    if (maybeTarget?.error instanceof Error) {
      return maybeTarget.error;
    }
    if (maybeTarget?.error !== undefined && maybeTarget.error !== null) {
      return new Error(String(maybeTarget.error));
    }
    if ('message' in err && typeof (err as { message: unknown }).message === 'string') {
      return new Error((err as { message: string }).message);
    }
  }
  return new Error(typeof err === 'string' && err.length > 0 ? err : fallbackMessage);
}

/**
 * Reactive Angular adapter for y-indexeddb offline persistence provider.
 * Persists a Y.Doc to IndexedDB and exposes hydration and error Signals.
 * Supports static values or reactive Signals/getters for `name` and `doc`.
 * SSR-safe: gracefully falls back when indexedDB is unavailable in non-browser environments.
 */
export function injectYjsIndexeddb(
  name: YjsIndexeddbReactiveInput<string | null | undefined>,
  doc?: YjsIndexeddbReactiveInput<Y.Doc | null | undefined>,
): YjsIndexeddbRef {
  const destroyRef = inject(DestroyRef);
  const defaultDoc =
    doc === undefined ? (inject(YJS_DOC, { optional: true }) ?? inject(YjsDocService).doc) : null;
  const idbGlobal =
    typeof globalThis !== 'undefined'
      ? (globalThis as { indexedDB?: IDBFactory }).indexedDB
      : undefined;
  const isSupported = typeof idbGlobal !== 'undefined';

  if (!isSupported) {
    const syncedSig = signal<boolean>(true);
    const errorSig = signal<Error | null>(null);
    const providerSig = signal<IndexeddbPersistence | null>(null);
    return {
      synced: syncedSig.asReadonly(),
      isHydrated: syncedSig.asReadonly(),
      isHydrating: signal(false).asReadonly(),
      error: errorSig.asReadonly(),
      isSupported: false,
      providerSignal: providerSig.asReadonly(),
      provider: null,
      whenSynced() {
        return Promise.resolve();
      },
      async clearData() {},
    };
  }

  const syncedSig = signal<boolean>(false);
  const errorSig = signal<Error | null>(null);
  const providerSig = signal<IndexeddbPersistence | null>(null);
  const isHydrated = computed(() => syncedSig());
  const isHydrating = computed(() => providerSig() !== null && !syncedSig() && errorSig() === null);

  let currentProvider: IndexeddbPersistence | null = null;
  let currentName: string | null | undefined = undefined;
  let currentDoc: Y.Doc | null | undefined = undefined;
  let hasInitialized = false;
  let bindToken = 0;
  let openFailed = false;
  let destroyed = false;
  let attachedDb: IDBDatabase | null = null;
  let detachDbListeners: (() => void) | null = null;
  const syncWaiters: Array<{ resolve: () => void; reject: (reason: Error) => void }> = [];

  const flushSyncWaiters = (): void => {
    while (syncWaiters.length > 0) {
      const waiter = syncWaiters.shift();
      waiter?.resolve();
    }
  };

  const rejectSyncWaiters = (reason: Error): void => {
    while (syncWaiters.length > 0) {
      const waiter = syncWaiters.shift();
      waiter?.reject(reason);
    }
  };

  const markOpenFailed = (error: Error): void => {
    openFailed = true;
    errorSig.set(error);
    rejectSyncWaiters(error);
  };

  const handleSynced = (event: { synced: boolean }): void => {
    syncedSig.set(event.synced);
    if (event.synced) {
      flushSyncWaiters();
    }
  };

  const teardownProvider = (reason?: Error): void => {
    bindToken += 1;
    openFailed = false;
    if (detachDbListeners) {
      detachDbListeners();
      detachDbListeners = null;
    }
    attachedDb = null;

    if (currentProvider) {
      const providerToDestroy = currentProvider;
      currentProvider = null;
      providerSig.set(null);
      providerToDestroy.off('synced', handleSynced);
      void Promise.resolve(providerToDestroy.destroy()).catch(() => {});
    }

    if (syncWaiters.length > 0) {
      rejectSyncWaiters(
        reason ?? new Error('IndexedDB persistence provider was torn down before sync completed'),
      );
    }
  };

  const attachDatabaseErrorListeners = (db: IDBDatabase, token: number): void => {
    if (token !== bindToken || !db) {
      return;
    }
    attachedDb = db;
    const handleDbError = (event: Event): void => {
      if (token !== bindToken) {
        return;
      }
      const targetError = (event as { target?: { error?: unknown } })?.target?.error;
      errorSig.set(normalizeIndexeddbError(targetError ?? event, 'IndexedDB transaction error'));
    };

    if (typeof db.addEventListener === 'function') {
      db.addEventListener('error', handleDbError);
      db.addEventListener('abort', handleDbError);
      detachDbListeners = () => {
        if (typeof db.removeEventListener === 'function') {
          db.removeEventListener('error', handleDbError);
          db.removeEventListener('abort', handleDbError);
        }
      };
    } else {
      const previousOnError = db.onerror;
      const previousOnAbort = db.onabort;
      db.onerror = (event: Event) => {
        handleDbError(event);
        if (typeof previousOnError === 'function') {
          previousOnError.call(db, event);
        }
      };
      db.onabort = (event: Event) => {
        handleDbError(event);
        if (typeof previousOnAbort === 'function') {
          previousOnAbort.call(db, event);
        }
      };
      detachDbListeners = () => {
        if (attachedDb === db) {
          db.onerror = previousOnError;
          db.onabort = previousOnAbort;
        }
      };
    }
  };

  const reconcile = (
    nextName: string | null | undefined,
    nextDoc: Y.Doc | null | undefined,
  ): void => {
    if (hasInitialized && nextName === currentName && nextDoc === currentDoc) {
      return;
    }

    teardownProvider();

    currentName = nextName;
    currentDoc = nextDoc;
    hasInitialized = true;
    syncedSig.set(false);
    errorSig.set(null);

    if (nextName === null || nextName === undefined || nextDoc === null || nextDoc === undefined) {
      return;
    }

    const token = bindToken;
    let capturedRequest: IDBOpenDBRequest | null = null;
    let syncOpenError: Error | null = null;
    const currentIdb = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
    const originalOpen = currentIdb?.open;
    let wrappedOpen = false;

    if (currentIdb && typeof originalOpen === 'function') {
      try {
        currentIdb.open = ((...args: Parameters<IDBFactory['open']>) => {
          try {
            const req = Reflect.apply(originalOpen, currentIdb, args) as IDBOpenDBRequest;
            capturedRequest = req;
            return req;
          } catch (err) {
            syncOpenError = normalizeIndexeddbError(err, 'Failed to open IndexedDB database');
            return {} as IDBOpenDBRequest;
          }
        }) as IDBFactory['open'];
        wrappedOpen = true;
      } catch {
        // Non-writable indexedDB.open — fall back to _db promise monitoring
      }
    }

    let provider: IndexeddbPersistence;
    try {
      provider = new IndexeddbPersistence(nextName, nextDoc);
    } catch (err) {
      markOpenFailed(normalizeIndexeddbError(err, 'Failed to open IndexedDB database'));
      return;
    } finally {
      if (wrappedOpen && currentIdb && originalOpen) {
        try {
          currentIdb.open = originalOpen;
        } catch {
          // Ignore restore errors on exotic globals
        }
      }
    }

    if (syncOpenError) {
      void Promise.resolve(provider.destroy()).catch(() => {});
      markOpenFailed(syncOpenError);
      return;
    }

    currentProvider = provider;
    providerSig.set(provider);
    syncedSig.set(provider.synced);
    if (provider.synced) {
      flushSyncWaiters();
    }

    provider.on('synced', handleSynced);

    if (capturedRequest) {
      const req = capturedRequest as IDBOpenDBRequest;
      const previousUpgrade = req.onupgradeneeded;
      if (typeof previousUpgrade === 'function') {
        req.onupgradeneeded = (event: IDBVersionChangeEvent) => {
          try {
            previousUpgrade.call(req, event);
          } catch (err) {
            if (token === bindToken) {
              markOpenFailed(normalizeIndexeddbError(err, 'IndexedDB upgrade failed'));
            }
          }
        };
      }

      // Replace lib0's onerror so failed open requests populate errorSig without
      // triggering y-indexeddb's unhandled internal `this._db.then(...)` rejection.
      req.onerror = (event: Event) => {
        if (token !== bindToken) {
          return;
        }
        const targetError = (event as { target?: { error?: unknown } })?.target?.error;
        markOpenFailed(
          normalizeIndexeddbError(targetError ?? event, 'IndexedDB open request failed'),
        );
      };

      const previousBlocked = req.onblocked;
      req.onblocked = (event: IDBVersionChangeEvent) => {
        if (token === bindToken) {
          errorSig.set(new Error('IndexedDB upgrade blocked by another open connection'));
        }
        if (typeof previousBlocked === 'function') {
          previousBlocked.call(req, event);
        }
      };
    }

    if (provider._db && typeof provider._db.then === 'function') {
      provider._db.then(
        (db) => {
          attachDatabaseErrorListeners(db, token);
        },
        (err: unknown) => {
          if (token === bindToken) {
            markOpenFailed(normalizeIndexeddbError(err, 'IndexedDB open failed'));
          }
        },
      );
    }
  };

  const resolveCurrentDoc = (): Y.Doc | null | undefined =>
    doc === undefined ? defaultDoc : resolveInput(doc);

  reconcile(resolveInput(name), resolveCurrentDoc());

  const hasReactiveInput = typeof name === 'function' || typeof doc === 'function';

  if (hasReactiveInput) {
    effect(() => {
      const nextName = resolveInput(name);
      const nextDoc = resolveCurrentDoc();
      untracked(() => {
        reconcile(nextName, nextDoc);
      });
    });
  }

  destroyRef.onDestroy(() => {
    destroyed = true;
    teardownProvider(new Error('IndexedDB persistence was destroyed before sync completed'));
  });

  return {
    synced: syncedSig.asReadonly(),
    isHydrated,
    isHydrating,
    error: errorSig.asReadonly(),
    isSupported: true,
    providerSignal: providerSig.asReadonly(),
    get provider(): IndexeddbPersistence | null {
      return currentProvider;
    },
    whenSynced(): Promise<void> {
      if (syncedSig()) {
        return Promise.resolve();
      }
      if (destroyed) {
        return Promise.reject(new Error('IndexedDB persistence has been destroyed'));
      }
      if (openFailed) {
        return Promise.reject(errorSig() ?? new Error('IndexedDB open failed'));
      }
      if (!currentProvider) {
        return Promise.reject(new Error('IndexedDB persistence is paused with no active provider'));
      }
      return new Promise<void>((resolve, reject) => {
        syncWaiters.push({ resolve, reject });
      });
    },
    async clearData(): Promise<void> {
      if (!currentProvider || openFailed) {
        syncedSig.set(false);
        return;
      }
      try {
        await currentProvider.clearData();
        syncedSig.set(false);
      } catch (err) {
        errorSig.set(normalizeIndexeddbError(err, 'Failed to clear IndexedDB data'));
      }
    },
  };
}
