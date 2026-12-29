import { inject } from '@angular/core';
import { injectPlatform } from '@angular-helpers/core';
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

export class CacheApiTransport implements StorageTransport {
  private readonly platform = injectPlatform();
  private readonly VIRTUAL_BASE_URL = 'https://angular-helpers.local/storage-cache/';
  private readonly cacheHandles = new WeakMap<CacheStorage, Map<string, Promise<Cache>>>();
  private readonly legacyUrlIndexes = new WeakMap<
    CacheStorage,
    Map<string, Promise<Set<string> | null>>
  >();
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
      try {
        this.crypto = inject(STORAGE_CRYPTO, { optional: true }) ?? undefined;
        this.serializers = inject(STORAGE_SERIALIZERS, { optional: true }) ?? undefined;
      } catch {
        // Instantiated outside an Angular injection context
      }
    }
  }

  private getCaches(): CacheStorage | null {
    if (typeof caches !== 'undefined') return caches;
    const globalWindow = this.platform.window;
    if (globalWindow && globalWindow.caches) return globalWindow.caches;
    return null;
  }

  private buildCacheUrl(key: string): string {
    return `${this.VIRTUAL_BASE_URL}${encodeURIComponent(key)}`;
  }

  private buildLegacyCacheUrl(key: string): string | null {
    const encoded = encodeURIComponent(key);
    return encoded !== key ? `${this.VIRTUAL_BASE_URL}${key}` : null;
  }

  private openCache(cacheContext: CacheStorage, cacheName: string): Promise<Cache> {
    let handlesByName = this.cacheHandles.get(cacheContext);
    if (!handlesByName) {
      handlesByName = new Map<string, Promise<Cache>>();
      this.cacheHandles.set(cacheContext, handlesByName);
    }

    let cachePromise = handlesByName.get(cacheName);
    if (!cachePromise) {
      const pending = cacheContext.open(cacheName).catch((err: unknown) => {
        if (handlesByName.get(cacheName) === pending) {
          handlesByName.delete(cacheName);
        }
        throw err;
      });
      handlesByName.set(cacheName, pending);
      cachePromise = pending;
    }

    return cachePromise;
  }

  private isLegacyCacheUrl(url: string): boolean {
    if (!url.startsWith(this.VIRTUAL_BASE_URL)) {
      return false;
    }
    const suffix = url.slice(this.VIRTUAL_BASE_URL.length);
    try {
      return encodeURIComponent(decodeURIComponent(suffix)) !== suffix;
    } catch {
      return true;
    }
  }

  private getLegacyUrls(
    cacheContext: CacheStorage,
    cacheName: string,
    cache: Cache,
  ): Promise<Set<string> | null> {
    if (typeof cache.keys !== 'function') {
      return Promise.resolve(null);
    }

    let indexesByName = this.legacyUrlIndexes.get(cacheContext);
    if (!indexesByName) {
      indexesByName = new Map<string, Promise<Set<string> | null>>();
      this.legacyUrlIndexes.set(cacheContext, indexesByName);
    }

    let indexPromise = indexesByName.get(cacheName);
    if (!indexPromise) {
      let keysPromise: Promise<readonly Request[]>;
      try {
        keysPromise = cache.keys();
      } catch {
        return Promise.resolve(null);
      }

      const pending: Promise<Set<string> | null> = keysPromise
        .then((requests) => {
          const legacyUrls = new Set<string>();
          for (const request of requests) {
            if (this.isLegacyCacheUrl(request.url)) {
              legacyUrls.add(request.url);
            }
          }
          return legacyUrls;
        })
        .catch(() => {
          if (indexesByName.get(cacheName) === pending) {
            indexesByName.delete(cacheName);
          }
          return null;
        });

      indexesByName.set(cacheName, pending);
      indexPromise = pending;
    }

    return indexPromise;
  }

  async read<T>(key: string, options?: StorageSignalOptions): Promise<T | undefined> {
    const cacheName = options?.cacheName ?? 'ah_cache';
    const encryptData = options?.encrypt ?? false;
    const serializerName = typeof options?.serializer === 'string' ? options.serializer : undefined;

    if (encryptData && !this.crypto) {
      throw missingCryptoError('CacheApiTransport');
    }
    if (
      serializerName &&
      serializerName !== 'json' &&
      !findSerializer(this.serializers, serializerName)
    ) {
      throw missingSerializerError(serializerName, 'CacheApiTransport');
    }

    if (this.platform.isServer) return undefined;

    try {
      const cacheContext = this.getCaches();
      if (!cacheContext) throw new Error('Cache API is not supported in this environment');

      const cache = await this.openCache(cacheContext, cacheName);
      const url = this.buildCacheUrl(key);
      let response = await cache.match(url);
      if (!response) {
        const legacyUrl = this.buildLegacyCacheUrl(key);
        if (legacyUrl) {
          const legacyUrls = await this.getLegacyUrls(cacheContext, cacheName, cache);
          if (legacyUrls === null || legacyUrls.has(legacyUrl)) {
            response = await cache.match(legacyUrl);
          }
        }
      }
      if (!response) return undefined;

      let plainText: string;
      if (encryptData) {
        const passphrase = options?.passphrase ?? this.secretPassphrase;
        if (!passphrase) throw new Error('Encryption passphrase not provided');
        const cipherText = await response.text();
        plainText = await this.crypto!.decrypt(cipherText, passphrase);
      } else {
        plainText = await response.text();
      }

      return await deserializeWithStrategies<T>(
        plainText,
        serializerName,
        this.serializers,
        'CacheApiTransport',
      );
    } catch (err) {
      this.logger.error(`[CacheApiTransport] Error reading key:`, key, err);
      return undefined;
    }
  }

  async write<T>(key: string, data: T, options?: StorageSignalOptions): Promise<void> {
    const cacheName = options?.cacheName ?? 'ah_cache';
    const encryptData = options?.encrypt ?? false;
    const serializerName = typeof options?.serializer === 'string' ? options.serializer : undefined;
    const useToon = serializerName === 'toon';

    if (encryptData && !this.crypto) {
      throw missingCryptoError('CacheApiTransport');
    }
    if (
      serializerName &&
      serializerName !== 'json' &&
      !findSerializer(this.serializers, serializerName)
    ) {
      throw missingSerializerError(serializerName, 'CacheApiTransport');
    }

    if (this.platform.isServer) return;

    try {
      const cacheContext = this.getCaches();
      if (!cacheContext) throw new Error('Cache API is not supported in this environment');

      let payload = await serializeWithStrategies(
        data,
        serializerName,
        this.serializers,
        'CacheApiTransport',
      );
      if (encryptData) {
        const passphrase = options?.passphrase ?? this.secretPassphrase;
        if (!passphrase) throw new Error('Encryption passphrase not provided');
        payload = await this.crypto!.encrypt(payload, passphrase);
      }

      const cache = await this.openCache(cacheContext, cacheName);
      const url = this.buildCacheUrl(key);
      const response = new Response(payload, {
        headers: {
          'Content-Type': useToon && !encryptData ? 'application/toon' : 'application/json',
          'X-Storage-Date': new Date().toISOString(),
        },
      });
      await cache.put(url, response);
    } catch (err) {
      this.logger.error(`[CacheApiTransport] Error writing key:`, key, err);
      throw err;
    }
  }

  async delete(key: string, options?: StorageSignalOptions): Promise<void> {
    if (this.platform.isServer) return;

    const cacheName = options?.cacheName ?? 'ah_cache';
    try {
      const cacheContext = this.getCaches();
      if (!cacheContext) throw new Error('Cache API is not supported in this environment');

      const cache = await this.openCache(cacheContext, cacheName);
      const url = this.buildCacheUrl(key);
      const legacyUrl = this.buildLegacyCacheUrl(key);
      if (legacyUrl) {
        const legacyUrls = await this.getLegacyUrls(cacheContext, cacheName, cache);
        if (legacyUrls === null || legacyUrls.has(legacyUrl)) {
          await Promise.all([cache.delete(url), cache.delete(legacyUrl)]);
          legacyUrls?.delete(legacyUrl);
          return;
        }
      }
      await cache.delete(url);
    } catch (err) {
      this.logger.error(`[CacheApiTransport] Error deleting key:`, key, err);
      throw err;
    }
  }
}
