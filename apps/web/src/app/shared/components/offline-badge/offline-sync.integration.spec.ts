import { HttpBackend, HttpRequest, HttpResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { from } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { INDEXED_DB, NAVIGATOR, WINDOW } from '@angular-helpers/core';
import {
  OFFLINE_SYNC_SERVICE_DEFAULTS,
  OfflineSyncService,
} from '@angular-helpers/storage/offline-sync';
import {
  IndexedDBQueueStore,
  offlineSyncQueueInterceptor,
  type SerializableRequest,
  type SerializableResponse,
} from '@angular-helpers/worker-http/interceptors';

function createSharedFakeIndexedDB() {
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
          add: (item: { id: string }) => {
            storeMap.set(item.id, item);
            const req: {
              result: string;
              onsuccess: (() => void) | null;
              onerror: (() => void) | null;
            } = {
              result: item.id,
              onsuccess: null,
              onerror: null,
            };
            queueMicrotask(() => req.onsuccess?.());
            return req;
          },
          getAll: () => {
            const req: {
              result: unknown[];
              onsuccess: (() => void) | null;
              onerror: (() => void) | null;
            } = {
              result: Array.from(storeMap.values()),
              onsuccess: null,
              onerror: null,
            };
            queueMicrotask(() => req.onsuccess?.());
            return req;
          },
          delete: (id: string) => {
            storeMap.delete(id);
            const req: {
              result: undefined;
              onsuccess: (() => void) | null;
              onerror: (() => void) | null;
            } = {
              result: undefined,
              onsuccess: null,
              onerror: null,
            };
            queueMicrotask(() => req.onsuccess?.());
            return req;
          },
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

function toSerializableRequest(req: HttpRequest<unknown>): SerializableRequest {
  return {
    method: req.method,
    url: req.url,
    headers: {},
    params: {},
    body: req.body,
    responseType: 'json',
    withCredentials: req.withCredentials,
    context: {},
  };
}

describe('OfflineSyncService + offlineSyncQueueInterceptor integration', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('allows enqueue(), count(), and URL_DRAIN to succeed when OfflineSyncService bootstraps before offlineSyncQueueInterceptor on an empty IndexedDB', async () => {
    const { indexedDB, databases } = createSharedFakeIndexedDB();
    const nav = { onLine: true };
    const win = new EventTarget();

    vi.stubGlobal('indexedDB', indexedDB);
    vi.stubGlobal('navigator', nav);

    // 1. Bootstrap OfflineSyncService FIRST on a completely empty IndexedDB (no worker yet)
    TestBed.configureTestingModule({
      providers: [
        OfflineSyncService,
        { provide: HttpBackend, useValue: null },
        { provide: WINDOW, useValue: win },
        { provide: NAVIGATOR, useValue: nav },
        { provide: INDEXED_DB, useValue: indexedDB },
      ],
    });
    const standaloneService = TestBed.inject(OfflineSyncService);
    expect(await standaloneService.checkPendingCount()).toBe(0);
    // Non-creating probe must NOT have created an empty v1 database
    expect(databases.has(OFFLINE_SYNC_SERVICE_DEFAULTS.DB_NAME)).toBe(false);

    // 2. Now initialize offlineSyncQueueInterceptor with IndexedDBQueueStore and wire HttpBackend
    const store = new IndexedDBQueueStore();
    const interceptor = offlineSyncQueueInterceptor({ store });
    const next = vi.fn(async (req: SerializableRequest): Promise<SerializableResponse> => ({
      status: 201,
      statusText: 'Created',
      headers: {},
      body: { ok: true },
      url: req.url,
    }));

    const bridgedBackend: HttpBackend = {
      handle: (req: HttpRequest<unknown>) =>
        from(
          interceptor(toSerializableRequest(req), next).then(
            (res) =>
              new HttpResponse({
                status: res.status,
                statusText: res.statusText,
                body: res.body,
                url: res.url,
              }),
          ),
        ),
    };

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        OfflineSyncService,
        { provide: HttpBackend, useValue: bridgedBackend },
        { provide: WINDOW, useValue: win },
        { provide: NAVIGATOR, useValue: nav },
        { provide: INDEXED_DB, useValue: indexedDB },
      ],
    });
    const service = TestBed.inject(OfflineSyncService);
    expect(await service.checkPendingCount()).toBe(0);

    // 3. Go offline and submit a mutation
    nav.onLine = false;
    win.dispatchEvent(new Event('offline'));
    expect(service.isOnline()).toBe(false);

    const mutationReq: SerializableRequest = {
      method: 'POST',
      url: 'https://api.example.com/todos',
      headers: {},
      params: {},
      body: { title: 'Sync me' },
      responseType: 'json',
      withCredentials: false,
      context: {},
    };
    const queuedRes = await interceptor(mutationReq, next);
    expect(queuedRes.status).toBe(202);
    expect((queuedRes.body as { queued: boolean }).queued).toBe(true);
    expect(next).not.toHaveBeenCalled();

    // 4. Verify count() and OfflineSyncService.checkPendingCount() both report 1
    expect(await store.count()).toBe(1);
    expect(await service.checkPendingCount()).toBe(1);
    expect(service.pendingSyncsCount()).toBe(1);

    // 5. Come back online and drain via URL_DRAIN
    nav.onLine = true;
    const drainRes = await interceptor(
      {
        ...mutationReq,
        method: 'GET',
        url: OFFLINE_SYNC_SERVICE_DEFAULTS.URL_DRAIN,
      },
      next,
    );

    expect(drainRes.status).toBe(200);
    expect(drainRes.body as { success: boolean; pendingCount: number }).toMatchObject({
      success: true,
      pendingCount: 0,
    });
    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0][0].body).toEqual({ title: 'Sync me' });
    expect(await store.count()).toBe(0);
    expect(await service.checkPendingCount()).toBe(0);
    expect(service.pendingSyncsCount()).toBe(0);
  });
});
