import { inject, type ProviderToken } from '@angular/core';
import { injectPlatform, LOCAL_STORAGE, SESSION_STORAGE, WINDOW } from '@angular-helpers/core';
import type { StorageSignalOptions, StorageTransport } from '@angular-helpers/storage/worker';
import {
  deserializeWithStrategies,
  NOOP_STORAGE_LOGGER,
  type StorageLogger,
  type TransportStrategyOptions,
} from './storage.tokens';
import {
  assertTransportCapabilities,
  decodeTransportPayload,
  encodeTransportPayload,
  resolveTransportStrategies,
} from './transport-codec.internal';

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
  private readonly strategies: TransportStrategyOptions;

  constructor(
    private readonly secretPassphrase?: string,
    private readonly logger: StorageLogger = NOOP_STORAGE_LOGGER,
    strategies?: TransportStrategyOptions,
  ) {
    this.strategies = resolveTransportStrategies(strategies);
  }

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
    assertTransportCapabilities(options, this.strategies, 'WebStorageTransport');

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
      return await decodeTransportPayload<T>(
        raw,
        options,
        this.strategies,
        this.secretPassphrase,
        'WebStorageTransport',
      );
    } catch (err) {
      this.logger.error(`[WebStorageTransport] Error reading key:`, key, err);
      return undefined;
    }
  }

  async write<T>(key: string, data: T, options?: StorageSignalOptions): Promise<void> {
    assertTransportCapabilities(options, this.strategies, 'WebStorageTransport');

    if (!this.platform.isBrowser) {
      return;
    }

    const storageType = options?.storageType ?? 'local';
    const storage = this.getStorage(storageType);
    if (!storage) {
      return;
    }

    const payload = await encodeTransportPayload(
      data,
      options,
      this.strategies,
      this.secretPassphrase,
      'WebStorageTransport',
    );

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
        deserializeWithStrategies<T>(
          event.newValue,
          undefined,
          this.strategies.serializers,
          'WebStorageTransport',
        )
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
