import type { OfflineQueueStore } from './offline-queue-store';
import type { WorkerHttpLogger } from './worker-http-logger';
import type { SerializableRequest } from './worker-interceptor.types';

export interface OfflineSyncMessages {
  /** Message returned in the 202 response body when a mutation is queued offline */
  queued?: string;
  /** Error message thrown when offline and queueing the mutation fails */
  enqueueFailed?: string;
}

export interface OfflineSyncConfig {
  /** Database name for IndexedDB (default: 'ah_offline_sync') */
  dbName?: string;
  /** Custom header to completely bypass the offline sync queue */
  bypassHeader?: string;
  /** Custom persistence store adapter (default: IndexedDBQueueStore) */
  store?: OfflineQueueStore;
  /** Optional logger for queue events and errors (default: silent no-op logger) */
  logger?: WorkerHttpLogger;
  /** Optional custom messages for queued responses and enqueue errors */
  messages?: OfflineSyncMessages;
}

export interface QueuedRequest {
  id: string;
  timestamp: number;
  request: SerializableRequest;
}
