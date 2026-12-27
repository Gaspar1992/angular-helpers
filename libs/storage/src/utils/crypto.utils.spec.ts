import { describe, it, expect, vi, afterEach } from 'vitest';
import { base64ToBytes, bytesToBase64 } from '@angular-helpers/core/utils';
import {
  encrypt,
  decrypt,
  LEGACY_ENCRYPTION_SALT,
  PBKDF2_ITERATIONS,
} from '@angular-helpers/storage/worker';

async function encryptV2Payload(plainText: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, [
    'deriveKey',
  ]);
  const key = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    enc.encode(plainText),
  );
  const cipherBytes = new Uint8Array(encrypted);
  const combined = new Uint8Array(salt.length + iv.length + cipherBytes.length);
  combined.set(salt, 0);
  combined.set(iv, salt.length);
  combined.set(cipherBytes, salt.length + iv.length);
  return `v2:${bytesToBase64(combined)}`;
}

describe('crypto.utils', () => {
  const secret = 'super-secure-passphrase-123!';

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should encrypt and decrypt a simple string using v3 format', async () => {
    const plainText = 'Hello, Angular World!';
    const cipherText = await encrypt(plainText, secret);

    expect(typeof cipherText).toBe('string');
    expect(cipherText).not.toBe(plainText);
    expect(cipherText.startsWith('v3:')).toBe(true);

    const decrypted = await decrypt(cipherText, secret);
    expect(decrypted).toBe(plainText);
  });

  it('should encrypt and decrypt an empty string using v3 format', async () => {
    const cipherText = await encrypt('', secret);
    expect(cipherText.startsWith('v3:')).toBe(true);
    expect(await decrypt(cipherText, secret)).toBe('');
  });

  it('should decrypt existing v2 ciphertexts encrypted with 600,000 PBKDF2 iterations', async () => {
    const plainText = 'Existing v2 stored payload';
    const v2CipherText = await encryptV2Payload(plainText, secret);

    expect(v2CipherText.startsWith('v2:')).toBe(true);
    expect(await decrypt(v2CipherText, secret)).toBe(plainText);
  });

  it('should decrypt legacy unprefixed ciphertexts encrypted with LEGACY_ENCRYPTION_SALT', async () => {
    const plainText = 'Legacy stored payload';
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, [
      'deriveKey',
    ]);
    const key = await crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: LEGACY_ENCRYPTION_SALT,
        iterations: 100000,
        hash: 'SHA-256',
      },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      enc.encode(plainText),
    );
    const cipherBytes = new Uint8Array(encrypted);
    const combined = new Uint8Array(iv.length + cipherBytes.length);
    combined.set(iv, 0);
    combined.set(cipherBytes, iv.length);
    const legacyBase64 = bytesToBase64(combined);

    expect(legacyBase64.startsWith('v2:')).toBe(false);
    expect(legacyBase64.startsWith('v3:')).toBe(false);
    const decrypted = await decrypt(legacyBase64, secret);
    expect(decrypted).toBe(plainText);
  });

  it('should invoke PBKDF2 only once across 10 sequential encrypts and 100 distinct decrypts', async () => {
    const uniqueSecret = 'hkdf-single-pbkdf2-passphrase-abc';
    const deriveBitsSpy = vi.spyOn(crypto.subtle, 'deriveBits');

    try {
      const ciphertexts: string[] = [];
      for (let i = 0; i < 10; i++) {
        ciphertexts.push(await encrypt(`sequential-msg-${i}`, uniqueSecret));
      }
      expect(deriveBitsSpy).toHaveBeenCalledTimes(1);

      for (let i = 10; i < 100; i++) {
        ciphertexts.push(await encrypt(`sequential-msg-${i}`, uniqueSecret));
      }
      expect(deriveBitsSpy).toHaveBeenCalledTimes(1);

      for (let i = 0; i < ciphertexts.length; i++) {
        const plain = await decrypt(ciphertexts[i], uniqueSecret);
        expect(plain).toBe(`sequential-msg-${i}`);
      }
      expect(deriveBitsSpy).toHaveBeenCalledTimes(1);
    } finally {
      deriveBitsSpy.mockRestore();
    }
  });

  it('should cache derived CryptoKey when decrypting the same v2 salt and passphrase repeatedly', async () => {
    const uniqueSecret = 'cached-v2-key-test-passphrase-xyz';
    const cipherText = await encryptV2Payload('Repeated read test', uniqueSecret);
    // Warm up decrypt cache on first read
    expect(await decrypt(cipherText, uniqueSecret)).toBe('Repeated read test');
    const deriveKeySpy = vi.spyOn(crypto.subtle, 'deriveKey');

    try {
      const second = await decrypt(cipherText, uniqueSecret);
      const third = await decrypt(cipherText, uniqueSecret);

      expect(second).toBe('Repeated read test');
      expect(third).toBe('Repeated read test');
      expect(deriveKeySpy).not.toHaveBeenCalled();
    } finally {
      deriveKeySpy.mockRestore();
    }
  });

  it('should keep a recently accessed v2 key cached after 64 other unique decrypts (LRU eviction)', async () => {
    const lruSecret = 'lru-eviction-test-passphrase';
    const enc = new TextEncoder();
    const sharedAesKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
      'encrypt',
      'decrypt',
    ]);

    const makeMockV2 = async (text: string): Promise<string> => {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const encrypted = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        sharedAesKey,
        enc.encode(text),
      );
      const cipherBytes = new Uint8Array(encrypted);
      const combined = new Uint8Array(salt.length + iv.length + cipherBytes.length);
      combined.set(salt, 0);
      combined.set(iv, salt.length);
      combined.set(cipherBytes, salt.length + iv.length);
      return `v2:${bytesToBase64(combined)}`;
    };

    const targetCipher = await makeMockV2('hot-v2-entry');
    const otherCiphers = await Promise.all(
      Array.from({ length: 64 }, (_, i) => makeMockV2(`other-v2-entry-${i}`)),
    );

    const deriveKeySpy = vi.spyOn(crypto.subtle, 'deriveKey').mockResolvedValue(sharedAesKey);

    try {
      // Insert target key + 63 other keys to fill the 64-entry cache
      expect(await decrypt(targetCipher, lruSecret)).toBe('hot-v2-entry');
      for (let i = 0; i < 63; i++) {
        expect(await decrypt(otherCiphers[i], lruSecret)).toBe(`other-v2-entry-${i}`);
      }
      expect(deriveKeySpy).toHaveBeenCalledTimes(64);

      // Re-access targetCipher to mark it as most recently used
      expect(await decrypt(targetCipher, lruSecret)).toBe('hot-v2-entry');
      expect(deriveKeySpy).toHaveBeenCalledTimes(64);

      // Insert 64th unique entry; LRU should evict otherCiphers[0], NOT targetCipher
      expect(await decrypt(otherCiphers[63], lruSecret)).toBe('other-v2-entry-63');
      expect(deriveKeySpy).toHaveBeenCalledTimes(65);

      // targetCipher should still be a cache hit
      deriveKeySpy.mockClear();
      expect(await decrypt(targetCipher, lruSecret)).toBe('hot-v2-entry');
      expect(deriveKeySpy).not.toHaveBeenCalled();

      // otherCiphers[0] was the least recently used and should have been evicted
      expect(await decrypt(otherCiphers[0], lruSecret)).toBe('other-v2-entry-0');
      expect(deriveKeySpy).toHaveBeenCalledTimes(1);
    } finally {
      deriveKeySpy.mockRestore();
    }
  });

  it('should encrypt and decrypt JSON data strings and unicode', async () => {
    const complexData = JSON.stringify({
      user: 'Nicolás 🚀',
      tags: ['ñandú', 'über', '日本語'],
      count: 42,
    });

    const cipherText = await encrypt(complexData, secret);
    const decrypted = await decrypt(cipherText, secret);

    expect(decrypted).toBe(complexData);
    expect(JSON.parse(decrypted)).toEqual({
      user: 'Nicolás 🚀',
      tags: ['ñandú', 'über', '日本語'],
      count: 42,
    });
  });

  it('should produce different msgSalt, IV, and ciphertext while sharing session masterSalt', async () => {
    const text = 'Identical input text';
    const cipher1 = await encrypt(text, secret);
    const cipher2 = await encrypt(text, secret);

    expect(cipher1).not.toBe(cipher2);

    const bytes1 = base64ToBytes(cipher1.slice('v3:'.length));
    const bytes2 = base64ToBytes(cipher2.slice('v3:'.length));

    const masterSalt1 = bytes1.slice(0, 16);
    const masterSalt2 = bytes2.slice(0, 16);
    const msgSalt1 = bytes1.slice(16, 32);
    const msgSalt2 = bytes2.slice(16, 32);
    const iv1 = bytes1.slice(32, 44);
    const iv2 = bytes2.slice(32, 44);
    const body1 = bytes1.slice(44);
    const body2 = bytes2.slice(44);

    expect(masterSalt1).toEqual(masterSalt2);
    expect(msgSalt1).not.toEqual(msgSalt2);
    expect(iv1).not.toEqual(iv2);
    expect(body1).not.toEqual(body2);

    expect(await decrypt(cipher1, secret)).toBe(text);
    expect(await decrypt(cipher2, secret)).toBe(text);
  });

  it('should fail to decrypt when given the wrong secret', async () => {
    const plainText = 'Top Secret Data';
    const cipherText = await encrypt(plainText, secret);

    await expect(decrypt(cipherText, 'wrong-secret-key')).rejects.toThrow();
  });

  it('should fail to decrypt when given corrupted ciphertext', async () => {
    const plainText = 'Another secret';
    const cipherText = await encrypt(plainText, secret);

    // Corrupt base64 string
    const corrupted = cipherText.substring(0, cipherText.length - 6) + 'AAAA==';
    await expect(decrypt(corrupted, secret)).rejects.toThrow();
  });

  it('should throw a clear error when given a truncated v3 payload', async () => {
    const shortPayload = `v3:${bytesToBase64(new Uint8Array(20))}`;
    await expect(decrypt(shortPayload, secret)).rejects.toThrow(
      'Invalid or truncated v3 ciphertext payload',
    );
  });

  it('should throw error when WebCrypto API is not supported in environment', async () => {
    const origCrypto = window.crypto;
    try {
      Object.defineProperty(window, 'crypto', {
        value: undefined,
        configurable: true,
        writable: true,
      });
      Object.defineProperty(globalThis, 'crypto', {
        value: undefined,
        configurable: true,
        writable: true,
      });
      if (typeof self !== 'undefined') {
        Object.defineProperty(self, 'crypto', {
          value: undefined,
          configurable: true,
          writable: true,
        });
      }

      await expect(encrypt('test', secret)).rejects.toThrow(
        'WebCrypto API is not supported in this environment',
      );
      await expect(decrypt('dGVzdA==', secret)).rejects.toThrow(
        'WebCrypto API is not supported in this environment',
      );
    } finally {
      Object.defineProperty(window, 'crypto', {
        value: origCrypto,
        configurable: true,
        writable: true,
      });
      Object.defineProperty(globalThis, 'crypto', {
        value: origCrypto,
        configurable: true,
        writable: true,
      });
      if (typeof self !== 'undefined') {
        Object.defineProperty(self, 'crypto', {
          value: origCrypto,
          configurable: true,
          writable: true,
        });
      }
    }
  });

  it('should encrypt and decrypt payloads larger than 100 KB without stack overflow', async () => {
    const largeText = 'A'.repeat(120_000);
    const cipherText = await encrypt(largeText, secret);
    const decrypted = await decrypt(cipherText, secret);
    expect(decrypted.length).toBe(120_000);
    expect(decrypted).toBe(largeText);
  });
});
