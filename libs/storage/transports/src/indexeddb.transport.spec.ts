import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { provideStorage, withCrypto, withIndexedDB, withToon } from '@angular-helpers/storage';
import {
  decrypt,
  deserializeData,
  encrypt,
  IndexedDBTransport,
  serializeData,
  type StorageCryptoStrategy,
  type StorageSerializer,
  type StorageSerializerStrategy,
  type TransportStrategyOptions,
} from '@angular-helpers/storage/worker';
import {
  SECURE_STORAGE_PASSPHRASE,
  STORAGE_CRYPTO,
  STORAGE_SERIALIZERS,
  STORAGE_TRANSPORT,
} from './storage.tokens';
import {
  encodeForTransport,
  isStorageEnvelope,
  resolveStoragePayload,
} from '../../src/utils/storage-codec';

const testStrategies: TransportStrategyOptions = {
  crypto: { encrypt, decrypt },
  serializers: [
    {
      name: 'toon',
      serialize: <T>(data: T) => serializeData(data, true),
      deserialize: <T>(text: string) => deserializeData<T>(text, true),
    },
  ],
};

interface MockDatabaseState {
  version: number;
  stores: Set<string>;
  data: Map<string, Map<string, unknown>>;
}

describe('IndexedDBTransport', () => {
  let transport: IndexedDBTransport;
  let openCount = 0;
  let databases: Map<string, MockDatabaseState>;
  let openCalls: Array<{ name: string; version: number | undefined }>;
  let nextOpenError: Error | null;
  let lastOpenedDb: any;
  let readError: Error | null;
  let writeError: Error | null;
  let deleteError: Error | null;
  let mockIndexedDB: { open: ReturnType<typeof vi.fn> };
  const passphrase = 'test-idb-secret-passphrase';

  function createDbHandle(dbName: string, state: MockDatabaseState) {
    let closed = false;

    const dbHandle: any = {
      name: dbName,
      get version() {
        return state.version;
      },
      objectStoreNames: {
        contains: vi.fn((storeName: string) => state.stores.has(storeName)),
      },
      createObjectStore: vi.fn((storeName: string) => {
        state.stores.add(storeName);
        if (!state.data.has(storeName)) {
          state.data.set(storeName, new Map());
        }
      }),
      transaction: vi.fn((storeName: string) => {
        if (closed) {
          throw new DOMException('The database connection is closing.', 'InvalidStateError');
        }
        if (!state.stores.has(storeName)) {
          throw new DOMException(
            `One of the specified object stores was not found: ${storeName}`,
            'NotFoundError',
          );
        }
        const storeData = state.data.get(storeName)!;
        const mockStore = {
          get: vi.fn((key: string) => {
            const req: any = {
              result: storeData.get(key),
              error: readError,
              onsuccess: null,
              onerror: null,
            };
            setTimeout(() => {
              if (req.error) {
                req.onerror?.();
              } else {
                req.onsuccess?.();
              }
            }, 0);
            return req;
          }),
          put: vi.fn((val: unknown, key: string) => {
            const req: any = {
              error: writeError,
              onsuccess: null,
              onerror: null,
            };
            setTimeout(() => {
              if (req.error) {
                req.onerror?.();
              } else {
                storeData.set(key, val);
                req.onsuccess?.();
              }
            }, 0);
            return req;
          }),
          delete: vi.fn((key: string) => {
            const req: any = {
              error: deleteError,
              onsuccess: null,
              onerror: null,
            };
            setTimeout(() => {
              if (req.error) {
                req.onerror?.();
              } else {
                storeData.delete(key);
                req.onsuccess?.();
              }
            }, 0);
            return req;
          }),
        };
        return {
          objectStore: vi.fn().mockReturnValue(mockStore),
        };
      }),
      close: vi.fn(() => {
        closed = true;
      }),
      onversionchange: null,
      onclose: null,
      onerror: null,
    };

    return dbHandle;
  }

  beforeEach(() => {
    openCount = 0;
    databases = new Map();
    openCalls = [];
    nextOpenError = null;
    lastOpenedDb = null;
    readError = null;
    writeError = null;
    deleteError = null;

    mockIndexedDB = {
      open: vi.fn().mockImplementation((dbName: string, version?: number) => {
        openCount++;
        openCalls.push({ name: dbName, version });

        const req: any = {
          result: null,
          error: null,
          onsuccess: null,
          onerror: null,
          onupgradeneeded: null,
        };

        setTimeout(() => {
          if (nextOpenError) {
            req.error = nextOpenError;
            req.onerror?.();
            return;
          }

          let state = databases.get(dbName);
          let needsUpgrade = false;

          if (!state) {
            state = {
              version: version ?? 1,
              stores: new Set(),
              data: new Map(),
            };
            databases.set(dbName, state);
            needsUpgrade = true;
          } else if (version !== undefined) {
            if (version < state.version) {
              req.error = new DOMException(
                `The requested version (${version}) is less than the existing version (${state.version}).`,
                'VersionError',
              );
              req.onerror?.();
              return;
            }
            if (version > state.version) {
              state.version = version;
              needsUpgrade = true;
            }
          }

          const dbHandle = createDbHandle(dbName, state);
          req.result = dbHandle;
          lastOpenedDb = dbHandle;

          if (needsUpgrade && req.onupgradeneeded) {
            req.onupgradeneeded();
          }

          req.onsuccess?.();
        }, 0);

        return req;
      }),
    };

    vi.stubGlobal('indexedDB', mockIndexedDB);
    transport = new IndexedDBTransport(passphrase, testStrategies);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    TestBed.resetTestingModule();
  });

  describe('Connection & Caching', () => {
    it('should open cold connections without an explicit version argument', async () => {
      await transport.write('k', 'v', { dbName: 'test-db', storeName: 'store-name' });

      expect(openCalls).toEqual([{ name: 'test-db', version: undefined }]);
      expect(mockIndexedDB.open).toHaveBeenCalledWith('test-db');
    });

    it('should reject version downgrades with VersionError in the mock', async () => {
      await transport.write('k1', 'v1', { dbName: 'versioned-db', storeName: 'store_a' });
      await transport.write('k2', 'v2', { dbName: 'versioned-db', storeName: 'store_b' });

      await expect(
        new Promise((resolve, reject) => {
          const req = indexedDB.open('versioned-db', 1);
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        }),
      ).rejects.toMatchObject({ name: 'VersionError' });
    });

    it('should cache connection promise and not call indexedDB.open again', async () => {
      await Promise.all([
        transport.write('k1', 'v1', { dbName: 'test-db', storeName: 'store-name' }),
        transport.write('k2', 'v2', { dbName: 'test-db', storeName: 'store-name' }),
      ]);

      expect(openCount).toBe(1);
      expect(lastOpenedDb.transaction).toHaveBeenCalledTimes(2);
    });

    it('should create object store on upgrade if it does not exist', async () => {
      await transport.write('k', 'v', { dbName: 'new-db', storeName: 'new-store' });

      expect(lastOpenedDb.createObjectStore).toHaveBeenCalledWith('new-store');
      expect(lastOpenedDb.objectStoreNames.contains('new-store')).toBe(true);
    });

    it('should evict from cache on connection error', async () => {
      nextOpenError = new Error('Connection failed');

      await expect(
        transport.write('k', 'v', { dbName: 'test-db', storeName: 'store-name' }),
      ).rejects.toThrow('Connection failed');
      expect(openCount).toBe(1);

      nextOpenError = null;
      await transport.write('k', 'v', { dbName: 'test-db', storeName: 'store-name' });
      expect(lastOpenedDb).not.toBeNull();
      expect(openCount).toBe(2);
    });

    it('should evict from cache and close db when onversionchange is triggered', async () => {
      await transport.write('k', 'v', { dbName: 'test-db', storeName: 'store-name' });
      const db1 = lastOpenedDb;
      expect(openCount).toBe(1);

      if (db1.onversionchange) {
        db1.onversionchange();
      }

      expect(db1.close).toHaveBeenCalled();

      await transport.read('k', { dbName: 'test-db', storeName: 'store-name' });
      expect(lastOpenedDb).not.toBe(db1);
      expect(openCount).toBe(2);
    });

    it('should evict from cache when onclose is triggered', async () => {
      await transport.write('k', 'v', { dbName: 'test-db', storeName: 'store-name' });
      const db1 = lastOpenedDb;
      expect(openCount).toBe(1);

      if (db1.onclose) {
        db1.onclose();
      }

      await transport.read('k', { dbName: 'test-db', storeName: 'store-name' });
      expect(lastOpenedDb).not.toBe(db1);
      expect(openCount).toBe(2);
    });

    it('should evict from cache and close db when onerror is triggered', async () => {
      await transport.write('k', 'v', { dbName: 'test-db', storeName: 'store-name' });
      const db1 = lastOpenedDb;
      expect(openCount).toBe(1);

      if (db1.onerror) {
        db1.onerror();
      }

      expect(db1.close).toHaveBeenCalled();

      await transport.read('k', { dbName: 'test-db', storeName: 'store-name' });
      expect(lastOpenedDb).not.toBe(db1);
      expect(openCount).toBe(2);
    });
  });

  describe('Multi-store Reload & Concurrency', () => {
    it('should read and write two distinct stores across a fresh IndexedDBTransport instance without VersionError', async () => {
      await transport.write(
        'pref_key',
        { theme: 'dark' },
        { dbName: 'ah_db', storeName: 'store_a' },
      );
      await transport.write('rec_key', { count: 42 }, { dbName: 'ah_db', storeName: 'store_b' });

      expect(databases.get('ah_db')?.version).toBe(2);

      // Simulate page reload / new browser tab with a fresh transport instance
      const reloadedTransport = new IndexedDBTransport(passphrase);

      const pref = await reloadedTransport.read<{ theme: string }>('pref_key', {
        dbName: 'ah_db',
        storeName: 'store_a',
      });
      const rec = await reloadedTransport.read<{ count: number }>('rec_key', {
        dbName: 'ah_db',
        storeName: 'store_b',
      });

      expect(pref).toEqual({ theme: 'dark' });
      expect(rec).toEqual({ count: 42 });

      // Writing again on the reloaded transport should also succeed without VersionError
      await expect(
        reloadedTransport.write(
          'pref_key',
          { theme: 'light' },
          { dbName: 'ah_db', storeName: 'store_a' },
        ),
      ).resolves.toBeUndefined();
      expect(
        await reloadedTransport.read('pref_key', { dbName: 'ah_db', storeName: 'store_a' }),
      ).toEqual({ theme: 'light' });
    });

    it('should serialize concurrent writes to two new stores in the same dbName without closing active transactions', async () => {
      await Promise.all([
        transport.write('key_a', { from: 'a' }, { dbName: 'ah_db', storeName: 'store_a' }),
        transport.write('key_b', { from: 'b' }, { dbName: 'ah_db', storeName: 'store_b' }),
      ]);

      expect(databases.get('ah_db')?.version).toBe(2);
      expect(databases.get('ah_db')?.stores.has('store_a')).toBe(true);
      expect(databases.get('ah_db')?.stores.has('store_b')).toBe(true);

      expect(await transport.read('key_a', { dbName: 'ah_db', storeName: 'store_a' })).toEqual({
        from: 'a',
      });
      expect(await transport.read('key_b', { dbName: 'ah_db', storeName: 'store_b' })).toEqual({
        from: 'b',
      });
    });

    it('should upgrade version when a reloaded instance accesses a brand new third store', async () => {
      await transport.write('k1', 'v1', { dbName: 'ah_db', storeName: 'store_a' });
      await transport.write('k2', 'v2', { dbName: 'ah_db', storeName: 'store_b' });

      const reloadedTransport = new IndexedDBTransport(passphrase);
      await reloadedTransport.write('k3', 'v3', { dbName: 'ah_db', storeName: 'store_c' });

      expect(databases.get('ah_db')?.version).toBe(3);
      expect(await reloadedTransport.read('k3', { dbName: 'ah_db', storeName: 'store_c' })).toBe(
        'v3',
      );
    });
  });

  describe('Read, Write, Delete Operations', () => {
    it('should write and read data back', async () => {
      const data = { id: 101, name: 'Product A' };
      await transport.write('prod_101', data);

      expect(databases.get('ah_db')?.stores.has('kv')).toBe(true);
      const retrieved = await transport.read<typeof data>('prod_101');
      expect(retrieved).toEqual(data);
    });

    it('should return undefined when reading non-existing key', async () => {
      const retrieved = await transport.read('non_existing');
      expect(retrieved).toBeUndefined();
    });

    it('should delete existing key', async () => {
      await transport.write('temp_key', 'temp_val');
      await transport.delete('temp_key');

      const retrieved = await transport.read('temp_key');
      expect(retrieved).toBeUndefined();
    });

    it('should support encryption and decryption', async () => {
      const secret = { ssn: '000-11-2222' };
      await transport.write('sensitive', secret, { encrypt: true });

      // Raw value in store should be encrypted string
      const rawStored = databases.get('ah_db')?.data.get('kv')?.get('sensitive');
      expect(typeof rawStored).toBe('string');
      expect(rawStored).not.toContain('000-11-2222');

      const decrypted = await transport.read<typeof secret>('sensitive', { encrypt: true });
      expect(decrypted).toEqual(secret);
    });

    it('should throw on missing passphrase when encryption is requested on write and return undefined on read', async () => {
      const noSecretTransport = new IndexedDBTransport(undefined, testStrategies); // No passphrase
      await expect(noSecretTransport.write('enc_key', { a: 1 }, { encrypt: true })).rejects.toThrow(
        'Encryption passphrase not provided',
      );

      await transport.write('enc_key', { a: 1 }, { encrypt: true });
      const result = await noSecretTransport.read('enc_key', { encrypt: true });
      expect(result).toBeUndefined();
    });

    it('should handle read request error gracefully', async () => {
      readError = new Error('Read failed');

      const result = await transport.read('err_key');
      expect(result).toBeUndefined();
    });

    it('should propagate write request error so callers can roll back optimistic state', async () => {
      writeError = new Error('Quota exceeded');

      await expect(transport.write('quota_key', 'data')).rejects.toThrow('Quota exceeded');
    });

    it('should propagate delete request error', async () => {
      deleteError = new Error('Delete failed');

      await expect(transport.delete('del_key')).rejects.toThrow('Delete failed');
    });

    it('should return undefined or do nothing when indexedDB is undefined (SSR fallback)', async () => {
      vi.stubGlobal('indexedDB', undefined);
      const ssrTransport = new IndexedDBTransport();

      expect(await ssrTransport.read('key')).toBeUndefined();
      await expect(ssrTransport.write('key', 'val')).resolves.toBeUndefined();
      await expect(ssrTransport.delete('key')).resolves.toBeUndefined();
    });
  });

  describe('Reader-Writer Lock Concurrency & Upgrade Drain', () => {
    it('should overlap parallel read() calls on the same store and avoid blocking kv reads behind a delayed blobs write', async () => {
      const state: MockDatabaseState = {
        version: 2,
        stores: new Set(['kv', 'blobs']),
        data: new Map([
          ['kv', new Map<string, unknown>()],
          ['blobs', new Map<string, unknown>()],
        ]),
      };
      databases.set('ah_db', state);

      // Seed keys using the default mock first
      for (let i = 0; i < 10; i++) {
        await transport.write(`k_${i}`, { idx: i }, { dbName: 'ah_db', storeName: 'kv' });
      }

      // Install a controllable-completion transaction mock on a fresh transport
      const freshTransport = new IndexedDBTransport(passphrase);
      let activeTransactions = 0;
      let maxConcurrentTransactions = 0;
      const pendingReads: Array<() => void> = [];
      let releaseBlobWrite: (() => void) | null = null;
      let blobWriteStarted = false;
      let blobWriteFinished = false;

      const controlledDb: any = {
        name: 'ah_db',
        get version() {
          return state.version;
        },
        objectStoreNames: {
          contains: vi.fn((storeName: string) => state.stores.has(storeName)),
        },
        createObjectStore: vi.fn(),
        transaction: vi.fn((storeName: string) => {
          const storeData = state.data.get(storeName)!;
          return {
            objectStore: vi.fn().mockReturnValue({
              get: vi.fn((key: string) => {
                activeTransactions++;
                maxConcurrentTransactions = Math.max(maxConcurrentTransactions, activeTransactions);
                const req: any = {
                  result: storeData.get(key),
                  error: null,
                  onsuccess: null,
                  onerror: null,
                };
                pendingReads.push(() => {
                  activeTransactions--;
                  req.onsuccess?.();
                });
                return req;
              }),
              put: vi.fn((val: unknown, key: string) => {
                activeTransactions++;
                maxConcurrentTransactions = Math.max(maxConcurrentTransactions, activeTransactions);
                blobWriteStarted = true;
                const req: any = {
                  error: null,
                  onsuccess: null,
                  onerror: null,
                };
                releaseBlobWrite = () => {
                  storeData.set(key, val);
                  activeTransactions--;
                  blobWriteFinished = true;
                  req.onsuccess?.();
                };
                return req;
              }),
            }),
          };
        }),
        close: vi.fn(),
        onversionchange: null,
        onclose: null,
        onerror: null,
      };

      mockIndexedDB.open.mockImplementationOnce(() => {
        const req: any = { result: controlledDb, onsuccess: null, onerror: null };
        queueMicrotask(() => req.onsuccess?.());
        return req;
      });

      // Warm cache
      await (freshTransport as any).openDB('ah_db', 'kv');

      // 1. Parallel reads on same store overlap
      const readPromises = Array.from({ length: 10 }, (_, i) =>
        freshTransport.read<{ idx: number }>(`k_${i}`, { dbName: 'ah_db', storeName: 'kv' }),
      );
      await vi.waitFor(() => {
        expect(pendingReads.length).toBe(10);
      });
      expect(maxConcurrentTransactions).toBe(10);

      for (const finish of pendingReads.splice(0)) {
        finish();
      }
      const readValues = await Promise.all(readPromises);
      expect(readValues.map((v) => v?.idx)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

      // 2. Delayed write on blobs does not block 10 parallel reads on kv
      maxConcurrentTransactions = 0;
      const writePromise = freshTransport.write('big_blob', 'payload', {
        dbName: 'ah_db',
        storeName: 'blobs',
      });
      await vi.waitFor(() => {
        expect(blobWriteStarted).toBe(true);
      });

      const concurrentReads = Array.from({ length: 10 }, (_, i) =>
        freshTransport.read<{ idx: number }>(`k_${i}`, { dbName: 'ah_db', storeName: 'kv' }),
      );
      await vi.waitFor(() => {
        expect(pendingReads.length).toBe(10);
      });
      expect(maxConcurrentTransactions).toBe(11);

      // Complete all kv reads while blobs write is still in-flight
      for (const finish of pendingReads.splice(0)) {
        finish();
      }
      const kvResults = await Promise.all(concurrentReads);
      expect(kvResults).toHaveLength(10);
      expect(blobWriteFinished).toBe(false);

      // Now finish the delayed blobs write
      releaseBlobWrite!();
      await writePromise;
      expect(blobWriteFinished).toBe(true);
    });

    it('should drain in-flight transactions before closing the handle for a new-store upgrade and avoid InvalidStateError', async () => {
      // Create store_a first
      await transport.write('k_a', 'initial', { dbName: 'drain_db', storeName: 'store_a' });

      const state = databases.get('drain_db')!;
      let inFlightReadDone = false;
      let closeCalledBeforeDrain = false;
      let releaseInFlightRead: (() => void) | null = null;

      // Wrap the cached handle's transaction and close to observe drain ordering
      const originalTransaction = lastOpenedDb.transaction;
      const originalClose = lastOpenedDb.close;

      lastOpenedDb.close = vi.fn(() => {
        if (!inFlightReadDone) {
          closeCalledBeforeDrain = true;
        }
        originalClose();
      });

      lastOpenedDb.transaction = vi.fn((storeName: string, mode?: IDBTransactionMode) => {
        if (storeName === 'store_a' && mode === 'readonly' && !releaseInFlightRead) {
          const storeData = state.data.get(storeName)!;
          return {
            objectStore: vi.fn().mockReturnValue({
              get: vi.fn((key: string) => {
                const req: any = {
                  result: storeData.get(key),
                  error: null,
                  onsuccess: null,
                  onerror: null,
                };
                releaseInFlightRead = () => {
                  inFlightReadDone = true;
                  req.onsuccess?.();
                };
                return req;
              }),
            }),
          };
        }
        return originalTransaction(storeName, mode);
      });

      // Start an in-flight read on store_a
      const inFlightRead = transport.read<string>('k_a', {
        dbName: 'drain_db',
        storeName: 'store_a',
      });
      await vi.waitFor(() => {
        expect(releaseInFlightRead).not.toBeNull();
      });

      // Trigger a dynamic upgrade for store_b while store_a read is still in-flight
      const upgradeWrite = transport.write('k_b', 'upgraded', {
        dbName: 'drain_db',
        storeName: 'store_b',
      });

      // Also enqueue a subsequent read on store_a while the upgrade is pending
      const queuedRead = transport.read<string>('k_a', {
        dbName: 'drain_db',
        storeName: 'store_a',
      });

      // Give microtasks a chance to run; close() must NOT have been called yet
      await Promise.resolve();
      await Promise.resolve();
      expect(lastOpenedDb.close).not.toHaveBeenCalled();

      // Finish the in-flight read so the upgrade can proceed
      releaseInFlightRead!();

      const [firstReadVal, , queuedReadVal] = await Promise.all([
        inFlightRead,
        upgradeWrite,
        queuedRead,
      ]);

      expect(closeCalledBeforeDrain).toBe(false);
      expect(firstReadVal).toBe('initial');
      expect(queuedReadVal).toBe('initial');
      expect(state.version).toBe(2);
      expect(await transport.read('k_b', { dbName: 'drain_db', storeName: 'store_b' })).toBe(
        'upgraded',
      );
    });

    it('should not perform a redundant version bump when two callers concurrently request the same missing store', async () => {
      await transport.write('k_a', 'v_a', { dbName: 'dedupe_db', storeName: 'store_a' });
      expect(databases.get('dedupe_db')?.version).toBe(1);

      await Promise.all([
        transport.write('k_b1', 'v1', { dbName: 'dedupe_db', storeName: 'store_b' }),
        transport.write('k_b2', 'v2', { dbName: 'dedupe_db', storeName: 'store_b' }),
      ]);

      expect(databases.get('dedupe_db')?.version).toBe(2);
      expect(await transport.read('k_b1', { dbName: 'dedupe_db', storeName: 'store_b' })).toBe(
        'v1',
      );
      expect(await transport.read('k_b2', { dbName: 'dedupe_db', storeName: 'store_b' })).toBe(
        'v2',
      );
    });

    it('should recover when external onversionchange fires during an active operation or before transaction creation', async () => {
      await transport.write('k1', 'v1', { dbName: 'recover_db', storeName: 'kv' });
      const firstHandle = lastOpenedDb;
      const initialOpenCount = openCount;

      // Case 1: External onversionchange closes handle right as transaction() is called
      const origTx = firstHandle.transaction;
      firstHandle.transaction = vi.fn((storeName: string, mode?: IDBTransactionMode) => {
        firstHandle.onversionchange?.();
        return origTx(storeName, mode);
      });

      // The write should catch InvalidStateError, evict, reopen, and succeed on retry
      await expect(
        transport.write('k2', 'v2', { dbName: 'recover_db', storeName: 'kv' }),
      ).resolves.toBeUndefined();

      expect(firstHandle.close).toHaveBeenCalled();
      expect(openCount).toBe(initialOpenCount + 1);
      expect(await transport.read('k2', { dbName: 'recover_db', storeName: 'kv' })).toBe('v2');

      // Case 2: External onversionchange fires mid-operation; subsequent operations succeed
      const secondHandle = lastOpenedDb;
      secondHandle.onversionchange?.();
      expect(secondHandle.close).toHaveBeenCalled();

      await expect(
        transport.write('k3', 'v3', { dbName: 'recover_db', storeName: 'kv' }),
      ).resolves.toBeUndefined();
      expect(await transport.read('k3', { dbName: 'recover_db', storeName: 'kv' })).toBe('v3');
    });

    it('should release exclusive lock and clean up lock state when open fails', async () => {
      nextOpenError = new Error('Transient open failure');
      await expect(
        transport.write('k1', 'v1', { dbName: 'err_lock_db', storeName: 'kv' }),
      ).rejects.toThrow('Transient open failure');

      expect((transport as any).dbLocks.size).toBe(0);

      nextOpenError = null;
      await expect(
        transport.write('k1', 'v1', { dbName: 'err_lock_db', storeName: 'kv' }),
      ).resolves.toBeUndefined();
      expect(await transport.read('k1', { dbName: 'err_lock_db', storeName: 'kv' })).toBe('v1');
      expect((transport as any).dbLocks.size).toBe(0);
    });
  });

  describe('batch operations and store enumeration', () => {
    function createTransactionalIndexedDB(options?: {
      failOnKey?: string;
      disableGetAll?: boolean;
      disableGetAllKeys?: boolean;
    }) {
      const storeMap = new Map<string, unknown>();
      const txModes: IDBTransactionMode[] = [];

      const dbHandle: any = {
        version: 1,
        objectStoreNames: { contains: vi.fn(() => true) },
        transaction: vi.fn((_storeName: string, mode: IDBTransactionMode = 'readonly') => {
          txModes.push(mode);
          const staged = mode === 'readwrite' ? new Map(storeMap) : storeMap;
          let aborted = false;
          let pending = 0;

          const tx: any = {
            error: null,
            oncomplete: null,
            onerror: null,
            onabort: null,
            objectStore: vi.fn(),
          };

          const checkComplete = () => {
            if (pending === 0 && !aborted) {
              if (mode === 'readwrite') {
                storeMap.clear();
                for (const [k, v] of staged.entries()) {
                  storeMap.set(k, v);
                }
              }
              tx.oncomplete?.();
            }
          };

          const failTx = (err: Error) => {
            if (aborted) return;
            aborted = true;
            tx.error = err;
            tx.onabort?.();
          };

          const store: any = {
            get: vi.fn((key: string) => {
              pending++;
              const req: any = { result: undefined, error: null, onsuccess: null, onerror: null };
              setTimeout(() => {
                req.result = staged.get(key);
                req.onsuccess?.();
                pending--;
                checkComplete();
              }, 0);
              return req;
            }),
            put: vi.fn((val: unknown, key: string) => {
              pending++;
              const req: any = { error: null, onsuccess: null, onerror: null };
              setTimeout(() => {
                if (aborted) return;
                if (options?.failOnKey === key) {
                  const err = new Error(`Write failed on ${key}`);
                  req.error = err;
                  req.onerror?.();
                  failTx(err);
                  return;
                }
                staged.set(key, val);
                req.onsuccess?.();
                pending--;
                checkComplete();
              }, 0);
              return req;
            }),
            delete: vi.fn((key: string) => {
              pending++;
              const req: any = { error: null, onsuccess: null, onerror: null };
              setTimeout(() => {
                if (aborted) return;
                if (options?.failOnKey === key) {
                  const err = new Error(`Delete failed on ${key}`);
                  req.error = err;
                  req.onerror?.();
                  failTx(err);
                  return;
                }
                staged.delete(key);
                req.onsuccess?.();
                pending--;
                checkComplete();
              }, 0);
              return req;
            }),
            clear: vi.fn(() => {
              pending++;
              const req: any = { error: null, onsuccess: null, onerror: null };
              setTimeout(() => {
                if (aborted) return;
                staged.clear();
                req.onsuccess?.();
                pending--;
                checkComplete();
              }, 0);
              return req;
            }),
            openCursor: vi.fn(() => {
              const items = Array.from(staged.entries());
              let index = 0;
              const req: any = { result: null, error: null, onsuccess: null, onerror: null };
              const step = () => {
                setTimeout(() => {
                  if (index >= items.length) {
                    req.result = null;
                    req.onsuccess?.();
                    return;
                  }
                  const [key, value] = items[index++];
                  req.result = { key, value, continue: step };
                  req.onsuccess?.();
                }, 0);
              };
              step();
              return req;
            }),
            openKeyCursor: vi.fn(() => {
              const items = Array.from(staged.keys());
              let index = 0;
              const req: any = { result: null, error: null, onsuccess: null, onerror: null };
              const step = () => {
                setTimeout(() => {
                  if (index >= items.length) {
                    req.result = null;
                    req.onsuccess?.();
                    return;
                  }
                  const key = items[index++];
                  req.result = { key, continue: step };
                  req.onsuccess?.();
                }, 0);
              };
              step();
              return req;
            }),
          };

          if (!options?.disableGetAllKeys) {
            store.getAllKeys = vi.fn(() => {
              pending++;
              const req: any = { result: null, error: null, onsuccess: null, onerror: null };
              setTimeout(() => {
                req.result = Array.from(staged.keys());
                req.onsuccess?.();
                pending--;
                checkComplete();
              }, 0);
              return req;
            });
          }

          if (!options?.disableGetAll) {
            store.getAll = vi.fn(() => {
              pending++;
              const req: any = { result: null, error: null, onsuccess: null, onerror: null };
              setTimeout(() => {
                req.result = Array.from(staged.values());
                req.onsuccess?.();
                pending--;
                checkComplete();
              }, 0);
              return req;
            });
          }

          tx.objectStore.mockReturnValue(store);
          return tx;
        }),
        close: vi.fn(),
        onversionchange: null,
        onclose: null,
        onerror: null,
      };

      vi.stubGlobal('indexedDB', {
        open: vi.fn(() => {
          const req: any = {
            result: dbHandle,
            onsuccess: null,
            onerror: null,
            onupgradeneeded: null,
          };
          setTimeout(() => req.onsuccess?.(), 0);
          return req;
        }),
      });

      return { storeMap, txModes, dbHandle };
    }

    it('should execute writeMany, readMany, deleteMany, clear, keys, values, and entries in single transactions', async () => {
      const { txModes } = createTransactionalIndexedDB();
      const batchTransport = new IndexedDBTransport(passphrase);

      await batchTransport.writeMany([
        ['k1', { a: 1 }],
        ['k2', { a: 2 }],
        ['k3', { a: 3 }],
      ]);
      expect(txModes).toEqual(['readwrite']);

      const readResult = await batchTransport.readMany<{ a: number }>(['k1', 'missing', 'k3']);
      expect(readResult).toEqual([{ a: 1 }, undefined, { a: 3 }]);
      expect(txModes).toEqual(['readwrite', 'readonly']);

      expect(await batchTransport.keys()).toEqual(['k1', 'k2', 'k3']);
      expect(await batchTransport.values<{ a: number }>()).toEqual([{ a: 1 }, { a: 2 }, { a: 3 }]);
      expect(await batchTransport.entries<{ a: number }>()).toEqual([
        ['k1', { a: 1 }],
        ['k2', { a: 2 }],
        ['k3', { a: 3 }],
      ]);
      expect(txModes).toEqual(['readwrite', 'readonly', 'readonly', 'readonly', 'readonly']);

      await batchTransport.deleteMany(['k1', 'k3']);
      expect(txModes).toEqual([
        'readwrite',
        'readonly',
        'readonly',
        'readonly',
        'readonly',
        'readwrite',
      ]);
      expect(await batchTransport.keys()).toEqual(['k2']);

      await batchTransport.clear();
      expect(await batchTransport.keys()).toEqual([]);
      expect(await batchTransport.entries()).toEqual([]);
    });

    it('should roll back writeMany and deleteMany atomically when a request aborts the transaction', async () => {
      const { storeMap } = createTransactionalIndexedDB({ failOnKey: 'bad-key' });
      const batchTransport = new IndexedDBTransport(passphrase);

      await expect(
        batchTransport.writeMany([
          ['good-1', 'v1'],
          ['bad-key', 'v2'],
          ['good-2', 'v3'],
        ]),
      ).rejects.toThrow('Write failed on bad-key');
      expect(storeMap.size).toBe(0);

      // Seed valid items, then fail deleteMany mid-transaction
      storeMap.set('keep-1', JSON.stringify('one'));
      storeMap.set('bad-key', JSON.stringify('two'));

      await expect(batchTransport.deleteMany(['keep-1', 'bad-key'])).rejects.toThrow(
        'Delete failed on bad-key',
      );
      expect(storeMap.has('keep-1')).toBe(true);
      expect(storeMap.has('bad-key')).toBe(true);
    });

    it('should serialize and encrypt writeMany payloads before opening the transaction and decrypt readMany/values/entries after', async () => {
      const { storeMap, txModes } = createTransactionalIndexedDB();
      const batchTransport = new IndexedDBTransport(passphrase, testStrategies);
      const opts = { encrypt: true, serializer: 'toon' as const };

      await batchTransport.writeMany(
        [
          ['enc-1', { user: 'Alice', roles: ['admin'] }],
          ['enc-2', { user: 'Bob', roles: ['viewer'] }],
        ],
        opts,
      );

      expect(txModes).toEqual(['readwrite']);
      expect(storeMap.get('enc-1')).not.toContain('Alice');
      expect(storeMap.get('enc-2')).not.toContain('Bob');

      const many = await batchTransport.readMany<{ user: string; roles: string[] }>(
        ['enc-1', 'enc-2', 'enc-missing'],
        opts,
      );
      expect(many).toEqual([
        { user: 'Alice', roles: ['admin'] },
        { user: 'Bob', roles: ['viewer'] },
        undefined,
      ]);

      const vals = await batchTransport.values<{ user: string; roles: string[] }>(opts);
      expect(vals).toEqual([
        { user: 'Alice', roles: ['admin'] },
        { user: 'Bob', roles: ['viewer'] },
      ]);

      const ents = await batchTransport.entries<{ user: string; roles: string[] }>(opts);
      expect(ents).toEqual([
        ['enc-1', { user: 'Alice', roles: ['admin'] }],
        ['enc-2', { user: 'Bob', roles: ['viewer'] }],
      ]);
    });

    it('should fall back to cursors for keys, values, and entries when getAllKeys and getAll are unavailable', async () => {
      const { txModes } = createTransactionalIndexedDB({
        disableGetAll: true,
        disableGetAllKeys: true,
      });
      const batchTransport = new IndexedDBTransport();

      await batchTransport.writeMany([
        ['c1', { n: 1 }],
        ['c2', { n: 2 }],
      ]);

      expect(await batchTransport.keys()).toEqual(['c1', 'c2']);
      expect(await batchTransport.values<{ n: number }>()).toEqual([{ n: 1 }, { n: 2 }]);
      expect(await batchTransport.entries<{ n: number }>()).toEqual([
        ['c1', { n: 1 }],
        ['c2', { n: 2 }],
      ]);
      expect(txModes).toEqual(['readwrite', 'readonly', 'readonly', 'readonly']);
    });
  });

  describe('Pluggable Serializers and Crypto Strategies', () => {
    const richSerializer: StorageSerializerStrategy = {
      name: 'rich-types',
      serialize<T>(data: T): string {
        return JSON.stringify(
          data,
          function (this: Record<string, unknown>, key: string, value: unknown) {
            const raw = key ? this[key] : value;
            if (raw instanceof Date) {
              return { __type: 'Date', value: raw.toISOString() };
            }
            if (value instanceof Map) {
              return { __type: 'Map', entries: Array.from(value.entries()) };
            }
            if (value instanceof Set) {
              return { __type: 'Set', values: Array.from(value.values()) };
            }
            if (typeof value === 'bigint') {
              return { __type: 'BigInt', value: value.toString() };
            }
            return value;
          },
        );
      },
      deserialize<T>(text: string): T {
        return JSON.parse(text, (_key, value: unknown) => {
          if (typeof value === 'object' && value !== null && '__type' in value) {
            const tagged = value as {
              __type: string;
              entries?: unknown[];
              values?: unknown[];
              value?: string;
            };
            if (tagged.__type === 'Map') {
              return new Map(tagged.entries as Array<[unknown, unknown]>);
            }
            if (tagged.__type === 'Set') {
              return new Set(tagged.values);
            }
            if (tagged.__type === 'BigInt' && typeof tagged.value === 'string') {
              return BigInt(tagged.value);
            }
            if (tagged.__type === 'Date' && typeof tagged.value === 'string') {
              return new Date(tagged.value);
            }
          }
          return value;
        }) as T;
      },
    };

    const asyncRichSerializer: StorageSerializerStrategy = {
      name: 'async-rich',
      async serialize<T>(data: T): Promise<string> {
        await Promise.resolve();
        return richSerializer.serialize(data);
      },
      async deserialize<T>(text: string): Promise<T> {
        await Promise.resolve();
        return richSerializer.deserialize<T>(text);
      },
    };

    const customCrypto: StorageCryptoStrategy = {
      encrypt: vi.fn(async (text: string, key: string) => `enc(${key}):${text}`),
      decrypt: vi.fn(async (encoded: string, key: string) => {
        const prefix = `enc(${key}):`;
        if (!encoded.startsWith(prefix)) {
          throw new Error('Decryption failed: invalid key');
        }
        return encoded.slice(prefix.length);
      }),
    };

    beforeEach(() => {
      vi.mocked(customCrypto.encrypt).mockClear();
      vi.mocked(customCrypto.decrypt).mockClear();
    });

    it('should round-trip rich types (Map, Set, Date, BigInt) with a sync custom serializer', async () => {
      const customTransport = new IndexedDBTransport(undefined, {
        serializers: [richSerializer],
      });
      const richValue = {
        createdAt: new Date('2026-05-01T12:00:00.000Z'),
        map: new Map([['k', 42]]),
        tags: new Set(['alpha', 'beta']),
        total: 9007199254740993n,
      };

      await customTransport.write('rich-key', richValue, { serializer: 'rich-types' });
      const result = await customTransport.read<typeof richValue>('rich-key', {
        serializer: 'rich-types',
      });

      expect(result).toBeDefined();
      expect(result!.createdAt).toBeInstanceOf(Date);
      expect(result!.createdAt.toISOString()).toBe('2026-05-01T12:00:00.000Z');
      expect(result!.map).toBeInstanceOf(Map);
      expect(result!.map.get('k')).toBe(42);
      expect(result!.tags).toBeInstanceOf(Set);
      expect(Array.from(result!.tags)).toEqual(['alpha', 'beta']);
      expect(result!.total).toBe(9007199254740993n);
    });

    it('should round-trip rich types with an async custom serializer', async () => {
      const customTransport = new IndexedDBTransport(undefined, {
        serializers: [asyncRichSerializer],
      });
      const richValue = {
        set: new Set([1, 2, 3]),
        count: 12345678901234567890n,
      };

      await customTransport.write('async-rich-key', richValue, { serializer: 'async-rich' });
      const result = await customTransport.read<typeof richValue>('async-rich-key', {
        serializer: 'async-rich',
      });

      expect(result).toBeDefined();
      expect(result!.set).toBeInstanceOf(Set);
      expect(Array.from(result!.set)).toEqual([1, 2, 3]);
      expect(result!.count).toBe(12345678901234567890n);
    });

    it('should support inline StorageSerializer objects without registering a named strategy', async () => {
      const plainTransport = new IndexedDBTransport();
      const inlineSerializer: StorageSerializer<Set<string>> = {
        write: (value) => JSON.stringify(Array.from(value)),
        read: (raw) => new Set(JSON.parse(raw) as string[]),
      };

      await plainTransport.write('inline-key', new Set(['x', 'y']), {
        serializer: inlineSerializer,
      });
      const result = await plainTransport.read<Set<string>>('inline-key', {
        serializer: inlineSerializer,
      });

      expect(result).toBeInstanceOf(Set);
      expect(Array.from(result!)).toEqual(['x', 'y']);
    });

    it('should use custom crypto strategy for encrypt and decrypt', async () => {
      const customTransport = new IndexedDBTransport('custom-secret', {
        crypto: customCrypto,
        serializers: [richSerializer],
      });

      await customTransport.write(
        'secret-rich',
        { id: 7n, label: 'top-secret' },
        { encrypt: true, serializer: 'rich-types' },
      );

      const rawStored = databases.get('ah_db')?.data.get('kv')?.get('secret-rich');
      expect(typeof rawStored).toBe('string');
      expect(rawStored as string).toMatch(/^enc\(custom-secret\):/);
      expect(customCrypto.encrypt).toHaveBeenCalledTimes(1);

      const result = await customTransport.read<{ id: bigint; label: string }>('secret-rich', {
        encrypt: true,
        serializer: 'rich-types',
      });
      expect(customCrypto.decrypt).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ id: 7n, label: 'top-secret' });
    });

    it('should throw clear errors when crypto or named serializer strategies are missing', async () => {
      const bareTransport = new IndexedDBTransport('some-passphrase');

      await expect(bareTransport.write('k', { a: 1 }, { encrypt: true })).rejects.toThrow(
        /withCrypto\(\)/,
      );
      await expect(bareTransport.read('k', { encrypt: true })).rejects.toThrow(/withCrypto\(\)/);
      await expect(bareTransport.writeMany([['k', { a: 1 }]], { encrypt: true })).rejects.toThrow(
        /withCrypto\(\)/,
      );
      await expect(bareTransport.readMany(['k'], { encrypt: true })).rejects.toThrow(
        /withCrypto\(\)/,
      );
      await expect(bareTransport.values({ encrypt: true })).rejects.toThrow(/withCrypto\(\)/);
      await expect(bareTransport.entries({ encrypt: true })).rejects.toThrow(/withCrypto\(\)/);

      await expect(bareTransport.write('k', { a: 1 }, { serializer: 'toon' })).rejects.toThrow(
        /withToon\(\)/,
      );
      await expect(bareTransport.read('k', { serializer: 'toon' })).rejects.toThrow(/withToon\(\)/);

      await expect(bareTransport.write('k', { a: 1 }, { serializer: 'superjson' })).rejects.toThrow(
        /Serializer "superjson" is not registered in STORAGE_SERIALIZERS/,
      );
      await expect(bareTransport.read('k', { serializer: 'superjson' })).rejects.toThrow(
        /Serializer "superjson" is not registered in STORAGE_SERIALIZERS/,
      );
      await expect(bareTransport.readMany(['k'], { serializer: 'superjson' })).rejects.toThrow(
        /Serializer "superjson" is not registered in STORAGE_SERIALIZERS/,
      );
      await expect(bareTransport.values({ serializer: 'superjson' })).rejects.toThrow(
        /Serializer "superjson" is not registered in STORAGE_SERIALIZERS/,
      );
      await expect(bareTransport.entries({ serializer: 'superjson' })).rejects.toThrow(
        /Serializer "superjson" is not registered in STORAGE_SERIALIZERS/,
      );
    });

    it('should forward STORAGE_CRYPTO and STORAGE_SERIALIZERS via withIndexedDB() DI wiring', async () => {
      TestBed.configureTestingModule({
        providers: [
          provideStorage(withIndexedDB()),
          { provide: SECURE_STORAGE_PASSPHRASE, useValue: 'di-custom-passphrase' },
          { provide: STORAGE_CRYPTO, useValue: customCrypto },
          { provide: STORAGE_SERIALIZERS, multi: true, useValue: richSerializer },
        ],
      });

      const router = TestBed.inject(STORAGE_TRANSPORT);
      const value = {
        when: new Date('2026-06-15T00:00:00.000Z'),
        entries: new Map([['role', 'admin']]),
      };

      await router.write('di-key', value, {
        storageType: 'indexeddb',
        encrypt: true,
        serializer: 'rich-types',
      });

      expect(customCrypto.encrypt).toHaveBeenCalledWith(expect.any(String), 'di-custom-passphrase');
      const storedRaw = databases.get('ah_db')?.data.get('kv')?.get('di-key');
      expect(typeof storedRaw).toBe('string');
      expect(storedRaw as string).toMatch(/^enc\(di-custom-passphrase\):/);

      const roundTripped = await router.read<typeof value>('di-key', {
        storageType: 'indexeddb',
        encrypt: true,
        serializer: 'rich-types',
      });
      expect(customCrypto.decrypt).toHaveBeenCalledTimes(1);
      expect(roundTripped).toBeDefined();
      expect(roundTripped!.when).toBeInstanceOf(Date);
      expect(roundTripped!.when.toISOString()).toBe('2026-06-15T00:00:00.000Z');
      expect(roundTripped!.entries).toBeInstanceOf(Map);
      expect(roundTripped!.entries.get('role')).toBe('admin');
    });

    it('should work with provideStorage(withIndexedDB(), withCrypto(...), withToon())', async () => {
      TestBed.configureTestingModule({
        providers: [provideStorage(withIndexedDB(), withCrypto('di-aes-passphrase'), withToon())],
      });

      const router = TestBed.inject(STORAGE_TRANSPORT);
      await router.write(
        'di-toon-enc',
        { user: 'Ada', scores: [10, 20] },
        { storageType: 'indexeddb', encrypt: true, serializer: 'toon' },
      );

      const storedRaw = databases.get('ah_db')?.data.get('kv')?.get('di-toon-enc');
      expect(typeof storedRaw).toBe('string');
      expect(storedRaw).not.toContain('Ada');

      const result = await router.read<{ user: string; scores: number[] }>('di-toon-enc', {
        storageType: 'indexeddb',
        encrypt: true,
        serializer: 'toon',
      });
      expect(result).toEqual({ user: 'Ada', scores: [10, 20] });
    });

    it('should gracefully handle per-entry decryption/deserialization failures in readMany, values, and entries', async () => {
      const customTransport = new IndexedDBTransport('good-key', {
        crypto: customCrypto,
        serializers: [richSerializer],
      });

      const storeMap = new Map<string, string>([
        ['valid', 'enc(good-key):{"ok":true}'],
        ['bad-cipher', 'enc(wrong-key):{"ok":false}'],
        ['bad-json', 'enc(good-key):not-valid-json{'],
      ]);
      const dbHandle: any = {
        version: 1,
        objectStoreNames: { contains: vi.fn(() => true) },
        transaction: vi.fn(() => {
          const store = {
            get: vi.fn((key: string) => {
              const req: any = {
                result: storeMap.get(key),
                error: null,
                onsuccess: null,
                onerror: null,
              };
              setTimeout(() => req.onsuccess?.(), 0);
              return req;
            }),
            getAll: vi.fn(() => {
              const req: any = {
                result: Array.from(storeMap.values()),
                error: null,
                onsuccess: null,
                onerror: null,
              };
              setTimeout(() => req.onsuccess?.(), 0);
              return req;
            }),
            getAllKeys: vi.fn(() => {
              const req: any = {
                result: Array.from(storeMap.keys()),
                error: null,
                onsuccess: null,
                onerror: null,
              };
              setTimeout(() => req.onsuccess?.(), 0);
              return req;
            }),
          };
          return { objectStore: vi.fn().mockReturnValue(store) };
        }),
        close: vi.fn(),
        onversionchange: null,
        onclose: null,
        onerror: null,
      };
      vi.stubGlobal('indexedDB', {
        open: vi.fn(() => {
          const req: any = {
            result: dbHandle,
            onsuccess: null,
            onerror: null,
            onupgradeneeded: null,
          };
          setTimeout(() => req.onsuccess?.(), 0);
          return req;
        }),
      });

      const opts = { encrypt: true, serializer: 'rich-types' };
      expect(await customTransport.readMany(['valid', 'bad-cipher', 'bad-json'], opts)).toEqual([
        { ok: true },
        undefined,
        undefined,
      ]);
      expect(await customTransport.values(opts)).toEqual([{ ok: true }]);
      expect(await customTransport.entries(opts)).toEqual([['valid', { ok: true }]]);
    });

    it('should decode values() and entries() concurrently with Promise.all while preserving order and skipping corrupted entries', async () => {
      const storeMap = new Map<string, string>([
        ['ns:k1', 'enc:{"id":1}'],
        ['ns:bad', 'corrupt'],
        ['ns:k2', 'enc:{"id":2}'],
        ['ns:k3', 'enc:{"id":3}'],
        ['other:k4', 'enc:{"id":4}'],
      ]);
      const dbHandle: any = {
        version: 1,
        objectStoreNames: { contains: vi.fn(() => true) },
        transaction: vi.fn(() => {
          const store: any = {
            getAll: vi.fn(() => {
              const req: any = {
                result: Array.from(storeMap.values()),
                error: null,
                onsuccess: null,
                onerror: null,
              };
              setTimeout(() => req.onsuccess?.(), 0);
              return req;
            }),
            getAllKeys: vi.fn(() => {
              const req: any = {
                result: Array.from(storeMap.keys()),
                error: null,
                onsuccess: null,
                onerror: null,
              };
              setTimeout(() => req.onsuccess?.(), 0);
              return req;
            }),
          };
          return { objectStore: vi.fn().mockReturnValue(store) };
        }),
        close: vi.fn(),
        onversionchange: null,
        onclose: null,
        onerror: null,
      };
      vi.stubGlobal('indexedDB', {
        open: vi.fn(() => {
          const req: any = {
            result: dbHandle,
            onsuccess: null,
            onerror: null,
            onupgradeneeded: null,
          };
          setTimeout(() => req.onsuccess?.(), 0);
          return req;
        }),
      });

      let inFlight = 0;
      let maxInFlight = 0;
      const concurrentCrypto = {
        encrypt: vi.fn(async (plain: string) => `enc:${plain}`),
        decrypt: vi.fn(async (raw: string) => {
          inFlight++;
          maxInFlight = Math.max(maxInFlight, inFlight);
          // Invert delays so later items resolve faster than earlier items
          const delayMs = raw.includes('"id":1') ? 20 : 5;
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          inFlight--;
          if (!raw.startsWith('enc:')) {
            throw new Error('corrupted ciphertext');
          }
          return raw.slice(4);
        }),
      };

      const concurrentTransport = new IndexedDBTransport('secret', { crypto: concurrentCrypto });

      const values = await concurrentTransport.values<{ id: number }>({ encrypt: true });
      expect(values).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]);
      expect(maxInFlight).toBe(5);

      inFlight = 0;
      maxInFlight = 0;
      const entries = await concurrentTransport.entries<{ id: number }>({
        encrypt: true,
        prefix: 'ns',
      });
      expect(entries).toEqual([
        ['k1', { id: 1 }],
        ['k2', { id: 2 }],
        ['k3', { id: 3 }],
      ]);
      // Only the 4 prefix-matching entries should be decoded concurrently
      expect(maxInFlight).toBe(4);
    });
  });

  describe('Atomic update()', () => {
    function createStrictSerializedIndexedDB() {
      const storeMap = new Map<string, unknown>();
      const txLog: Array<{ mode: string; ops: string[] }> = [];
      let rwChain: Promise<void> = Promise.resolve();

      const dbHandle: any = {
        name: 'ah_db',
        version: 1,
        objectStoreNames: {
          contains: vi.fn(() => true),
        },
        createObjectStore: vi.fn(),
        transaction: vi.fn((_storeName: string, mode: string) => {
          const entry = { mode, ops: [] as string[] };
          txLog.push(entry);

          const tx: any = {
            error: null,
            oncomplete: null,
            onerror: null,
            onabort: null,
            abort: vi.fn(() => {
              if (aborted || finished) return;
              aborted = true;
              finished = true;
              queueMicrotask(() => {
                tx.onabort?.();
                releaseLock?.();
              });
            }),
            objectStore: vi.fn(),
          };

          let active = true;
          let aborted = false;
          let finished = false;
          let pendingRequests = 0;
          let releaseLock: (() => void) | undefined;
          const staged = new Map(storeMap);

          let readyPromise: Promise<void>;
          if (mode === 'readwrite') {
            const prev = rwChain;
            let unlock!: () => void;
            rwChain = new Promise<void>((resolve) => {
              unlock = resolve;
            });
            releaseLock = unlock;
            readyPromise = prev;
          } else {
            readyPromise = Promise.resolve();
          }

          const finishIfIdle = () => {
            if (aborted || finished || pendingRequests > 0) return;
            active = false;
            finished = true;
            if (mode === 'readwrite') {
              storeMap.clear();
              for (const [k, v] of staged.entries()) {
                storeMap.set(k, v);
              }
            }
            tx.oncomplete?.();
            releaseLock?.();
          };

          const ensureActive = () => {
            if (!active || aborted || finished) {
              throw new DOMException('The transaction is not active.', 'TransactionInactiveError');
            }
          };

          const store: any = {
            get: vi.fn((key: string) => {
              ensureActive();
              entry.ops.push(`get:${key}`);
              pendingRequests++;
              const req: any = {
                result: undefined,
                error: null,
                onsuccess: null,
                onerror: null,
              };
              readyPromise.then(() => {
                setTimeout(() => {
                  if (aborted) return;
                  req.result = mode === 'readwrite' ? storeMap.get(key) : storeMap.get(key);
                  if (mode === 'readwrite') {
                    staged.clear();
                    for (const [k, v] of storeMap.entries()) {
                      staged.set(k, v);
                    }
                  }
                  pendingRequests--;
                  req.onsuccess?.();
                  // If no new request was issued synchronously inside onsuccess, auto-commit!
                  if (pendingRequests === 0) {
                    finishIfIdle();
                  }
                }, 0);
              });
              return req;
            }),
            put: vi.fn((value: unknown, key: string) => {
              ensureActive();
              entry.ops.push(`put:${key}`);
              pendingRequests++;
              const req: any = {
                result: key,
                error: null,
                onsuccess: null,
                onerror: null,
              };
              readyPromise.then(() => {
                setTimeout(() => {
                  if (aborted) return;
                  staged.set(key, value);
                  pendingRequests--;
                  req.onsuccess?.();
                  if (pendingRequests === 0) {
                    finishIfIdle();
                  }
                }, 0);
              });
              return req;
            }),
          };

          tx.objectStore.mockReturnValue(store);
          return tx;
        }),
        close: vi.fn(),
        onversionchange: null,
        onclose: null,
        onerror: null,
      };

      vi.stubGlobal('indexedDB', {
        open: vi.fn(() => {
          const req: any = {
            result: dbHandle,
            onsuccess: null,
            onerror: null,
            onupgradeneeded: null,
          };
          setTimeout(() => req.onsuccess?.(), 0);
          return req;
        }),
      });

      return { storeMap, txLog };
    }

    it('runs 20 concurrent unencrypted updates in single readwrite transactions without lost updates', async () => {
      const { txLog } = createStrictSerializedIndexedDB();
      const atomicTransport = new IndexedDBTransport();

      const results = await Promise.all(
        Array.from({ length: 20 }, () =>
          atomicTransport.update<number>('hits', (current = 0) => current + 1),
        ),
      );

      expect(results).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
      expect(await atomicTransport.read<number>('hits')).toBe(20);
      // First 20 transactions are the 20 single-transaction readwrite updates; 21st is the final read
      const updateTxs = txLog.slice(0, 20);
      expect(updateTxs).toHaveLength(20);
      for (const tx of updateTxs) {
        expect(tx.mode).toBe('readwrite');
        expect(tx.ops).toEqual(['get:hits', 'put:hits']);
      }
    });

    it('uses single readwrite transaction for synchronous inline StorageSerializer', async () => {
      const { txLog } = createStrictSerializedIndexedDB();
      const atomicTransport = new IndexedDBTransport();
      const inlineSerializer: StorageSerializer<number> = {
        read: (raw) => Number(raw.replace('num:', '')),
        write: (val) => `num:${val}`,
      };

      const next = await atomicTransport.update<number>('counter', (current = 10) => current + 5, {
        serializer: inlineSerializer,
      });

      expect(next).toBe(15);
      expect(txLog).toHaveLength(1);
      expect(txLog[0]).toEqual({ mode: 'readwrite', ops: ['get:counter', 'put:counter'] });
      expect(await atomicTransport.read<number>('counter', { serializer: inlineSerializer })).toBe(
        15,
      );
    });

    it('serializes concurrent encrypted updates without TransactionInactiveError or lost updates', async () => {
      createStrictSerializedIndexedDB();
      const asyncCrypto: StorageCryptoStrategy = {
        encrypt: vi.fn(async (plain: string) => {
          await new Promise((resolve) => setTimeout(resolve, 2));
          return `enc:${plain}`;
        }),
        decrypt: vi.fn(async (raw: string) => {
          await new Promise((resolve) => setTimeout(resolve, 2));
          return raw.slice(4);
        }),
      };
      const encryptedTransport = new IndexedDBTransport(passphrase, { crypto: asyncCrypto });

      const results = await Promise.all(
        Array.from({ length: 10 }, () =>
          encryptedTransport.update<number>('secret-hits', (current = 0) => current + 1, {
            encrypt: true,
          }),
        ),
      );

      expect(results).toEqual(Array.from({ length: 10 }, (_, i) => i + 1));
      expect(await encryptedTransport.read<number>('secret-hits', { encrypt: true })).toBe(10);
    });

    it('serializes concurrent async StorageSerializerStrategy updates without TransactionInactiveError or lost updates', async () => {
      createStrictSerializedIndexedDB();
      const asyncSerializer: StorageSerializerStrategy = {
        name: 'async-custom',
        serialize: vi.fn(async (data: unknown) => {
          await new Promise((resolve) => setTimeout(resolve, 2));
          return `ser:${JSON.stringify(data)}`;
        }),
        deserialize: vi.fn(async <T>(raw: string) => {
          await new Promise((resolve) => setTimeout(resolve, 2));
          return JSON.parse(raw.slice(4)) as T;
        }),
      };
      const customTransport = new IndexedDBTransport(undefined, {
        serializers: [asyncSerializer],
      });

      const results = await Promise.all(
        Array.from({ length: 8 }, () =>
          customTransport.update<number>('async-hits', (current = 0) => current + 1, {
            serializer: 'async-custom',
          }),
        ),
      );

      expect(results).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
      expect(await customTransport.read<number>('async-hits', { serializer: 'async-custom' })).toBe(
        8,
      );
    });

    it('uses navigator.locks when available on the async update path', async () => {
      createStrictSerializedIndexedDB();
      const requestedLocks: string[] = [];
      let lockQueue: Promise<unknown> = Promise.resolve();
      const mockLocks = {
        request: vi.fn((name: string, cb: () => Promise<unknown>) => {
          requestedLocks.push(name);
          const next = lockQueue.then(() => cb());
          lockQueue = next.catch(() => undefined);
          return next;
        }),
      };
      const originalLocks = (navigator as { locks?: unknown }).locks;
      Object.defineProperty(navigator, 'locks', {
        value: mockLocks,
        configurable: true,
      });

      try {
        const asyncCrypto: StorageCryptoStrategy = {
          encrypt: vi.fn(async (plain: string) => `enc:${plain}`),
          decrypt: vi.fn(async (raw: string) => raw.slice(4)),
        };
        const lockedTransport = new IndexedDBTransport(passphrase, { crypto: asyncCrypto });

        await Promise.all([
          lockedTransport.update<number>('locked-key', (n = 0) => n + 1, {
            encrypt: true,
            dbName: 'app_db',
            storeName: 'items',
          }),
          lockedTransport.update<number>('locked-key', (n = 0) => n + 1, {
            encrypt: true,
            dbName: 'app_db',
            storeName: 'items',
          }),
        ]);

        expect(mockLocks.request).toHaveBeenCalledTimes(2);
        expect(requestedLocks).toEqual([
          'ah-storage:idb:app_db:items:locked-key',
          'ah-storage:idb:app_db:items:locked-key',
        ]);
        expect(
          await lockedTransport.read<number>('locked-key', {
            encrypt: true,
            dbName: 'app_db',
            storeName: 'items',
          }),
        ).toBe(2);
      } finally {
        Object.defineProperty(navigator, 'locks', {
          value: originalLocks,
          configurable: true,
        });
      }
    });

    it('aborts the write, releases locks, and rejects when updater throws', async () => {
      const { storeMap } = createStrictSerializedIndexedDB();
      const atomicTransport = new IndexedDBTransport(passphrase, {
        crypto: {
          encrypt: async (p) => `enc:${p}`,
          decrypt: async (c) => c.slice(4),
        },
      });

      await atomicTransport.write('safe', 5);
      await expect(
        atomicTransport.update<number>('safe', () => {
          throw new Error('updater exploded');
        }),
      ).rejects.toThrow('updater exploded');
      expect(await atomicTransport.read<number>('safe')).toBe(5);
      expect(storeMap.get('safe')).toBe(5);

      // Subsequent update still succeeds on both sync and async locked paths
      expect(await atomicTransport.update<number>('safe', (n = 0) => n + 1)).toBe(6);

      await atomicTransport.write('enc-safe', 10, { encrypt: true });
      await expect(
        atomicTransport.update<number>(
          'enc-safe',
          () => {
            throw new Error('async updater exploded');
          },
          { encrypt: true },
        ),
      ).rejects.toThrow('async updater exploded');
      expect(await atomicTransport.read<number>('enc-safe', { encrypt: true })).toBe(10);
      expect(
        await atomicTransport.update<number>('enc-safe', (n = 0) => n + 2, { encrypt: true }),
      ).toBe(12);
    });
  });

  describe('Default Structured-Clone Persistence & Legacy JSON Fallback', () => {
    function createStructuredCloneIndexedDB(options?: { disableGetAll?: boolean }) {
      const storeMap = new Map<string, unknown>();

      const dbHandle: any = {
        version: 1,
        objectStoreNames: { contains: vi.fn(() => true) },
        transaction: vi.fn((_storeName: string, mode: IDBTransactionMode = 'readonly') => {
          const staged = mode === 'readwrite' ? new Map(storeMap) : storeMap;
          let pending = 0;

          const tx: any = {
            error: null,
            oncomplete: null,
            onerror: null,
            onabort: null,
            objectStore: vi.fn(),
          };

          const checkComplete = () => {
            if (pending === 0) {
              if (mode === 'readwrite') {
                storeMap.clear();
                for (const [k, v] of staged.entries()) {
                  storeMap.set(k, v);
                }
              }
              tx.oncomplete?.();
            }
          };

          const store: any = {
            get: vi.fn((key: string) => {
              pending++;
              const req: any = { result: undefined, error: null, onsuccess: null, onerror: null };
              setTimeout(() => {
                req.result = staged.get(key);
                req.onsuccess?.();
                pending--;
                checkComplete();
              }, 0);
              return req;
            }),
            put: vi.fn((val: unknown, key: string) => {
              pending++;
              const req: any = { error: null, onsuccess: null, onerror: null };
              setTimeout(() => {
                staged.set(key, val);
                req.onsuccess?.();
                pending--;
                checkComplete();
              }, 0);
              return req;
            }),
            openCursor: vi.fn(() => {
              const items = Array.from(staged.entries());
              let index = 0;
              const req: any = { result: null, error: null, onsuccess: null, onerror: null };
              const step = () => {
                setTimeout(() => {
                  if (index >= items.length) {
                    req.result = null;
                    req.onsuccess?.();
                    return;
                  }
                  const [key, value] = items[index++];
                  req.result = { key, value, continue: step };
                  req.onsuccess?.();
                }, 0);
              };
              step();
              return req;
            }),
          };

          if (!options?.disableGetAll) {
            store.getAllKeys = vi.fn(() => {
              pending++;
              const req: any = { result: null, error: null, onsuccess: null, onerror: null };
              setTimeout(() => {
                req.result = Array.from(staged.keys());
                req.onsuccess?.();
                pending--;
                checkComplete();
              }, 0);
              return req;
            });
            store.getAll = vi.fn(() => {
              pending++;
              const req: any = { result: null, error: null, onsuccess: null, onerror: null };
              setTimeout(() => {
                req.result = Array.from(staged.values());
                req.onsuccess?.();
                pending--;
                checkComplete();
              }, 0);
              return req;
            });
          }

          tx.objectStore.mockReturnValue(store);
          return tx;
        }),
        close: vi.fn(),
        onversionchange: null,
        onclose: null,
        onerror: null,
      };

      vi.stubGlobal('indexedDB', {
        open: vi.fn(() => {
          const req: any = {
            result: dbHandle,
            onsuccess: null,
            onerror: null,
            onupgradeneeded: null,
          };
          setTimeout(() => req.onsuccess?.(), 0);
          return req;
        }),
      });

      return { storeMap };
    }

    it('should round-trip Blob, File, ArrayBuffer, Uint8Array, Date, Map, Set, BigInt, and falsy primitives across read, readMany, write, writeMany, values, and entries', async () => {
      const { storeMap } = createStructuredCloneIndexedDB();
      const idb = new IndexedDBTransport();

      const blob = new Blob(['hello blob'], { type: 'text/plain' });
      const file = new File(['file content'], 'report.txt', { type: 'text/plain' });
      const arrayBuffer = new Uint8Array([1, 2, 3, 4]).buffer;
      const uint8 = new Uint8Array([10, 20, 30]);
      const date = new Date('2026-07-01T08:30:00.000Z');
      const map = new Map<string, number>([
        ['a', 1],
        ['b', 2],
      ]);
      const set = new Set<string>(['x', 'y']);
      const big = 9007199254740993n;

      await idb.write('blob', blob);
      await idb.write('file', file);
      await idb.write('buffer', arrayBuffer);
      await idb.write('uint8', uint8);

      await idb.writeMany([
        ['date', date],
        ['map', map],
        ['set', set],
        ['bigint', big],
        ['nullVal', null],
        ['zero', 0],
        ['falseVal', false],
        ['emptyStr', ''],
        ['jsonLikeStr', '{"notParsed":true}'],
      ]);

      // Verify raw storage: non-strings are stored natively, strings are wrapped in a marker object
      expect(storeMap.get('blob')).toBeInstanceOf(Blob);
      expect(storeMap.get('file')).toBeInstanceOf(File);
      expect(storeMap.get('buffer')).toBeInstanceOf(ArrayBuffer);
      expect(storeMap.get('uint8')).toBeInstanceOf(Uint8Array);
      expect(storeMap.get('date')).toBeInstanceOf(Date);
      expect(storeMap.get('map')).toBeInstanceOf(Map);
      expect(storeMap.get('set')).toBeInstanceOf(Set);
      expect(storeMap.get('bigint')).toBe(big);
      expect(storeMap.get('nullVal')).toBeNull();
      expect(storeMap.get('zero')).toBe(0);
      expect(storeMap.get('falseVal')).toBe(false);
      expect(typeof storeMap.get('emptyStr')).toBe('object');
      expect(typeof storeMap.get('jsonLikeStr')).toBe('object');

      // Single read() checks
      const readBlob = await idb.read<Blob>('blob');
      expect(readBlob).toBeInstanceOf(Blob);
      expect(readBlob?.type).toBe('text/plain');
      expect(readBlob?.size).toBe(10);

      const readFile = await idb.read<File>('file');
      expect(readFile).toBeInstanceOf(File);
      expect(readFile?.name).toBe('report.txt');

      const readBuffer = await idb.read<ArrayBuffer>('buffer');
      expect(readBuffer).toBeInstanceOf(ArrayBuffer);
      expect(Array.from(new Uint8Array(readBuffer!))).toEqual([1, 2, 3, 4]);

      const readUint8 = await idb.read<Uint8Array>('uint8');
      expect(readUint8).toBeInstanceOf(Uint8Array);
      expect(Array.from(readUint8!)).toEqual([10, 20, 30]);

      const readDate = await idb.read<Date>('date');
      expect(readDate).toBeInstanceOf(Date);
      expect(readDate?.toISOString()).toBe('2026-07-01T08:30:00.000Z');

      const readMap = await idb.read<Map<string, number>>('map');
      expect(readMap).toBeInstanceOf(Map);
      expect(readMap?.get('b')).toBe(2);

      const readSet = await idb.read<Set<string>>('set');
      expect(readSet).toBeInstanceOf(Set);
      expect(Array.from(readSet!)).toEqual(['x', 'y']);

      expect(await idb.read<bigint>('bigint')).toBe(big);
      expect(await idb.read<null>('nullVal')).toBeNull();
      expect(await idb.read<number>('zero')).toBe(0);
      expect(await idb.read<boolean>('falseVal')).toBe(false);
      expect(await idb.read<string>('emptyStr')).toBe('');
      expect(await idb.read<string>('jsonLikeStr')).toBe('{"notParsed":true}');

      // readMany() checks
      const many = await idb.readMany([
        'blob',
        'uint8',
        'bigint',
        'nullVal',
        'zero',
        'falseVal',
        'emptyStr',
        'jsonLikeStr',
        'missing',
      ]);
      expect(many[0]).toBeInstanceOf(Blob);
      expect(many[1]).toBeInstanceOf(Uint8Array);
      expect(many[2]).toBe(big);
      expect(many[3]).toBeNull();
      expect(many[4]).toBe(0);
      expect(many[5]).toBe(false);
      expect(many[6]).toBe('');
      expect(many[7]).toBe('{"notParsed":true}');
      expect(many[8]).toBeUndefined();

      // values() and entries() checks (must include falsy values null, 0, false, '')
      const vals = await idb.values();
      expect(vals).toHaveLength(13);
      expect(vals).toContain(null);
      expect(vals).toContain(0);
      expect(vals).toContain(false);
      expect(vals).toContain('');
      expect(vals).toContain(big);
      expect(vals).toContain('{"notParsed":true}');

      const ents = await idb.entries();
      expect(ents).toHaveLength(13);
      const entryMap = new Map(ents);
      expect(entryMap.get('blob')).toBeInstanceOf(Blob);
      expect(entryMap.get('file')).toBeInstanceOf(File);
      expect(entryMap.get('buffer')).toBeInstanceOf(ArrayBuffer);
      expect(entryMap.get('uint8')).toBeInstanceOf(Uint8Array);
      expect(entryMap.get('date')).toBeInstanceOf(Date);
      expect(entryMap.get('map')).toBeInstanceOf(Map);
      expect(entryMap.get('set')).toBeInstanceOf(Set);
      expect(entryMap.get('bigint')).toBe(big);
      expect(entryMap.get('nullVal')).toBeNull();
      expect(entryMap.get('zero')).toBe(0);
      expect(entryMap.get('falseVal')).toBe(false);
      expect(entryMap.get('emptyStr')).toBe('');
      expect(entryMap.get('jsonLikeStr')).toBe('{"notParsed":true}');
    });

    it('should round-trip structured-cloned and falsy values via cursor fallback when getAll is unavailable', async () => {
      createStructuredCloneIndexedDB({ disableGetAll: true });
      const idb = new IndexedDBTransport();

      const bytes = new Uint8Array([7, 8, 9]);
      await idb.writeMany([
        ['bytes', bytes],
        ['zero', 0],
        ['falseVal', false],
        ['emptyStr', ''],
        ['nullVal', null],
      ]);

      const vals = await idb.values();
      expect(vals).toHaveLength(5);
      expect(vals[0]).toBeInstanceOf(Uint8Array);
      expect(vals.slice(1)).toEqual([0, false, '', null]);

      const ents = await idb.entries();
      expect(ents).toEqual([
        ['bytes', bytes],
        ['zero', 0],
        ['falseVal', false],
        ['emptyStr', ''],
        ['nullVal', null],
      ]);
    });

    it('should decode pre-existing legacy raw JSON strings in default mode without errors', async () => {
      const { storeMap } = createStructuredCloneIndexedDB();
      const idb = new IndexedDBTransport();

      // Seed legacy pre-upgrade JSON-stringified records directly into IndexedDB
      storeMap.set('obj', JSON.stringify({ theme: 'dark', count: 3 }));
      storeMap.set('arr', JSON.stringify([1, 'two', true]));
      storeMap.set('num', JSON.stringify(42));
      storeMap.set('zero', JSON.stringify(0));
      storeMap.set('boolTrue', JSON.stringify(true));
      storeMap.set('boolFalse', JSON.stringify(false));
      storeMap.set('nullVal', JSON.stringify(null));
      storeMap.set('str', JSON.stringify('hello legacy'));
      storeMap.set('emptyStr', JSON.stringify(''));
      storeMap.set('corrupt', '{invalid-json');

      expect(await idb.read('obj')).toEqual({ theme: 'dark', count: 3 });
      expect(await idb.read('arr')).toEqual([1, 'two', true]);
      expect(await idb.read('num')).toBe(42);
      expect(await idb.read('zero')).toBe(0);
      expect(await idb.read('boolTrue')).toBe(true);
      expect(await idb.read('boolFalse')).toBe(false);
      expect(await idb.read('nullVal')).toBeNull();
      expect(await idb.read('str')).toBe('hello legacy');
      expect(await idb.read('emptyStr')).toBe('');
      expect(await idb.read('corrupt')).toBeUndefined();

      expect(
        await idb.readMany([
          'obj',
          'arr',
          'zero',
          'boolFalse',
          'nullVal',
          'str',
          'emptyStr',
          'corrupt',
        ]),
      ).toEqual([
        { theme: 'dark', count: 3 },
        [1, 'two', true],
        0,
        false,
        null,
        'hello legacy',
        '',
        undefined,
      ]);

      const ents = await idb.entries();
      expect(ents).toEqual([
        ['obj', { theme: 'dark', count: 3 }],
        ['arr', [1, 'two', true]],
        ['num', 42],
        ['zero', 0],
        ['boolTrue', true],
        ['boolFalse', false],
        ['nullVal', null],
        ['str', 'hello legacy'],
        ['emptyStr', ''],
      ]);
    });

    it('should preserve string serialization when serializer is json, toon, inline, or encrypt is true', async () => {
      const { storeMap } = createStructuredCloneIndexedDB();
      const idb = new IndexedDBTransport(passphrase, testStrategies);

      // Explicit serializer: 'json'
      await idb.write('json-key', { a: 1 }, { serializer: 'json' });
      expect(storeMap.get('json-key')).toBe('{"a":1}');
      expect(await idb.read('json-key', { serializer: 'json' })).toEqual({ a: 1 });

      // Explicit serializer: 'toon'
      await idb.write('toon-key', { name: 'Ada', scores: [1, 2] }, { serializer: 'toon' });
      expect(typeof storeMap.get('toon-key')).toBe('string');
      expect(await idb.read('toon-key', { serializer: 'toon' })).toEqual({
        name: 'Ada',
        scores: [1, 2],
      });

      // Inline StorageSerializer
      const inlineSerializer: StorageSerializer<number> = {
        write: (n) => `num:${n}`,
        read: (raw) => Number(raw.replace('num:', '')),
      };
      await idb.write('inline-key', 99, { serializer: inlineSerializer });
      expect(storeMap.get('inline-key')).toBe('num:99');
      expect(await idb.read<number>('inline-key', { serializer: inlineSerializer })).toBe(99);

      // Encrypted write (even with serializer omitted)
      await idb.write('enc-key', { secret: 'value' }, { encrypt: true });
      expect(typeof storeMap.get('enc-key')).toBe('string');
      expect(storeMap.get('enc-key')).not.toContain('value');
      expect(await idb.read('enc-key', { encrypt: true })).toEqual({ secret: 'value' });

      // Non-string raw record returns undefined when read with explicit string serializer
      await idb.write('native-bytes', new Uint8Array([1, 2]));
      expect(await idb.read('native-bytes', { serializer: 'json' })).toBeUndefined();
    });

    it('should wrap and unwrap binary and rich values cleanly inside ttl and version StorageEnvelopes', async () => {
      const { storeMap } = createStructuredCloneIndexedDB();
      const idb = new IndexedDBTransport();

      const richPayload = {
        bytes: new Uint8Array([4, 5, 6]),
        buffer: new Uint8Array([9, 8]).buffer,
        blob: new Blob(['envelope-blob'], { type: 'application/octet-stream' }),
        createdAt: new Date('2026-08-01T00:00:00.000Z'),
        tags: new Set(['v2', 'binary']),
        meta: new Map([['version', 2]]),
        count: 42n,
      };

      const encoded = encodeForTransport(richPayload, undefined, { ttl: 60_000, version: 2 });
      expect(isStorageEnvelope(encoded)).toBe(true);

      await idb.write('env-key', encoded);

      // Stored directly as a structured-cloneable envelope object, not JSON-stringified
      const rawStored = storeMap.get('env-key');
      expect(typeof rawStored).toBe('object');
      expect(isStorageEnvelope(rawStored)).toBe(true);

      const rawRead = await idb.read('env-key');
      const resolved = await resolveStoragePayload(rawRead, null as typeof richPayload | null, {
        ttl: 60_000,
        version: 2,
      });

      expect(resolved.valid).toBe(true);
      expect(resolved.expired).toBe(false);
      expect(resolved.value).not.toBeNull();
      expect(resolved.value!.bytes).toBeInstanceOf(Uint8Array);
      expect(Array.from(resolved.value!.bytes)).toEqual([4, 5, 6]);
      expect(resolved.value!.buffer).toBeInstanceOf(ArrayBuffer);
      expect(Array.from(new Uint8Array(resolved.value!.buffer))).toEqual([9, 8]);
      expect(resolved.value!.blob).toBeInstanceOf(Blob);
      expect(resolved.value!.createdAt).toBeInstanceOf(Date);
      expect(resolved.value!.tags).toBeInstanceOf(Set);
      expect(resolved.value!.meta).toBeInstanceOf(Map);
      expect(resolved.value!.count).toBe(42n);

      // Expired envelope still expires cleanly
      const expiredEncoded = encodeForTransport(new Uint8Array([1]), undefined, {
        ttl: -1,
        version: 1,
      });
      await idb.write('expired-env', expiredEncoded);
      const expiredResolved = await resolveStoragePayload(
        await idb.read('expired-env'),
        new Uint8Array(),
        { ttl: 1000, version: 1 },
      );
      expect(expiredResolved.expired).toBe(true);
      expect(expiredResolved.value.byteLength).toBe(0);
    });
  });
});
