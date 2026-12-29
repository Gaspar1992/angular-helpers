import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { IndexedDBTransport } from '@angular-helpers/storage/worker';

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
    transport = new IndexedDBTransport(passphrase);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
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
      const noSecretTransport = new IndexedDBTransport(); // No passphrase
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
});
