import type { StorageTransport } from '../storage-transport';
import type {
  StorageCompressionStrategy,
  StorageCryptoStrategy,
  StorageSerializer,
  StorageSerializerStrategy,
  StorageSignalOptions,
  StorageTransportRuntimeContext,
  TransportStrategyOptions,
} from '../../interfaces/storage-options.types';
import { runWithKeyLock } from '../../utils/key-lock.utils';

interface DatabaseLockState {
  activeTransactions: number;
  exclusiveActive: boolean;
  exclusiveWaiters: Array<() => void>;
  sharedWaiters: Array<() => void>;
  drainWaiters: Array<() => void>;
}

interface AcquiredDatabase {
  db: IDBDatabase;
  cachePromise: Promise<IDBDatabase>;
}

const INDEXEDDB_STRING_MARKER = '__ah_idb_str__' as const;

interface IndexedDBStringWrapper {
  readonly [INDEXEDDB_STRING_MARKER]: 1;
  readonly value: string;
}

function isIndexedDBStringWrapper(value: unknown): value is IndexedDBStringWrapper {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record[INDEXEDDB_STRING_MARKER] === 1 &&
    typeof record['value'] === 'string' &&
    Object.keys(record).length === 2
  );
}

export class IndexedDBTransport implements StorageTransport {
  private readonly crypto?: StorageCryptoStrategy;
  private readonly serializers?: readonly StorageSerializerStrategy[];
  private readonly compression?: StorageCompressionStrategy;
  private readonly runtimeContext: StorageTransportRuntimeContext;

  constructor(
    private secretPassphrase?: string,
    strategies?: TransportStrategyOptions,
  ) {
    this.crypto = strategies?.crypto;
    this.serializers = strategies?.serializers;
    this.compression = strategies?.compression;
    this.runtimeContext = strategies?.runtimeContext ?? 'main-thread';
  }

  setPassphrase(passphrase: string): void {
    this.secretPassphrase = passphrase;
  }

  private dbCache = new Map<string, Promise<IDBDatabase>>();
  private dbLocks = new Map<string, DatabaseLockState>();

  private getLockState(dbName: string): DatabaseLockState {
    let state = this.dbLocks.get(dbName);
    if (!state) {
      state = {
        activeTransactions: 0,
        exclusiveActive: false,
        exclusiveWaiters: [],
        sharedWaiters: [],
        drainWaiters: [],
      };
      this.dbLocks.set(dbName, state);
    }
    return state;
  }

  private cleanupLockState(dbName: string, state: DatabaseLockState): void {
    if (
      state.activeTransactions === 0 &&
      !state.exclusiveActive &&
      state.exclusiveWaiters.length === 0 &&
      state.sharedWaiters.length === 0 &&
      state.drainWaiters.length === 0 &&
      this.dbLocks.get(dbName) === state
    ) {
      this.dbLocks.delete(dbName);
    }
  }

  private async acquireShared(dbName: string): Promise<void> {
    let state = this.getLockState(dbName);
    while (state.exclusiveActive || state.exclusiveWaiters.length > 0) {
      await new Promise<void>((resolve) => {
        state.sharedWaiters.push(resolve);
      });
      state = this.getLockState(dbName);
    }
    state.activeTransactions++;
  }

  private releaseShared(dbName: string): void {
    const state = this.dbLocks.get(dbName);
    if (!state) return;

    state.activeTransactions--;
    if (state.activeTransactions === 0 && state.drainWaiters.length > 0) {
      const waiters = state.drainWaiters.splice(0);
      for (const wake of waiters) {
        wake();
      }
    }
    this.cleanupLockState(dbName, state);
  }

  private async acquireExclusive(dbName: string): Promise<void> {
    const state = this.getLockState(dbName);

    if (state.exclusiveActive) {
      await new Promise<void>((resolve) => {
        state.exclusiveWaiters.push(resolve);
      });
    } else {
      state.exclusiveActive = true;
    }

    while (state.activeTransactions > 0) {
      await new Promise<void>((resolve) => {
        state.drainWaiters.push(resolve);
      });
    }
  }

  private releaseExclusive(dbName: string): void {
    const state = this.dbLocks.get(dbName);
    if (!state) return;

    const nextExclusive = state.exclusiveWaiters.shift();
    if (nextExclusive) {
      nextExclusive();
      return;
    }

    state.exclusiveActive = false;

    if (state.sharedWaiters.length > 0) {
      const waiters = state.sharedWaiters.splice(0);
      for (const wake of waiters) {
        wake();
      }
    }

    this.cleanupLockState(dbName, state);
  }

  private async runExclusive<T>(dbName: string, task: () => Promise<T>): Promise<T> {
    await this.acquireExclusive(dbName);
    try {
      return await task();
    } finally {
      this.releaseExclusive(dbName);
    }
  }

  private isClosingError(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'name' in error &&
      (error as { name?: unknown }).name === 'InvalidStateError'
    );
  }

  private async acquireSharedDatabase(
    dbName: string,
    storeName: string,
  ): Promise<AcquiredDatabase> {
    let acquired: AcquiredDatabase | undefined;
    while (!acquired) {
      await this.acquireShared(dbName);
      let releaseOnExit = true;
      try {
        const cached = this.dbCache.get(dbName);
        if (cached) {
          try {
            const db = await cached;
            if (db.objectStoreNames.contains(storeName)) {
              releaseOnExit = false;
              acquired = { db, cachePromise: cached };
            }
          } catch {
            if (this.dbCache.get(dbName) === cached) {
              this.dbCache.delete(dbName);
            }
          }
        }
      } finally {
        if (releaseOnExit) {
          this.releaseShared(dbName);
        }
      }

      if (!acquired) {
        await this.runExclusive(dbName, () => this.openDBInternal(dbName, storeName));
      }
    }
    return acquired;
  }

  private async withStoreTransaction<T>(
    dbName: string,
    storeName: string,
    execute: (db: IDBDatabase) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const { db, cachePromise } = await this.acquireSharedDatabase(dbName, storeName);
      try {
        return await execute(db);
      } catch (error) {
        if (attempt === 0 && this.isClosingError(error)) {
          if (this.dbCache.get(dbName) === cachePromise) {
            this.dbCache.delete(dbName);
          }
          continue;
        }
        throw error;
      } finally {
        this.releaseShared(dbName);
      }
    }
    throw new Error('IndexedDB transaction retry exhausted');
  }

  private openRequest(dbName: string, storeName: string, version?: number): Promise<IDBDatabase> {
    const promise = new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB is not supported in this environment'));
        return;
      }

      const evict = () => {
        if (this.dbCache.get(dbName) === promise) {
          this.dbCache.delete(dbName);
        }
      };

      const request =
        version === undefined ? indexedDB.open(dbName) : indexedDB.open(dbName, version);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(storeName)) {
          db.createObjectStore(storeName);
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          evict();
        };
        db.onclose = () => {
          evict();
        };
        db.onerror = () => {
          db.close();
          evict();
        };
        resolve(db);
      };
      request.onerror = () => {
        evict();
        reject(request.error);
      };
    });

    this.dbCache.set(dbName, promise);
    return promise;
  }

  private async openDBInternal(dbName: string, storeName: string): Promise<IDBDatabase> {
    let db: IDBDatabase;
    const cached = this.dbCache.get(dbName);
    if (cached) {
      try {
        db = await cached;
      } catch {
        if (this.dbCache.get(dbName) === cached) {
          this.dbCache.delete(dbName);
        }
        db = await this.openRequest(dbName, storeName);
      }
    } else {
      db = await this.openRequest(dbName, storeName);
    }

    if (db.objectStoreNames.contains(storeName)) {
      return db;
    }

    // Re-open with bumped version if the requested storeName does not exist yet
    const nextVersion = db.version + 1;
    this.dbCache.delete(dbName);
    db.close();

    return await this.openRequest(dbName, storeName, nextVersion);
  }

  private openDB(dbName: string, storeName: string): Promise<IDBDatabase> {
    return this.runExclusive(dbName, () => this.openDBInternal(dbName, storeName));
  }
  private findSerializer(name: string): StorageSerializerStrategy | undefined {
    return this.serializers?.find((s) => s.name === name);
  }

  private missingCryptoError(): Error {
    if (this.runtimeContext === 'worker') {
      return new Error(
        '[IndexedDBTransport] Encryption requested (encrypt: true), but withWorkerCrypto() was not provided in attachStorageWorker(...).',
      );
    }
    return new Error(
      '[IndexedDBTransport] Encryption requested (encrypt: true), but withCrypto() was not provided in provideStorage(...).',
    );
  }

  private missingSerializerError(serializerName: string): Error {
    if (serializerName === 'toon') {
      if (this.runtimeContext === 'worker') {
        return new Error(
          '[IndexedDBTransport] TOON serializer requested (serializer: "toon"), but withWorkerToon() was not provided in attachStorageWorker(...).',
        );
      }
      return new Error(
        '[IndexedDBTransport] TOON serializer requested (serializer: "toon"), but withToon() was not provided in provideStorage(...).',
      );
    }
    if (this.runtimeContext === 'worker') {
      return new Error(
        `[IndexedDBTransport] Serializer "${serializerName}" is not registered. Provide withWorkerSerializer(...) in attachStorageWorker(...).`,
      );
    }
    return new Error(
      `[IndexedDBTransport] Serializer "${serializerName}" is not registered in STORAGE_SERIALIZERS.`,
    );
  }

  private isInlineSerializer<T>(
    serializer: StorageSignalOptions<T>['serializer'],
  ): serializer is StorageSerializer<T> {
    return (
      typeof serializer === 'object' &&
      serializer !== null &&
      typeof serializer.read === 'function' &&
      typeof serializer.write === 'function'
    );
  }

  private assertCapabilities(options?: StorageSignalOptions): void {
    const encryptData = options?.encrypt ?? false;
    if (encryptData && !this.crypto) {
      throw this.missingCryptoError();
    }

    const serializerName = typeof options?.serializer === 'string' ? options.serializer : undefined;
    if (serializerName && serializerName !== 'json' && !this.findSerializer(serializerName)) {
      throw this.missingSerializerError(serializerName);
    }
  }

  private async serializePayload<T>(data: T, options?: StorageSignalOptions): Promise<string> {
    const serializer = options?.serializer;
    if (this.isInlineSerializer<T>(serializer)) {
      return serializer.write(data);
    }

    const serializerName = typeof serializer === 'string' ? serializer : undefined;
    if (!serializerName || serializerName === 'json') {
      return JSON.stringify(data);
    }

    const strategy = this.findSerializer(serializerName);
    if (!strategy) {
      throw this.missingSerializerError(serializerName);
    }
    return await strategy.serialize(data);
  }

  private async deserializePayload<T>(text: string, options?: StorageSignalOptions): Promise<T> {
    const serializer = options?.serializer;
    if (this.isInlineSerializer<T>(serializer)) {
      return serializer.read(text);
    }

    const serializerName = typeof serializer === 'string' ? serializer : undefined;
    if (!serializerName || serializerName === 'json') {
      return JSON.parse(text) as T;
    }

    const strategy = this.findSerializer(serializerName);
    if (!strategy) {
      throw this.missingSerializerError(serializerName);
    }
    return await strategy.deserialize<T>(text);
  }

  private usesStringSerialization(options?: StorageSignalOptions): boolean {
    return (
      Boolean(options?.encrypt) || Boolean(this.compression) || options?.serializer !== undefined
    );
  }

  private async decodeRawValue<T>(
    raw: unknown,
    options?: StorageSignalOptions,
  ): Promise<T | undefined> {
    if (raw === undefined) {
      return undefined;
    }

    if (this.usesStringSerialization(options)) {
      if (typeof raw !== 'string') {
        if (!options?.encrypt && options?.serializer === undefined) {
          if (isIndexedDBStringWrapper(raw)) {
            return raw.value as T;
          }
          return raw as T;
        }
        return undefined;
      }

      let text = raw;
      if (options?.encrypt) {
        if (!this.crypto) {
          throw this.missingCryptoError();
        }
        const passphrase = options.passphrase ?? this.secretPassphrase;
        if (!passphrase) throw new Error('Encryption passphrase not provided');
        text = await this.crypto.decrypt(raw, passphrase);
      }

      if (this.compression) {
        text = await this.compression.decompress(text);
      }

      return await this.deserializePayload<T>(text, options);
    }

    if (isIndexedDBStringWrapper(raw)) {
      return raw.value as T;
    }

    if (typeof raw === 'string') {
      return JSON.parse(raw) as T;
    }

    return raw as T;
  }

  private isSynchronousUpdatePath(options?: StorageSignalOptions): boolean {
    if (options?.encrypt || this.compression) {
      return false;
    }
    const serializer = options?.serializer;
    if (this.isInlineSerializer(serializer)) {
      return true;
    }
    const serializerName = typeof serializer === 'string' ? serializer : undefined;
    return !serializerName || serializerName === 'json';
  }

  private serializeSyncPayload<T>(data: T, options?: StorageSignalOptions): unknown {
    if (!this.usesStringSerialization(options)) {
      if (typeof data === 'string') {
        return {
          [INDEXEDDB_STRING_MARKER]: 1,
          value: data,
        } satisfies IndexedDBStringWrapper;
      }
      return data;
    }
    const serializer = options?.serializer;
    if (this.isInlineSerializer<T>(serializer)) {
      return serializer.write(data);
    }
    return JSON.stringify(data);
  }

  private deserializeSyncPayload<T>(raw: unknown, options?: StorageSignalOptions): T | undefined {
    if (raw === undefined) {
      return undefined;
    }
    if (this.usesStringSerialization(options)) {
      if (typeof raw !== 'string') {
        return undefined;
      }
      const serializer = options?.serializer;
      if (this.isInlineSerializer<T>(serializer)) {
        return serializer.read(raw);
      }
      return JSON.parse(raw) as T;
    }
    if (isIndexedDBStringWrapper(raw)) {
      return raw.value as T;
    }
    if (typeof raw === 'string') {
      return JSON.parse(raw) as T;
    }
    return raw as T;
  }

  private async prepareWritePayload<T>(data: T, options?: StorageSignalOptions): Promise<unknown> {
    this.assertCapabilities(options);

    if (!this.usesStringSerialization(options)) {
      if (typeof data === 'string') {
        return {
          [INDEXEDDB_STRING_MARKER]: 1,
          value: data,
        } satisfies IndexedDBStringWrapper;
      }
      return data;
    }

    const encryptData = options?.encrypt ?? false;

    let payload = await this.serializePayload(data, options);

    if (this.compression) {
      payload = await this.compression.compress(payload);
    }

    if (encryptData) {
      const passphrase = options?.passphrase ?? this.secretPassphrase;
      if (!passphrase) throw new Error('Encryption passphrase not provided');
      payload = await this.crypto!.encrypt(payload, passphrase);
    }

    return payload;
  }

  async read<T>(key: string, options?: StorageSignalOptions): Promise<T | undefined> {
    this.assertCapabilities(options);
    if (typeof indexedDB === 'undefined') return undefined;

    const dbName = options?.dbName ?? 'ah_db';
    const storeName = options?.storeName ?? 'kv';

    try {
      const raw = await this.withStoreTransaction(dbName, storeName, (db) => {
        return new Promise<unknown>((resolve, reject) => {
          const transaction = db.transaction(storeName, 'readonly');
          const store = transaction.objectStore(storeName);
          const request = store.get(key);

          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
      });

      return await this.decodeRawValue<T>(raw, options);
    } catch {
      return undefined;
    }
  }

  async readMany<T = unknown>(
    keys: readonly string[],
    options?: StorageSignalOptions,
  ): Promise<Array<T | undefined>> {
    this.assertCapabilities(options);
    if (keys.length === 0) return [];
    if (typeof indexedDB === 'undefined') return keys.map(() => undefined);

    const dbName = options?.dbName ?? 'ah_db';
    const storeName = options?.storeName ?? 'kv';

    try {
      const rawResults = await this.withStoreTransaction(dbName, storeName, (db) => {
        return new Promise<unknown[]>((resolve, reject) => {
          const transaction = db.transaction(storeName, 'readonly');
          const store = transaction.objectStore(storeName);
          const results: unknown[] = Array.from({ length: keys.length });
          let remaining = keys.length;
          let settled = false;

          const fail = (error: unknown) => {
            if (!settled) {
              settled = true;
              reject(error);
            }
          };

          transaction.onerror = () =>
            fail(transaction.error ?? new Error('IndexedDB transaction failed'));
          transaction.onabort = () =>
            fail(transaction.error ?? new Error('IndexedDB transaction aborted'));

          for (let i = 0; i < keys.length; i++) {
            const request = store.get(keys[i]);
            request.onsuccess = () => {
              results[i] = request.result;
              remaining--;
              if (remaining === 0 && !settled) {
                settled = true;
                resolve(results);
              }
            };
            request.onerror = () => fail(request.error);
          }
        });
      });

      return await Promise.all(
        rawResults.map(async (raw) => {
          try {
            return await this.decodeRawValue<T>(raw, options);
          } catch {
            return undefined;
          }
        }),
      );
    } catch {
      return keys.map(() => undefined);
    }
  }

  async write<T>(key: string, data: T, options?: StorageSignalOptions): Promise<void> {
    this.assertCapabilities(options);
    if (typeof indexedDB === 'undefined') return;

    const dbName = options?.dbName ?? 'ah_db';
    const storeName = options?.storeName ?? 'kv';
    const payload = await this.prepareWritePayload(data, options);

    return await this.withStoreTransaction(dbName, storeName, (db) => {
      return new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(storeName, 'readwrite');
        const store = transaction.objectStore(storeName);
        const request = store.put(payload, key);

        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
      });
    });
  }

  async update<T>(
    key: string,
    updater: (current: T | undefined) => T,
    options?: StorageSignalOptions,
  ): Promise<T> {
    this.assertCapabilities(options);
    if (typeof indexedDB === 'undefined') {
      return updater(undefined);
    }

    const dbName = options?.dbName ?? 'ah_db';
    const storeName = options?.storeName ?? 'kv';

    if (!this.isSynchronousUpdatePath(options)) {
      const lockKey = `ah-storage:idb:${dbName}:${storeName}:${key}`;
      return await runWithKeyLock(lockKey, async () => {
        const current = await this.read<T>(key, options);
        const nextValue = updater(current);
        await this.write<T>(key, nextValue, options);
        return nextValue;
      });
    }

    return await this.withStoreTransaction(dbName, storeName, (db) => {
      return new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(storeName, 'readwrite');
        const store = transaction.objectStore(storeName);
        let nextValue!: T;
        let requestError: unknown;
        let settled = false;

        const finish = () => {
          if (!settled) {
            settled = true;
            resolve(nextValue);
          }
        };

        const fail = (error: unknown) => {
          if (!settled) {
            settled = true;
            reject(error);
          }
        };

        transaction.oncomplete = finish;
        transaction.onerror = () =>
          fail(transaction.error ?? requestError ?? new Error('IndexedDB transaction failed'));
        transaction.onabort = () =>
          fail(transaction.error ?? requestError ?? new Error('IndexedDB transaction aborted'));

        const getRequest = store.get(key);
        getRequest.onerror = () => {
          requestError = getRequest.error;
          fail(getRequest.error ?? new Error('IndexedDB read failed'));
        };
        getRequest.onsuccess = () => {
          let current: T | undefined;
          const raw: unknown = getRequest.result;
          if (raw !== undefined) {
            try {
              current = this.deserializeSyncPayload<T>(raw, options);
            } catch {
              current = undefined;
            }
          }

          let payload: unknown;
          try {
            nextValue = updater(current);
            payload = this.serializeSyncPayload(nextValue, options);
          } catch (error) {
            requestError = error;
            try {
              transaction.abort?.();
            } catch {
              // Ignore abort errors if the transaction is already closing or mocked
            }
            fail(error);
            return;
          }

          const putRequest = store.put(payload, key);
          putRequest.onerror = () => {
            requestError = putRequest.error;
            fail(putRequest.error ?? new Error('IndexedDB write failed'));
          };
        };
      });
    });
  }

  async writeMany<T = unknown>(
    entries: ReadonlyArray<readonly [string, T]>,
    options?: StorageSignalOptions,
  ): Promise<void> {
    this.assertCapabilities(options);
    if (typeof indexedDB === 'undefined' || entries.length === 0) return;

    const dbName = options?.dbName ?? 'ah_db';
    const storeName = options?.storeName ?? 'kv';

    // Serialize and encrypt all payloads BEFORE opening the readwrite transaction
    // so the IDB transaction never auto-commits across async microtasks.
    const prepared = await Promise.all(
      entries.map(
        async ([key, data]) => [key, await this.prepareWritePayload(data, options)] as const,
      ),
    );

    return await this.withStoreTransaction(dbName, storeName, (db) => {
      return new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(storeName, 'readwrite');
        const store = transaction.objectStore(storeName);
        let requestError: unknown;
        let settled = false;

        const finish = () => {
          if (!settled) {
            settled = true;
            resolve();
          }
        };

        const fail = (error: unknown) => {
          if (!settled) {
            settled = true;
            reject(error);
          }
        };

        transaction.oncomplete = finish;
        transaction.onerror = () =>
          fail(transaction.error ?? requestError ?? new Error('IndexedDB transaction failed'));
        transaction.onabort = () =>
          fail(transaction.error ?? requestError ?? new Error('IndexedDB transaction aborted'));

        for (const [key, payload] of prepared) {
          const request = store.put(payload, key);
          request.onerror = () => {
            requestError = request.error;
          };
        }
      });
    });
  }

  async delete(key: string, options?: StorageSignalOptions): Promise<void> {
    if (typeof indexedDB === 'undefined') return;

    const dbName = options?.dbName ?? 'ah_db';
    const storeName = options?.storeName ?? 'kv';

    return await this.withStoreTransaction(dbName, storeName, (db) => {
      return new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(storeName, 'readwrite');
        const store = transaction.objectStore(storeName);
        const request = store.delete(key);

        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
      });
    });
  }

  async deleteMany(keys: readonly string[], options?: StorageSignalOptions): Promise<void> {
    if (typeof indexedDB === 'undefined' || keys.length === 0) return;

    const dbName = options?.dbName ?? 'ah_db';
    const storeName = options?.storeName ?? 'kv';

    return await this.withStoreTransaction(dbName, storeName, (db) => {
      return new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(storeName, 'readwrite');
        const store = transaction.objectStore(storeName);
        let requestError: unknown;
        let settled = false;

        const finish = () => {
          if (!settled) {
            settled = true;
            resolve();
          }
        };

        const fail = (error: unknown) => {
          if (!settled) {
            settled = true;
            reject(error);
          }
        };

        transaction.oncomplete = finish;
        transaction.onerror = () =>
          fail(transaction.error ?? requestError ?? new Error('IndexedDB transaction failed'));
        transaction.onabort = () =>
          fail(transaction.error ?? requestError ?? new Error('IndexedDB transaction aborted'));

        for (const key of keys) {
          const request = store.delete(key);
          request.onerror = () => {
            requestError = request.error;
          };
        }
      });
    });
  }

  private createPrefixKeyRange(prefix: string): IDBKeyRange | undefined {
    if (typeof IDBKeyRange === 'undefined' || typeof IDBKeyRange.bound !== 'function') {
      return undefined;
    }
    return IDBKeyRange.bound(`${prefix}:`, `${prefix};`, false, true);
  }

  async clear(options?: StorageSignalOptions): Promise<void> {
    if (typeof indexedDB === 'undefined') return;

    const dbName = options?.dbName ?? 'ah_db';
    const storeName = options?.storeName ?? 'kv';
    const prefix = options?.prefix ? options.prefix : undefined;
    const keyPrefix = prefix ? `${prefix}:` : undefined;
    const range = prefix ? this.createPrefixKeyRange(prefix) : undefined;

    return await this.withStoreTransaction(dbName, storeName, (db) => {
      return new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(storeName, 'readwrite');
        const store = transaction.objectStore(storeName);
        let requestError: unknown;
        let settled = false;

        const finish = () => {
          if (!settled) {
            settled = true;
            resolve();
          }
        };

        const fail = (error: unknown) => {
          if (!settled) {
            settled = true;
            reject(error);
          }
        };

        transaction.oncomplete = finish;
        transaction.onerror = () =>
          fail(transaction.error ?? requestError ?? new Error('IndexedDB transaction failed'));
        transaction.onabort = () =>
          fail(transaction.error ?? requestError ?? new Error('IndexedDB transaction aborted'));

        if (keyPrefix) {
          if (range) {
            const request = store.delete(range);
            request.onerror = () => {
              requestError = request.error;
            };
            return;
          }

          const cursorReq =
            typeof store.openKeyCursor === 'function' ? store.openKeyCursor() : store.openCursor();
          cursorReq.onsuccess = () => {
            const cursor = cursorReq.result;
            if (!cursor) {
              return;
            }
            const key = String(cursor.key);
            if (key.startsWith(keyPrefix)) {
              const delReq = store.delete(cursor.key);
              delReq.onerror = () => {
                requestError = delReq.error;
              };
            }
            cursor.continue();
          };
          cursorReq.onerror = () => {
            requestError = cursorReq.error;
          };
          return;
        }

        const request = store.clear();
        request.onerror = () => {
          requestError = request.error;
        };
      });
    });
  }

  async keys(options?: StorageSignalOptions): Promise<string[]> {
    if (typeof indexedDB === 'undefined') return [];

    const dbName = options?.dbName ?? 'ah_db';
    const storeName = options?.storeName ?? 'kv';
    const prefix = options?.prefix ? options.prefix : undefined;
    const keyPrefix = prefix ? `${prefix}:` : undefined;
    const range = prefix ? this.createPrefixKeyRange(prefix) : undefined;

    const rawKeys = await this.withStoreTransaction(dbName, storeName, (db) => {
      return new Promise<string[]>((resolve, reject) => {
        const transaction = db.transaction(storeName, 'readonly');
        const store = transaction.objectStore(storeName);

        if (typeof store.getAllKeys === 'function') {
          const request = range ? store.getAllKeys(range) : store.getAllKeys();
          request.onsuccess = () => resolve((request.result as IDBValidKey[]).map(String));
          request.onerror = () => reject(request.error);
          return;
        }

        const result: string[] = [];
        const request =
          typeof store.openKeyCursor === 'function'
            ? range
              ? store.openKeyCursor(range)
              : store.openKeyCursor()
            : range
              ? store.openCursor(range)
              : store.openCursor();
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) {
            resolve(result);
            return;
          }
          result.push(String(cursor.key));
          cursor.continue();
        };
        request.onerror = () => reject(request.error);
      });
    });

    if (!keyPrefix) {
      return rawKeys;
    }

    const scoped: string[] = [];
    for (const key of rawKeys) {
      if (key.startsWith(keyPrefix)) {
        scoped.push(key.slice(keyPrefix.length));
      }
    }
    return scoped;
  }

  async values<T = unknown>(options?: StorageSignalOptions): Promise<T[]> {
    this.assertCapabilities(options);
    if (typeof indexedDB === 'undefined') return [];

    const dbName = options?.dbName ?? 'ah_db';
    const storeName = options?.storeName ?? 'kv';
    const prefix = options?.prefix ? options.prefix : undefined;
    const keyPrefix = prefix ? `${prefix}:` : undefined;
    const range = prefix ? this.createPrefixKeyRange(prefix) : undefined;

    const rawValues = await this.withStoreTransaction(dbName, storeName, (db) => {
      return new Promise<unknown[]>((resolve, reject) => {
        const transaction = db.transaction(storeName, 'readonly');
        const store = transaction.objectStore(storeName);

        if ((!keyPrefix || range) && typeof store.getAll === 'function') {
          const request = range ? store.getAll(range) : store.getAll();
          request.onsuccess = () => resolve(request.result as unknown[]);
          request.onerror = () => reject(request.error);
          return;
        }

        const result: unknown[] = [];
        const request = range ? store.openCursor(range) : store.openCursor();
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) {
            resolve(result);
            return;
          }
          if (!keyPrefix || String(cursor.key).startsWith(keyPrefix)) {
            result.push(cursor.value);
          }
          cursor.continue();
        };
        request.onerror = () => reject(request.error);
      });
    });

    const decodedValues = await Promise.all(
      rawValues.map(async (raw) => {
        try {
          return await this.decodeRawValue<T>(raw, options);
        } catch {
          // Skip undecryptable or corrupted entries
          return undefined;
        }
      }),
    );

    const decoded: T[] = [];
    for (const value of decodedValues) {
      if (value !== undefined) {
        decoded.push(value);
      }
    }
    return decoded;
  }

  async entries<T = unknown>(options?: StorageSignalOptions): Promise<Array<[string, T]>> {
    this.assertCapabilities(options);
    if (typeof indexedDB === 'undefined') return [];

    const dbName = options?.dbName ?? 'ah_db';
    const storeName = options?.storeName ?? 'kv';
    const prefix = options?.prefix ? options.prefix : undefined;
    const keyPrefix = prefix ? `${prefix}:` : undefined;
    const range = prefix ? this.createPrefixKeyRange(prefix) : undefined;

    const rawEntries = await this.withStoreTransaction(dbName, storeName, (db) => {
      return new Promise<Array<readonly [string, unknown]>>((resolve, reject) => {
        const transaction = db.transaction(storeName, 'readonly');
        const store = transaction.objectStore(storeName);

        if (typeof store.getAllKeys === 'function' && typeof store.getAll === 'function') {
          let keysResult: IDBValidKey[] | undefined;
          let valuesResult: unknown[] | undefined;
          let settled = false;

          const fail = (error: unknown) => {
            if (!settled) {
              settled = true;
              reject(error);
            }
          };

          const tryResolve = () => {
            if (!settled && keysResult !== undefined && valuesResult !== undefined) {
              settled = true;
              resolve(keysResult.map((k, idx) => [String(k), valuesResult![idx]] as const));
            }
          };

          const keysReq = range ? store.getAllKeys(range) : store.getAllKeys();
          const valuesReq = range ? store.getAll(range) : store.getAll();
          keysReq.onsuccess = () => {
            keysResult = keysReq.result as IDBValidKey[];
            tryResolve();
          };
          valuesReq.onsuccess = () => {
            valuesResult = valuesReq.result as unknown[];
            tryResolve();
          };
          keysReq.onerror = () => fail(keysReq.error);
          valuesReq.onerror = () => fail(valuesReq.error);
          return;
        }

        const result: Array<readonly [string, unknown]> = [];
        const request = range ? store.openCursor(range) : store.openCursor();
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) {
            resolve(result);
            return;
          }
          result.push([String(cursor.key), cursor.value]);
          cursor.continue();
        };
        request.onerror = () => reject(request.error);
      });
    });

    const scopedEntries = keyPrefix
      ? rawEntries.filter(([key]) => key.startsWith(keyPrefix))
      : rawEntries;

    const decodedEntries = await Promise.all(
      scopedEntries.map(async ([key, raw]) => {
        try {
          const value = await this.decodeRawValue<T>(raw, options);
          if (value !== undefined) {
            return [keyPrefix ? key.slice(keyPrefix.length) : key, value] as [string, T];
          }
        } catch {
          // Skip undecryptable or corrupted entries
        }
        return undefined;
      }),
    );

    const decoded: Array<[string, T]> = [];
    for (const entry of decodedEntries) {
      if (entry !== undefined) {
        decoded.push(entry);
      }
    }
    return decoded;
  }
}
