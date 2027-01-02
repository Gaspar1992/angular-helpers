import type { StorageSignalOptions } from '../interfaces/storage-options.types';

export interface StorageTransport {
  /**
   * Reads a persisted value asynchronously
   */
  read<T>(key: string, options?: StorageSignalOptions): Promise<T | undefined>;

  /**
   * Writes a persisted value asynchronously
   */
  write<T>(key: string, data: T, options?: StorageSignalOptions): Promise<void>;

  /**
   * Atomically reads, transforms, and persists a value for the given key.
   * When supported by the underlying backend (e.g. IndexedDB without async
   * encryption/serialization), executes inside a single readwrite transaction;
   * otherwise serializes concurrent updates per key.
   */
  update?<T>(
    key: string,
    updater: (current: T | undefined) => T,
    options?: StorageSignalOptions,
  ): Promise<T>;

  /**
   * Deletes a persisted value asynchronously
   */
  delete(key: string, options?: StorageSignalOptions): Promise<void>;

  /**
   * Reads multiple persisted values asynchronously in a single operation when supported.
   */
  readMany?<T = unknown>(
    keys: readonly string[],
    options?: StorageSignalOptions,
  ): Promise<Array<T | undefined>>;

  /**
   * Writes multiple persisted entries asynchronously in a single operation when supported.
   */
  writeMany?<T = unknown>(
    entries: ReadonlyArray<readonly [string, T]>,
    options?: StorageSignalOptions,
  ): Promise<void>;

  /**
   * Deletes multiple persisted keys asynchronously in a single operation when supported.
   */
  deleteMany?(keys: readonly string[], options?: StorageSignalOptions): Promise<void>;

  /**
   * Removes all persisted entries from the target store/namespace asynchronously.
   */
  clear?(options?: StorageSignalOptions): Promise<void>;

  /**
   * Lists all persisted keys in the target store/namespace asynchronously.
   */
  keys?(options?: StorageSignalOptions): Promise<string[]>;

  /**
   * Lists all persisted values in the target store/namespace asynchronously.
   */
  values?<T = unknown>(options?: StorageSignalOptions): Promise<T[]>;

  /**
   * Lists all persisted `[key, value]` entries in the target store/namespace asynchronously.
   */
  entries?<T = unknown>(options?: StorageSignalOptions): Promise<Array<[string, T]>>;

  /**
   * Subscribes a callback for external changes (multi-tab synchronization).
   * Passes `undefined` when the key is deleted or storage is cleared.
   * Returns an unsubscribe function.
   */
  onChange?<T>(
    key: string,
    callback: (value: T | undefined) => void,
    options?: StorageSignalOptions,
  ): () => void;
}
