import { describe, it, expect, vi } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { bytesToBase64 } from '@angular-helpers/core/utils';
import { injectStorageSignal, storageResource, STORAGE_TRANSPORT } from './public-api';
import { EntityStore } from '@angular-helpers/storage/entity-store';
import { PBKDF2_ITERATIONS, encrypt, decrypt } from '../worker/src/utils/crypto.utils';
import type { StorageTransport } from './services/storage-transport';

describe('storage hardening regressions', () => {
  it('enforces OWASP 600,000 PBKDF2 iterations, round-trips v3 encryption, and decrypts v2 payloads', async () => {
    expect(PBKDF2_ITERATIONS).toBe(600_000);
    const secret = 'strong-secret-123';
    const cipher = await encrypt('sensitive-payload', secret);
    expect(cipher.startsWith('v3:')).toBe(true);
    expect(await decrypt(cipher, secret)).toBe('sensitive-payload');

    // Verify backward compatibility with v2: payloads
    const enc = new TextEncoder();
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, [
      'deriveKey',
    ]);
    const key = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
    const encrypted = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      enc.encode('legacy-v2-payload'),
    );
    const cipherBytes = new Uint8Array(encrypted);
    const combined = new Uint8Array(salt.length + iv.length + cipherBytes.length);
    combined.set(salt, 0);
    combined.set(iv, salt.length);
    combined.set(cipherBytes, salt.length + iv.length);
    const v2Cipher = `v2:${bytesToBase64(combined)}`;
    expect(await decrypt(v2Cipher, secret)).toBe('legacy-v2-payload');
  });

  it('rolls back optimistic value in storageResource when transport.write throws', async () => {
    const failingTransport: StorageTransport = {
      read: vi.fn().mockResolvedValue('initial'),
      write: vi.fn().mockRejectedValue(new DOMException('QuotaExceededError')),
      delete: vi.fn().mockResolvedValue(undefined),
    };

    TestBed.configureTestingModule({
      providers: [{ provide: STORAGE_TRANSPORT, useValue: failingTransport }],
    });

    const res = TestBed.runInInjectionContext(() =>
      storageResource<string>({
        key: 'rollback-test',
        defaultValue: 'initial',
      }),
    );

    await new Promise((r) => setTimeout(r, 20));
    expect(res.value()).toBe('initial');

    await expect(res.set('next-value')).rejects.toThrow('QuotaExceededError');
    expect(res.value()).toBe('initial');
    expect(res.error()?.message).toContain('QuotaExceededError');
  });

  it('prevents slow initial async read from overwriting newer set() in injectStorageSignal', async () => {
    let resolveRead!: (val: string) => void;
    const slowTransport: StorageTransport = {
      read: vi.fn(
        () =>
          new Promise<string>((resolve) => {
            resolveRead = resolve;
          }),
      ),
      write: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(undefined),
    };

    TestBed.configureTestingModule({
      providers: [{ provide: STORAGE_TRANSPORT, useValue: slowTransport }],
    });

    const sig = TestBed.runInInjectionContext(() =>
      injectStorageSignal('race-key', 'default', { storageType: 'indexeddb' }),
    );

    sig.set('newer-user-value');
    resolveRead('stale-stored-value');
    await Promise.resolve();
    await Promise.resolve();

    expect(sig()).toBe('newer-user-value');
  });

  it('prevents slow initial async read from overwriting when set() is called with the default value', async () => {
    let resolveRead!: (val: { theme: string }) => void;
    const slowTransport: StorageTransport = {
      read: vi.fn(
        () =>
          new Promise<{ theme: string }>((resolve) => {
            resolveRead = resolve;
          }),
      ),
      write: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(undefined),
    };

    TestBed.configureTestingModule({
      providers: [{ provide: STORAGE_TRANSPORT, useValue: slowTransport }],
    });

    const sig = TestBed.runInInjectionContext(() =>
      injectStorageSignal('race-default-key', { theme: 'light' }, { storageType: 'indexeddb' }),
    );

    // Explicit no-op set with a structurally equal default value
    sig.set({ theme: 'light' });
    expect(slowTransport.write).not.toHaveBeenCalled();

    resolveRead({ theme: 'stale-dark' });
    await Promise.resolve();
    await Promise.resolve();

    expect(sig()).toEqual({ theme: 'light' });
    expect(sig.loading()).toBe(false);
  });

  it('keeps EntityStore.entitySignal(id) reactive across deleteOne and re-add', () => {
    TestBed.configureTestingModule({});
    const store = TestBed.runInInjectionContext(
      () => new EntityStore<string, { id: string; name: string }>({ idKey: 'id' }),
    );

    const itemSig = store.entitySignal('u1');
    store.setOne({ id: 'u1', name: 'Alice' });
    expect(itemSig()?.name).toBe('Alice');

    store.deleteOne('u1');
    expect(itemSig()).toBeUndefined();

    store.setOne({ id: 'u1', name: 'Alice Reborn' });
    expect(itemSig()?.name).toBe('Alice Reborn');
  });

  it('supports BigInt values safely in injectStorageSignal equality check', () => {
    TestBed.configureTestingModule({});
    const sig = TestBed.runInInjectionContext(() =>
      injectStorageSignal<unknown>('bigint-key', 10n, { storageType: 'memory' }),
    );
    expect(() => sig.set(20n)).not.toThrow();
    expect(sig()).toBe(20n);
    const dummy = signal(1);
    expect(dummy()).toBe(1);
  });
});
