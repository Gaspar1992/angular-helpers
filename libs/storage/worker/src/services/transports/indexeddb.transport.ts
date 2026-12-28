import type { StorageTransport } from '../storage-transport';
import type { StorageSignalOptions } from '../../interfaces/storage-options.types';
import { encrypt, decrypt } from '../../utils/crypto.utils';
import { serializeData, deserializeData } from '../../utils/serialization.utils';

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

export class IndexedDBTransport implements StorageTransport {
  constructor(private secretPassphrase?: string) {}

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

  async read<T>(key: string, options?: StorageSignalOptions): Promise<T | undefined> {
    if (typeof indexedDB === 'undefined') return undefined;

    const dbName = options?.dbName ?? 'ah_db';
    const storeName = options?.storeName ?? 'kv';

    try {
      const raw = await this.withStoreTransaction(dbName, storeName, (db) => {
        return new Promise<string | undefined>((resolve, reject) => {
          const transaction = db.transaction(storeName, 'readonly');
          const store = transaction.objectStore(storeName);
          const request = store.get(key);

          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
      });

      if (!raw) {
        return undefined;
      }

      if (options?.encrypt) {
        const passphrase = options.passphrase ?? this.secretPassphrase;
        if (!passphrase) throw new Error('Encryption passphrase not provided');
        const decrypted = await decrypt(raw, passphrase);
        return deserializeData<T>(decrypted, options?.serializer === 'toon');
      }

      return deserializeData<T>(raw, options?.serializer === 'toon');
    } catch {
      return undefined;
    }
  }
  async write<T>(key: string, data: T, options?: StorageSignalOptions): Promise<void> {
    if (typeof indexedDB === 'undefined') return;

    const dbName = options?.dbName ?? 'ah_db';
    const storeName = options?.storeName ?? 'kv';
    const encryptData = options?.encrypt ?? false;
    const useToon = options?.serializer === 'toon';

    let payload = await serializeData(data, useToon);

    if (encryptData) {
      const passphrase = options?.passphrase ?? this.secretPassphrase;
      if (!passphrase) throw new Error('Encryption passphrase not provided');
      payload = await encrypt(payload, passphrase);
    }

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
}
