// Storage & file services
export {
  FileSystemAccessService,
  type FileOpenOptions,
  type FileSaveOptions,
} from './services/file-system-access.service';
export {
  StorageManagerService,
  type StorageQuotaEstimate,
} from './services/storage-manager.service';
export {
  WebStorageService,
  type StorageOptions,
  type StorageEvent,
  type StorageNamespace,
} from './services/web-storage.service';
export type { StorageArea } from './storage/storage-namespace';

// Signal inject* functions
export {
  injectWebStorage,
  type WebStorageOptions,
  type WebStorageRef,
} from './fns/inject-web-storage';
export { injectStorageManager, type StorageManagerRef } from './fns/inject-storage-manager';
export { injectFileSystemAccess, type FileSystemAccessRef } from './fns/inject-file-system-access';

// Providers
export { provideFileSystemAccess } from './providers/file-system-access';
export { provideStorageManager } from './providers/storage-manager';
export { provideWebStorage } from './providers/web-storage';
