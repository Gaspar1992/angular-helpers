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
   * Deletes a persisted value asynchronously
   */
  delete(key: string, options?: StorageSignalOptions): Promise<void>;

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
