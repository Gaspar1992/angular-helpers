import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpBackend, HttpResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { INDEXED_DB, NAVIGATOR, provideUniversalBrowserMocks, WINDOW } from '@angular-helpers/core';
import { OfflineSyncService } from './offline-sync.service';
import { STORAGE_LOGGER } from '@angular-helpers/storage';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

describe('OfflineSyncService', () => {
  let service: OfflineSyncService;
  let mockHttpBackend: any;
  let mockWindow: EventTarget;
  let mockNavigator: { onLine: boolean };
  let mockIndexedDB: any;
  let dbStore: Map<string, any>;

  function configureService(overrides: { indexedDB?: any; platformId?: string } = {}) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        OfflineSyncService,
        { provide: HttpBackend, useValue: mockHttpBackend },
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

  describe('checkPendingCount edge cases', () => {
    it('should resolve to 0 when indexedDB is undefined', async () => {
      const noIdbService = configureService({ indexedDB: undefined });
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
        indexedDB: { open: vi.fn().mockReturnValue(openReq) },
      });

      const promise = customService.checkPendingCount();
      openReq.onerror();

      const count = await promise;
      expect(count).toBe(0);
    });

    it('should resolve to 0 and catch when indexedDB.open throws synchronously', async () => {
      const customService = configureService({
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
