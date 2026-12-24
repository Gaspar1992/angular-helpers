import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { bufferToHex, hexToBytes, toArrayBuffer } from '@angular-helpers/core/utils';

export type HashAlgorithm = 'SHA-1' | 'SHA-256' | 'SHA-384' | 'SHA-512';

export type HmacAlgorithm = 'HMAC-SHA-256' | 'HMAC-SHA-384' | 'HMAC-SHA-512';

export type AesKeyLength = 128 | 192 | 256;

export interface AesEncryptResult {
  ciphertext: ArrayBuffer;
  iv: Uint8Array;
}

@Injectable()
export class WebCryptoService {
  private readonly platformId = inject(PLATFORM_ID);

  /** Returns true when the Web Crypto SubtleCrypto API is available in the current environment. */
  isSupported(): boolean {
    return isPlatformBrowser(this.platformId) && 'crypto' in window && 'subtle' in crypto;
  }

  private get subtle(): SubtleCrypto {
    if (!this.isSupported()) {
      throw new Error('Web Crypto API not supported in this environment');
    }
    return crypto.subtle;
  }

  private ensureSecureContext(): void {
    if (!this.isSupported()) {
      throw new Error('Web Crypto API not supported in this environment');
    }
    if (!window.isSecureContext) {
      throw new Error('Web Crypto API requires a secure context (HTTPS)');
    }
  }

  /** Computes a hex-encoded cryptographic digest of a string or ArrayBuffer using the specified hash algorithm (default SHA-256). */
  async hash(data: string | ArrayBuffer, algorithm: HashAlgorithm = 'SHA-256'): Promise<string> {
    this.ensureSecureContext();

    const hashBuffer = await this.subtle.digest(algorithm, toArrayBuffer(data));
    return bufferToHex(hashBuffer);
  }

  /** Generates a new AES-GCM CryptoKey with the specified key length (default 256 bits). */
  async generateAesKey(length: AesKeyLength = 256): Promise<CryptoKey> {
    this.ensureSecureContext();
    return this.subtle.generateKey({ name: 'AES-GCM', length }, true, ['encrypt', 'decrypt']);
  }

  /** Encrypts a string or ArrayBuffer using AES-GCM with a freshly generated random IV. */
  async encryptAes(key: CryptoKey, data: string | ArrayBuffer): Promise<AesEncryptResult> {
    this.ensureSecureContext();

    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await this.subtle.encrypt({ name: 'AES-GCM', iv }, key, toArrayBuffer(data));

    return { ciphertext, iv };
  }

  /** Decrypts an AES-GCM ciphertext ArrayBuffer with the given key and IV back to a UTF-8 string. */
  async decryptAes(
    key: CryptoKey,
    ciphertext: ArrayBuffer,
    iv: Uint8Array<ArrayBuffer>,
  ): Promise<string> {
    this.ensureSecureContext();
    const decrypted = await this.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
    return new TextDecoder().decode(decrypted);
  }

  /** Exports a CryptoKey in JSON Web Key (JWK) format. */
  async exportKey(key: CryptoKey): Promise<JsonWebKey> {
    this.ensureSecureContext();
    return this.subtle.exportKey('jwk', key);
  }

  /** Imports a JSON Web Key (JWK) as an AES-GCM CryptoKey for encryption and decryption. */
  async importAesKey(jwk: JsonWebKey): Promise<CryptoKey> {
    this.ensureSecureContext();
    return this.subtle.importKey('jwk', jwk, { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
  }

  /** Fills and returns a cryptographically secure random Uint8Array of the requested byte length. */
  generateRandomBytes(length: number): Uint8Array {
    if (!this.isSupported()) {
      throw new Error('Web Crypto API not supported');
    }
    return crypto.getRandomValues(new Uint8Array(length));
  }

  /** Generates a cryptographically strong RFC 4122 version 4 UUID string. */
  randomUUID(): string {
    if (!this.isSupported()) {
      throw new Error('Web Crypto API not supported');
    }
    return crypto.randomUUID();
  }

  /** Generates an HMAC CryptoKey for signing and verifying messages with the specified hash algorithm. */
  async generateHmacKey(algorithm: HmacAlgorithm = 'HMAC-SHA-256'): Promise<CryptoKey> {
    this.ensureSecureContext();
    return this.subtle.generateKey(
      { name: 'HMAC', hash: { name: this.hmacHashName(algorithm) } },
      true,
      ['sign', 'verify'],
    );
  }

  /**
   * Signs data with an HMAC key. Returns a hex-encoded signature.
   */
  async sign(key: CryptoKey, data: string | ArrayBuffer): Promise<string> {
    this.ensureSecureContext();
    const signature = await this.subtle.sign('HMAC', key, toArrayBuffer(data));
    return bufferToHex(signature);
  }

  /**
   * Verifies an HMAC signature (hex-encoded). Returns false for malformed input — never throws.
   */
  async verify(key: CryptoKey, data: string | ArrayBuffer, signature: string): Promise<boolean> {
    this.ensureSecureContext();

    let sigBytes: Uint8Array<ArrayBuffer>;
    try {
      sigBytes = hexToBytes(signature);
    } catch {
      return false;
    }

    try {
      return await this.subtle.verify('HMAC', key, sigBytes, toArrayBuffer(data));
    } catch {
      return false;
    }
  }

  /** Imports a JSON Web Key (JWK) as an HMAC CryptoKey for signing and verifying messages. */
  async importHmacKey(
    jwk: JsonWebKey,
    algorithm: HmacAlgorithm = 'HMAC-SHA-256',
  ): Promise<CryptoKey> {
    this.ensureSecureContext();
    return this.subtle.importKey(
      'jwk',
      jwk,
      { name: 'HMAC', hash: { name: this.hmacHashName(algorithm) } },
      true,
      ['sign', 'verify'],
    );
  }

  private hmacHashName(algorithm: HmacAlgorithm): string {
    return algorithm.replace('HMAC-', '');
  }
}
