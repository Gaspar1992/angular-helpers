import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { injectEntityStore } from '@angular-helpers/storage/entity-store';
import { LocalStorageTransport, WorkerStorageTransport } from '@angular-helpers/storage/transports';
import { serializeData } from '@angular-helpers/storage/worker';
import { StorageDemoComponent } from './storage-demo.component';
import * as fpsTrackerModule from './storage-fps-tracker';
import {
  STORAGE_DEMO_CRYPTO_OPTIONS,
  StorageCryptoWidgetComponent,
  type StorageCryptoState,
} from './widgets/storage-crypto-widget.component';
import {
  StorageSyncWidgetComponent,
  type StorageSyncState,
} from './widgets/storage-sync-widget.component';
import type { StorageBenchmarkState } from './widgets/storage-benchmark-widget.component';
import {
  StorageEntitiesWidgetComponent,
  type StorageEntitiesState,
} from './widgets/storage-entities-widget.component';
import type { StorageToonState } from './widgets/storage-toon-widget.component';

vi.mock('@angular-helpers/storage/entity-store', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@angular-helpers/storage/entity-store')>();
  return {
    ...actual,
    injectEntityStore: vi.fn((...args: Parameters<typeof actual.injectEntityStore>) =>
      actual.injectEntityStore(...args),
    ),
  };
});

function createFakeIndexedDb() {
  const databases = new Map<string, Map<string, Map<string, unknown>>>();

  const createRequest = <T>(executor: () => T) => {
    const req: {
      result?: T;
      error?: unknown;
      onsuccess: ((ev?: unknown) => void) | null;
      onerror: ((ev?: unknown) => void) | null;
      onupgradeneeded?: ((ev?: unknown) => void) | null;
    } = {
      onsuccess: null,
      onerror: null,
      onupgradeneeded: null,
    };
    queueMicrotask(() => {
      try {
        req.result = executor();
        req.onsuccess?.({});
      } catch (err) {
        req.error = err;
        req.onerror?.({});
      }
    });
    return req;
  };

  const indexedDBMock = {
    databases,
    open: vi.fn((dbName: string, version = 1) => {
      const req: {
        result?: unknown;
        error?: unknown;
        onsuccess: ((ev?: unknown) => void) | null;
        onerror: ((ev?: unknown) => void) | null;
        onupgradeneeded: ((ev?: unknown) => void) | null;
      } = {
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
      };
      queueMicrotask(() => {
        let stores = databases.get(dbName);
        const needsUpgrade = !stores;
        if (!stores) {
          stores = new Map();
          databases.set(dbName, stores);
        }
        const db = {
          version,
          objectStoreNames: {
            contains: (name: string) => stores!.has(name),
          },
          createObjectStore: (name: string) => {
            if (!stores!.has(name)) {
              stores!.set(name, new Map());
            }
          },
          transaction: (storeName: string) => ({
            objectStore: (name: string) => {
              const store = stores!.get(name) ?? stores!.get(storeName)!;
              return {
                put: (value: unknown, key: string) =>
                  createRequest(() => {
                    store.set(key, value);
                    return key;
                  }),
                get: (key: string) => createRequest(() => store.get(key)),
                delete: (key: string) =>
                  createRequest(() => {
                    store.delete(key);
                    return undefined;
                  }),
              };
            },
          }),
          close: vi.fn(),
          onversionchange: null,
          onclose: null,
          onerror: null,
        };
        req.result = db;
        if (needsUpgrade || !stores.has('bench_kv')) {
          req.onupgradeneeded?.({});
        }
        req.onsuccess?.({});
      });
      return req;
    }),
  };

  return indexedDBMock;
}

function createFakeCacheStorage() {
  const cachesMap = new Map<string, Map<string, Response>>();

  const cacheStorage = {
    cachesMap,
    open: vi.fn(async (cacheName: string) => {
      let bucket = cachesMap.get(cacheName);
      if (!bucket) {
        bucket = new Map<string, Response>();
        cachesMap.set(cacheName, bucket);
      }
      return {
        put: vi.fn(async (url: string, response: Response) => {
          bucket!.set(url, response);
        }),
        match: vi.fn(async (url: string) => {
          const hit = bucket!.get(url);
          return hit ? hit.clone() : undefined;
        }),
        delete: vi.fn(async (url: string) => bucket!.delete(url)),
      };
    }),
    delete: vi.fn(async (cacheName: string) => cachesMap.delete(cacheName)),
  };

  return cacheStorage;
}

async function flushAsync(ticks = 6): Promise<void> {
  for (let i = 0; i < ticks; i++) {
    await new Promise((r) => setTimeout(r, 0));
  }
}

describe('StorageDemoComponent', () => {
  const originalBroadcastChannel = globalThis.BroadcastChannel;
  const originalIndexedDB = globalThis.indexedDB;
  const originalCaches = globalThis.caches;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    if (originalBroadcastChannel === undefined) {
      delete (globalThis as Record<string, unknown>)['BroadcastChannel'];
    } else {
      globalThis.BroadcastChannel = originalBroadcastChannel;
    }
    if (originalIndexedDB === undefined) {
      delete (globalThis as Record<string, unknown>)['indexedDB'];
    } else {
      Object.defineProperty(globalThis, 'indexedDB', {
        value: originalIndexedDB,
        configurable: true,
        writable: true,
      });
    }
    if (originalCaches === undefined) {
      delete (globalThis as Record<string, unknown>)['caches'];
    } else {
      Object.defineProperty(globalThis, 'caches', {
        value: originalCaches,
        configurable: true,
        writable: true,
      });
    }
  });

  function setup(options?: {
    workerWrite?: ReturnType<typeof vi.fn>;
    workerRead?: ReturnType<typeof vi.fn>;
    localDelete?: ReturnType<typeof vi.fn>;
    localRead?: ReturnType<typeof vi.fn>;
    localWrite?: ReturnType<typeof vi.fn>;
  }) {
    let onChangeCallback: ((val: unknown) => void) | null = null;

    const workerTransport = {
      write: options?.workerWrite ?? vi.fn().mockResolvedValue(undefined),
      read: options?.workerRead ?? vi.fn().mockResolvedValue(null),
      onChange: vi.fn((_key: string, cb: (val: unknown) => void) => {
        onChangeCallback = cb;
        return () => undefined;
      }),
    };

    const localTransport = {
      write: options?.localWrite ?? vi.fn().mockResolvedValue(undefined),
      read: options?.localRead ?? vi.fn().mockResolvedValue(null),
      delete: options?.localDelete ?? vi.fn().mockResolvedValue(undefined),
    };

    TestBed.overrideComponent(StorageDemoComponent, {
      set: {
        providers: [
          { provide: WorkerStorageTransport, useValue: workerTransport },
          { provide: LocalStorageTransport, useValue: localTransport },
        ],
      },
    });

    const fixture = TestBed.createComponent(StorageDemoComponent);
    fixture.detectChanges();
    return {
      fixture,
      workerTransport,
      localTransport,
      triggerSync: (val: unknown) => onChangeCallback?.(val),
    };
  }

  it('disables crypto buttons with spinner while pending and shows error banner on encrypt/decrypt failure', async () => {
    let resolveWrite!: () => void;
    const workerWrite = vi.fn().mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveWrite = resolve;
        }),
    );

    const { fixture, workerTransport } = setup({ workerWrite });
    const el = fixture.nativeElement as HTMLElement;
    const component = fixture.componentInstance as unknown as {
      cryptoState: StorageCryptoState;
      clearLogs(): void;
    };

    component.cryptoState.cryptoModel.set('Top secret payload');
    fixture.detectChanges();

    const encryptBtn = el.querySelector('[data-testid="crypto-encrypt-btn"]') as HTMLButtonElement;
    const decryptBtn = el.querySelector('[data-testid="crypto-decrypt-btn"]') as HTMLButtonElement;

    const encryptPromise = component.cryptoState.onEncrypt();
    fixture.detectChanges();

    expect(encryptBtn.disabled).toBe(true);
    expect(decryptBtn.disabled).toBe(true);
    expect(encryptBtn.textContent).toContain('Encrypting...');

    resolveWrite();
    await encryptPromise;
    fixture.detectChanges();

    expect(encryptBtn.disabled).toBe(false);
    expect(decryptBtn.disabled).toBe(false);

    // Trigger encrypt failure and retry
    workerTransport.write.mockRejectedValueOnce(new Error('Worker write crashed'));
    await component.cryptoState.onEncrypt();
    fixture.detectChanges();

    let errorBanner = el.querySelector('[data-testid="crypto-error-banner"]');
    expect(errorBanner?.getAttribute('role')).toBe('alert');
    expect(errorBanner?.textContent).toContain('Worker write crashed');

    workerTransport.write.mockResolvedValueOnce(undefined);
    let retryBtn = Array.from(errorBanner?.querySelectorAll('button') ?? []).find(
      (b) => b.textContent?.trim() === 'Retry',
    ) as HTMLButtonElement;
    retryBtn.click();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="crypto-error-banner"]')).toBeNull();

    // Trigger decrypt failure and retry
    workerTransport.read.mockRejectedValueOnce(new Error('Ciphertext corrupted'));
    await component.cryptoState.onDecrypt();
    fixture.detectChanges();

    errorBanner = el.querySelector('[data-testid="crypto-error-banner"]');
    expect(errorBanner?.getAttribute('role')).toBe('alert');
    expect(errorBanner?.textContent).toContain('Ciphertext corrupted');

    workerTransport.read.mockResolvedValueOnce('Recovered plaintext');
    retryBtn = Array.from(errorBanner?.querySelectorAll('button') ?? []).find(
      (b) => b.textContent?.trim() === 'Retry',
    ) as HTMLButtonElement;
    retryBtn.click();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="crypto-error-banner"]')).toBeNull();
    component.clearLogs();
    fixture.destroy();
  });

  it('shows inline parse error and hides stale metrics for invalid JSON in TOON tab', async () => {
    const { fixture } = setup();
    const el = fixture.nativeElement as HTMLElement;
    const component = fixture.componentInstance as unknown as {
      setTab(tab: 'crypto' | 'sync' | 'toon' | 'benchmark' | 'entities'): void;
      toonState: StorageToonState;
    };

    component.setTab('toon');
    fixture.detectChanges();
    await flushAsync();
    fixture.detectChanges();

    const panel = el.querySelector('#storage-panel-toon');
    expect(panel?.classList.contains('animate-fade-in-up')).toBe(true);
    expect(el.querySelector('[data-testid="toon-parse-error"]')).toBeNull();
    expect(el.querySelector('[data-testid="toon-savings-card"]')).toBeTruthy();

    // Simple primitive / small JSON object
    component.toonState.toonModel.set('{"a":1}');
    fixture.detectChanges();
    await flushAsync();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="toon-parse-error"]')).toBeNull();

    // Enter invalid JSON
    component.toonState.toonModel.set('{ invalid json');
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="toon-parse-error"]')?.getAttribute('role')).toBe(
      'alert',
    );
    expect(el.querySelector('[data-testid="toon-stale-banner"]')).toBeTruthy();
    expect(el.querySelector('[data-testid="toon-savings-card"]')).toBeNull();
    expect(el.querySelector('[data-testid="toon-json-bytes"]')?.textContent?.trim()).toBe('--');
    expect(el.querySelector('[data-testid="toon-compressed-bytes"]')?.textContent?.trim()).toBe(
      '--',
    );

    // Empty input also marks metrics unavailable
    component.toonState.toonModel.set('   ');
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="toon-parse-error"]')).toBeTruthy();

    fixture.destroy();
  });

  it('computes real UTF-8 byte counts matching serializeData(data, true) for flat objects, tabular arrays, and TOON overhead', async () => {
    const { fixture } = setup();
    const el = fixture.nativeElement as HTMLElement;
    const component = fixture.componentInstance as unknown as {
      setTab(tab: 'crypto' | 'sync' | 'toon' | 'benchmark' | 'entities'): void;
      toonState: StorageToonState;
      jsonBytes(): number;
      toonBytes(): number;
      savingPercent(): number;
    };

    component.setTab('toon');
    fixture.detectChanges();
    await flushAsync();
    fixture.detectChanges();

    const encoder = new TextEncoder();

    const flatPayload = { a: 1, b: 2 };
    component.toonState.toonModel.set(JSON.stringify(flatPayload));
    fixture.detectChanges();
    await flushAsync();
    fixture.detectChanges();

    const expectedFlatJson = encoder.encode(JSON.stringify(flatPayload)).length;
    const expectedFlatToon = encoder.encode(await serializeData(flatPayload, true)).length;
    expect(component.jsonBytes()).toBe(expectedFlatJson);
    expect(component.toonBytes()).toBe(expectedFlatToon);

    const tabularPayload = {
      users: [
        { id: 1, name: 'Ada Lovelace', role: 'Architect', active: true },
        { id: 2, name: 'Grace Hopper', role: 'Compiler Lead', active: true },
        { id: 3, name: 'Alan Turing', role: 'Researcher', active: false },
        { id: 4, name: 'Margaret Hamilton', role: 'Director', active: true },
      ],
    };
    component.toonState.toonModel.set(JSON.stringify(tabularPayload));
    fixture.detectChanges();
    await flushAsync();
    fixture.detectChanges();

    const expectedTabJson = encoder.encode(JSON.stringify(tabularPayload)).length;
    const expectedTabToon = encoder.encode(await serializeData(tabularPayload, true)).length;
    expect(component.jsonBytes()).toBe(expectedTabJson);
    expect(component.toonBytes()).toBe(expectedTabToon);
    expect(expectedTabToon).toBeLessThan(expectedTabJson);
    expect(expectedTabToon).not.toBe(expectedFlatToon);
    expect(el.querySelector('[data-testid="toon-savings-card"]')).toBeTruthy();

    // Verify overhead is not clamped when TOON output is larger than compact JSON
    vi.spyOn(
      component as unknown as { serializeToon(data: unknown): Promise<string> },
      'serializeToon',
    ).mockResolvedValueOnce('overhead: true\nextra_padding: "larger than json"');

    component.toonState.toonModel.set('{"x":1}');
    fixture.detectChanges();
    await flushAsync();
    fixture.detectChanges();

    expect(component.toonState.toonRatio()).toBeGreaterThan(100);
    expect(component.savingPercent()).toBeLessThan(0);
    expect(el.querySelector('[data-testid="toon-overhead-card"]')).toBeTruthy();
    expect(el.querySelector('[data-testid="toon-savings-card"]')).toBeNull();

    fixture.destroy();
  });

  it('ignores stale async TOON results when rapid typing resolves out of order', async () => {
    const { fixture } = setup();
    const component = fixture.componentInstance as unknown as {
      setTab(tab: 'crypto' | 'sync' | 'toon' | 'benchmark' | 'entities'): void;
      toonState: StorageToonState;
      jsonBytes(): number;
      toonBytes(): number;
      serializeToon(data: unknown): Promise<string>;
    };

    component.setTab('toon');
    fixture.detectChanges();
    await flushAsync();

    let resolveFirst!: (val: string) => void;
    let resolveSecond!: (val: string) => void;
    const spy = vi
      .spyOn(component, 'serializeToon')
      .mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            resolveSecond = resolve;
          }),
      );

    component.toonState.toonModel.set('{"first":"slow-payload"}');
    fixture.detectChanges();

    component.toonState.toonModel.set('{"second":"fast"}');
    fixture.detectChanges();

    expect(spy).toHaveBeenCalledTimes(2);

    // Second (latest) resolves first
    resolveSecond('second: fast');
    await flushAsync();
    fixture.detectChanges();

    const latestJsonBytes = new TextEncoder().encode('{"second":"fast"}').length;
    const latestToonBytes = new TextEncoder().encode('second: fast').length;
    expect(component.jsonBytes()).toBe(latestJsonBytes);
    expect(component.toonBytes()).toBe(latestToonBytes);

    // First (stale) resolves later and must be ignored
    resolveFirst('first: slow-payload-that-should-be-ignored');
    await flushAsync();
    fixture.detectChanges();

    expect(component.jsonBytes()).toBe(latestJsonBytes);
    expect(component.toonBytes()).toBe(latestToonBytes);

    fixture.destroy();
  });

  it('displays an explicit fallback notice when serializeData falls back to JSON', async () => {
    const { fixture } = setup();
    const el = fixture.nativeElement as HTMLElement;
    const component = fixture.componentInstance as unknown as {
      setTab(tab: 'crypto' | 'sync' | 'toon' | 'benchmark' | 'entities'): void;
      toonState: StorageToonState;
      serializeToon(data: unknown): Promise<string>;
    };

    component.setTab('toon');
    fixture.detectChanges();
    await flushAsync();

    vi.spyOn(component, 'serializeToon').mockImplementation(async (data) => JSON.stringify(data));

    component.toonState.toonModel.set('{"fallback":true,"items":[1,2,3]}');
    fixture.detectChanges();
    await flushAsync();
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="toon-fallback-banner"]')).toBeTruthy();
    expect(el.querySelector('[data-testid="toon-savings-card"]')).toBeNull();
    expect(el.querySelector('[data-testid="toon-equal-card"]')).toBeNull();

    fixture.destroy();
  });

  it('surfaces clearDirectEntries() errors in both inline banner and toast and manages entity store actions', async () => {
    const localRead = vi.fn().mockResolvedValue({ id: 'direct_task_1', title: 'Task 1' });
    const localDelete = vi.fn().mockRejectedValueOnce(new Error('IndexedDB transaction blocked'));

    const { fixture, localTransport } = setup({ localRead, localDelete });
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const component = fixture.componentInstance as unknown as {
      setTab(tab: 'crypto' | 'sync' | 'toon' | 'benchmark' | 'entities'): void;
      clearDirectEntries(): Promise<void>;
      generateDirectEntries(): Promise<void>;
      entitiesState: StorageEntitiesState;
      selectTaskForTelemetry(id: string): void;
      toggleTaskCompletion(task: {
        id: string;
        title: string;
        category: string;
        priority: 'low' | 'medium' | 'high';
        completed: boolean;
      }): void;
      deleteTask(id: string): void;
      toasterAlert(): { show: boolean; message: string } | null;
    };

    component.setTab('entities');
    fixture.detectChanges();

    await component.clearDirectEntries();
    fixture.detectChanges();

    const errorBanner = el.querySelector('[data-testid="direct-clear-error-banner"]');
    expect(errorBanner?.getAttribute('role')).toBe('alert');
    expect(errorBanner?.textContent).toContain('IndexedDB transaction blocked');

    // Subsequent clear succeeds
    localDelete.mockResolvedValue(undefined);
    localRead.mockResolvedValue(null);
    await component.clearDirectEntries();
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="direct-clear-success-banner"]')?.textContent).toContain(
      'Cleared independent entries from IndexedDB.',
    );

    // Direct entries generation success + error
    await component.generateDirectEntries();
    expect(localTransport.write).toHaveBeenCalledTimes(5);

    localTransport.write.mockRejectedValueOnce(new Error('Write failed'));
    await component.generateDirectEntries();
    expect(component.toasterAlert()).toEqual({
      show: true,
      message: 'Error writing directly to IndexedDB.',
    });

    // Entity store operations
    component.entitiesState.addSampleTasks();
    component.entitiesState.taskModel.set({
      id: 'task_custom',
      title: 'Custom Task',
      category: 'Work',
      priority: 'high',
      completed: false,
    });
    component.entitiesState.addTask();
    component.selectTaskForTelemetry('task_custom');
    component.toggleTaskCompletion({
      id: 'task_custom',
      title: 'Custom Task',
      category: 'Work',
      priority: 'high',
      completed: false,
    });
    component.deleteTask('task_custom');
    fixture.detectChanges();

    fixture.destroy();
  });

  it('reflects BroadcastChannel availability, saves profile, runs benchmark, and uses animate-fade-in-up on all five tab panels', async () => {
    vi.useFakeTimers();
    delete (globalThis as Record<string, unknown>)['BroadcastChannel'];

    const workerRead = vi
      .fn()
      .mockResolvedValue({ name: 'Ada', role: 'Engineer', avatarColor: '#10b981' });
    const { fixture, workerTransport, triggerSync } = setup({ workerRead });
    const el = fixture.nativeElement as HTMLElement;
    const component = fixture.componentInstance as unknown as {
      setTab(tab: 'crypto' | 'sync' | 'toon' | 'benchmark' | 'entities'): void;
      syncState: StorageSyncState;
      benchmarkState: StorageBenchmarkState;
      getEnginePercent(engine: 'indexeddb' | 'cacheapi' | 'local'): number;
    };

    expect(el.querySelector('[data-testid="multi-tab-sync-status"]')?.textContent?.trim()).toBe(
      'Unsupported',
    );

    for (const tab of ['crypto', 'sync', 'toon', 'benchmark', 'entities'] as const) {
      component.setTab(tab);
      fixture.detectChanges();
      const panel = el.querySelector(`#storage-panel-${tab}`);
      expect(panel?.classList.contains('animate-fade-in-up')).toBe(true);
      expect(panel?.classList.contains('animation-fade-in-up')).toBe(false);
    }

    // Sync event and save profile
    triggerSync({ name: 'Grace', role: 'Lead', avatarColor: '#3b82f6' });
    await component.syncState.saveProfile();
    expect(workerTransport.write).toHaveBeenCalledWith('user_profile', {
      name: 'Grace',
      role: 'Lead',
      avatarColor: '#3b82f6',
    });

    workerTransport.write.mockRejectedValueOnce(new Error('Save failed'));
    await component.syncState.saveProfile();

    // Benchmark tab
    expect(component.getEnginePercent('indexeddb')).toBe(0);
    await component.benchmarkState.runBenchmark();
    fixture.detectChanges();
    expect(component.getEnginePercent('local')).toBeGreaterThan(0);

    // Toast auto-dismiss timer
    vi.advanceTimersByTime(4000);
    fixture.detectChanges();

    fixture.destroy();
  });

  it('executes real benchmark loops across IndexedDB, Cache API, and LocalStorage and cleans up all temporary keys', async () => {
    const fakeIdb = createFakeIndexedDb();
    const fakeCaches = createFakeCacheStorage();

    Object.defineProperty(globalThis, 'indexedDB', {
      value: fakeIdb,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'caches', {
      value: fakeCaches,
      configurable: true,
      writable: true,
    });

    globalThis.localStorage.setItem('user_profile', '{"preserved":true}');

    const { fixture } = setup();
    const el = fixture.nativeElement as HTMLElement;
    const component = fixture.componentInstance as unknown as {
      setTab(tab: 'crypto' | 'sync' | 'toon' | 'benchmark' | 'entities'): void;
      benchmarkState: StorageBenchmarkState;
      getEnginePercent(engine: 'indexeddb' | 'cacheapi' | 'local'): number;
    };

    component.setTab('benchmark');
    fixture.detectChanges();

    expect(el.textContent).not.toContain('LocalStorage (Simulated)');

    await component.benchmarkState.runBenchmark();
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="benchmark-value-indexeddb"]')?.textContent).toContain(
      'ms',
    );
    expect(el.querySelector('[data-testid="benchmark-value-cacheapi"]')?.textContent).toContain(
      'ms',
    );
    expect(el.querySelector('[data-testid="benchmark-value-local"]')?.textContent).toContain('ms');
    expect(component.getEnginePercent('indexeddb')).toBeGreaterThan(0);
    expect(component.getEnginePercent('cacheapi')).toBeGreaterThan(0);
    expect(component.getEnginePercent('local')).toBeGreaterThan(0);

    // Verify isolated namespaces and cleanup
    const idbStore = fakeIdb.databases.get('ah_benchmark_db')?.get('bench_kv');
    expect(idbStore?.size).toBe(0);
    expect(fakeIdb.databases.has('ah_db')).toBe(false);

    expect(fakeCaches.delete).toHaveBeenCalledWith('ah_benchmark_cache');
    expect(fakeCaches.cachesMap.has('ah_benchmark_cache')).toBe(false);

    const remainingLocalBenchKeys = Object.keys(globalThis.localStorage).filter((k) =>
      k.startsWith('ah_bench_local_'),
    );
    expect(remainingLocalBenchKeys).toEqual([]);
    expect(globalThis.localStorage.getItem('user_profile')).toBe('{"preserved":true}');
    globalThis.localStorage.removeItem('user_profile');

    fixture.destroy();
  });

  it('shows explicit capability labels when IndexedDB or Cache API is unavailable without failing remaining engines', async () => {
    delete (globalThis as Record<string, unknown>)['indexedDB'];
    delete (globalThis as Record<string, unknown>)['caches'];

    const { fixture } = setup();
    const el = fixture.nativeElement as HTMLElement;
    const component = fixture.componentInstance as unknown as {
      setTab(tab: 'crypto' | 'sync' | 'toon' | 'benchmark' | 'entities'): void;
      benchmarkState: StorageBenchmarkState;
      getEnginePercent(engine: 'indexeddb' | 'cacheapi' | 'local'): number;
    };

    component.setTab('benchmark');
    fixture.detectChanges();

    await component.benchmarkState.runBenchmark();
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="benchmark-unavailable-indexeddb"]')?.textContent).toBe(
      'Unavailable',
    );
    expect(el.querySelector('[data-testid="benchmark-reason-indexeddb"]')?.textContent).toContain(
      'IndexedDB',
    );
    expect(el.querySelector('[data-testid="benchmark-unavailable-cacheapi"]')?.textContent).toBe(
      'Unavailable',
    );
    expect(el.querySelector('[data-testid="benchmark-reason-cacheapi"]')?.textContent).toContain(
      'Cache API',
    );
    expect(el.querySelector('[data-testid="benchmark-value-local"]')?.textContent).toContain('ms');

    expect(component.getEnginePercent('indexeddb')).toBe(0);
    expect(component.getEnginePercent('cacheapi')).toBe(0);
    expect(component.getEnginePercent('local')).toBeGreaterThan(0);

    fixture.destroy();
  });

  it('surfaces explicit capability labels on QuotaExceededError or SecurityError without failing other engines', async () => {
    delete (globalThis as Record<string, unknown>)['indexedDB'];

    const securityError = new Error('Cache access blocked');
    securityError.name = 'SecurityError';
    Object.defineProperty(globalThis, 'caches', {
      value: {
        open: vi.fn().mockRejectedValue(securityError),
        delete: vi.fn().mockResolvedValue(false),
      },
      configurable: true,
      writable: true,
    });

    const quotaError = new Error('Storage full');
    quotaError.name = 'QuotaExceededError';
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw quotaError;
    });

    const { fixture } = setup();
    const el = fixture.nativeElement as HTMLElement;
    const component = fixture.componentInstance as unknown as {
      setTab(tab: 'crypto' | 'sync' | 'toon' | 'benchmark' | 'entities'): void;
      benchmarkState: StorageBenchmarkState;
    };

    component.setTab('benchmark');
    fixture.detectChanges();

    await component.benchmarkState.runBenchmark();
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="benchmark-unavailable-cacheapi"]')?.textContent).toBe(
      'Unavailable',
    );
    expect(el.querySelector('[data-testid="benchmark-reason-cacheapi"]')?.textContent).toContain(
      'security',
    );
    expect(el.querySelector('[data-testid="benchmark-unavailable-local"]')?.textContent).toBe(
      'Unavailable',
    );
    expect(el.querySelector('[data-testid="benchmark-reason-local"]')?.textContent).toContain(
      'quota',
    );

    fixture.destroy();
  });

  it('ignores in-flight benchmark results if destroyed during execution', async () => {
    let releaseOpen!: () => void;
    const mockCache = {
      put: vi.fn().mockResolvedValue(undefined),
      match: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(true),
    } as unknown as Cache;

    const hangingCaches = {
      open: vi
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise<Cache>((resolve) => {
              releaseOpen = () => resolve(mockCache);
            }),
        )
        .mockResolvedValue(mockCache),
      delete: vi.fn().mockResolvedValue(true),
    };

    delete (globalThis as Record<string, unknown>)['indexedDB'];
    Object.defineProperty(globalThis, 'caches', {
      value: hangingCaches,
      configurable: true,
      writable: true,
    });

    const { fixture } = setup();
    const component = fixture.componentInstance as unknown as {
      benchmarkState: StorageBenchmarkState;
      benchmarkResults(): unknown;
    };

    const runPromise = component.benchmarkState.runBenchmark();
    await flushAsync(2);

    fixture.destroy();
    releaseOpen();
    await runPromise;

    expect(component.benchmarkResults()).toBeNull();
  });

  it('does not apply infinite animate-pulse to static status dots across telemetry cards and sync profile badge', () => {
    const { fixture } = setup();
    const el = fixture.nativeElement as HTMLElement;
    const component = fixture.componentInstance as unknown as {
      setTab(tab: 'crypto' | 'sync' | 'toon' | 'benchmark' | 'entities'): void;
    };

    expect(el.querySelectorAll('.animate-pulse').length).toBe(0);

    component.setTab('sync');
    fixture.detectChanges();

    expect(el.querySelectorAll('.animate-pulse').length).toBe(0);
  });

  it('pairs active glow indicator dots with matching text-* color classes and omits glow on idle latency dot', async () => {
    globalThis.BroadcastChannel = class MockBroadcastChannel {
      close(): void {
        // no-op
      }
    } as unknown as typeof BroadcastChannel;

    const { fixture } = setup();
    const el = fixture.nativeElement as HTMLElement;
    const component = fixture.componentInstance as unknown as {
      setTab(tab: 'crypto' | 'sync' | 'toon' | 'benchmark' | 'entities'): void;
      cryptoState: StorageCryptoState;
    };

    const telemetryStrip = el.querySelector('[data-testid="storage-telemetry-strip"]')!;
    const telemetryDots = telemetryStrip.querySelectorAll<HTMLElement>('span.rounded-full');
    expect(telemetryDots.length).toBe(3);

    const [fluencyDot, latencyDot, syncDot] = Array.from(telemetryDots);

    // 1. UI Thread Fluency dot: green background + matching green glow
    expect(fluencyDot.classList.contains('bg-success')).toBe(true);
    expect(fluencyDot.classList.contains('text-success')).toBe(true);
    expect(fluencyDot.classList.contains('shadow-[0_0_8px_currentColor]')).toBe(true);

    // 2. Worker RPC Latency dot: idle state is flat without glow
    expect(latencyDot.classList.contains('w-2')).toBe(true);
    expect(latencyDot.classList.contains('bg-base-content/25')).toBe(true);
    expect(latencyDot.classList.contains('bg-primary')).toBe(false);
    expect(latencyDot.classList.contains('text-primary')).toBe(false);
    expect(latencyDot.classList.contains('shadow-[0_0_8px_currentColor]')).toBe(false);

    // Active latency measurement adds primary color and glow
    component.cryptoState.cryptoModel.set('Latency check');
    await component.cryptoState.onEncrypt();
    fixture.detectChanges();

    expect(latencyDot.classList.contains('bg-primary')).toBe(true);
    expect(latencyDot.classList.contains('text-primary')).toBe(true);
    expect(latencyDot.classList.contains('shadow-[0_0_8px_currentColor]')).toBe(true);
    expect(latencyDot.classList.contains('bg-base-content/25')).toBe(false);

    // 3. Multi-Tab Sync dot when BroadcastChannel is supported
    expect(syncDot.classList.contains('bg-accent')).toBe(true);
    expect(syncDot.classList.contains('text-accent')).toBe(true);
    expect(syncDot.classList.contains('bg-warning')).toBe(false);
    expect(syncDot.classList.contains('text-warning')).toBe(false);
    expect(syncDot.classList.contains('shadow-[0_0_8px_currentColor]')).toBe(true);

    // 4. Reactive Entity Map badge dot on Sync tab
    component.setTab('sync');
    fixture.detectChanges();
    const profileDot = el.querySelector<HTMLElement>(
      '#storage-panel-sync span.rounded-full.bg-accent',
    );
    expect(profileDot).toBeTruthy();
    expect(profileDot?.classList.contains('text-accent')).toBe(true);
    expect(profileDot?.classList.contains('shadow-[0_0_10px_currentColor]')).toBe(true);

    fixture.destroy();
  });

  it('pairs the Multi-Tab Sync indicator dot with warning background and text color when BroadcastChannel is unsupported', () => {
    delete (globalThis as Record<string, unknown>)['BroadcastChannel'];
    const { fixture } = setup();
    const syncDot = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      '[data-testid="multi-tab-sync-card"] span.rounded-full',
    );
    expect(syncDot?.classList.contains('bg-warning')).toBe(true);
    expect(syncDot?.classList.contains('text-warning')).toBe(true);
    expect(syncDot?.classList.contains('bg-accent')).toBe(false);
    expect(syncDot?.classList.contains('text-accent')).toBe(false);
    expect(syncDot?.classList.contains('shadow-[0_0_8px_currentColor]')).toBe(true);
    fixture.destroy();
  });

  it('renders a single-row telemetry strip and avoids nested .demo-card wrappers across all tabs', () => {
    const { fixture } = setup();
    const el = fixture.nativeElement as HTMLElement;
    const component = fixture.componentInstance as unknown as {
      setTab(tab: 'crypto' | 'sync' | 'toon' | 'benchmark' | 'entities'): void;
    };
    const telemetryStrip = el.querySelector('[data-testid="storage-telemetry-strip"]');
    expect(telemetryStrip).toBeTruthy();
    expect(telemetryStrip?.textContent).toContain('UI Thread Fluency');
    expect(telemetryStrip?.textContent).toContain('Worker RPC Latency');
    expect(telemetryStrip?.textContent).toContain('Multi-Tab Sync');

    for (const tab of ['crypto', 'sync', 'toon', 'benchmark', 'entities'] as const) {
      component.setTab(tab);
      fixture.detectChanges();
      const card = el.querySelector('app-demo-card');
      expect(card).toBeTruthy();
      expect(card?.querySelector('.demo-card')).toBeNull();
      expect(card?.querySelectorAll('h2').length).toBe(1);
    }
    fixture.destroy();
  });

  it('passes AES-GCM encryption options to worker transport, renders encrypted badge/preview, and restores plaintext on decrypt', async () => {
    const workerWrite = vi.fn().mockResolvedValue(undefined);
    const workerRead = vi.fn().mockResolvedValue('Classified launch codes');
    const { fixture, workerTransport } = setup({ workerWrite, workerRead });
    const el = fixture.nativeElement as HTMLElement;
    const component = fixture.componentInstance as unknown as {
      cryptoState: StorageCryptoState;
    };

    expect(el.querySelector('[data-testid="crypto-encrypted-badge"]')).toBeNull();
    expect(el.querySelector('[data-testid="crypto-ciphertext-preview"]')).toBeNull();

    component.cryptoState.cryptoModel.set('Classified launch codes');
    fixture.detectChanges();

    await component.cryptoState.onEncrypt();
    fixture.detectChanges();

    expect(workerTransport.write).toHaveBeenCalledWith(
      'secure_msg',
      'Classified launch codes',
      STORAGE_DEMO_CRYPTO_OPTIONS,
    );
    expect(el.querySelector('[data-testid="crypto-encrypted-badge"]')?.textContent).toContain(
      'Encrypted (AES-GCM)',
    );
    const preview = el.querySelector('[data-testid="crypto-ciphertext-preview"]');
    expect(preview?.textContent).toContain('AES-GCM');
    expect(preview?.textContent).toContain('Stored encrypted in IndexedDB');
    expect(el.querySelector('#crypto-input')).toBeNull();

    await component.cryptoState.onDecrypt();
    fixture.detectChanges();

    expect(workerTransport.read).toHaveBeenCalledWith('secure_msg', STORAGE_DEMO_CRYPTO_OPTIONS);
    expect(component.cryptoState.cryptoModel()).toBe('Classified launch codes');
    expect(el.querySelector('[data-testid="crypto-encrypted-badge"]')).toBeNull();
    expect(el.querySelector('[data-testid="crypto-ciphertext-preview"]')).toBeNull();
    expect(el.querySelector('#crypto-input')).toBeTruthy();

    fixture.destroy();
  });

  it('resets selectedTaskId, hides Live Granular Signal Telemetry, and shows toast when clicking Clear Store', () => {
    const { fixture } = setup();
    const el = fixture.nativeElement as HTMLElement;
    const component = fixture.componentInstance as unknown as {
      setTab(tab: 'crypto' | 'sync' | 'toon' | 'benchmark' | 'entities'): void;
      entitiesState: StorageEntitiesState;
      toasterAlert(): { show: boolean; message: string } | null;
    };

    component.setTab('entities');
    component.entitiesState.addSampleTasks();
    component.entitiesState.selectTaskForTelemetry('task_sample_1');
    fixture.detectChanges();

    expect(component.entitiesState.selectedTaskId()).toBe('task_sample_1');
    expect(el.textContent).toContain('Live Granular Signal Telemetry');

    const clearBtn = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Clear Store'),
    ) as HTMLButtonElement;
    expect(clearBtn).toBeTruthy();
    clearBtn.click();
    fixture.detectChanges();

    expect(component.entitiesState.selectedTaskId()).toBeNull();
    expect(el.textContent).not.toContain('Live Granular Signal Telemetry');
    expect(component.toasterAlert()).toEqual({
      show: true,
      message: 'Entity Store cleared.',
    });

    fixture.destroy();
  });

  it('shows inline success and error status banners in standalone StorageSyncWidgetComponent without [state] input', async () => {
    const workerWrite = vi.fn().mockResolvedValue(undefined);
    const workerRead = vi.fn().mockResolvedValue({
      name: 'Linus',
      role: 'Kernel Maintainer',
      avatarColor: '#3b82f6',
    });

    TestBed.overrideProvider(WorkerStorageTransport, {
      useValue: {
        write: workerWrite,
        read: workerRead,
        onChange: vi.fn(() => () => undefined),
      },
    });

    const fixture = TestBed.createComponent(StorageSyncWidgetComponent);
    fixture.detectChanges();
    await flushAsync();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="sync-status-banner"]')).toBeNull();

    const submitBtn = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Save in Worker'),
    ) as HTMLButtonElement;
    expect(submitBtn).toBeTruthy();
    submitBtn.click();
    await flushAsync();
    fixture.detectChanges();

    let banner = el.querySelector('[data-testid="sync-status-banner"]');
    expect(banner).toBeTruthy();
    expect(banner?.getAttribute('role')).toBe('status');
    expect(banner?.textContent).toContain('Your profile was successfully saved in IndexedDB.');

    // Failure case shows alert banner with Retry
    workerWrite.mockRejectedValueOnce(new Error('Worker channel disconnected'));
    submitBtn.click();
    await flushAsync();
    fixture.detectChanges();

    banner = el.querySelector('[data-testid="sync-status-banner"]');
    expect(banner?.getAttribute('role')).toBe('alert');
    expect(banner?.textContent).toContain('Worker channel disconnected');

    // Retry succeeds
    workerWrite.mockResolvedValueOnce(undefined);
    const retryBtn = Array.from(banner?.querySelectorAll('button') ?? []).find(
      (b) => b.textContent?.trim() === 'Retry',
    ) as HTMLButtonElement;
    expect(retryBtn).toBeTruthy();
    retryBtn.click();
    await flushAsync();
    fixture.detectChanges();

    banner = el.querySelector('[data-testid="sync-status-banner"]');
    expect(banner?.getAttribute('role')).toBe('status');

    // Dismiss clears banner
    const dismissBtn = banner?.querySelector('button[aria-label="Dismiss message"]') as
      | HTMLButtonElement
      | undefined;
    dismissBtn?.click();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="sync-status-banner"]')).toBeNull();

    fixture.destroy();
  });

  it('renders horizontal tab scroll cues, updates via ResizeObserver, and scrolls active tab into view', async () => {
    const flushFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const originalResizeObserver = globalThis.ResizeObserver;
    const observers: Array<{
      callback: ResizeObserverCallback;
      observed: Element[];
      disconnect: ReturnType<typeof vi.fn>;
    }> = [];

    class MockResizeObserver {
      private readonly record: {
        callback: ResizeObserverCallback;
        observed: Element[];
        disconnect: ReturnType<typeof vi.fn>;
      };

      constructor(cb: ResizeObserverCallback) {
        this.record = { callback: cb, observed: [], disconnect: vi.fn() };
        observers.push(this.record);
      }

      observe(target: Element): void {
        this.record.observed.push(target);
      }

      unobserve(): void {
        // no-op
      }

      disconnect(): void {
        this.record.disconnect();
      }
    }

    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;

    try {
      const { fixture } = setup();
      const el = fixture.nativeElement as HTMLElement;
      const tablist = el.querySelector<HTMLElement>('nav[role="tablist"]');
      expect(tablist).toBeTruthy();

      const setMetrics = (clientWidth: number, scrollWidth: number, scrollLeft: number) => {
        Object.defineProperty(tablist!, 'clientWidth', { configurable: true, value: clientWidth });
        Object.defineProperty(tablist!, 'scrollWidth', { configurable: true, value: scrollWidth });
        Object.defineProperty(tablist!, 'scrollLeft', {
          configurable: true,
          writable: true,
          value: scrollLeft,
        });
      };

      // Overflow at scroll start -> both external buttons render, left disabled, right enabled
      setMetrics(360, 780, 0);
      tablist!.dispatchEvent(new Event('scroll'));
      await flushFrame();
      fixture.detectChanges();

      const leftBtn = el.querySelector<HTMLButtonElement>('[data-testid="tab-scroll-left"]');
      const rightBtn = el.querySelector<HTMLButtonElement>('[data-testid="tab-scroll-right"]');
      expect(leftBtn).toBeTruthy();
      expect(rightBtn).toBeTruthy();
      expect(tablist!.contains(leftBtn!)).toBe(false);
      expect(tablist!.contains(rightBtn!)).toBe(false);
      expect(leftBtn?.disabled).toBe(false);
      expect(leftBtn?.getAttribute('aria-disabled')).toBe('true');
      expect(rightBtn?.disabled).toBe(false);
      expect(rightBtn?.getAttribute('aria-disabled')).toBeNull();

      // Mid-scroll -> both buttons enabled
      tablist!.scrollLeft = 180;
      tablist!.dispatchEvent(new Event('scroll'));
      await flushFrame();
      fixture.detectChanges();

      expect(leftBtn?.disabled).toBe(false);
      expect(leftBtn?.getAttribute('aria-disabled')).toBeNull();
      expect(rightBtn?.disabled).toBe(false);
      expect(rightBtn?.getAttribute('aria-disabled')).toBeNull();

      // End of scroll -> left enabled, right aria-disabled
      tablist!.scrollLeft = 419.5;
      tablist!.dispatchEvent(new Event('scroll'));
      await flushFrame();
      fixture.detectChanges();

      expect(leftBtn?.disabled).toBe(false);
      expect(leftBtn?.getAttribute('aria-disabled')).toBeNull();
      expect(rightBtn?.disabled).toBe(false);
      expect(rightBtn?.getAttribute('aria-disabled')).toBe('true');

      // Resize to desktop where all tabs fit -> ResizeObserver hides both scroll buttons
      expect(observers.length).toBeGreaterThan(0);
      setMetrics(900, 780, 0);
      observers[0].callback([], {} as ResizeObserver);
      fixture.detectChanges();

      expect(el.querySelector('[data-testid="tab-scroll-left"]')).toBeNull();
      expect(el.querySelector('[data-testid="tab-scroll-right"]')).toBeNull();

      // Clicking a tab scrolls it smoothly into view
      const entitiesTab = el.querySelector<HTMLButtonElement>('#storage-tab-entities');
      const scrollSpy = vi.fn();
      entitiesTab!.scrollIntoView = scrollSpy;
      entitiesTab!.click();
      fixture.detectChanges();

      expect(scrollSpy).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });

      fixture.destroy();
      expect(observers[0].disconnect).toHaveBeenCalledTimes(1);
    } finally {
      if (originalResizeObserver === undefined) {
        delete (globalThis as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
      } else {
        globalThis.ResizeObserver = originalResizeObserver;
      }
    }
  });

  it('subscribes to cross-tab user_profile updates, renders inline preview, and cleans up on destroy in standalone StorageSyncWidgetComponent', async () => {
    let onChangeCallback: ((val: unknown) => void) | null = null;
    const unsubscribe = vi.fn();
    const onChange = vi.fn((_key: string, cb: (val: unknown) => void) => {
      onChangeCallback = cb;
      return unsubscribe;
    });

    TestBed.overrideProvider(WorkerStorageTransport, {
      useValue: {
        write: vi.fn().mockResolvedValue(undefined),
        read: vi.fn().mockResolvedValue({
          name: 'Ada',
          role: 'Mathematician',
          avatarColor: '#10b981',
        }),
        onChange,
      },
    });

    const fixture = TestBed.createComponent(StorageSyncWidgetComponent);
    fixture.detectChanges();
    await flushAsync();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('user_profile', expect.any(Function));

    const preview = el.querySelector('[data-testid="sync-inline-preview"]');
    expect(preview).toBeTruthy();
    expect(preview?.textContent).toContain('Ada');
    expect(preview?.textContent).toContain('Mathematician');

    // Simulate cross-tab save from another tab
    onChangeCallback?.({
      name: 'Grace',
      role: 'Rear Admiral',
      avatarColor: '#3b82f6',
    });
    fixture.detectChanges();

    expect(preview?.textContent).toContain('Grace');
    expect(preview?.textContent).toContain('Rear Admiral');
    expect((el.querySelector('#profile-name') as HTMLInputElement)?.value).toBe('Grace');
    expect((el.querySelector('#profile-role') as HTMLInputElement)?.value).toBe('Rear Admiral');
    const banner = el.querySelector('[data-testid="sync-status-banner"]');
    expect(banner?.textContent).toContain('Profile for "Grace" synced in the background.');

    // Hiding inline preview via input
    fixture.componentRef.setInput('showInlinePreview', false);
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="sync-inline-preview"]')).toBeNull();

    // Unsubscribes on destroy
    fixture.destroy();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('registers only one user_profile onChange listener and hides inline sync preview in StorageDemoComponent', () => {
    const { fixture: demoFixture, workerTransport: transport } = setup();
    const el = demoFixture.nativeElement as HTMLElement;
    const component = demoFixture.componentInstance as unknown as {
      setTab(tab: 'crypto' | 'sync' | 'toon' | 'benchmark' | 'entities'): void;
    };

    component.setTab('sync');
    demoFixture.detectChanges();

    const userProfileCalls = transport.onChange.mock.calls.filter(
      (call) => call[0] === 'user_profile',
    );
    expect(userProfileCalls).toHaveLength(1);
    expect(el.querySelector('[data-testid="sync-inline-preview"]')).toBeNull();
    expect(el.textContent).toContain('Reactive Entity Map');

    demoFixture.destroy();
  });

  it('runs a live requestAnimationFrame FPS tracker in standalone StorageCryptoWidgetComponent and stops on destroy', () => {
    const rafCallbacks = new Map<number, FrameRequestCallback>();
    let nextHandle = 1;
    let nowMs = 1000;
    const rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
      const handle = nextHandle++;
      rafCallbacks.set(handle, cb);
      return handle;
    });
    const cafSpy = vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation((handle) => {
      rafCallbacks.delete(handle);
    });
    vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
    const startTrackerSpy = vi.spyOn(fpsTrackerModule, 'startFpsTracker');

    TestBed.overrideProvider(WorkerStorageTransport, {
      useValue: {
        write: vi.fn().mockResolvedValue(undefined),
        read: vi.fn().mockResolvedValue(null),
        onChange: vi.fn(() => () => undefined),
      },
    });

    const fixture = TestBed.createComponent(StorageCryptoWidgetComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(fixture.componentInstance.fps()).toBeUndefined();
    expect(startTrackerSpy).toHaveBeenCalledTimes(1);
    expect(rafSpy).toHaveBeenCalled();

    // Simulate 30 frames over 1000ms -> 30 FPS
    for (let i = 1; i <= 30; i++) {
      nowMs = 1000 + Math.round((i * 1000) / 30);
      const pending = Array.from(rafCallbacks.entries());
      rafCallbacks.clear();
      for (const [, cb] of pending) {
        cb(nowMs);
      }
    }
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="crypto-fps-readout"]')?.textContent).toContain('30 FPS');

    fixture.destroy();
    expect(cafSpy).toHaveBeenCalled();
  });

  it('uses provided [fps] input without starting a local RAF loop and skips RAF on server platform', () => {
    const startTrackerSpy = vi.spyOn(fpsTrackerModule, 'startFpsTracker');

    TestBed.overrideProvider(WorkerStorageTransport, {
      useValue: {
        write: vi.fn().mockResolvedValue(undefined),
        read: vi.fn().mockResolvedValue(null),
        onChange: vi.fn(() => () => undefined),
      },
    });

    // Provided [fps] input skips local RAF loop
    const browserFixture = TestBed.createComponent(StorageCryptoWidgetComponent);
    browserFixture.componentRef.setInput('fps', 48);
    browserFixture.detectChanges();

    expect(startTrackerSpy).not.toHaveBeenCalled();
    expect(
      (browserFixture.nativeElement as HTMLElement).querySelector(
        '[data-testid="crypto-fps-readout"]',
      )?.textContent,
    ).toContain('48 FPS');
    browserFixture.destroy();

    // Server platform skips RAF loop even when [fps] is undefined
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: PLATFORM_ID, useValue: 'server' },
        {
          provide: WorkerStorageTransport,
          useValue: {
            write: vi.fn().mockResolvedValue(undefined),
            read: vi.fn().mockResolvedValue(null),
            onChange: vi.fn(() => () => undefined),
          },
        },
      ],
    });
    const serverFixture = TestBed.createComponent(StorageCryptoWidgetComponent);
    serverFixture.detectChanges();
    expect(startTrackerSpy).not.toHaveBeenCalled();
    serverFixture.destroy();
  });

  it('invokes injectEntityStore for tasks_list once on /demo/storage and lazily in standalone StorageEntitiesWidgetComponent', () => {
    const entityStoreSpy = vi.mocked(injectEntityStore);
    entityStoreSpy.mockClear();

    const { fixture } = setup();
    const component = fixture.componentInstance as unknown as {
      setTab(tab: 'crypto' | 'sync' | 'toon' | 'benchmark' | 'entities'): void;
    };

    component.setTab('entities');
    fixture.detectChanges();

    const demoTasksCalls = entityStoreSpy.mock.calls.filter(
      (call) => (call[0] as { persistKey?: string } | undefined)?.persistKey === 'tasks_list',
    );
    expect(demoTasksCalls).toHaveLength(1);
    fixture.destroy();

    // Standalone widget without [state] lazily creates a single tasks_list store
    entityStoreSpy.mockClear();
    const standaloneFixture = TestBed.createComponent(StorageEntitiesWidgetComponent);
    standaloneFixture.detectChanges();

    const standaloneTasksCalls = entityStoreSpy.mock.calls.filter(
      (call) => (call[0] as { persistKey?: string } | undefined)?.persistKey === 'tasks_list',
    );
    expect(standaloneTasksCalls).toHaveLength(1);
    expect((standaloneFixture.nativeElement as HTMLElement).textContent).toContain('Live Entities');
    standaloneFixture.destroy();
  });

  it('toggles scrollable region attributes on .logs-container based on vertical overflow and clearLogs()', async () => {
    const { fixture } = setup();
    const el = fixture.nativeElement as HTMLElement;
    const logsContainer = el.querySelector<HTMLElement>('.logs-container');
    expect(logsContainer).toBeTruthy();
    expect(logsContainer?.classList.contains('overflow-y-auto')).toBe(true);

    const component = fixture.componentInstance as unknown as {
      logRPCMessage(type: 'sent' | 'received' | 'error', payload: unknown): void;
      clearLogs(): void;
    };

    let scrollHeight = 200;
    Object.defineProperty(logsContainer!, 'clientHeight', { configurable: true, value: 340 });
    Object.defineProperty(logsContainer!, 'scrollHeight', {
      configurable: true,
      get: () => scrollHeight,
    });
    logsContainer!.style.overflowY = 'auto';

    fixture.detectChanges();
    expect(logsContainer!.getAttribute('tabindex')).toBeNull();
    expect(logsContainer!.getAttribute('role')).toBeNull();
    expect(logsContainer!.getAttribute('aria-label')).toBeNull();

    // Growing rpcLogs() past clientHeight enables keyboard focus and region landmark
    scrollHeight = 520;
    component.logRPCMessage('sent', { action: 'encrypt', bytes: 16 });
    component.logRPCMessage('received', { status: 'ok' });
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 40));
    fixture.detectChanges();

    expect(logsContainer!.getAttribute('tabindex')).toBe('0');
    expect(logsContainer!.getAttribute('role')).toBe('region');
    expect(logsContainer!.getAttribute('aria-label')).toBe('RPC telemetry logs');

    // Clearing logs removes scrollable region attributes when content fits within clientHeight
    scrollHeight = 140;
    component.clearLogs();
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 40));
    fixture.detectChanges();

    expect(logsContainer!.getAttribute('tabindex')).toBeNull();
    expect(logsContainer!.getAttribute('role')).toBeNull();
    expect(logsContainer!.getAttribute('aria-label')).toBeNull();

    fixture.destroy();
  });
});
