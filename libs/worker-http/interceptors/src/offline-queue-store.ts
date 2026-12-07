import { OFFLINE_SYNC_DEFAULTS } from './offline-sync-queue.constants';
import type { QueuedRequest } from './offline-sync-queue.types';
import type { SerializableRequest } from './worker-interceptor.types';

/**
 * Persistence port for the offline HTTP sync queue.
 */
export interface OfflineQueueStore {
  enqueue(req: SerializableRequest): Promise<string>;
  getAll(): Promise<QueuedRequest[]>;
  dequeue(id: string): Promise<void>;
}

function generateQueueId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return Math.random().toString(36).substring(2) + Date.now().toString(36);
}

/**
 * IndexedDB-backed adapter for {@link OfflineQueueStore}.
 */
export class IndexedDBQueueStore implements OfflineQueueStore {
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor(
    private readonly dbName: string = OFFLINE_SYNC_DEFAULTS.DB_NAME,
    private readonly storeName: string = OFFLINE_SYNC_DEFAULTS.STORE_NAME,
  ) {}

  private getDB(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      const pending = new Promise<IDBDatabase>((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
          reject(new Error('IndexedDB is not supported in this environment'));
          return;
        }
        const request = indexedDB.open(this.dbName, OFFLINE_SYNC_DEFAULTS.DB_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(this.storeName)) {
            db.createObjectStore(this.storeName, { keyPath: 'id' });
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => {
          this.dbPromise = null;
          reject(request.error);
        };
      }).catch((err: unknown) => {
        this.dbPromise = null;
        throw err;
      });
      this.dbPromise = pending;
      return pending;
    }
    return this.dbPromise;
  }

  async enqueue(req: SerializableRequest): Promise<string> {
    const db = await this.getDB();
    const id = generateQueueId();
    const queued: QueuedRequest = {
      id,
      timestamp: Date.now(),
      request: req,
    };

    return new Promise((resolve, reject) => {
      const transaction = db.transaction(this.storeName, OFFLINE_SYNC_DEFAULTS.TX_READWRITE);
      const store = transaction.objectStore(this.storeName);
      const request = store.add(queued);
      request.onsuccess = () => resolve(id);
      request.onerror = () => reject(request.error);
    });
  }

  async getAll(): Promise<QueuedRequest[]> {
    try {
      const db = await this.getDB();
      return await new Promise((resolve, reject) => {
        const transaction = db.transaction(this.storeName, OFFLINE_SYNC_DEFAULTS.TX_READONLY);
        const store = transaction.objectStore(this.storeName);
        const request = store.getAll();
        request.onsuccess = () => {
          const results = request.result as QueuedRequest[];
          results.sort((a, b) => a.timestamp - b.timestamp);
          resolve(results);
        };
        request.onerror = () => reject(request.error);
      });
    } catch {
      return [];
    }
  }

  async dequeue(id: string): Promise<void> {
    const db = await this.getDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(this.storeName, OFFLINE_SYNC_DEFAULTS.TX_READWRITE);
      const store = transaction.objectStore(this.storeName);
      const request = store.delete(id);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }
}

/**
 * In-memory adapter for {@link OfflineQueueStore}, useful for SSR and unit tests.
 */
export class InMemoryQueueStore implements OfflineQueueStore {
  private readonly items: QueuedRequest[] = [];

  async enqueue(req: SerializableRequest): Promise<string> {
    const id = generateQueueId();
    this.items.push({
      id,
      timestamp: Date.now(),
      request: req,
    });
    return id;
  }

  async getAll(): Promise<QueuedRequest[]> {
    return [...this.items].sort((a, b) => a.timestamp - b.timestamp);
  }

  async dequeue(id: string): Promise<void> {
    const idx = this.items.findIndex((item) => item.id === id);
    if (idx !== -1) {
      this.items.splice(idx, 1);
    }
  }
}
