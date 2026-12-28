import { PLATFORM_ID } from '@angular/core';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { CacheApiTransport } from './cache-api.transport';
import { decrypt, deserializeData, encrypt, serializeData } from '@angular-helpers/storage/worker';
import type { TransportStrategyOptions } from './storage.tokens';

const testStrategies: TransportStrategyOptions = {
  crypto: { encrypt, decrypt },
  serializers: [
    {
      name: 'toon',
      serialize: <T>(data: T) => serializeData(data, true),
      deserialize: <T>(text: string) => deserializeData<T>(text, true),
    },
  ],
};

describe('CacheApiTransport', () => {
  let mockCache: any;
  let mockCacheStorage: any;
  let cacheStore: Map<string, Response>;
  const passphrase = 'test-cache-secret-passphrase';

  beforeEach(() => {
    TestBed.resetTestingModule();
    cacheStore = new Map();

    mockCache = {
      match: vi.fn().mockImplementation(async (url: string) => {
        const res = cacheStore.get(url);
        if (!res) return undefined;
        // Return cloned response so body can be read multiple times
        return res.clone();
      }),
      put: vi.fn().mockImplementation(async (url: string, response: Response) => {
        cacheStore.set(url, response.clone());
      }),
      delete: vi.fn().mockImplementation(async (url: string) => {
        return cacheStore.delete(url);
      }),
    };

    mockCacheStorage = {
      open: vi.fn().mockResolvedValue(mockCache),
    };

    vi.stubGlobal('caches', mockCacheStorage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should write and read data back using default cache name', async () => {
    await TestBed.runInInjectionContext(async () => {
      const transport = new CacheApiTransport();
      const payload = { theme: 'dark', fontSize: 14 };

      await transport.write('settings', payload);

      expect(mockCacheStorage.open).toHaveBeenCalledWith('ah_cache');
      const expectedUrl = 'https://angular-helpers.local/storage-cache/settings';
      expect(mockCache.put).toHaveBeenCalledWith(expectedUrl, expect.any(Response));

      const result = await transport.read<typeof payload>('settings');
      expect(result).toEqual(payload);
    });
  });

  it('should write and read data with custom cacheName and toon serializer option', async () => {
    await TestBed.runInInjectionContext(async () => {
      const transport = new CacheApiTransport(undefined, undefined, testStrategies);
      const payload = { items: [1, 2, 3] };
      const options = { cacheName: 'custom_cache', serializer: 'toon' as const };

      await transport.write('custom-key', payload, options);
      expect(mockCacheStorage.open).toHaveBeenCalledWith('custom_cache');

      const result = await transport.read<typeof payload>('custom-key', options);
      expect(result).toEqual(payload);
    });
  });

  it('should encode special-character keys so #, ?, and / keys stay isolated', async () => {
    await TestBed.runInInjectionContext(async () => {
      const transport = new CacheApiTransport();

      await transport.write('user#1', { id: 1 });
      await transport.write('user#2', { id: 2 });
      await transport.write('items?page=1', { page: 1 });
      await transport.write('nested/path/key', { nested: true });

      expect(mockCache.put).toHaveBeenCalledWith(
        'https://angular-helpers.local/storage-cache/user%231',
        expect.any(Response),
      );
      expect(mockCache.put).toHaveBeenCalledWith(
        'https://angular-helpers.local/storage-cache/user%232',
        expect.any(Response),
      );
      expect(mockCache.put).toHaveBeenCalledWith(
        'https://angular-helpers.local/storage-cache/items%3Fpage%3D1',
        expect.any(Response),
      );
      expect(mockCache.put).toHaveBeenCalledWith(
        'https://angular-helpers.local/storage-cache/nested%2Fpath%2Fkey',
        expect.any(Response),
      );

      expect(await transport.read('user#1')).toEqual({ id: 1 });
      expect(await transport.read('user#2')).toEqual({ id: 2 });
      expect(await transport.read('items?page=1')).toEqual({ page: 1 });
      expect(await transport.read('nested/path/key')).toEqual({ nested: true });
    });
  });

  it('should fall back to legacy unencoded URL on read miss for special-character keys', async () => {
    await TestBed.runInInjectionContext(async () => {
      const transport = new CacheApiTransport();
      const legacyUrl = 'https://angular-helpers.local/storage-cache/user#legacy';
      cacheStore.set(legacyUrl, new Response(JSON.stringify({ legacy: true })));

      const result = await transport.read<{ legacy: boolean }>('user#legacy');

      expect(result).toEqual({ legacy: true });
      expect(mockCache.match).toHaveBeenNthCalledWith(
        1,
        'https://angular-helpers.local/storage-cache/user%23legacy',
      );
      expect(mockCache.match).toHaveBeenNthCalledWith(2, legacyUrl);
    });
  });

  it('should delete both encoded and legacy unencoded URLs for special-character keys', async () => {
    await TestBed.runInInjectionContext(async () => {
      const transport = new CacheApiTransport();
      const encodedUrl = 'https://angular-helpers.local/storage-cache/user%231';
      const legacyUrl = 'https://angular-helpers.local/storage-cache/user#1';
      cacheStore.set(encodedUrl, new Response(JSON.stringify({ v: 'encoded' })));
      cacheStore.set(legacyUrl, new Response(JSON.stringify({ v: 'legacy' })));

      await transport.delete('user#1');

      expect(mockCache.delete).toHaveBeenCalledWith(encodedUrl);
      expect(mockCache.delete).toHaveBeenCalledWith(legacyUrl);
      expect(cacheStore.has(encodedUrl)).toBe(false);
      expect(cacheStore.has(legacyUrl)).toBe(false);
    });
  });

  it('should support encryption when writing and reading with a passphrase', async () => {
    await TestBed.runInInjectionContext(async () => {
      const transport = new CacheApiTransport(passphrase, undefined, testStrategies);
      const secretData = { token: 'secret-token-123' };
      const options = { encrypt: true };

      await transport.write('auth', secretData, options);

      // Verify the stored response in cache is encrypted (not plain JSON)
      const storedResponse = cacheStore.get('https://angular-helpers.local/storage-cache/auth');
      expect(storedResponse).toBeDefined();
      const rawText = await storedResponse!.clone().text();
      expect(rawText).not.toContain('secret-token-123');

      // Read back with decryption
      const decrypted = await transport.read<typeof secretData>('auth', options);
      expect(decrypted).toEqual(secretData);
    });
  });

  it('should log and reject write when encryption is requested without passphrase, and return undefined on read', async () => {
    await TestBed.runInInjectionContext(async () => {
      const logger = { warn: vi.fn(), error: vi.fn() };
      const transport = new CacheApiTransport(undefined, logger, testStrategies); // No passphrase
      const consoleSpy = logger.error;

      await expect(transport.write('key-no-pass', { a: 1 }, { encrypt: true })).rejects.toThrow(
        'Encryption passphrase not provided',
      );
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('[CacheApiTransport] Error writing key:'),
        'key-no-pass',
        expect.any(Error),
      );

      // Now set raw data in cache to test read branch
      cacheStore.set(
        'https://angular-helpers.local/storage-cache/read-no-pass',
        new Response('encrypted-data'),
      );
      const readResult = await transport.read('read-no-pass', { encrypt: true });
      expect(readResult).toBeUndefined();
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('[CacheApiTransport] Error reading key:'),
        'read-no-pass',
        expect.any(Error),
      );
    });
  });

  it('should return undefined when key is not found in cache', async () => {
    await TestBed.runInInjectionContext(async () => {
      const transport = new CacheApiTransport();
      const result = await transport.read('non-existent');
      expect(result).toBeUndefined();
    });
  });

  it('should delete a cached item', async () => {
    await TestBed.runInInjectionContext(async () => {
      const transport = new CacheApiTransport();
      await transport.write('item-to-delete', { val: 42 });

      await transport.delete('item-to-delete');
      expect(mockCache.delete).toHaveBeenCalledTimes(1);
      expect(mockCache.delete).toHaveBeenCalledWith(
        'https://angular-helpers.local/storage-cache/item-to-delete',
      );

      const result = await transport.read('item-to-delete');
      expect(result).toBeUndefined();
    });
  });

  it('should preserve SSR no-op behavior when running on the server', async () => {
    vi.stubGlobal('caches', undefined);
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    await TestBed.runInInjectionContext(async () => {
      const logger = { warn: vi.fn(), error: vi.fn() };
      const transport = new CacheApiTransport(undefined, logger);

      expect(await transport.read('test')).toBeUndefined();
      await expect(transport.write('test', 'value')).resolves.toBeUndefined();
      await expect(transport.delete('test')).resolves.toBeUndefined();
      expect(logger.error).not.toHaveBeenCalled();
    });
  });

  it('should reject write and delete in browser contexts when Cache API is unavailable', async () => {
    vi.stubGlobal('caches', undefined);

    await TestBed.runInInjectionContext(async () => {
      const logger = { warn: vi.fn(), error: vi.fn() };
      const transport = new CacheApiTransport(undefined, logger);

      const readRes = await transport.read('test');
      expect(readRes).toBeUndefined();

      await expect(transport.write('test', 'value')).rejects.toThrow(
        'Cache API is not supported in this environment',
      );
      await expect(transport.delete('test')).rejects.toThrow(
        'Cache API is not supported in this environment',
      );
      expect(logger.error).toHaveBeenCalledTimes(3);
    });
  });

  it('should log and rethrow write and delete errors while returning undefined on read error', async () => {
    mockCache.match.mockRejectedValueOnce(new Error('Match failed'));
    mockCache.put.mockRejectedValueOnce(new Error('Put failed'));
    mockCache.delete.mockRejectedValueOnce(new Error('Delete failed'));

    await TestBed.runInInjectionContext(async () => {
      const logger = { warn: vi.fn(), error: vi.fn() };
      const transport = new CacheApiTransport(undefined, logger);
      const consoleSpy = logger.error;

      const readRes = await transport.read('error-key');
      expect(readRes).toBeUndefined();
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('[CacheApiTransport] Error reading key:'),
        'error-key',
        expect.any(Error),
      );

      await expect(transport.write('error-key', 'data')).rejects.toThrow('Put failed');
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('[CacheApiTransport] Error writing key:'),
        'error-key',
        expect.any(Error),
      );

      await expect(transport.delete('error-key')).rejects.toThrow('Delete failed');
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('[CacheApiTransport] Error deleting key:'),
        'error-key',
        expect.any(Error),
      );
    });
  });
});
