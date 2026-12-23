import { inject, type ProviderToken } from '@angular/core';
import { injectPlatform, LOCAL_STORAGE, SESSION_STORAGE, WINDOW } from '@angular-helpers/core';
import type { StorageSignalOptions, StorageTransport } from '@angular-helpers/storage/worker';
import {
  deserializeWithStrategies,
  findSerializer,
  missingCryptoError,
  missingSerializerError,
  NOOP_STORAGE_LOGGER,
  serializeWithStrategies,
  STORAGE_CRYPTO,
  STORAGE_SERIALIZERS,
  type StorageCryptoStrategy,
  type StorageLogger,
  type StorageSerializerStrategy,
  type TransportStrategyOptions,
} from './storage.tokens';

export class WebStorageTransport implements StorageTransport {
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
  private readonly crypto?: StorageCryptoStrategy;
  private readonly serializers?: readonly StorageSerializerStrategy[];
  private readonly storageListeners = new Map<
    string,
    Set<{
      callback: (value: unknown) => void;
      expectedStorage: Storage | null;
      encryptData: boolean;
      serializerName: string | undefined;
      passphrase: string | undefined;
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

    const matching = Array.from(callbacks).filter((entry) => matchesArea(entry.expectedStorage));
    if (matching.length === 0) {
      return;
    }

    if (event.newValue === null) {
      for (const entry of matching) {
        if (callbacks.has(entry)) {
          try {
            entry.callback(undefined);
          } catch {
            // Ignore listener errors so remaining subscribers still receive updates
          }
        }
      }
      return;
    }

    const eventKey = event.key;
    const rawValue = event.newValue;
    const groups = new Map<string, typeof matching>();
    for (const entry of matching) {
      const groupKey = `${entry.encryptData ? '1' : '0'}:${entry.serializerName ?? ''}:${entry.passphrase ?? ''}`;
      let list = groups.get(groupKey);
      if (!list) {
        list = [];
        groups.set(groupKey, list);
      }
      list.push(entry);
    }

    for (const group of groups.values()) {
      const { encryptData, serializerName, passphrase } = group[0];
      const decode = async (): Promise<unknown> => {
        let plainText = rawValue;
        if (encryptData) {
          if (!this.crypto) {
            throw missingCryptoError('WebStorageTransport');
          }
          const resolvedPassphrase = passphrase ?? this.secretPassphrase;
          if (!resolvedPassphrase) {
            throw new Error('Encryption passphrase not provided');
          }
          plainText = await this.crypto.decrypt(rawValue, resolvedPassphrase);
        }
        return deserializeWithStrategies<unknown>(
          plainText,
          serializerName,
          this.serializers,
          'WebStorageTransport',
        );
      };

      decode()
        .then((val) => {
          const activeCallbacks = this.storageListeners.get(eventKey);
          if (!activeCallbacks) {
            return;
          }
          for (const entry of group) {
            if (activeCallbacks.has(entry)) {
              try {
                entry.callback(val);
              } catch {
                // Ignore listener errors so remaining subscribers still receive updates
              }
            }
          }
        })
        .catch(() => {
          // Ignore failed decryption or parsing
        });
    }
  };

  constructor(
    private readonly secretPassphrase?: string,
    private readonly logger: StorageLogger = NOOP_STORAGE_LOGGER,
    strategies?: TransportStrategyOptions,
  ) {
    if (strategies) {
      this.crypto = strategies.crypto;
      this.serializers = strategies.serializers;
    } else {
      this.crypto = this.resolveOptionalToken(STORAGE_CRYPTO);
      this.serializers = this.resolveOptionalToken(STORAGE_SERIALIZERS);
    }
  }

  private resolveToken<T>(token: ProviderToken<T>, fallback: () => T): T {
    try {
      return inject(token);
    } catch {
      return fallback();
    }
  }

  private resolveOptionalToken<T>(token: ProviderToken<T>): T | undefined {
    try {
      return inject(token, { optional: true }) ?? undefined;
    } catch {
      return undefined;
    }
  }

  private getStorage(storageType: string): Storage | null {
    return storageType === 'session' ? this.sessionStorageRef : this.localStorageRef;
  }

  async read<T>(key: string, options?: StorageSignalOptions): Promise<T | undefined> {
    const encryptData = options?.encrypt ?? false;
    const serializerName = typeof options?.serializer === 'string' ? options.serializer : undefined;

    if (encryptData && !this.crypto) {
      throw missingCryptoError('WebStorageTransport');
    }
    if (
      serializerName &&
      serializerName !== 'json' &&
      !findSerializer(this.serializers, serializerName)
    ) {
      throw missingSerializerError(serializerName, 'WebStorageTransport');
    }

    if (!this.platform.isBrowser) {
      return undefined;
    }

    const storageType = options?.storageType ?? 'local';
    const storage = this.getStorage(storageType);
    if (!storage) {
      return undefined;
    }

    const raw = storage.getItem(key);
    if (raw === null) return undefined;

    try {
      if (encryptData) {
        const passphrase = options?.passphrase ?? this.secretPassphrase;
        if (!passphrase) throw new Error('Encryption passphrase not provided');
        const plainText = await this.crypto!.decrypt(raw, passphrase);
        return await deserializeWithStrategies<T>(
          plainText,
          serializerName,
          this.serializers,
          'WebStorageTransport',
        );
      }
      return await deserializeWithStrategies<T>(
        raw,
        serializerName,
        this.serializers,
        'WebStorageTransport',
      );
    } catch (err) {
      this.logger.error(`[WebStorageTransport] Error reading key:`, key, err);
      return undefined;
    }
  }

  async write<T>(key: string, data: T, options?: StorageSignalOptions): Promise<void> {
    const encryptData = options?.encrypt ?? false;
    const serializerName = typeof options?.serializer === 'string' ? options.serializer : undefined;

    if (encryptData && !this.crypto) {
      throw missingCryptoError('WebStorageTransport');
    }
    if (
      serializerName &&
      serializerName !== 'json' &&
      !findSerializer(this.serializers, serializerName)
    ) {
      throw missingSerializerError(serializerName, 'WebStorageTransport');
    }

    if (!this.platform.isBrowser) {
      return;
    }

    const storageType = options?.storageType ?? 'local';
    const storage = this.getStorage(storageType);
    if (!storage) {
      return;
    }

    let payload = await serializeWithStrategies(
      data,
      serializerName,
      this.serializers,
      'WebStorageTransport',
    );

    if (encryptData) {
      const passphrase = options?.passphrase ?? this.secretPassphrase;
      if (!passphrase) throw new Error('Encryption passphrase not provided');
      payload = await this.crypto!.encrypt(payload, passphrase);
    }

    storage.setItem(key, payload);
  }

  async delete(key: string, options?: StorageSignalOptions): Promise<void> {
    if (!this.platform.isBrowser) return;

    const storageType = options?.storageType ?? 'local';
    const storage = this.getStorage(storageType);
    storage?.removeItem(key);
  }

  onChange<T>(
    key: string,
    callback: (value: T | undefined) => void,
    options?: StorageSignalOptions,
  ): () => void {
    if (!this.platform.isBrowser || !this.windowRef) return () => {};

    const storageType = options?.storageType ?? 'local';
    const expectedStorage = this.getStorage(storageType);
    const encryptData = options?.encrypt ?? false;
    const serializerName = typeof options?.serializer === 'string' ? options.serializer : undefined;
    const globalWindow = this.windowRef;
    const entry = {
      callback: callback as (value: unknown) => void,
      expectedStorage,
      encryptData,
      serializerName,
      passphrase: options?.passphrase,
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
