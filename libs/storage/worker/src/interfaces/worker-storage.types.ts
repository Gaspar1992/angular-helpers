import type { StorageSignalOptions } from './storage-options.types';

export type WorkerStorageAction =
  | 'init'
  | 'read'
  | 'write'
  | 'delete'
  | 'readMany'
  | 'writeMany'
  | 'deleteMany'
  | 'clear'
  | 'keys'
  | 'values'
  | 'entries';

export interface WorkerStorageRequest {
  type: WorkerStorageAction;
  requestId: string;
  key?: string;
  keys?: readonly string[];
  payload?: any;
  options?: StorageSignalOptions & {
    /** @deprecated Use `serializer: 'toon'` instead. */
    useToon?: boolean;
    passphrase?: string;
  };
}

export interface WorkerStorageResponse {
  type: 'response' | 'change' | 'changeMany' | 'clear' | 'error';
  requestId?: string;
  key?: string;
  payload?: any;
  changes?: ReadonlyArray<{ key: string; payload?: any }>;
  error?: string;
  storageType?: StorageSignalOptions['storageType'];
  dbName?: string;
  storeName?: string;
  cacheName?: string;
  prefix?: string;
}
