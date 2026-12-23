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

  private openDBVersion(dbName: string, storeName: string, version: number): Promise<IDBDatabase> {
    if (typeof indexedDB === 'undefined') {
      return Promise.reject(new Error('IndexedDB is not supported in this environment'));
    }

    const promise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(dbName, version);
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
          this.dbCache.delete(dbName);
        };
        db.onclose = () => {
          this.dbCache.delete(dbName);
        };
        db.onerror = () => {
          db.close();
          this.dbCache.delete(dbName);
        };
        resolve(db);
      };
      request.onerror = () => {
        this.dbCache.delete(dbName);
        reject(request.error);
      };
    });
    this.dbCache.set(dbName, promise);
    return promise;
  }

  private async openDB(dbName: string, storeName: string): Promise<IDBDatabase> {
    const cached = this.dbCache.get(dbName);
    if (cached) {
      const existing = await cached;
      if (existing.objectStoreNames.contains(storeName)) {
        return existing;
      }
      // Re-open with bumped version if a different storeName is requested on the same dbName
      const nextVersion = existing.version + 1;
      existing.close();
      this.dbCache.delete(dbName);
      return this.openDBVersion(dbName, storeName, nextVersion);
    }
    return this.openDBVersion(dbName, storeName, 1);
  }

  async read<T>(key: string, options?: StorageSignalOptions): Promise<T | undefined> {
    if (typeof indexedDB === 'undefined') return undefined;

    const dbName = options?.dbName ?? 'ah_db';
    const storeName = options?.storeName ?? 'kv';

    try {
      const db = await this.openDB(dbName, storeName);
      return await new Promise<T | undefined>((resolve, reject) => {
        const transaction = db.transaction(storeName, 'readonly');
        const store = transaction.objectStore(storeName);
        const request = store.get(key);

        request.onsuccess = async () => {
          try {
            if (request.result) {
              if (options?.encrypt) {
                const passphrase = options.passphrase ?? this.secretPassphrase;
                if (!passphrase) throw new Error('Encryption passphrase not provided');
                const decrypted = await decrypt(request.result, passphrase);
                resolve(deserializeData<T>(decrypted, options?.serializer === 'toon'));
              } else {
                resolve(deserializeData<T>(request.result, options?.serializer === 'toon'));
              }
            } else {
              resolve(undefined);
            }
          } catch (e) {
            reject(e);
          }
        };

        request.onerror = () => reject(request.error);
      });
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

    const db = await this.openDB(dbName, storeName);
    return await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(storeName, 'readwrite');
      const store = transaction.objectStore(storeName);
      const request = store.put(payload, key);

      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  async delete(key: string, options?: StorageSignalOptions): Promise<void> {
    if (typeof indexedDB === 'undefined') return;

    const dbName = options?.dbName ?? 'ah_db';
    const storeName = options?.storeName ?? 'kv';

    const db = await this.openDB(dbName, storeName);
    return await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(storeName, 'readwrite');
      const store = transaction.objectStore(storeName);
      const request = store.delete(key);

      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }
}
