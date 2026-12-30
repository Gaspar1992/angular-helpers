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

      providerA.emit('synced', [{ synced: true }]);
      expect(dbRef.synced()).toBe(true);
      expect(dbRef.isHydrated()).toBe(true);
      expect(dbRef.isHydrating()).toBe(false);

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
  });
});
