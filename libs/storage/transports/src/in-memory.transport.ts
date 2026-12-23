import type { StorageSignalOptions, StorageTransport } from '@angular-helpers/storage/worker';
import {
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

export class InMemoryStorageTransport implements StorageTransport {
  private readonly store = new Map<string, string>();
  private readonly listeners = new Map<string, Set<(value: any) => void>>();
  private readonly strategies: TransportStrategyOptions;

  constructor(
    private readonly secretPassphrase?: string,
    private readonly logger: StorageLogger = NOOP_STORAGE_LOGGER,
    strategies?: TransportStrategyOptions,
  ) {
    this.strategies = resolveTransportStrategies(strategies);
  }

  async read<T>(key: string, options?: StorageSignalOptions): Promise<T | undefined> {
    assertTransportCapabilities(options, this.strategies, 'InMemoryStorageTransport');

    const raw = this.store.get(key);
    if (raw === undefined) {
      return undefined;
    }

    try {
      return await decodeTransportPayload<T>(
        raw,
        options,
        this.strategies,
        this.secretPassphrase,
        'InMemoryStorageTransport',
      );
    } catch (err) {
      this.logger.error(`[InMemoryStorageTransport] Error reading key:`, key, err);
      return undefined;
    }
  }

  async write<T>(key: string, data: T, options?: StorageSignalOptions): Promise<void> {
    assertTransportCapabilities(options, this.strategies, 'InMemoryStorageTransport');

    try {
      const payload = await encodeTransportPayload(
        data,
        options,
        this.strategies,
        this.secretPassphrase,
        'InMemoryStorageTransport',
      );

      this.store.set(key, payload);

      // Notify listeners
      const keyListeners = this.listeners.get(key);
      if (keyListeners) {
        for (const callback of keyListeners) {
          try {
            // Retrieve deep isolated clone to avoid listener side effects modifying internal state
            this.read<T>(key, options)
              .then((value) => {
                if (value !== undefined) {
                  callback(value);
                }
              })
              .catch(() => {
                // Ignore callback failures
              });
          } catch {
            // Ignore callback failures
          }
        }
      }
    } catch (err) {
      this.logger.error(`[InMemoryStorageTransport] Error writing key:`, key, err);
    }
  }

  async delete(key: string, _options?: StorageSignalOptions): Promise<void> {
    this.store.delete(key);
    const keyListeners = this.listeners.get(key);
    if (keyListeners) {
      for (const callback of keyListeners) {
        try {
          Promise.resolve()
            .then(() => callback(undefined))
            .catch(() => {
              // Ignore callback failures
            });
        } catch {
          // Ignore callback failures
        }
      }
    }
  }

  onChange<T>(key: string, callback: (value: T) => void): () => void {
    if (!this.listeners.has(key)) {
      this.listeners.set(key, new Set());
    }
    const set = this.listeners.get(key)!;
    set.add(callback);

    return () => {
      set.delete(callback);
      if (set.size === 0) {
        this.listeners.delete(key);
      }
    };
  }

  // Exposed helper for testing / debugging in-memory store directly
  getInternalMap(): Map<string, string> {
    return this.store;
  }
}
