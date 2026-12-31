import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpBackend, HttpResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { INDEXED_DB, NAVIGATOR, provideUniversalBrowserMocks, WINDOW } from '@angular-helpers/core';
import { OfflineSyncService } from './offline-sync.service';
import { OFFLINE_SYNC_SERVICE_DEFAULTS } from './offline-sync.constants';
import { STORAGE_LOGGER } from '@angular-helpers/storage';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

function createStatefulFakeIndexedDB() {
  const databases = new Map<
    string,
    { version: number; stores: Map<string, Map<string, unknown>> }
  >();

  const makeDB = (
    name: string,
    state: { version: number; stores: Map<string, Map<string, unknown>> },
  ) => ({
    name,
    version: state.version,
    objectStoreNames: {
      contains: (storeName: string) => state.stores.has(storeName),
    },
    createObjectStore: (storeName: string) => {
      if (!state.stores.has(storeName)) {
        state.stores.set(storeName, new Map());
      }
      return {};
    },
    transaction: (storeName: string) => {
      const storeMap = state.stores.get(storeName);
      if (!storeMap) {
        throw Object.assign(new Error(`Object store '${storeName}' not found`), {
          name: 'NotFoundError',
        });
      }
      return {
        objectStore: () => ({
          count: () => {
            const req: {
              result: number;
              onsuccess: (() => void) | null;
              onerror: (() => void) | null;
            } = {
              result: storeMap.size,
              onsuccess: null,
              onerror: null,
            };
            queueMicrotask(() => req.onsuccess?.());
            return req;
          },
        }),
      };
    },
    close: vi.fn(),
  });

  const indexedDB = {
    open: vi.fn((name: string, requestedVersion?: number) => {
      const openReq: {
        result: unknown;
        error: unknown;
        transaction: { abort: () => void } | null;
        onupgradeneeded: ((event: IDBVersionChangeEvent) => void) | null;
        onsuccess: (() => void) | null;
        onerror: (() => void) | null;
      } = {
        result: null,
        error: null,
        transaction: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
      };

      queueMicrotask(() => {
        const existing = databases.get(name);
        const oldVersion = existing ? existing.version : 0;

        if (requestedVersion !== undefined && existing && requestedVersion < existing.version) {
          openReq.error = Object.assign(new Error('VersionError'), { name: 'VersionError' });
          openReq.onerror?.();
          return;
        }

        const targetVersion = requestedVersion ?? (existing ? existing.version : 1);
        const needsUpgrade = !existing || targetVersion > oldVersion;

        if (needsUpgrade) {
          const pendingStores = new Map<string, Map<string, unknown>>();
          if (existing) {
            for (const [k, v] of existing.stores.entries()) {
              pendingStores.set(k, new Map(v));
            }
          }
          const pendingState = { version: targetVersion, stores: pendingStores };
          const db = makeDB(name, pendingState);
          let aborted = false;

          openReq.result = db;
          openReq.transaction = {
            abort: () => {
              aborted = true;
            },
          };

          openReq.onupgradeneeded?.({
            oldVersion,
            newVersion: targetVersion,
          } as IDBVersionChangeEvent);

          if (aborted) {
            openReq.error = Object.assign(new Error('AbortError'), { name: 'AbortError' });
            openReq.onerror?.();
            return;
          }

          databases.set(name, pendingState);
          openReq.onsuccess?.();
          return;
        }

        openReq.result = makeDB(name, existing);
        openReq.onsuccess?.();
      });

      return openReq;
    }),
  };

  return { indexedDB, databases };
}

describe('OfflineSyncService', () => {
  let service: OfflineSyncService;
  let mockHttpBackend: any;
  let mockWindow: EventTarget;
  let mockNavigator: { onLine: boolean };
  let mockIndexedDB: any;
  let dbStore: Map<string, any>;

  function configureService(
    overrides: { indexedDB?: any; platformId?: string; httpBackend?: any } = {},
  ) {
    TestBed.resetTestingModule();
    const httpBackendProvider =
      'httpBackend' in overrides
        ? [{ provide: HttpBackend, useValue: overrides.httpBackend }]
        : [{ provide: HttpBackend, useValue: mockHttpBackend }];

    TestBed.configureTestingModule({
      providers: [
        OfflineSyncService,
        ...httpBackendProvider,
        { provide: WINDOW, useValue: mockWindow },
        { provide: NAVIGATOR, useValue: mockNavigator },
        {
          provide: INDEXED_DB,
          useValue: 'indexedDB' in overrides ? overrides.indexedDB : mockIndexedDB,
        },
        ...(overrides.platformId ? [{ provide: PLATFORM_ID, useValue: overrides.platformId }] : []),
      ],
    });
    return TestBed.inject(OfflineSyncService);
  }

  beforeEach(() => {
    vi.useFakeTimers();
    dbStore = new Map();
    mockWindow = new EventTarget();
    mockNavigator = { onLine: true };

    mockHttpBackend = {
      handle: vi.fn().mockImplementation(() => {
        return of(
          new HttpResponse({
            status: 200,
            statusText: 'OK',
            body: { success: true, pendingCount: 0 },
          }),
        );
      }),
    };

    const mockIDBRequest = (result: any = null) => {
      const r: any = { onsuccess: null, onerror: null, result };
      return r;
    };

    const mockIDBTransaction = {
      objectStore: vi.fn().mockImplementation(() => {
        return {
          count: vi.fn().mockImplementation(() => {
            const r = mockIDBRequest(dbStore.size);
            queueMicrotask(() => r.onsuccess?.());
            return r;
          }),
        };
      }),
    };

    const mockDB = {
      objectStoreNames: {
        contains: vi.fn().mockReturnValue(true),
      },
      transaction: vi.fn().mockReturnValue(mockIDBTransaction),
      close: vi.fn(),
    };

    const mockIDBOpenRequest = {
      result: mockDB,
      onsuccess: null,
      onerror: null,
    };

    mockIndexedDB = {
      open: vi.fn().mockImplementation(() => {
        queueMicrotask(() => mockIDBOpenRequest.onsuccess?.());
        return mockIDBOpenRequest;
      }),
    };

    service = configureService();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should initialize with correct online status and pending count', async () => {
    expect(service.isOnline()).toBe(true);

    await new Promise((resolve) => queueMicrotask(resolve));
    expect(service.pendingSyncsCount()).toBe(0);
  });

  it('should react to window online event and trigger sync', async () => {
    const triggerSyncSpy = vi.spyOn(service, 'triggerSync');

    mockNavigator.onLine = false;
    mockWindow.dispatchEvent(new Event('offline'));
    expect(service.isOnline()).toBe(false);

    mockNavigator.onLine = true;
    mockWindow.dispatchEvent(new Event('online'));

    expect(service.isOnline()).toBe(true);
    expect(triggerSyncSpy).toHaveBeenCalled();
  });

  it('should not trigger sync when offline', () => {
    const consoleWarnSpy = vi
      .spyOn(TestBed.inject(STORAGE_LOGGER), 'warn')
      .mockImplementation(() => {});
    mockHttpBackend.handle.mockClear();
    mockNavigator.onLine = false;

    service.triggerSync();
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      '[OfflineSyncService] Cannot trigger sync while offline.',
    );
    expect(mockHttpBackend.handle).not.toHaveBeenCalled();

    consoleWarnSpy.mockRestore();
  });

  it('should trigger sync and update pendingSyncsCount from response body', async () => {
    mockHttpBackend.handle.mockReturnValue(
      of(
        new HttpResponse({
          status: 200,
          body: { success: true, pendingCount: 5 },
        }),
      ),
    );

    service.triggerSync();
    expect(mockHttpBackend.handle).toHaveBeenCalled();
    expect(service.pendingSyncsCount()).toBe(5);
  });

  it('should fallback to checkPendingCount if response body has no pendingCount', async () => {
    mockHttpBackend.handle.mockReturnValue(
      of(
        new HttpResponse({
          status: 200,
          body: { success: true },
        }),
      ),
    );
    const checkPendingSpy = vi.spyOn(service, 'checkPendingCount');

    service.triggerSync();
    expect(checkPendingSpy).toHaveBeenCalled();
  });

  it('should warn and check pending count when HttpBackend is not available', () => {
    const consoleWarnSpy = vi
      .spyOn(TestBed.inject(STORAGE_LOGGER), 'warn')
      .mockImplementation(() => {});
    const checkPendingSpy = vi.spyOn(service, 'checkPendingCount');

    // Simulate HttpBackend being absent
    (service as any).httpBackend = null;

    service.triggerSync();
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      expect.stringContaining('[OfflineSyncService] HttpBackend not available'),
    );
    expect(checkPendingSpy).toHaveBeenCalled();

    consoleWarnSpy.mockRestore();
  });

  it('should handle sync errors gracefully and check pending count', async () => {
    const consoleErrorSpy = vi
      .spyOn(TestBed.inject(STORAGE_LOGGER), 'error')
      .mockImplementation(() => {});
    mockHttpBackend.handle.mockReturnValue(throwError(() => new Error('Sync failed')));

    dbStore.set('1', { id: '1' });
    const checkPendingSpy = vi.spyOn(service, 'checkPendingCount');

    service.triggerSync();

    await new Promise((resolve) => queueMicrotask(resolve));
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining('[OfflineSyncService] Error draining offline queue:'),
      expect.any(Error),
    );
    expect(checkPendingSpy).toHaveBeenCalled();
    expect(service.pendingSyncsCount()).toBe(1);

    consoleErrorSpy.mockRestore();
  });

  describe('OFFLINE_SYNC_SERVICE_DEFAULTS', () => {
    it('should expose URL_STATUS and DB_VERSION 2 while preserving existing keys', () => {
      expect(OFFLINE_SYNC_SERVICE_DEFAULTS.DB_NAME).toBe('ah_offline_sync');
      expect(OFFLINE_SYNC_SERVICE_DEFAULTS.DB_VERSION).toBe(2);
      expect(OFFLINE_SYNC_SERVICE_DEFAULTS.STORE_NAME).toBe('requests');
      expect(OFFLINE_SYNC_SERVICE_DEFAULTS.TX_READONLY).toBe('readonly');
      expect(OFFLINE_SYNC_SERVICE_DEFAULTS.URL_STATUS).toBe(
        'https://angular-helpers.local/offline-sync-status',
      );
      expect(OFFLINE_SYNC_SERVICE_DEFAULTS.URL_DRAIN).toBe(
        'https://angular-helpers.local/offline-sync-drain',
      );
      expect(OFFLINE_SYNC_SERVICE_DEFAULTS.HTTP_METHOD_GET).toBe('GET');
      expect(OFFLINE_SYNC_SERVICE_DEFAULTS.EVENT_ONLINE).toBe('online');
      expect(OFFLINE_SYNC_SERVICE_DEFAULTS.EVENT_OFFLINE).toBe('offline');
    });
  });

  describe('checkPendingCount via HttpBackend and IndexedDB fallback', () => {
    it('should query URL_STATUS via HttpBackend and update pendingSyncsCount without opening IndexedDB', async () => {
      mockIndexedDB.open.mockClear();
      mockHttpBackend.handle.mockReturnValue(
        of(
          new HttpResponse({
            status: 200,
            body: { online: true, pendingCount: 7 },
          }),
        ),
      );

      const count = await service.checkPendingCount();

      expect(count).toBe(7);
      expect(service.pendingSyncsCount()).toBe(7);
      expect(mockHttpBackend.handle).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'GET',
          url: OFFLINE_SYNC_SERVICE_DEFAULTS.URL_STATUS,
        }),
      );
      expect(mockIndexedDB.open).not.toHaveBeenCalled();
    });

    it('should fall back to IndexedDB probe when URL_STATUS request fails', async () => {
      dbStore.set('req-1', { id: 'req-1' });
      dbStore.set('req-2', { id: 'req-2' });
      mockHttpBackend.handle.mockReturnValue(throwError(() => new Error('Worker unavailable')));

      const count = await service.checkPendingCount();

      expect(count).toBe(2);
      expect(service.pendingSyncsCount()).toBe(2);
      expect(mockIndexedDB.open).toHaveBeenCalledWith(OFFLINE_SYNC_SERVICE_DEFAULTS.DB_NAME);
    });

    it('should fall back to IndexedDB probe when HttpBackend throws synchronously', async () => {
      dbStore.set('req-1', { id: 'req-1' });
      mockHttpBackend.handle.mockImplementation(() => {
        throw new Error('Sync failure');
      });

      const count = await service.checkPendingCount();

      expect(count).toBe(1);
      expect(service.pendingSyncsCount()).toBe(1);
    });

    it('should never create a new IndexedDB database when HttpBackend is unavailable and ah_offline_sync does not exist', async () => {
      const { indexedDB, databases } = createStatefulFakeIndexedDB();
      const standaloneService = configureService({
        httpBackend: null,
        indexedDB,
      });

      const count = await standaloneService.checkPendingCount();

      expect(count).toBe(0);
      expect(standaloneService.pendingSyncsCount()).toBe(0);
      expect(databases.has(OFFLINE_SYNC_SERVICE_DEFAULTS.DB_NAME)).toBe(false);
    });

    it('should read pending count from an existing IndexedDB database without HttpBackend', async () => {
      const { indexedDB, databases } = createStatefulFakeIndexedDB();
      databases.set(OFFLINE_SYNC_SERVICE_DEFAULTS.DB_NAME, {
        version: 2,
        stores: new Map([
          [
            OFFLINE_SYNC_SERVICE_DEFAULTS.STORE_NAME,
            new Map([
              ['1', { id: '1' }],
              ['2', { id: '2' }],
              ['3', { id: '3' }],
            ]),
          ],
        ]),
      });

      const standaloneService = configureService({
        httpBackend: null,
        indexedDB,
      });

      const count = await standaloneService.checkPendingCount();

      expect(count).toBe(3);
      expect(standaloneService.pendingSyncsCount()).toBe(3);
      expect(databases.get(OFFLINE_SYNC_SERVICE_DEFAULTS.DB_NAME)?.version).toBe(2);
    });
  });

  describe('checkPendingCount edge cases', () => {
    it('should resolve to 0 when indexedDB is undefined', async () => {
      const noIdbService = configureService({ httpBackend: null, indexedDB: undefined });
      const count = await noIdbService.checkPendingCount();
      expect(count).toBe(0);
      expect(noIdbService.pendingSyncsCount()).toBe(0);
    });

    it('should resolve to 0 when store name does not exist in db', async () => {
      const closeSpy = vi.fn();
      const mockDBWithoutStore = {
        objectStoreNames: { contains: vi.fn().mockReturnValue(false) },
        close: closeSpy,
      };
      const openReq: any = {
        result: mockDBWithoutStore,
        onsuccess: null,
        onerror: null,
      };
      const customService = configureService({
        httpBackend: null,
        indexedDB: { open: vi.fn().mockReturnValue(openReq) },
      });

      const promise = customService.checkPendingCount();
      openReq.onsuccess();

      const count = await promise;
      expect(count).toBe(0);
      expect(closeSpy).toHaveBeenCalled();
    });

    it('should resolve to 0 when countRequest errors', async () => {
      const closeSpy = vi.fn();
      const countReq: any = { onsuccess: null, onerror: null };
      const mockDB = {
        objectStoreNames: { contains: vi.fn().mockReturnValue(true) },
        transaction: vi.fn().mockReturnValue({
          objectStore: vi.fn().mockReturnValue({
            count: vi.fn().mockReturnValue(countReq),
          }),
        }),
        close: closeSpy,
      };

      const openReq: any = { result: mockDB, onsuccess: null, onerror: null };
      const customService = configureService({
        httpBackend: null,
        indexedDB: { open: vi.fn().mockReturnValue(openReq) },
      });

      const promise = customService.checkPendingCount();
      openReq.onsuccess();
      countReq.onerror();

      const count = await promise;
      expect(count).toBe(0);
      expect(closeSpy).toHaveBeenCalled();
    });

    it('should resolve to 0 when indexedDB.open errors', async () => {
      const openReq: any = { onsuccess: null, onerror: null };
      const customService = configureService({
        httpBackend: null,
        indexedDB: { open: vi.fn().mockReturnValue(openReq) },
      });

      const promise = customService.checkPendingCount();
      openReq.onerror();

      const count = await promise;
      expect(count).toBe(0);
    });

    it('should resolve to 0 and catch when indexedDB.open throws synchronously', async () => {
      const customService = configureService({
        httpBackend: null,
        indexedDB: {
          open: vi.fn().mockImplementation(() => {
            throw new Error('Database locked');
          }),
        },
      });
      const consoleErrorSpy = vi
        .spyOn(TestBed.inject(STORAGE_LOGGER), 'error')
        .mockImplementation(() => {});

      const count = await customService.checkPendingCount();
      expect(count).toBe(0);
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('[OfflineSyncService] Error opening IndexedDB:'),
        expect.any(Error),
      );

      consoleErrorSpy.mockRestore();
    });
  });

  describe('SSR / non-browser environment', () => {
    it('should initialize gracefully when running outside browser with provideUniversalBrowserMocks()', async () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          OfflineSyncService,
          { provide: PLATFORM_ID, useValue: 'server' },
          provideUniversalBrowserMocks(),
        ],
      });
      const ssrService = TestBed.inject(OfflineSyncService);
      expect(ssrService.isOnline()).toBe(true);
      await expect(ssrService.checkPendingCount()).resolves.toBe(0);
    });
  });
});
