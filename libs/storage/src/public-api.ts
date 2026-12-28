/*
 * Public API Surface of @angular-helpers/storage
 */

export * from './interfaces/storage.types';
export {
  DefaultStorageTransport,
  InMemoryStorageTransport,
} from '@angular-helpers/storage/transports';
export * from './fns/inject-storage-signal';
export * from './fns/inject-storage-resource';
export * from './fns/storage-resource';
export * from './utils/resolve-transport';
export * from './tokens/worker.tokens';
export * from './tokens/storage.tokens';
export * from './utils/detect-transferables';
export * from './utils/storage-serializers';
export {
  applyStorageKeyPrefix,
  decodeFromTransport,
  encodeForTransport,
  isStorageEnvelope,
  resolveStoragePayload,
  resolveStoragePayloadSyncOrAsync,
  shouldEnableCrossTabSync,
  StorageMigrationError,
  toTransportOptions,
  type ResolvedStoragePayload,
  type StorageEnvelope,
  type StorageMigrationErrorCode,
} from './utils/storage-codec';
export * from './features';
export * from './providers';
