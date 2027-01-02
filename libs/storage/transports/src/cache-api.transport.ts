import { inject } from '@angular/core';
import { injectPlatform } from '@angular-helpers/core';
import type { StorageSignalOptions, StorageTransport } from '@angular-helpers/storage/worker';
import { runWithKeyLock } from './run-with-key-lock';
import {
  deserializeWithStrategies,
  findSerializer,
  missingCryptoError,
  missingSerializerError,
  NOOP_STORAGE_LOGGER,
  serializeWithStrategies,
  STORAGE_COMPRESSION,
  STORAGE_CRYPTO,
  STORAGE_SERIALIZERS,
  type StorageCompressionStrategy,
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
  private readonly compression?: StorageCompressionStrategy;

  constructor(
    private readonly secretPassphrase?: string,
    private readonly logger: StorageLogger = NOOP_STORAGE_LOGGER,
    strategies?: TransportStrategyOptions,
  ) {
    if (strategies) {
      this.crypto = strategies.crypto;
      this.serializers = strategies.serializers;
      this.compression = strategies.compression;
    } else {
      try {
        this.crypto = inject(STORAGE_CRYPTO, { optional: true }) ?? undefined;
        this.serializers = inject(STORAGE_SERIALIZERS, { optional: true }) ?? undefined;
        this.compression = inject(STORAGE_COMPRESSION, { optional: true }) ?? undefined;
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

      if (this.compression) {
        plainText = await this.compression.decompress(plainText);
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
      if (this.compression) {
        payload = await this.compression.compress(payload);
      }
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

  async update<T>(
    key: string,
    updater: (current: T | undefined) => T,
    options?: StorageSignalOptions,
  ): Promise<T> {
    this.assertCapabilities(options);
    if (this.platform.isServer) {
      return updater(undefined);
    }

    const cacheName = options?.cacheName ?? 'ah_cache';
    const lockKey = `ah-storage:cache:${cacheName}:${key}`;
    return await runWithKeyLock(lockKey, async () => {
      const current = await this.read<T>(key, options);
      const next = updater(current);
      await this.write<T>(key, next, options);
      return next;
    });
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

  private extractKeyFromCacheUrl(url: string): string | null {
    if (!url.startsWith(this.VIRTUAL_BASE_URL)) {
      return null;
    }
    const suffix = url.slice(this.VIRTUAL_BASE_URL.length);
    try {
      return decodeURIComponent(suffix);
    } catch {
      return suffix;
    }
  }

  private assertCapabilities(options?: StorageSignalOptions): void {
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
  }

  async readMany<T = unknown>(
    keys: readonly string[],
    options?: StorageSignalOptions,
  ): Promise<Array<T | undefined>> {
    this.assertCapabilities(options);
    if (keys.length === 0) return [];
    if (this.platform.isServer) return keys.map(() => undefined);

    return Promise.all(keys.map((key) => this.read<T>(key, options)));
  }

  async writeMany<T = unknown>(
    entries: ReadonlyArray<readonly [string, T]>,
    options?: StorageSignalOptions,
  ): Promise<void> {
    this.assertCapabilities(options);
    if (this.platform.isServer || entries.length === 0) return;

    const cacheName = options?.cacheName ?? 'ah_cache';
    const encryptData = options?.encrypt ?? false;
    const serializerName = typeof options?.serializer === 'string' ? options.serializer : undefined;
    const useToon = serializerName === 'toon';

    try {
      const cacheContext = this.getCaches();
      if (!cacheContext) throw new Error('Cache API is not supported in this environment');

      let resolvedPassphrase: string | undefined;
      if (encryptData) {
        resolvedPassphrase = options?.passphrase ?? this.secretPassphrase;
        if (!resolvedPassphrase) throw new Error('Encryption passphrase not provided');
      }

      const prepared = await Promise.all(
        entries.map(async ([key, data]) => {
          let payload = await serializeWithStrategies(
            data,
            serializerName,
            this.serializers,
            'CacheApiTransport',
          );
          if (this.compression) {
            payload = await this.compression.compress(payload);
          }
          if (encryptData) {
            payload = await this.crypto!.encrypt(payload, resolvedPassphrase!);
          }
          return [key, payload] as const;
        }),
      );

      const cache = await this.openCache(cacheContext, cacheName);
      const timestamp = new Date().toISOString();
      const contentType = useToon && !encryptData ? 'application/toon' : 'application/json';

      await Promise.all(
        prepared.map(([key, payload]) => {
          const url = this.buildCacheUrl(key);
          const response = new Response(payload, {
            headers: {
              'Content-Type': contentType,
              'X-Storage-Date': timestamp,
            },
          });
          return cache.put(url, response);
        }),
      );
    } catch (err) {
      this.logger.error(`[CacheApiTransport] Error writing batch keys:`, err);
      throw err;
    }
  }

  async deleteMany(keys: readonly string[], options?: StorageSignalOptions): Promise<void> {
    if (this.platform.isServer || keys.length === 0) return;
    await Promise.all(keys.map((key) => this.delete(key, options)));
  }

  async clear(options?: StorageSignalOptions): Promise<void> {
    if (this.platform.isServer) return;

    const cacheName = options?.cacheName ?? 'ah_cache';
    const keyPrefix = options?.prefix ? `${options.prefix}:` : undefined;
    try {
      const cacheContext = this.getCaches();
      if (!cacheContext) throw new Error('Cache API is not supported in this environment');

      if (keyPrefix) {
        const cache = await this.openCache(cacheContext, cacheName);
        if (typeof cache.keys === 'function') {
          const requests = await cache.keys();
          const matchingRequests = requests.filter((req) => {
            const extracted = this.extractKeyFromCacheUrl(req.url);
            return extracted !== null && extracted.startsWith(keyPrefix);
          });
          await Promise.all(matchingRequests.map((req) => cache.delete(req.url)));
          const legacyUrlsPromise = this.legacyUrlIndexes.get(cacheContext)?.get(cacheName);
          if (legacyUrlsPromise) {
            const legacyUrls = await legacyUrlsPromise;
            if (legacyUrls) {
              for (const req of matchingRequests) {
                legacyUrls.delete(req.url);
              }
            }
          }
        }
        return;
      }

      if (typeof cacheContext.delete === 'function') {
        await cacheContext.delete(cacheName);
      } else {
        const cache = await this.openCache(cacheContext, cacheName);
        if (typeof cache.keys === 'function') {
          const requests = await cache.keys();
          await Promise.all(requests.map((req) => cache.delete(req.url)));
        }
      }

      this.cacheHandles.get(cacheContext)?.delete(cacheName);
      this.legacyUrlIndexes.get(cacheContext)?.delete(cacheName);
    } catch (err) {
      this.logger.error(`[CacheApiTransport] Error clearing cache:`, cacheName, err);
      throw err;
    }
  }

  async keys(options?: StorageSignalOptions): Promise<string[]> {
    if (this.platform.isServer) return [];

    const cacheName = options?.cacheName ?? 'ah_cache';
    const keyPrefix = options?.prefix ? `${options.prefix}:` : undefined;
    try {
      const cacheContext = this.getCaches();
      if (!cacheContext) throw new Error('Cache API is not supported in this environment');

      const cache = await this.openCache(cacheContext, cacheName);
      if (typeof cache.keys !== 'function') {
        return [];
      }

      const requests = await cache.keys();
      const seen = new Set<string>();
      const result: string[] = [];
      for (const req of requests) {
        const key = this.extractKeyFromCacheUrl(req.url);
        if (key === null) continue;
        if (keyPrefix && !key.startsWith(keyPrefix)) continue;
        const logicalKey = keyPrefix ? key.slice(keyPrefix.length) : key;
        if (!seen.has(logicalKey)) {
          seen.add(logicalKey);
          result.push(logicalKey);
        }
      }
      return result;
    } catch (err) {
      this.logger.error(`[CacheApiTransport] Error listing keys:`, err);
      return [];
    }
  }

  async values<T = unknown>(options?: StorageSignalOptions): Promise<T[]> {
    const allEntries = await this.entries<T>(options);
    return allEntries.map(([, value]) => value);
  }

  async entries<T = unknown>(options?: StorageSignalOptions): Promise<Array<[string, T]>> {
    this.assertCapabilities(options);
    if (this.platform.isServer) return [];

    const keyPrefix = options?.prefix ? `${options.prefix}:` : undefined;
    const allKeys = await this.keys(options);
    const decoded = await Promise.all(
      allKeys.map(async (logicalKey) => {
        const physicalKey = keyPrefix ? `${keyPrefix}${logicalKey}` : logicalKey;
        return [logicalKey, await this.read<T>(physicalKey, options)] as const;
      }),
    );
    const result: Array<[string, T]> = [];
    for (const [key, value] of decoded) {
      if (value !== undefined) {
        result.push([key, value]);
      }
    }
    return result;
  }
}
