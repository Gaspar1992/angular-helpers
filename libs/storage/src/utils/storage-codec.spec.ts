import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  encodeForTransport,
  isEnvelopeExpired,
  isStorageEnvelope,
  resolveIncomingStorageValue,
  resolveStoragePayload,
  shouldEnableCrossTabSync,
  STORAGE_ENVELOPE_MARKER,
  StorageMigrationError,
  toTransportOptions,
  usesStorageEnvelope,
} from './storage-codec';
import { StorageSerializers } from './storage-serializers';

describe('storage-codec TTL envelope & migrations', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('toTransportOptions', () => {
    it('should strip ttl, version, and migrate alongside main-thread options', () => {
      const migrate = vi.fn((raw: unknown) => String(raw));
      const transportOpts = toTransportOptions({
        storageType: 'indexeddb',
        serializer: StorageSerializers.date,
        prefix: 'app',
        mergeDefaults: true,
        removeOnNull: true,
        ttl: 60_000,
        version: 2,
        migrate,
        dbName: 'my-db',
      });

      expect(transportOpts).toEqual({
        storageType: 'indexeddb',
        serializer: 'json',
        dbName: 'my-db',
      });
      expect('ttl' in transportOpts).toBe(false);
      expect('version' in transportOpts).toBe(false);
      expect('migrate' in transportOpts).toBe(false);
      expect(() => structuredClone(transportOpts)).not.toThrow();
    });
  });

  describe('encodeForTransport & envelope guards', () => {
    it('should leave raw payloads unchanged when neither ttl nor version is configured', () => {
      const value = { theme: 'dark', count: 3 };
      expect(usesStorageEnvelope({})).toBe(false);
      expect(encodeForTransport(value, 'json', {})).toEqual(value);
      expect(isStorageEnvelope(value)).toBe(false);
    });

    it('should wrap payloads in a metadata envelope when ttl or version is configured', () => {
      vi.spyOn(Date, 'now').mockReturnValue(1_000_000);

      const ttlOnly = encodeForTransport({ a: 1 }, 'json', { ttl: 5_000 });
      expect(isStorageEnvelope(ttlOnly)).toBe(true);
      expect(ttlOnly).toEqual({
        [STORAGE_ENVELOPE_MARKER]: 1,
        v: 0,
        data: { a: 1 },
        expiresAt: 1_005_000,
      });

      const versionOnly = encodeForTransport({ a: 1 }, 'json', { version: 3 });
      expect(isStorageEnvelope(versionOnly)).toBe(true);
      expect(versionOnly).toEqual({
        [STORAGE_ENVELOPE_MARKER]: 1,
        v: 3,
        data: { a: 1 },
      });
      expect('expiresAt' in (versionOnly as Record<string, unknown>)).toBe(false);

      const d = new Date('2026-08-15T10:00:00.000Z');
      const inlineWithTtl = encodeForTransport(d, StorageSerializers.date, {
        ttl: 10_000,
        version: 2,
      });
      expect(inlineWithTtl).toEqual({
        [STORAGE_ENVELOPE_MARKER]: 1,
        v: 2,
        data: d.toISOString(),
        expiresAt: 1_010_000,
      });
    });

    it('should evaluate envelope expiration accurately', () => {
      expect(
        isEnvelopeExpired({ [STORAGE_ENVELOPE_MARKER]: 1, v: 0, data: 'x', expiresAt: 1000 }, 999),
      ).toBe(false);
      expect(
        isEnvelopeExpired({ [STORAGE_ENVELOPE_MARKER]: 1, v: 0, data: 'x', expiresAt: 1000 }, 1000),
      ).toBe(true);
      expect(isEnvelopeExpired({ [STORAGE_ENVELOPE_MARKER]: 1, v: 0, data: 'x' }, 999_999)).toBe(
        false,
      );
    });
  });

  describe('resolveStoragePayload', () => {
    it('should check expiration before migration and validation', async () => {
      vi.spyOn(Date, 'now').mockReturnValue(2_000);
      const migrate = vi.fn();
      const validator = vi.fn(() => false);

      const expiredEnvelope = {
        [STORAGE_ENVELOPE_MARKER]: 1 as const,
        v: 0,
        data: { invalid: true },
        expiresAt: 1_500,
      };

      const result = await resolveStoragePayload(
        expiredEnvelope,
        { name: 'default' },
        {
          version: 2,
          ttl: 1_000,
          migrate,
          validator: validator as unknown as (d: unknown) => d is { name: string },
        },
        { key: 'prefs', tag: 'test' },
      );

      expect(result.expired).toBe(true);
      expect(result.valid).toBe(true);
      expect(result.error).toBeNull();
      expect(result.value).toEqual({ name: 'default' });
      expect(migrate).not.toHaveBeenCalled();
      expect(validator).not.toHaveBeenCalled();
    });

    it('should treat un-enveloped legacy payloads as version 0, run sync or async migrate, validate, and mergeDefaults', async () => {
      interface PrefsV2 {
        displayName: string;
        theme: string;
      }

      const syncResult = await resolveStoragePayload<PrefsV2>(
        { username: 'alice' },
        { displayName: 'guest', theme: 'light' },
        {
          version: 2,
          mergeDefaults: true,
          migrate: (raw, fromVersion) => {
            expect(fromVersion).toBe(0);
            const old = raw as { username: string };
            return { displayName: old.username } as PrefsV2;
          },
          validator: (d): d is PrefsV2 =>
            typeof d === 'object' && d !== null && typeof (d as PrefsV2).displayName === 'string',
        },
        { key: 'prefs', tag: 'test' },
      );

      expect(syncResult.valid).toBe(true);
      expect(syncResult.migrated).toBe(true);
      expect(syncResult.error).toBeNull();
      expect(syncResult.value).toEqual({ displayName: 'alice', theme: 'light' });

      const asyncResult = await resolveStoragePayload<PrefsV2>(
        { [STORAGE_ENVELOPE_MARKER]: 1, v: 1, data: { name: 'bob' } },
        { displayName: 'guest', theme: 'light' },
        {
          version: 2,
          mergeDefaults: true,
          migrate: async (raw, fromVersion) => {
            expect(fromVersion).toBe(1);
            await Promise.resolve();
            const old = raw as { name: string };
            return { displayName: old.name.toUpperCase() } as PrefsV2;
          },
        },
        { key: 'prefs', tag: 'test' },
      );

      expect(asyncResult.valid).toBe(true);
      expect(asyncResult.migrated).toBe(true);
      expect(asyncResult.value).toEqual({ displayName: 'BOB', theme: 'light' });
    });

    it('should report structured StorageMigrationError when migrate is missing, throws, fails validator, or stored version is newer', async () => {
      // Missing migrate hook
      const missing = await resolveStoragePayload(
        { legacy: true },
        { id: 0 },
        { version: 2 },
        { key: 'k1', tag: 'test' },
      );
      expect(missing.valid).toBe(false);
      expect(missing.value).toEqual({ id: 0 });
      expect(missing.error).toBeInstanceOf(StorageMigrationError);
      expect((missing.error as StorageMigrationError).code).toBe('MIGRATION_MISSING');
      expect((missing.error as StorageMigrationError).fromVersion).toBe(0);
      expect((missing.error as StorageMigrationError).toVersion).toBe(2);

      // Sync migrate throws
      const syncBoom = new Error('sync boom');
      const syncErr = await resolveStoragePayload(
        { legacy: true },
        { id: 0 },
        {
          version: 2,
          migrate: () => {
            throw syncBoom;
          },
        },
        { key: 'k2', tag: 'test' },
      );
      expect(syncErr.valid).toBe(false);
      expect(syncErr.error).toBeInstanceOf(StorageMigrationError);
      expect((syncErr.error as StorageMigrationError).code).toBe('MIGRATION_FAILED');
      expect((syncErr.error as StorageMigrationError).cause).toBe(syncBoom);

      // Async migrate rejects
      const asyncBoom = new Error('async boom');
      const asyncErr = await resolveStoragePayload(
        { legacy: true },
        { id: 0 },
        {
          version: 2,
          migrate: async () => {
            throw asyncBoom;
          },
        },
        { key: 'k3', tag: 'test' },
      );
      expect(asyncErr.valid).toBe(false);
      expect((asyncErr.error as StorageMigrationError).code).toBe('MIGRATION_FAILED');
      expect((asyncErr.error as StorageMigrationError).cause).toBe(asyncBoom);

      // Migrated value fails validator
      const invalidMigrated = await resolveStoragePayload(
        { legacy: true },
        { id: 0 },
        {
          version: 2,
          migrate: () => ({ id: 'not-a-number' }) as unknown as { id: number },
          validator: (d): d is { id: number } =>
            typeof d === 'object' && d !== null && typeof (d as { id: unknown }).id === 'number',
        },
        { key: 'k4', tag: 'test' },
      );
      expect(invalidMigrated.valid).toBe(false);
      expect(invalidMigrated.schemaDrift).toBe(false);
      expect((invalidMigrated.error as StorageMigrationError).code).toBe('VALIDATION_FAILED');

      // Stored version > configured version
      const newerVersion = await resolveStoragePayload(
        { [STORAGE_ENVELOPE_MARKER]: 1, v: 5, data: { id: 9 } },
        { id: 0 },
        { version: 2, migrate: vi.fn() },
        { key: 'k5', tag: 'test' },
      );
      expect(newerVersion.valid).toBe(false);
      expect((newerVersion.error as StorageMigrationError).code).toBe('VERSION_MISMATCH');
    });

    it('should unwrap envelopes in resolveIncomingStorageValue and treat expired envelopes as deleted', () => {
      vi.spyOn(Date, 'now').mockReturnValue(5_000);

      const active = resolveIncomingStorageValue(
        { [STORAGE_ENVELOPE_MARKER]: 1, v: 1, data: { theme: 'dark' }, expiresAt: 10_000 },
        { theme: 'light' },
        { version: 1, ttl: 5_000 },
      );
      expect(active).toEqual({ value: { theme: 'dark' }, valid: true, deleted: false });

      const expired = resolveIncomingStorageValue(
        { [STORAGE_ENVELOPE_MARKER]: 1, v: 1, data: { theme: 'dark' }, expiresAt: 4_000 },
        { theme: 'light' },
        { version: 1, ttl: 5_000 },
      );
      expect(expired).toEqual({ value: { theme: 'light' }, valid: true, deleted: true });
    });
  });

  describe('shouldEnableCrossTabSync', () => {
    it('should default to true for all storage types in browser and respect crossTabSync: false and SSR', () => {
      const storageTypes = [
        undefined,
        'local',
        'session',
        'indexeddb',
        'cacheapi',
        'memory',
      ] as const;

      for (const storageType of storageTypes) {
        expect(shouldEnableCrossTabSync(storageType, undefined, true)).toBe(true);
        expect(shouldEnableCrossTabSync(storageType, true, true)).toBe(true);
        expect(shouldEnableCrossTabSync(storageType, false, true)).toBe(false);
        expect(shouldEnableCrossTabSync(storageType, undefined, false)).toBe(false);
        expect(shouldEnableCrossTabSync(storageType, true, false)).toBe(false);
      }
    });
  });
});
