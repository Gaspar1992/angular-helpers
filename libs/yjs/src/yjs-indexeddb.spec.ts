import {
  createEnvironmentInjector,
  EnvironmentInjector,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import * as Y from 'yjs';
import { injectYjsIndexeddb } from '@angular-helpers/yjs/indexeddb';
import { provideYjsDoc, YJS_DOC, YjsDocService } from './yjs-provider.service';

describe('injectYjsIndexeddb', () => {
  let doc: Y.Doc;
  let injector: EnvironmentInjector;

  beforeEach(() => {
    doc = new Y.Doc();
    injector = createEnvironmentInjector([YjsDocService]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('should return fallback synced=true and null provider when indexedDB is unsupported (and default doc to YjsDocService)', async () => {
    vi.stubGlobal('indexedDB', undefined);

    await runInInjectionContext(injector, async () => {
      const dbRef = injectYjsIndexeddb('test-db');

      expect(dbRef.synced()).toBe(true);
      expect(dbRef.isHydrated()).toBe(true);
      expect(dbRef.isHydrating()).toBe(false);
      expect(dbRef.isSupported).toBe(false);
      expect(dbRef.provider).toBeNull();

      // Calling clearData in unsupported environment should resolve cleanly
      await expect(dbRef.clearData()).resolves.toBeUndefined();
    });
  });

  it('should bind IndexeddbPersistence when indexedDB is supported and reflect sync state changes', async () => {
    const fakeRequest = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      result: {
        createObjectStore: vi.fn(),
        transaction: vi.fn(() => ({
          objectStore: vi.fn(() => ({
            get: vi.fn(() => ({ addEventListener: vi.fn() })),
            put: vi.fn(() => ({ addEventListener: vi.fn() })),
          })),
        })),
        onversionchange: null,
      },
    };

    vi.stubGlobal('indexedDB', {
      open: vi.fn(() => fakeRequest),
    });

    runInInjectionContext(injector, () => {
      const dbRef = injectYjsIndexeddb('test-db-2', doc);
      expect(dbRef.synced()).toBe(false);
      expect(dbRef.isHydrated()).toBe(false);
      expect(dbRef.isHydrating()).toBe(true);
      expect(dbRef.isSupported).toBe(true);
      expect(dbRef.provider).toBeDefined();

      const provider = dbRef.provider!;

      // Simulate provider synced event
      provider.emit('synced', [{ synced: true }]);
      expect(dbRef.synced()).toBe(true);
      expect(dbRef.isHydrated()).toBe(true);
      expect(dbRef.isHydrating()).toBe(false);

      // Simulate provider synced false event
      provider.emit('synced', [{ synced: false }]);
      expect(dbRef.synced()).toBe(false);
      expect(dbRef.isHydrated()).toBe(false);
      expect(dbRef.isHydrating()).toBe(true);
    });
  });

  it('should clear data via provider and reset synced signal to false', async () => {
    const fakeRequest = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      result: {
        createObjectStore: vi.fn(),
        transaction: vi.fn(() => ({
          objectStore: vi.fn(() => ({
            get: vi.fn(() => ({ addEventListener: vi.fn() })),
            put: vi.fn(() => ({ addEventListener: vi.fn() })),
          })),
        })),
        onversionchange: null,
      },
    };

    vi.stubGlobal('indexedDB', {
      open: vi.fn(() => fakeRequest),
    });

    await runInInjectionContext(injector, async () => {
      const dbRef = injectYjsIndexeddb('test-db-clear', doc);
      const provider = dbRef.provider!;

      const clearDataSpy = vi.spyOn(provider, 'clearData').mockResolvedValue(undefined);

      // Set synced to true first
      provider.emit('synced', [{ synced: true }]);
      expect(dbRef.synced()).toBe(true);

      await dbRef.clearData();

      expect(clearDataSpy).toHaveBeenCalledTimes(1);
      expect(dbRef.synced()).toBe(false);
      expect(dbRef.isHydrated()).toBe(false);
    });
  });

  it('should clean up event listeners and destroy provider when injector is destroyed', () => {
    const fakeRequest = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      result: {
        createObjectStore: vi.fn(),
        transaction: vi.fn(() => ({
          objectStore: vi.fn(() => ({
            get: vi.fn(() => ({ addEventListener: vi.fn() })),
            put: vi.fn(() => ({ addEventListener: vi.fn() })),
          })),
        })),
        onversionchange: null,
      },
    };

    vi.stubGlobal('indexedDB', {
      open: vi.fn(() => fakeRequest),
    });

    let providerInstance: any;

    runInInjectionContext(injector, () => {
      const dbRef = injectYjsIndexeddb('test-db-destroy', doc);
      providerInstance = dbRef.provider;
    });

    const destroySpy = vi.spyOn(providerInstance, 'destroy');
    const offSpy = vi.spyOn(providerInstance, 'off');

    injector.destroy();

    expect(offSpy).toHaveBeenCalledWith('synced', expect.any(Function));
    expect(destroySpy).toHaveBeenCalledTimes(1);
  });

  it('should bind IndexeddbPersistence to scoped YJS_DOC from provideYjsDoc rather than YjsDocService.doc', () => {
    const fakeRequest = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      result: {
        createObjectStore: vi.fn(),
        transaction: vi.fn(() => ({
          objectStore: vi.fn(() => ({
            get: vi.fn(() => ({ addEventListener: vi.fn() })),
            put: vi.fn(() => ({ addEventListener: vi.fn() })),
          })),
        })),
        onversionchange: null,
      },
    };

    vi.stubGlobal('indexedDB', {
      open: vi.fn(() => fakeRequest),
    });

    const scopedInjector = createEnvironmentInjector([provideYjsDoc('room-42')], injector);
    const docService = scopedInjector.get(YjsDocService);
    const roomDoc = scopedInjector.get(YJS_DOC);

    expect(roomDoc).not.toBe(docService.doc);

    runInInjectionContext(scopedInjector, () => {
      const dbRef = injectYjsIndexeddb('room-42-db');

      expect(dbRef.provider).not.toBeNull();
      expect(dbRef.provider!.doc).toBe(roomDoc);
      expect(dbRef.provider!.doc).not.toBe(docService.doc);
    });

    scopedInjector.destroy();
  });

  it('should fall back to YjsDocService.doc when provideYjsDoc is omitted and respect explicit doc override', () => {
    const fakeRequest = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      result: {
        createObjectStore: vi.fn(),
        transaction: vi.fn(() => ({
          objectStore: vi.fn(() => ({
            get: vi.fn(() => ({ addEventListener: vi.fn() })),
            put: vi.fn(() => ({ addEventListener: vi.fn() })),
          })),
        })),
        onversionchange: null,
      },
    };

    vi.stubGlobal('indexedDB', {
      open: vi.fn(() => fakeRequest),
    });

    const docService = injector.get(YjsDocService);

    runInInjectionContext(injector, () => {
      const fallbackRef = injectYjsIndexeddb('fallback-db');
      expect(fallbackRef.provider).not.toBeNull();
      expect(fallbackRef.provider!.doc).toBe(docService.doc);
    });

    const scopedInjector = createEnvironmentInjector([provideYjsDoc('room-42')], injector);
    const roomDoc = scopedInjector.get(YJS_DOC);
    const explicitDoc = new Y.Doc();

    runInInjectionContext(scopedInjector, () => {
      const overrideRef = injectYjsIndexeddb('override-db', explicitDoc);
      expect(overrideRef.provider).not.toBeNull();
      expect(overrideRef.provider!.doc).toBe(explicitDoc);
      expect(overrideRef.provider!.doc).not.toBe(roomDoc);
    });

    scopedInjector.destroy();
    explicitDoc.destroy();
  });

  describe('reactive inputs, error handling, and whenSynced()', () => {
    function createFakeOpenRequest() {
      const dbListeners = new Map<string, Set<(event: Event) => void>>();
      const fakeDb = {
        createObjectStore: vi.fn(),
        transaction: vi.fn(() => ({
          objectStore: vi.fn(() => ({
            get: vi.fn(() => ({ addEventListener: vi.fn() })),
            put: vi.fn(() => ({ addEventListener: vi.fn() })),
            add: vi.fn(() => ({ addEventListener: vi.fn() })),
            getAll: vi.fn(() => ({ addEventListener: vi.fn() })),
            count: vi.fn(() => ({ addEventListener: vi.fn() })),
            openCursor: vi.fn(() => ({ addEventListener: vi.fn() })),
          })),
        })),
        close: vi.fn(),
        onversionchange: null as ((event: Event) => void) | null,
        onerror: null as ((event: Event) => void) | null,
        onabort: null as ((event: Event) => void) | null,
        addEventListener: vi.fn((type: string, listener: (event: Event) => void) => {
          if (!dbListeners.has(type)) {
            dbListeners.set(type, new Set());
          }
          dbListeners.get(type)!.add(listener);
        }),
        removeEventListener: vi.fn((type: string, listener: (event: Event) => void) => {
          dbListeners.get(type)?.delete(listener);
        }),
        dispatchDbEvent(type: string, event: Event) {
          dbListeners.get(type)?.forEach((listener) => listener(event));
        },
      };

      const fakeRequest = {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        onerror: null as ((event: Event) => void) | null,
        onsuccess: null as ((event: Event) => void) | null,
        onupgradeneeded: null as ((event: IDBVersionChangeEvent) => void) | null,
        onblocked: null as ((event: IDBVersionChangeEvent) => void) | null,
        result: fakeDb,
      };

      return { fakeRequest, fakeDb };
    }

    afterEach(() => {
      TestBed.resetTestingModule();
    });

    it('should reactively switch name and doc signals, destroy previous provider, reset isHydrating, and hydrate new DB', async () => {
      const requests: Array<ReturnType<typeof createFakeOpenRequest>> = [];
      vi.stubGlobal('indexedDB', {
        open: vi.fn(() => {
          const entry = createFakeOpenRequest();
          requests.push(entry);
          return entry.fakeRequest;
        }),
      });

      const dbName = signal<string | null>('db-room-a');
      const docA = new Y.Doc();
      const docB = new Y.Doc();
      const activeDoc = signal<Y.Doc | null>(docA);

      const dbRef = TestBed.runInInjectionContext(() => injectYjsIndexeddb(dbName, activeDoc));

      const providerA = dbRef.provider!;
      expect(providerA).not.toBeNull();
      expect(dbRef.providerSignal()).toBe(providerA);
      expect(providerA.name).toBe('db-room-a');
      expect(providerA.doc).toBe(docA);
      expect(dbRef.isHydrating()).toBe(true);

      // Initial effect flush with unchanged inputs should not recreate provider
      TestBed.flushEffects();
      expect(dbRef.provider).toBe(providerA);

      providerA.emit('synced', [{ synced: true }]);
      expect(dbRef.synced()).toBe(true);
      expect(dbRef.isHydrated()).toBe(true);
      expect(dbRef.isHydrating()).toBe(false);

      // whenSynced() resolves immediately when already hydrated
      await expect(dbRef.whenSynced()).resolves.toBeUndefined();

      const offSpy = vi.spyOn(providerA, 'off');
      const destroySpy = vi.spyOn(providerA, 'destroy');

      dbName.set('db-room-b');
      activeDoc.set(docB);
      TestBed.flushEffects();

      expect(offSpy).toHaveBeenCalledWith('synced', expect.any(Function));
      expect(destroySpy).toHaveBeenCalledTimes(1);

      const providerB = dbRef.provider!;
      expect(providerB).not.toBe(providerA);
      expect(dbRef.providerSignal()).toBe(providerB);
      expect(providerB.name).toBe('db-room-b');
      expect(providerB.doc).toBe(docB);
      expect(dbRef.synced()).toBe(false);
      expect(dbRef.isHydrating()).toBe(true);

      let hydratedResolved = false;
      const syncPromise = dbRef.whenSynced().then(() => {
        hydratedResolved = true;
      });
      expect(hydratedResolved).toBe(false);

      providerB.emit('synced', [{ synced: true }]);
      await syncPromise;
      expect(hydratedResolved).toBe(true);
      expect(dbRef.isHydrated()).toBe(true);
      expect(dbRef.isHydrating()).toBe(false);

      // Pause when name becomes null
      const destroyBSpy = vi.spyOn(providerB, 'destroy');
      dbName.set(null);
      TestBed.flushEffects();

      expect(destroyBSpy).toHaveBeenCalledTimes(1);
      expect(dbRef.provider).toBeNull();
      expect(dbRef.providerSignal()).toBeNull();
      expect(dbRef.isHydrating()).toBe(false);

      docA.destroy();
      docB.destroy();
    });

    it('should resolve whenSynced() immediately when unsupported or already hydrated', async () => {
      vi.stubGlobal('indexedDB', undefined);

      await runInInjectionContext(injector, async () => {
        const unsupportedRef = injectYjsIndexeddb('ssr-db');
        expect(unsupportedRef.error()).toBeNull();
        expect(unsupportedRef.providerSignal()).toBeNull();
        await expect(unsupportedRef.whenSynced()).resolves.toBeUndefined();
      });
    });

    it('should capture synchronous IndexedDB open errors (e.g. private browsing SecurityError) in error signal', () => {
      const securityError = new DOMException('IndexedDB is disabled', 'SecurityError');
      vi.stubGlobal('indexedDB', {
        open: vi.fn(() => {
          throw securityError;
        }),
      });

      runInInjectionContext(injector, () => {
        const dbRef = injectYjsIndexeddb('private-mode-db', doc);

        expect(dbRef.provider).toBeNull();
        expect(dbRef.providerSignal()).toBeNull();
        expect(dbRef.error()).toBe(securityError);
        expect(dbRef.isHydrating()).toBe(false);
        expect(dbRef.isHydrated()).toBe(false);
      });
    });

    it('should capture async IndexedDB open errors and blocked upgrades without unhandled promise rejections', async () => {
      const { fakeRequest } = createFakeOpenRequest();
      vi.stubGlobal('indexedDB', {
        open: vi.fn(() => fakeRequest),
      });

      const unhandledRejections: unknown[] = [];
      const onUnhandled = (reason: unknown) => {
        unhandledRejections.push(reason);
      };
      process.on('unhandledRejection', onUnhandled);

      try {
        await runInInjectionContext(injector, async () => {
          const dbRef = injectYjsIndexeddb('quota-db', doc);
          expect(dbRef.error()).toBeNull();
          expect(dbRef.isHydrating()).toBe(true);

          const quotaError = new DOMException('Quota exceeded', 'QuotaExceededError');
          fakeRequest.onerror?.({ target: { error: quotaError } } as unknown as Event);

          expect(dbRef.error()).toBe(quotaError);
          expect(dbRef.isHydrating()).toBe(false);

          // Blocked upgrade event should also populate error
          fakeRequest.onblocked?.({} as IDBVersionChangeEvent);
          expect(dbRef.error()?.message).toContain('blocked');

          // Allow microtasks to flush and confirm no unhandled rejections occurred
          await Promise.resolve();
          await Promise.resolve();
        });

        expect(unhandledRejections).toHaveLength(0);
      } finally {
        process.off('unhandledRejection', onUnhandled);
      }
    });

    it('should capture database transaction errors via error listener and clean up on destroy', async () => {
      const { fakeRequest, fakeDb } = createFakeOpenRequest();
      vi.stubGlobal('indexedDB', {
        open: vi.fn(() => fakeRequest),
      });

      let dbRef!: ReturnType<typeof injectYjsIndexeddb>;
      runInInjectionContext(injector, () => {
        dbRef = injectYjsIndexeddb('tx-error-db', doc);
      });

      // Trigger open success so provider._db resolves and database error listeners attach
      fakeRequest.onsuccess?.({ target: { result: fakeDb } } as unknown as Event);
      await Promise.resolve();
      await Promise.resolve();

      const txError = new DOMException('Transaction aborted due to quota', 'QuotaExceededError');
      fakeDb.dispatchDbEvent('error', { target: { error: txError } } as unknown as Event);
      expect(dbRef.error()).toBe(txError);

      injector.destroy();
      expect(fakeDb.removeEventListener).toHaveBeenCalledWith('error', expect.any(Function));
      expect(fakeDb.removeEventListener).toHaveBeenCalledWith('abort', expect.any(Function));
    });

    it('should handle clearData() when paused, when open failed, and when provider.clearData() rejects', async () => {
      const { fakeRequest } = createFakeOpenRequest();
      vi.stubGlobal('indexedDB', {
        open: vi.fn(() => fakeRequest),
      });

      const dbName = signal<string | null>(null);
      const dbRef = TestBed.runInInjectionContext(() => injectYjsIndexeddb(dbName, doc));

      // Paused (provider is null)
      await expect(dbRef.clearData()).resolves.toBeUndefined();
      expect(dbRef.synced()).toBe(false);

      // Activate provider and test clearData() rejection normalization
      dbName.set('clear-err-db');
      TestBed.flushEffects();
      const provider = dbRef.provider!;

      vi.spyOn(provider, 'clearData').mockRejectedValueOnce('string-clear-failure');
      await dbRef.clearData();
      expect(dbRef.error()).toBeInstanceOf(Error);
      expect(dbRef.error()?.message).toBe('string-clear-failure');

      vi.spyOn(provider, 'clearData').mockRejectedValueOnce({ message: 'object-clear-failure' });
      await dbRef.clearData();
      expect(dbRef.error()?.message).toBe('object-clear-failure');

      vi.spyOn(provider, 'clearData').mockRejectedValueOnce(null);
      await dbRef.clearData();
      expect(dbRef.error()?.message).toBe('Failed to clear IndexedDB data');

      // When open fails, clearData() should short-circuit without invoking provider.clearData()
      const clearSpy = vi.spyOn(provider, 'clearData');
      clearSpy.mockClear();
      fakeRequest.onerror?.({ target: { error: 'open-failed' } } as unknown as Event);
      expect(dbRef.error()?.message).toBe('open-failed');
      await dbRef.clearData();
      expect(clearSpy).not.toHaveBeenCalled();
    });

    it('should capture onupgradeneeded errors, chain existing onblocked handlers, and ignore stale events after switch', async () => {
      const requests: Array<ReturnType<typeof createFakeOpenRequest>> = [];
      vi.stubGlobal('indexedDB', {
        open: vi.fn(() => {
          const entry = createFakeOpenRequest();
          requests.push(entry);
          return entry.fakeRequest;
        }),
      });

      const dbName = signal<string | null>('upgrade-db');
      const dbRef = TestBed.runInInjectionContext(() => injectYjsIndexeddb(dbName, doc));

      const first = requests[0];
      // Normal onupgradeneeded delegates cleanly
      first.fakeRequest.onupgradeneeded?.({
        target: { result: first.fakeDb },
      } as unknown as IDBVersionChangeEvent);
      expect(first.fakeDb.createObjectStore).toHaveBeenCalled();
      expect(dbRef.error()).toBeNull();

      // Upgrade throwing populates error signal
      const upgradeErr = new Error('Schema upgrade failed');
      first.fakeDb.createObjectStore.mockImplementationOnce(() => {
        throw upgradeErr;
      });
      first.fakeRequest.onupgradeneeded?.({
        target: { result: first.fakeDb },
      } as unknown as IDBVersionChangeEvent);
      expect(dbRef.error()).toBe(upgradeErr);

      // Error normalization for event with target.error as Error, plain object, and empty fallback
      first.fakeRequest.onerror?.({
        target: { error: new Error('wrapped-err') },
      } as unknown as Event);
      expect(dbRef.error()?.message).toBe('wrapped-err');

      first.fakeRequest.onerror?.({} as Event);
      expect(dbRef.error()?.message).toBe('IndexedDB open request failed');

      // Switch database name so first request becomes stale
      dbName.set('upgrade-db-2');
      TestBed.flushEffects();
      expect(dbRef.error()).toBeNull();

      // Stale events from first request/db must be ignored
      first.fakeRequest.onerror?.({
        target: { error: new Error('stale-error') },
      } as unknown as Event);
      expect(dbRef.error()).toBeNull();

      first.fakeRequest.onsuccess?.({ target: { result: first.fakeDb } } as unknown as Event);
      await Promise.resolve();
      await Promise.resolve();
      expect(first.fakeDb.addEventListener).not.toHaveBeenCalled();
    });

    it('should fall back to db.onerror and db.onabort when IDBDatabase lacks addEventListener and restore on destroy', async () => {
      const prevOnError = vi.fn();
      const prevOnAbort = vi.fn();
      const minimalDb = {
        createObjectStore: vi.fn(),
        transaction: vi.fn(() => ({
          objectStore: vi.fn(() => ({
            get: vi.fn(() => ({ addEventListener: vi.fn() })),
            put: vi.fn(() => ({ addEventListener: vi.fn() })),
            add: vi.fn(() => ({ addEventListener: vi.fn() })),
            getAll: vi.fn(() => ({ addEventListener: vi.fn() })),
            count: vi.fn(() => ({ addEventListener: vi.fn() })),
            openCursor: vi.fn(() => ({ addEventListener: vi.fn() })),
          })),
        })),
        close: vi.fn(),
        onversionchange: null as ((event: Event) => void) | null,
        onerror: prevOnError as ((event: Event) => void) | null,
        onabort: prevOnAbort as ((event: Event) => void) | null,
      };
      const fakeRequest = {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        onerror: null as ((event: Event) => void) | null,
        onsuccess: null as ((event: Event) => void) | null,
        onupgradeneeded: null as ((event: IDBVersionChangeEvent) => void) | null,
        onblocked: null as ((event: IDBVersionChangeEvent) => void) | null,
        result: minimalDb,
      };
      vi.stubGlobal('indexedDB', {
        open: vi.fn(() => fakeRequest),
      });

      let dbRef!: ReturnType<typeof injectYjsIndexeddb>;
      runInInjectionContext(injector, () => {
        dbRef = injectYjsIndexeddb('legacy-db', doc);
      });

      fakeRequest.onsuccess?.({ target: { result: minimalDb } } as unknown as Event);
      await Promise.resolve();
      await Promise.resolve();

      const errEvent = { target: { error: new Error('legacy-error') } } as unknown as Event;
      minimalDb.onerror?.(errEvent);
      expect(dbRef.error()?.message).toBe('legacy-error');
      expect(prevOnError).toHaveBeenCalledWith(errEvent);

      const abortEvent = { target: { error: new Error('legacy-abort') } } as unknown as Event;
      minimalDb.onabort?.(abortEvent);
      expect(dbRef.error()?.message).toBe('legacy-abort');
      expect(prevOnAbort).toHaveBeenCalledWith(abortEvent);

      injector.destroy();
      expect(minimalDb.onerror).toBe(prevOnError);
      expect(minimalDb.onabort).toBe(prevOnAbort);
    });

    it('should still bind provider cleanly when indexedDB.open is non-writable', () => {
      const { fakeRequest } = createFakeOpenRequest();
      const readonlyIdb = {};
      Object.defineProperty(readonlyIdb, 'open', {
        value: vi.fn(() => fakeRequest),
        writable: false,
        configurable: true,
      });
      vi.stubGlobal('indexedDB', readonlyIdb);

      runInInjectionContext(injector, () => {
        const dbRef = injectYjsIndexeddb('readonly-open-db', doc);
        expect(dbRef.provider).not.toBeNull();
        expect(dbRef.error()).toBeNull();
      });
    });

    it('should reject whenSynced() after synchronous open errors and constructor throws', async () => {
      const securityError = new DOMException('IndexedDB is disabled', 'SecurityError');
      vi.stubGlobal('indexedDB', {
        open: vi.fn(() => {
          throw securityError;
        }),
      });

      await runInInjectionContext(injector, async () => {
        const dbRef = injectYjsIndexeddb('sync-open-err-db', doc);
        expect(dbRef.error()).toBe(securityError);
        await expect(dbRef.whenSynced()).rejects.toBe(securityError);
      });

      // Constructor catch path when IndexeddbPersistence constructor throws synchronously
      const { fakeRequest } = createFakeOpenRequest();
      vi.stubGlobal('indexedDB', {
        open: vi.fn(() => fakeRequest),
      });
      const ctorError = new Error('Constructor open failed');
      const throwingDoc = new Y.Doc();
      vi.spyOn(throwingDoc, 'on').mockImplementationOnce(() => {
        throw ctorError;
      });

      await runInInjectionContext(injector, async () => {
        const dbRef = injectYjsIndexeddb('ctor-open-err-db', throwingDoc);
        expect(dbRef.error()).toBe(ctorError);
        await expect(dbRef.whenSynced()).rejects.toBe(ctorError);
      });
      throwingDoc.destroy();
    });

    it('should reject pending and subsequent whenSynced() calls on async req.onerror', async () => {
      const { fakeRequest } = createFakeOpenRequest();
      vi.stubGlobal('indexedDB', {
        open: vi.fn(() => fakeRequest),
      });

      await runInInjectionContext(injector, async () => {
        const dbRef = injectYjsIndexeddb('async-err-db', doc);
        const pendingFirst = dbRef.whenSynced();
        const pendingSecond = dbRef.whenSynced();

        const quotaError = new DOMException('Quota exceeded', 'QuotaExceededError');
        fakeRequest.onerror?.({ target: { error: quotaError } } as unknown as Event);

        await expect(pendingFirst).rejects.toBe(quotaError);
        await expect(pendingSecond).rejects.toBe(quotaError);
        await expect(dbRef.whenSynced()).rejects.toBe(quotaError);
      });
    });

    it('should reject pending and subsequent whenSynced() calls on onupgradeneeded error', async () => {
      const { fakeRequest, fakeDb } = createFakeOpenRequest();
      vi.stubGlobal('indexedDB', {
        open: vi.fn(() => fakeRequest),
      });

      await runInInjectionContext(injector, async () => {
        const dbRef = injectYjsIndexeddb('upgrade-err-waiter-db', doc);
        const pending = dbRef.whenSynced();

        const upgradeErr = new Error('Upgrade schema failed');
        fakeDb.createObjectStore.mockImplementationOnce(() => {
          throw upgradeErr;
        });
        fakeRequest.onupgradeneeded?.({
          target: { result: fakeDb },
        } as unknown as IDBVersionChangeEvent);

        await expect(pending).rejects.toBe(upgradeErr);
        await expect(dbRef.whenSynced()).rejects.toBe(upgradeErr);
      });
    });

    it('should reject pending and subsequent whenSynced() calls on provider._db rejection', async () => {
      const { IndexeddbPersistence } = await import('y-indexeddb');
      const { fakeRequest } = createFakeOpenRequest();
      vi.stubGlobal('indexedDB', {
        open: vi.fn(() => fakeRequest),
      });

      let rejectDb!: (reason: Error) => void;
      const controlledDbPromise = new Promise<IDBDatabase>((_resolve, reject) => {
        rejectDb = reject;
      });
      let internalDbPromise: Promise<IDBDatabase> | undefined;
      let getCount = 0;

      Object.defineProperty(IndexeddbPersistence.prototype, '_db', {
        configurable: true,
        set(val: Promise<IDBDatabase>) {
          internalDbPromise = val;
        },
        get() {
          getCount += 1;
          // First read is y-indexeddb's own internal unguarded this._db.then() inside constructor;
          // subsequent reads are injectYjsIndexeddb's provider._db.then() attachment.
          return getCount === 1 ? internalDbPromise : controlledDbPromise;
        },
      });

      try {
        await runInInjectionContext(injector, async () => {
          const dbRef = injectYjsIndexeddb('db-reject-waiter-db', doc);
          const pending = dbRef.whenSynced();

          const dbOpenErr = new Error('Database open promise rejected');
          rejectDb(dbOpenErr);

          await expect(pending).rejects.toBe(dbOpenErr);
          await expect(dbRef.whenSynced()).rejects.toBe(dbOpenErr);
        });
      } finally {
        delete (IndexeddbPersistence.prototype as unknown as Record<string, unknown>)['_db'];
      }
    });

    it('should reject pending whenSynced() on reactive input switch and pause, and reject while paused', async () => {
      const requests: Array<ReturnType<typeof createFakeOpenRequest>> = [];
      vi.stubGlobal('indexedDB', {
        open: vi.fn(() => {
          const entry = createFakeOpenRequest();
          requests.push(entry);
          return entry.fakeRequest;
        }),
      });

      const dbName = signal<string | null>(null);
      const dbRef = TestBed.runInInjectionContext(() => injectYjsIndexeddb(dbName, doc));

      // Calling whenSynced() while initially paused rejects immediately
      await expect(dbRef.whenSynced()).rejects.toThrow(/paused|no active provider/i);

      // Activate first database and queue a waiter
      dbName.set('switch-db-a');
      TestBed.flushEffects();
      const pendingBeforeSwitch = dbRef.whenSynced();

      // Switching inputs tears down the previous provider and rejects pending waiters
      dbName.set('switch-db-b');
      TestBed.flushEffects();
      await expect(pendingBeforeSwitch).rejects.toThrow(/torn down/i);

      // A waiter on the new provider resolves when it hydrates
      const pendingAfterSwitch = dbRef.whenSynced();
      dbRef.provider!.emit('synced', [{ synced: true }]);
      await expect(pendingAfterSwitch).resolves.toBeUndefined();

      // Switching to a third DB then pausing to null rejects pending waiters and subsequent calls
      dbName.set('switch-db-c');
      TestBed.flushEffects();
      const pendingBeforePause = dbRef.whenSynced();

      dbName.set(null);
      TestBed.flushEffects();
      await expect(pendingBeforePause).rejects.toThrow(/torn down/i);
      await expect(dbRef.whenSynced()).rejects.toThrow(/paused|no active provider/i);
    });

    it('should reject pending and subsequent whenSynced() calls when injector is destroyed', async () => {
      const { fakeRequest } = createFakeOpenRequest();
      vi.stubGlobal('indexedDB', {
        open: vi.fn(() => fakeRequest),
      });

      let dbRef!: ReturnType<typeof injectYjsIndexeddb>;
      runInInjectionContext(injector, () => {
        dbRef = injectYjsIndexeddb('destroy-waiter-db', doc);
      });

      const pending = dbRef.whenSynced();
      injector.destroy();

      await expect(pending).rejects.toThrow(/destroyed/i);
      await expect(dbRef.whenSynced()).rejects.toThrow(/destroyed/i);
    });

    it('should keep req.onblocked non-fatal so pending whenSynced() still resolves on subsequent sync', async () => {
      const { fakeRequest } = createFakeOpenRequest();
      vi.stubGlobal('indexedDB', {
        open: vi.fn(() => fakeRequest),
      });

      await runInInjectionContext(injector, async () => {
        const dbRef = injectYjsIndexeddb('blocked-nonfatal-db', doc);
        const pending = dbRef.whenSynced();

        fakeRequest.onblocked?.({} as IDBVersionChangeEvent);
        expect(dbRef.error()?.message).toContain('blocked');

        dbRef.provider!.emit('synced', [{ synced: true }]);
        await expect(pending).resolves.toBeUndefined();
      });
    });

    it('should produce zero unhandled rejections on open failures or teardown without whenSynced() callers', async () => {
      const unhandledRejections: unknown[] = [];
      const onUnhandled = (reason: unknown) => {
        unhandledRejections.push(reason);
      };
      process.on('unhandledRejection', onUnhandled);

      try {
        // 1. Synchronous open error without waiters
        vi.stubGlobal('indexedDB', {
          open: vi.fn(() => {
            throw new DOMException('Disabled', 'SecurityError');
          }),
        });
        runInInjectionContext(injector, () => {
          injectYjsIndexeddb('no-waiter-sync-err', doc);
        });

        // 2. Async req.onerror and onupgradeneeded error without waiters
        const { fakeRequest, fakeDb } = createFakeOpenRequest();
        vi.stubGlobal('indexedDB', {
          open: vi.fn(() => fakeRequest),
        });
        runInInjectionContext(injector, () => {
          injectYjsIndexeddb('no-waiter-async-err', doc);
        });
        fakeDb.createObjectStore.mockImplementationOnce(() => {
          throw new Error('Upgrade error');
        });
        fakeRequest.onupgradeneeded?.({
          target: { result: fakeDb },
        } as unknown as IDBVersionChangeEvent);
        fakeRequest.onerror?.({
          target: { error: new Error('Open error') },
        } as unknown as Event);

        // 3. Injector destroy without waiters
        injector.destroy();

        await Promise.resolve();
        await Promise.resolve();
        expect(unhandledRejections).toHaveLength(0);
      } finally {
        process.off('unhandledRejection', onUnhandled);
      }
    });
  });
});
