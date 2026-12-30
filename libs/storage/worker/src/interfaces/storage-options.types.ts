export interface StorageSerializer<T> {
  read(raw: string): T;
  write(value: T): string;
}

export type StorageSerializerOption<T = any> =
  | 'json'
  | 'toon'
  | (string & {})
  | StorageSerializer<T>;

export type StorageMigrateFn<T = any> = (
  persistedValue: unknown,
  persistedVersion: number,
) => T | Promise<T>;

export interface StorageSignalOptions<T = any> {
  storageType?: 'local' | 'session' | 'indexeddb' | 'cacheapi' | 'memory';
  serializer?: StorageSerializerOption<T>;
  prefix?: string;
  mergeDefaults?: boolean | ((storageValue: T, defaults: T) => T);
  removeOnNull?: boolean;
  encrypt?: boolean;
  passphrase?: string;
  dbName?: string; // Only for indexeddb
  storeName?: string; // Only for indexeddb
  cacheName?: string; // Only for cacheapi
  crossTabSync?: boolean;
  validator?: (data: unknown) => data is T;
  ttl?: number;
  version?: number;
  migrate?: StorageMigrateFn<T>;
  /**
   * Optional caller-scoped origin token used to suppress same-tab self-write echoes
   * when passed to both `onChange()` and `write()`/`delete()` calls.
   */
  origin?: string;
}
