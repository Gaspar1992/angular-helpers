export interface StorageSerializer<T> {
  read(raw: string): T;
  write(value: T): string;
}

/**
 * Strategy interface for AES-GCM encryption/decryption injected via `withCrypto()`.
 */
export interface StorageCryptoStrategy {
  encrypt(text: string, passphrase: string): Promise<string>;
  decrypt(encoded: string, passphrase: string): Promise<string>;
}

/**
 * Strategy interface for pluggable serializers (e.g. TOON injected via `withToon()`).
 */
export interface StorageSerializerStrategy {
  readonly name: string;
  serialize<T>(data: T): Promise<string> | string;
  deserialize<T>(text: string): Promise<T> | T;
}

export type StorageCompressionFormat = 'gzip' | 'deflate' | 'deflate-raw';

export interface StorageCompressionOptions {
  /**
   * Compression algorithm supported by native `CompressionStream` / `DecompressionStream`.
   * Defaults to `'gzip'`.
   */
  readonly format?: StorageCompressionFormat;
  /**
   * Minimum UTF-8 byte length before compression is applied.
   * Payloads smaller than `minBytes` are stored uncompressed.
   * Defaults to `1024`.
   */
  readonly minBytes?: number;
}

/**
 * Strategy interface for payload compression/decompression injected via `withCompression()`.
 */
export interface StorageCompressionStrategy {
  compress(text: string): Promise<string>;
  decompress(text: string): Promise<string>;
}

export type StorageTransportRuntimeContext = 'main-thread' | 'worker';

export interface TransportStrategyOptions {
  crypto?: StorageCryptoStrategy;
  serializers?: readonly StorageSerializerStrategy[];
  compression?: StorageCompressionStrategy;
  /**
   * Runtime context where this transport executes. Controls diagnostic error messages
   * when optional capabilities (crypto or serializers) are missing.
   * Defaults to `'main-thread'`.
   */
  runtimeContext?: StorageTransportRuntimeContext;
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
