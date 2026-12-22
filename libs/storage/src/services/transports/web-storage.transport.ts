import { inject, type ProviderToken } from '@angular/core';
import type { StorageTransport } from '../storage-transport';
import type { StorageSignalOptions } from '../../interfaces/storage-options.types';
import { NOOP_STORAGE_LOGGER, type StorageLogger } from '../../tokens/storage.tokens';
import { encrypt, decrypt, serializeData, deserializeData } from '@angular-helpers/storage/worker';
import { injectPlatform, LOCAL_STORAGE, SESSION_STORAGE, WINDOW } from '@angular-helpers/core';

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

  constructor(
    private readonly secretPassphrase?: string,
    private readonly logger: StorageLogger = NOOP_STORAGE_LOGGER,
  ) {}

  private resolveToken<T>(token: ProviderToken<T>, fallback: () => T): T {
    try {
      return inject(token);
    } catch {
      return fallback();
    }
  }

  private getStorage(storageType: string): Storage | null {
    return storageType === 'session' ? this.sessionStorageRef : this.localStorageRef;
  }

  async read<T>(key: string, options?: StorageSignalOptions): Promise<T | undefined> {
    if (!this.platform.isBrowser) {
      return undefined;
    }

    const storageType = options?.storageType ?? 'local';
    const encryptData = options?.encrypt ?? false;
    const useToon = options?.serializer === 'toon';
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
        const plainText = await decrypt(raw, passphrase);
        return await deserializeData<T>(plainText, useToon);
      }
      return await deserializeData<T>(raw, useToon);
    } catch (err) {
      this.logger.error(`[WebStorageTransport] Error reading key:`, key, err);
      return undefined;
    }
  }

  async write<T>(key: string, data: T, options?: StorageSignalOptions): Promise<void> {
    if (!this.platform.isBrowser) {
      return;
    }

    const storageType = options?.storageType ?? 'local';
    const encryptData = options?.encrypt ?? false;
    const useToon = options?.serializer === 'toon';
    const storage = this.getStorage(storageType);
    if (!storage) {
      return;
    }

    let payload = await serializeData(data, useToon);

    if (encryptData) {
      const passphrase = options?.passphrase ?? this.secretPassphrase;
      if (!passphrase) throw new Error('Encryption passphrase not provided');
      payload = await encrypt(payload, passphrase);
    }

    storage.setItem(key, payload);
  }

  async delete(key: string, options?: StorageSignalOptions): Promise<void> {
    if (!this.platform.isBrowser) return;

    const storageType = options?.storageType ?? 'local';
    const storage = this.getStorage(storageType);
    storage?.removeItem(key);
  }

  onChange<T>(key: string, callback: (value: T) => void): () => void {
    if (!this.platform.isBrowser || !this.windowRef) return () => {};

    const globalWindow = this.windowRef;
    const listener = (event: StorageEvent) => {
      if (event.key === key && event.newValue !== null) {
        // Note: cross-tab sync usually doesn't know if toon was used for the remote update
        // without additional metadata. For now we assume default JSON or toon if configured.
        deserializeData<T>(event.newValue)
          .then((val) => callback(val))
          .catch(() => {
            // Ignore failed parsing
          });
      }
    };

    globalWindow.addEventListener('storage', listener);
    return () => globalWindow.removeEventListener('storage', listener);
  }
}
