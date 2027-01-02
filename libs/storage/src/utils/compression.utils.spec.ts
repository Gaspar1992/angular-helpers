import {
  CompressionStream as NodeCompressionStream,
  DecompressionStream as NodeDecompressionStream,
} from 'node:stream/web';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createCompressionStrategy,
  isCompressedPayload,
  STORAGE_COMPRESSION_PREFIX,
} from '@angular-helpers/storage/worker';
import {
  provideStorage,
  STORAGE_TRANSPORT,
  withCacheApi,
  withCompression,
  withCrypto,
  withIndexedDB,
  withWebStorage,
} from '../public-api';

function buildRepetitivePayload(count = 80) {
  return {
    records: Array.from({ length: count }, (_, i) => ({
      id: i,
      status: 'active',
      category: 'offline-sync-payload-repeated-segment',
      tags: ['angular', 'storage', 'compression', 'signals'],
    })),
  };
}

function createMockIndexedDB() {
  const storeData = new Map<string, string>();
  const db: Record<string, unknown> = {
    version: 1,
    objectStoreNames: { contains: () => true },
    createObjectStore: vi.fn(),
    close: vi.fn(),
    transaction: () => ({
      objectStore: () => ({
        get: (key: string) => {
          const req: Record<string, unknown> = {
            result: storeData.get(key),
            onsuccess: null,
            onerror: null,
          };
          setTimeout(() => (req['onsuccess'] as (() => void) | null)?.(), 0);
          return req;
        },
        put: (value: string, key: string) => {
          storeData.set(key, value);
          const req: Record<string, unknown> = {
            result: key,
            onsuccess: null,
            onerror: null,
          };
          setTimeout(() => (req['onsuccess'] as (() => void) | null)?.(), 0);
          return req;
        },
        delete: (key: string) => {
          storeData.delete(key);
          const req: Record<string, unknown> = { onsuccess: null, onerror: null };
          setTimeout(() => (req['onsuccess'] as (() => void) | null)?.(), 0);
          return req;
        },
      }),
    }),
  };

  const mockIndexedDB = {
    open: vi.fn(() => {
      const req: Record<string, unknown> = {
        result: db,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
      };
      setTimeout(() => (req['onsuccess'] as (() => void) | null)?.(), 0);
      return req;
    }),
  };

  return { mockIndexedDB, storeData };
}

function createMockCacheStorage() {
  const cacheStore = new Map<string, Response>();
  const mockCache = {
    match: vi.fn(async (url: string) => cacheStore.get(url)?.clone()),
    put: vi.fn(async (url: string, response: Response) => {
      cacheStore.set(url, response.clone());
    }),
    delete: vi.fn(async (url: string) => cacheStore.delete(url)),
  };
  const mockCacheStorage = {
    open: vi.fn(async () => mockCache),
  };
  return { mockCacheStorage, cacheStore };
}

describe('withCompression() and native stream compression', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    TestBed.resetTestingModule();
    vi.stubGlobal('CompressionStream', NodeCompressionStream);
    vi.stubGlobal('DecompressionStream', NodeDecompressionStream);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    TestBed.resetTestingModule();
  });

  it.each(['gzip', 'deflate', 'deflate-raw'] as const)(
    'round-trips repetitive JSON payloads and shrinks size with %s',
    async (format) => {
      const strategy = createCompressionStrategy({ format, minBytes: 64 });
      const rawJson = JSON.stringify(buildRepetitivePayload(80));

      const compressed = await strategy.compress(rawJson);
      expect(isCompressedPayload(compressed)).toBe(true);
      expect(compressed.startsWith(`${STORAGE_COMPRESSION_PREFIX}${format}:`)).toBe(true);
      expect(compressed.length).toBeLessThan(rawJson.length);

      const decompressed = await strategy.decompress(compressed);
      expect(decompressed).toBe(rawJson);
    },
  );

  it('skips payloads below minBytes and passes through uncompressed legacy entries', async () => {
    const strategy = createCompressionStrategy({ format: 'gzip', minBytes: 512 });
    const smallJson = JSON.stringify({ theme: 'dark' });

    const result = await strategy.compress(smallJson);
    expect(result).toBe(smallJson);
    expect(isCompressedPayload(result)).toBe(false);

    // Uncompressed legacy value passes through untouched
    expect(await strategy.decompress(smallJson)).toBe(smallJson);
  });

  it('falls back cleanly to uncompressed payloads when CompressionStream is unavailable', async () => {
    vi.stubGlobal('CompressionStream', undefined);
    const strategy = createCompressionStrategy({ minBytes: 0 });
    const raw = JSON.stringify(buildRepetitivePayload(20));

    const result = await strategy.compress(raw);
    expect(result).toBe(raw);
    expect(isCompressedPayload(result)).toBe(false);
    expect(await strategy.decompress(result)).toBe(raw);
  });

  it('throws a descriptive error when decompressing a compressed payload without DecompressionStream', async () => {
    const strategy = createCompressionStrategy({ minBytes: 0 });
    const compressed = await strategy.compress(JSON.stringify(buildRepetitivePayload(10)));
    expect(isCompressedPayload(compressed)).toBe(true);

    vi.stubGlobal('DecompressionStream', undefined);
    await expect(strategy.decompress(compressed)).rejects.toThrow(
      /DecompressionStream API is not available/i,
    );
  });

  it('round-trips WebStorageTransport with and without withCrypto() and reads legacy uncompressed values', async () => {
    const passphrase = 'compression-test-secret';
    TestBed.configureTestingModule({
      providers: [
        provideStorage(
          withWebStorage(),
          withCrypto(passphrase),
          withCompression({ format: 'gzip', minBytes: 128 }),
        ),
      ],
    });

    const transport = TestBed.inject(STORAGE_TRANSPORT);
    const payload = buildRepetitivePayload(60);

    // Plain compressed write/read
    await transport.write('cmp-plain', payload, { storageType: 'local' });
    const storedPlain = localStorage.getItem('cmp-plain')!;
    expect(isCompressedPayload(storedPlain)).toBe(true);
    expect(storedPlain.length).toBeLessThan(JSON.stringify(payload).length);
    expect(await transport.read('cmp-plain', { storageType: 'local' })).toEqual(payload);

    // Compress-then-encrypt write/read
    await transport.write('cmp-encrypted', payload, { storageType: 'local', encrypt: true });
    const storedEncrypted = localStorage.getItem('cmp-encrypted')!;
    expect(storedEncrypted.startsWith('v3:')).toBe(true);
    expect(isCompressedPayload(storedEncrypted)).toBe(false);
    expect(await transport.read('cmp-encrypted', { storageType: 'local', encrypt: true })).toEqual(
      payload,
    );

    // Pre-existing uncompressed legacy entry reads seamlessly
    localStorage.setItem('legacy-key', JSON.stringify({ legacy: true, count: 42 }));
    expect(await transport.read('legacy-key', { storageType: 'local' })).toEqual({
      legacy: true,
      count: 42,
    });
  });

  it('round-trips IndexedDBTransport with and without withCrypto() and reads legacy uncompressed values', async () => {
    const { mockIndexedDB, storeData } = createMockIndexedDB();
    vi.stubGlobal('indexedDB', mockIndexedDB);

    const passphrase = 'idb-compression-secret';
    TestBed.configureTestingModule({
      providers: [
        provideStorage(
          withIndexedDB(),
          withCrypto(passphrase),
          withCompression({ format: 'deflate', minBytes: 128 }),
        ),
      ],
    });

    const transport = TestBed.inject(STORAGE_TRANSPORT);
    const payload = buildRepetitivePayload(60);

    // Plain compressed
    await transport.write('idb-plain', payload, { storageType: 'indexeddb' });
    expect(isCompressedPayload(storeData.get('idb-plain')!)).toBe(true);
    expect(await transport.read('idb-plain', { storageType: 'indexeddb' })).toEqual(payload);

    // Compress-then-encrypt
    await transport.write('idb-enc', payload, { storageType: 'indexeddb', encrypt: true });
    expect(storeData.get('idb-enc')!.startsWith('v3:')).toBe(true);
    expect(await transport.read('idb-enc', { storageType: 'indexeddb', encrypt: true })).toEqual(
      payload,
    );

    // Pre-existing uncompressed entry
    storeData.set('idb-legacy', JSON.stringify({ migrated: false }));
    expect(await transport.read('idb-legacy', { storageType: 'indexeddb' })).toEqual({
      migrated: false,
    });
  });

  it('round-trips CacheApiTransport with and without withCrypto() and reads legacy uncompressed values', async () => {
    const { mockCacheStorage, cacheStore } = createMockCacheStorage();
    vi.stubGlobal('caches', mockCacheStorage);

    const passphrase = 'cache-compression-secret';
    TestBed.configureTestingModule({
      providers: [
        provideStorage(
          withCacheApi(),
          withCrypto(passphrase),
          withCompression({ format: 'gzip', minBytes: 128 }),
        ),
      ],
    });

    const transport = TestBed.inject(STORAGE_TRANSPORT);
    const payload = buildRepetitivePayload(60);

    // Plain compressed
    await transport.write('cache-plain', payload, { storageType: 'cacheapi' });
    const rawPlainText = await cacheStore
      .get('https://angular-helpers.local/storage-cache/cache-plain')!
      .clone()
      .text();
    expect(isCompressedPayload(rawPlainText)).toBe(true);
    expect(await transport.read('cache-plain', { storageType: 'cacheapi' })).toEqual(payload);

    // Compress-then-encrypt
    await transport.write('cache-enc', payload, { storageType: 'cacheapi', encrypt: true });
    const rawEncText = await cacheStore
      .get('https://angular-helpers.local/storage-cache/cache-enc')!
      .clone()
      .text();
    expect(rawEncText.startsWith('v3:')).toBe(true);
    expect(await transport.read('cache-enc', { storageType: 'cacheapi', encrypt: true })).toEqual(
      payload,
    );

    // Pre-existing uncompressed entry
    cacheStore.set(
      'https://angular-helpers.local/storage-cache/cache-legacy',
      new Response(JSON.stringify({ ok: true })),
    );
    expect(await transport.read('cache-legacy', { storageType: 'cacheapi' })).toEqual({ ok: true });
  });
});
