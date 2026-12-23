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

      if (event.key !== key || event.newValue === null) {
        return;
      }

      const rawValue = event.newValue;
      const decode = async (): Promise<T> => {
        let plainText = rawValue;
        if (encryptData) {
          if (!this.crypto) {
            throw missingCryptoError('WebStorageTransport');
          }
          const passphrase = options?.passphrase ?? this.secretPassphrase;
          if (!passphrase) {
            throw new Error('Encryption passphrase not provided');
          }
          plainText = await this.crypto.decrypt(rawValue, passphrase);
        }
        return deserializeWithStrategies<T>(
          plainText,
          serializerName,
          this.serializers,
          'WebStorageTransport',
        );
      };

      decode()
        .then((val) => callback(val))
        .catch(() => {
          // Ignore failed decryption or parsing
        });
    };

    globalWindow.addEventListener('storage', listener);
    return () => globalWindow.removeEventListener('storage', listener);
  }
}
