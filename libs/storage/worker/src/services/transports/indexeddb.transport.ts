import type { StorageTransport } from '../storage-transport';
import type { StorageSignalOptions } from '../../interfaces/storage-options.types';
import { encrypt, decrypt } from '../../utils/crypto.utils';
import { serializeData, deserializeData } from '../../utils/serialization.utils';

export class IndexedDBTransport implements StorageTransport {
  constructor(private secretPassphrase?: string) {}

  setPassphrase(passphrase: string): void {
    this.secretPassphrase = passphrase;
  }

  private dbCache = new Map<string, Promise<IDBDatabase>>();
  private openQueues = new Map<string, Promise<void>>();

  private enqueue<T>(dbName: string, task: () => Promise<T>): Promise<T> {
    const previous = this.openQueues.get(dbName) ?? Promise.resolve();
    const next = previous.then(task, task);
    const tail = next.then(
      () => undefined,
      () => undefined,
    );
    this.openQueues.set(dbName, tail);
    void tail.finally(() => {
      if (this.openQueues.get(dbName) === tail) {
        this.openQueues.delete(dbName);
      }
    });
    return next;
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
    return this.enqueue(dbName, () => this.openDBInternal(dbName, storeName));
  }

  async read<T>(key: string, options?: StorageSignalOptions): Promise<T | undefined> {
    if (typeof indexedDB === 'undefined') return undefined;

    const dbName = options?.dbName ?? 'ah_db';
    const storeName = options?.storeName ?? 'kv';

    try {
      const raw = await this.enqueue(dbName, async () => {
        const db = await this.openDBInternal(dbName, storeName);
        return await new Promise<string | undefined>((resolve, reject) => {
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

    return await this.enqueue(dbName, async () => {
      const db = await this.openDBInternal(dbName, storeName);
      return await new Promise<void>((resolve, reject) => {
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

    return await this.enqueue(dbName, async () => {
      const db = await this.openDBInternal(dbName, storeName);
      return await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(storeName, 'readwrite');
        const store = transaction.objectStore(storeName);
        const request = store.delete(key);

        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
      });
    });
  }
}
