import { inject, Injectable, type ProviderToken } from '@angular/core';
import { injectPlatform, LOCAL_STORAGE, SESSION_STORAGE, WINDOW } from '@angular-helpers/core';
import type { StorageSignalOptions, StorageTransport } from '@angular-helpers/storage/worker';
import { InMemoryStorageTransport } from './in-memory.transport';
import {
  missingCryptoError,
  missingSerializerError,
  missingStorageTypeError,
  NOOP_STORAGE_LOGGER,
  STORAGE_LOGGER,
  type StorageLogger,
} from './storage.tokens';

/**
 * Lightweight default storage transport used when no explicit `STORAGE_TRANSPORT` is provided.
 *
 * Supports plain JSON Web Storage (`localStorage` / `sessionStorage`) in the browser and
 * `InMemoryStorageTransport` during SSR or when `storageType: 'memory'` is requested.
 *
 * Intentionally avoids importing IndexedDB, Cache API, Web Workers, WebCrypto, or TOON
 * so minimal apps only pay for plain JSON storage.
 */
@Injectable({ providedIn: 'root' })
export class DefaultStorageTransport implements StorageTransport {
  private readonly platform = injectPlatform();
  private readonly windowRef = this.resolveToken(WINDOW, () => this.platform.window);
  private readonly localStorageRef = this.resolveToken(
    LOCAL_STORAGE,
    () => this.platform.window?.localStorage ?? null,
  );
  private readonly sessionStorageRef = this.resolveToken(
    SESSION_STORAGE,
    () => this.platform.window?.sessionStorage ?? null,
  );
  private readonly logger: StorageLogger = this.resolveToken(
    STORAGE_LOGGER,
    () => NOOP_STORAGE_LOGGER,
  );
  private readonly inMemory = new InMemoryStorageTransport(undefined, this.logger, {});

  private resolveToken<T>(token: ProviderToken<T>, fallback: () => T): T {
    try {
      return inject(token, { optional: true }) ?? fallback();
    } catch {
      return fallback();
    }
  }

  private assertSupported(options?: StorageSignalOptions): 'local' | 'session' | 'memory' {
    if (options?.encrypt) {
      throw missingCryptoError('DefaultStorageTransport');
    }
    if (typeof options?.serializer === 'string' && options.serializer !== 'json') {
      throw missingSerializerError(options.serializer, 'DefaultStorageTransport');
    }

    const storageType = options?.storageType ?? 'local';
    if (storageType === 'local' || storageType === 'session' || storageType === 'memory') {
      return storageType;
    }

    throw missingStorageTypeError(storageType, 'DefaultStorageTransport');
  }

  private getWebStorage(storageType: 'local' | 'session'): Storage | null {
    return storageType === 'session' ? this.sessionStorageRef : this.localStorageRef;
  }

  async read<T>(key: string, options?: StorageSignalOptions): Promise<T | undefined> {
    const storageType = this.assertSupported(options);
    if (storageType === 'memory' || !this.platform.isBrowser) {
      return this.inMemory.read<T>(key, options);
    }

    const storage = this.getWebStorage(storageType);
    if (!storage) {
      return undefined;
    }

    const raw = storage.getItem(key);
    if (raw === null) {
      return undefined;
    }

    try {
      return JSON.parse(raw) as T;
    } catch (err) {
      this.logger.error(`[DefaultStorageTransport] Error reading key:`, key, err);
      return undefined;
    }
  }

  async write<T>(key: string, data: T, options?: StorageSignalOptions): Promise<void> {
    const storageType = this.assertSupported(options);
    if (storageType === 'memory' || !this.platform.isBrowser) {
      return this.inMemory.write(key, data, options);
    }

    const storage = this.getWebStorage(storageType);
    if (!storage) {
      return;
    }

    storage.setItem(key, JSON.stringify(data));
  }

  async delete(key: string, options?: StorageSignalOptions): Promise<void> {
    const storageType = this.assertSupported(options);
    if (storageType === 'memory' || !this.platform.isBrowser) {
      return this.inMemory.delete(key, options);
    }

    const storage = this.getWebStorage(storageType);
    storage?.removeItem(key);
  }

  onChange<T>(
    key: string,
    callback: (value: T | undefined) => void,
    options?: StorageSignalOptions,
  ): () => void {
    const storageType = options?.storageType ?? 'local';
    if (storageType === 'memory' || !this.platform.isBrowser || !this.windowRef) {
      return this.inMemory.onChange<T>(key, callback, options);
    }

    const expectedStorage = this.getWebStorage(storageType === 'session' ? 'session' : 'local');
    const globalWindow = this.windowRef;
    const listener = (event: StorageEvent) => {
      if (
        expectedStorage !== null &&
        event.storageArea !== null &&
        event.storageArea !== expectedStorage
      ) {
        return;
      }

      if (event.key === null || (event.key === key && event.newValue === null)) {
        callback(undefined);
        return;
      }

      if (event.key === key && event.newValue !== null) {
        try {
          callback(JSON.parse(event.newValue) as T);
        } catch {
          // Ignore failed parsing
        }
      }
    };

    globalWindow.addEventListener('storage', listener);
    return () => globalWindow.removeEventListener('storage', listener);
  }
}
