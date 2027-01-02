import { inject, Injectable, type ProviderToken } from '@angular/core';
import { injectPlatform, LOCAL_STORAGE, SESSION_STORAGE, WINDOW } from '@angular-helpers/core';
import type { StorageSignalOptions, StorageTransport } from '@angular-helpers/storage/worker';
import { cloneJsonValue } from './clone-storage-value';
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
  private readonly storageListeners = new Map<
    string,
    Set<{
      callback: (value: unknown) => void;
      expectedStorage: Storage | null;
      origin: string | undefined;
    }>
  >();
  private storageListenerAttached = false;
  private readonly handleStorageEvent = (event: StorageEvent): void => {
    const matchesArea = (expectedStorage: Storage | null): boolean =>
      expectedStorage === null ||
      event.storageArea === null ||
      event.storageArea === expectedStorage;

    if (event.key === null) {
      for (const callbacks of this.storageListeners.values()) {
        for (const entry of Array.from(callbacks)) {
          if (callbacks.has(entry) && matchesArea(entry.expectedStorage)) {
            try {
              entry.callback(undefined);
            } catch {
              // Ignore listener errors so remaining subscribers still receive updates
            }
          }
        }
      }
      return;
    }

    const callbacks = this.storageListeners.get(event.key);
    if (!callbacks || callbacks.size === 0) {
      return;
    }

    if (event.newValue === null) {
      for (const entry of Array.from(callbacks)) {
        if (callbacks.has(entry) && matchesArea(entry.expectedStorage)) {
          try {
            entry.callback(undefined);
          } catch {
            // Ignore listener errors so remaining subscribers still receive updates
          }
        }
      }
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(event.newValue);
    } catch {
      // Ignore failed parsing
      return;
    }

    const matching = Array.from(callbacks).filter(
      (entry) => callbacks.has(entry) && matchesArea(entry.expectedStorage),
    );
    const lastIndex = matching.length - 1;
    for (let i = 0; i < matching.length; i++) {
      const entry = matching[i];
      if (callbacks.has(entry)) {
        try {
          entry.callback(i < lastIndex ? cloneJsonValue(parsed) : parsed);
        } catch {
          // Ignore listener errors so remaining subscribers still receive updates
        }
      }
    }
  };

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

  private notifyLocalWrite(
    key: string,
    storage: Storage,
    serialized: string | undefined,
    writerOrigin: string | undefined,
  ): void {
    if (serialized === undefined) {
      return;
    }

    const callbacks = this.storageListeners.get(key);
    if (!callbacks || callbacks.size === 0) {
      return;
    }

    const matching = Array.from(callbacks).filter(
      (entry) =>
        (entry.expectedStorage === null || entry.expectedStorage === storage) &&
        (writerOrigin === undefined || entry.origin !== writerOrigin),
    );
    if (matching.length === 0) {
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(serialized);
    } catch {
      return;
    }

    const lastIndex = matching.length - 1;
    for (let i = 0; i < matching.length; i++) {
      const entry = matching[i];
      if (callbacks.has(entry)) {
        try {
          entry.callback(i < lastIndex ? cloneJsonValue(parsed) : parsed);
        } catch {
          // Ignore listener errors so remaining subscribers still receive updates
        }
      }
    }
  }

  private notifyLocalDelete(key: string, storage: Storage, writerOrigin: string | undefined): void {
    const callbacks = this.storageListeners.get(key);
    if (!callbacks || callbacks.size === 0) {
      return;
    }

    for (const entry of Array.from(callbacks)) {
      if (
        callbacks.has(entry) &&
        (entry.expectedStorage === null || entry.expectedStorage === storage) &&
        (writerOrigin === undefined || entry.origin !== writerOrigin)
      ) {
        try {
          entry.callback(undefined);
        } catch {
          // Ignore listener errors so remaining subscribers still receive updates
        }
      }
    }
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

    const serialized = JSON.stringify(data);
    storage.setItem(key, serialized);
    await Promise.resolve();
    this.notifyLocalWrite(key, storage, serialized, options?.origin);
  }

  async update<T>(
    key: string,
    updater: (current: T | undefined) => T,
    options?: StorageSignalOptions,
  ): Promise<T> {
    const storageType = this.assertSupported(options);
    if (storageType === 'memory' || !this.platform.isBrowser) {
      return this.inMemory.update<T>(key, updater, options);
    }

    const storage = this.getWebStorage(storageType);
    if (!storage) {
      return updater(undefined);
    }

    const raw = storage.getItem(key);
    let current: T | undefined;
    if (raw !== null) {
      try {
        current = JSON.parse(raw) as T;
      } catch (err) {
        this.logger.error(`[DefaultStorageTransport] Error reading key:`, key, err);
        current = undefined;
      }
    }

    const next = updater(current);
    const serialized = JSON.stringify(next);
    storage.setItem(key, serialized);
    await Promise.resolve();
    this.notifyLocalWrite(key, storage, serialized, options?.origin);
    return next;
  }

  async delete(key: string, options?: StorageSignalOptions): Promise<void> {
    const storageType = this.assertSupported(options);
    if (storageType === 'memory' || !this.platform.isBrowser) {
      return this.inMemory.delete(key, options);
    }

    const storage = this.getWebStorage(storageType);
    if (!storage) {
      return;
    }

    storage.removeItem(key);
    await Promise.resolve();
    this.notifyLocalDelete(key, storage, options?.origin);
  }

  private notifyLocalClear(
    storage: Storage,
    writerOrigin: string | undefined,
    keyPrefix?: string,
  ): void {
    for (const [listenerKey, callbacks] of Array.from(this.storageListeners.entries())) {
      if (keyPrefix && !listenerKey.startsWith(keyPrefix)) {
        continue;
      }
      for (const entry of Array.from(callbacks)) {
        if (
          callbacks.has(entry) &&
          (entry.expectedStorage === null || entry.expectedStorage === storage) &&
          (writerOrigin === undefined || entry.origin !== writerOrigin)
        ) {
          try {
            entry.callback(undefined);
          } catch {
            // Ignore listener errors so remaining subscribers still receive updates
          }
        }
      }
    }
  }

  async readMany<T = unknown>(
    keys: readonly string[],
    options?: StorageSignalOptions,
  ): Promise<Array<T | undefined>> {
    const storageType = this.assertSupported(options);
    if (storageType === 'memory' || !this.platform.isBrowser) {
      return this.inMemory.readMany<T>(keys, options);
    }

    const storage = this.getWebStorage(storageType);
    if (!storage) {
      return keys.map(() => undefined);
    }

    return keys.map((key) => {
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
    });
  }

  async writeMany<T = unknown>(
    entries: ReadonlyArray<readonly [string, T]>,
    options?: StorageSignalOptions,
  ): Promise<void> {
    const storageType = this.assertSupported(options);
    if (storageType === 'memory' || !this.platform.isBrowser) {
      return this.inMemory.writeMany(entries, options);
    }

    const storage = this.getWebStorage(storageType);
    if (!storage || entries.length === 0) {
      return;
    }

    const serializedEntries = entries.map(([key, data]) => [key, JSON.stringify(data)] as const);
    for (const [key, serialized] of serializedEntries) {
      storage.setItem(key, serialized);
    }
    await Promise.resolve();
    for (const [key, serialized] of serializedEntries) {
      this.notifyLocalWrite(key, storage, serialized, options?.origin);
    }
  }

  async deleteMany(keys: readonly string[], options?: StorageSignalOptions): Promise<void> {
    const storageType = this.assertSupported(options);
    if (storageType === 'memory' || !this.platform.isBrowser) {
      return this.inMemory.deleteMany(keys, options);
    }

    const storage = this.getWebStorage(storageType);
    if (!storage || keys.length === 0) {
      return;
    }

    for (const key of keys) {
      storage.removeItem(key);
    }
    await Promise.resolve();
    for (const key of keys) {
      this.notifyLocalDelete(key, storage, options?.origin);
    }
  }

  async clear(options?: StorageSignalOptions): Promise<void> {
    const storageType = this.assertSupported(options);
    if (storageType === 'memory' || !this.platform.isBrowser) {
      return this.inMemory.clear(options);
    }

    const storage = this.getWebStorage(storageType);
    if (!storage) {
      return;
    }

    const keyPrefix = options?.prefix ? `${options.prefix}:` : undefined;
    if (keyPrefix) {
      const keysToRemove: string[] = [];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key !== null && key.startsWith(keyPrefix)) {
          keysToRemove.push(key);
        }
      }
      for (const key of keysToRemove) {
        storage.removeItem(key);
      }
    } else {
      storage.clear();
    }
    await Promise.resolve();
    this.notifyLocalClear(storage, options?.origin, keyPrefix);
  }

  async keys(options?: StorageSignalOptions): Promise<string[]> {
    const storageType = this.assertSupported(options);
    if (storageType === 'memory' || !this.platform.isBrowser) {
      return this.inMemory.keys(options);
    }

    const storage = this.getWebStorage(storageType);
    if (!storage) {
      return [];
    }

    const keyPrefix = options?.prefix ? `${options.prefix}:` : undefined;
    const result: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key === null) continue;
      if (keyPrefix) {
        if (key.startsWith(keyPrefix)) {
          result.push(key.slice(keyPrefix.length));
        }
      } else {
        result.push(key);
      }
    }
    return result;
  }

  async values<T = unknown>(options?: StorageSignalOptions): Promise<T[]> {
    const allEntries = await this.entries<T>(options);
    return allEntries.map(([, value]) => value);
  }

  async entries<T = unknown>(options?: StorageSignalOptions): Promise<Array<[string, T]>> {
    const storageType = this.assertSupported(options);
    if (storageType === 'memory' || !this.platform.isBrowser) {
      return this.inMemory.entries<T>(options);
    }

    const storage = this.getWebStorage(storageType);
    if (!storage) {
      return [];
    }

    const keyPrefix = options?.prefix ? `${options.prefix}:` : undefined;
    const result: Array<[string, T]> = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key === null) continue;
      if (keyPrefix && !key.startsWith(keyPrefix)) continue;
      const raw = storage.getItem(key);
      if (raw === null) continue;
      try {
        result.push([keyPrefix ? key.slice(keyPrefix.length) : key, JSON.parse(raw) as T]);
      } catch (err) {
        this.logger.error(`[DefaultStorageTransport] Error reading key:`, key, err);
      }
    }
    return result;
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
    const entry = {
      callback: callback as (value: unknown) => void,
      expectedStorage,
      origin: options?.origin,
    };
    let callbacks = this.storageListeners.get(key);
    if (!callbacks) {
      callbacks = new Set();
      this.storageListeners.set(key, callbacks);
    }
    callbacks.add(entry);

    if (!this.storageListenerAttached) {
      globalWindow.addEventListener('storage', this.handleStorageEvent);
      this.storageListenerAttached = true;
    }

    return () => {
      const set = this.storageListeners.get(key);
      if (set) {
        set.delete(entry);
        if (set.size === 0) {
          this.storageListeners.delete(key);
        }
      }
      if (this.storageListeners.size === 0 && this.storageListenerAttached) {
        globalWindow.removeEventListener('storage', this.handleStorageEvent);
        this.storageListenerAttached = false;
      }
    };
  }
}
