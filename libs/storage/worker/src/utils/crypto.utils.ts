import { base64ToBytes, bytesToBase64 } from '@angular-helpers/core/utils';

export const LEGACY_ENCRYPTION_SALT = new Uint8Array([
  7, 21, 14, 9, 3, 18, 5, 12, 1, 20, 16, 2, 8, 15, 6, 11,
]);
const V2_PREFIX = 'v2:';
const V3_PREFIX = 'v3:';
const SALT_BYTE_LENGTH = 16;
const IV_BYTE_LENGTH = 12;
const GCM_TAG_BYTE_LENGTH = 16;
const V3_HEADER_BYTE_LENGTH = SALT_BYTE_LENGTH * 2 + IV_BYTE_LENGTH;
const V3_MIN_BYTE_LENGTH = V3_HEADER_BYTE_LENGTH + GCM_TAG_BYTE_LENGTH;
const MASTER_KEY_BIT_LENGTH = 256;
export const PBKDF2_ITERATIONS = 600_000;
const LEGACY_PBKDF2_ITERATIONS = 100_000;
const MAX_KEY_CACHE_SIZE = 64;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();
const HKDF_INFO = textEncoder.encode('ah-storage-v3');

const keyCache = new Map<string, Promise<CryptoKey>>();
const masterKeyCache = new Map<string, Promise<CryptoKey>>();
const sessionMasterSaltCache = new Map<string, Uint8Array>();

function getLruEntry<T>(cache: Map<string, T>, key: string): T | undefined {
  const value = cache.get(key);
  if (value !== undefined) {
    cache.delete(key);
    cache.set(key, value);
  }
  return value;
}

function setLruEntry<T>(cache: Map<string, T>, key: string, value: T, maxSize: number): void {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= maxSize) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    }
  }
  cache.set(key, value);
}

function getCrypto(): Crypto | null {
  if (typeof crypto !== 'undefined') return crypto;
  if (typeof window !== 'undefined' && window.crypto) return window.crypto;
  if (typeof self !== 'undefined' && self.crypto) return self.crypto;
  return null;
}

async function computeCacheKey(
  cryptoContext: Crypto,
  password: string,
  salt?: Uint8Array,
): Promise<string> {
  const pwBytes = textEncoder.encode(password);
  let input: Uint8Array<ArrayBuffer>;
  if (salt && salt.length > 0) {
    input = new Uint8Array(pwBytes.length + salt.length);
    input.set(pwBytes, 0);
    input.set(salt, pwBytes.length);
  } else {
    input = pwBytes as Uint8Array<ArrayBuffer>;
  }
  const digest = await cryptoContext.subtle.digest('SHA-256', input);
  return bytesToBase64(digest);
}

async function getSessionMasterSalt(cryptoContext: Crypto, password: string): Promise<Uint8Array> {
  const secretHash = await computeCacheKey(cryptoContext, password);
  const cached = getLruEntry(sessionMasterSaltCache, secretHash);
  if (cached) {
    return cached;
  }

  const masterSalt = cryptoContext.getRandomValues(new Uint8Array(SALT_BYTE_LENGTH));
  setLruEntry(sessionMasterSaltCache, secretHash, masterSalt, MAX_KEY_CACHE_SIZE);
  return masterSalt;
}

async function deriveMasterKey(
  cryptoContext: Crypto,
  password: string,
  masterSalt: Uint8Array,
): Promise<CryptoKey> {
  const keyMaterial = await cryptoContext.subtle.importKey(
    'raw',
    textEncoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );

  const masterBits = await cryptoContext.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: masterSalt as Uint8Array<ArrayBuffer>,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    MASTER_KEY_BIT_LENGTH,
  );

  return cryptoContext.subtle.importKey('raw', masterBits, 'HKDF', false, ['deriveKey']);
}

async function getMasterKey(
  cryptoContext: Crypto,
  password: string,
  masterSalt: Uint8Array,
): Promise<CryptoKey> {
  const cacheKey = await computeCacheKey(cryptoContext, password, masterSalt);
  const cached = getLruEntry(masterKeyCache, cacheKey);
  if (cached) {
    return cached;
  }

  const keyPromise = deriveMasterKey(cryptoContext, password, masterSalt).catch((err) => {
    masterKeyCache.delete(cacheKey);
    throw err;
  });

  setLruEntry(masterKeyCache, cacheKey, keyPromise, MAX_KEY_CACHE_SIZE);
  return keyPromise;
}

async function deriveMessageKey(
  cryptoContext: Crypto,
  masterKey: CryptoKey,
  msgSalt: Uint8Array,
  usages: KeyUsage[],
): Promise<CryptoKey> {
  return cryptoContext.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: msgSalt as Uint8Array<ArrayBuffer>,
      info: HKDF_INFO as Uint8Array<ArrayBuffer>,
    },
    masterKey,
    { name: 'AES-GCM', length: 256 },
    false,
    usages,
  );
}

async function deriveCryptoKey(
  cryptoContext: Crypto,
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<CryptoKey> {
  const keyMaterial = await cryptoContext.subtle.importKey(
    'raw',
    textEncoder.encode(password),
    'PBKDF2',
    false,
    ['deriveKey'],
  );

  return cryptoContext.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as Uint8Array<ArrayBuffer>,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function getCryptoKey(
  password: string,
  salt: Uint8Array = LEGACY_ENCRYPTION_SALT,
  useCache = true,
  iterations = PBKDF2_ITERATIONS,
): Promise<CryptoKey> {
  const cryptoContext = getCrypto();
  if (!cryptoContext) {
    throw new Error('WebCrypto API is not supported in this environment');
  }

  if (!useCache) {
    return deriveCryptoKey(cryptoContext, password, salt, iterations);
  }

  const cacheKey = `${iterations}:${await computeCacheKey(cryptoContext, password, salt)}`;
  const cached = getLruEntry(keyCache, cacheKey);
  if (cached) {
    return cached;
  }

  const keyPromise = deriveCryptoKey(cryptoContext, password, salt, iterations).catch((err) => {
    keyCache.delete(cacheKey);
    throw err;
  });

  setLruEntry(keyCache, cacheKey, keyPromise, MAX_KEY_CACHE_SIZE);
  return keyPromise;
}

/**
 * Encrypts text using AES-GCM with a per-message HKDF-SHA256 key derived from
 * a cached 600,000-iteration PBKDF2 session master key (`v3:` format).
 */
export async function encrypt(text: string, secret: string): Promise<string> {
  const cryptoContext = getCrypto();
  if (!cryptoContext) {
    throw new Error('WebCrypto API is not supported in this environment');
  }

  const masterSalt = await getSessionMasterSalt(cryptoContext, secret);
  const masterKey = await getMasterKey(cryptoContext, secret, masterSalt);
  const msgSalt = cryptoContext.getRandomValues(new Uint8Array(SALT_BYTE_LENGTH));
  const iv = cryptoContext.getRandomValues(new Uint8Array(IV_BYTE_LENGTH));
  const key = await deriveMessageKey(cryptoContext, masterKey, msgSalt, ['encrypt']);

  const encrypted = await cryptoContext.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    textEncoder.encode(text),
  );

  const cipherBytes = new Uint8Array(encrypted);
  const combined = new Uint8Array(V3_HEADER_BYTE_LENGTH + cipherBytes.length);
  combined.set(masterSalt, 0);
  combined.set(msgSalt, SALT_BYTE_LENGTH);
  combined.set(iv, SALT_BYTE_LENGTH * 2);
  combined.set(cipherBytes, V3_HEADER_BYTE_LENGTH);

  return `${V3_PREFIX}${bytesToBase64(combined)}`;
}

/**
 * Decrypts text using AES-GCM.
 * Supports `v3:` HKDF-derived per-message keys, `v2:` per-message PBKDF2 salted ciphertexts,
 * and legacy unprefixed ciphertexts.
 */
export async function decrypt(encoded: string, secret: string): Promise<string> {
  const cryptoContext = getCrypto();
  if (!cryptoContext) {
    throw new Error('WebCrypto API is not supported in this environment');
  }

  if (encoded.startsWith(V3_PREFIX)) {
    const bytes = base64ToBytes(encoded.slice(V3_PREFIX.length));
    if (bytes.length < V3_MIN_BYTE_LENGTH) {
      throw new Error('Invalid or truncated v3 ciphertext payload');
    }

    const masterSalt = bytes.slice(0, SALT_BYTE_LENGTH);
    const msgSalt = bytes.slice(SALT_BYTE_LENGTH, SALT_BYTE_LENGTH * 2);
    const iv = bytes.slice(SALT_BYTE_LENGTH * 2, V3_HEADER_BYTE_LENGTH);
    const ciphertext = bytes.slice(V3_HEADER_BYTE_LENGTH);

    const masterKey = await getMasterKey(cryptoContext, secret, masterSalt);
    const key = await deriveMessageKey(cryptoContext, masterKey, msgSalt, ['decrypt']);
    const decrypted = await cryptoContext.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as Uint8Array<ArrayBuffer> },
      key,
      ciphertext as Uint8Array<ArrayBuffer>,
    );
    return textDecoder.decode(decrypted);
  }

  let salt: Uint8Array;
  let iv: Uint8Array;
  let ciphertext: Uint8Array;
  let iterations = PBKDF2_ITERATIONS;

  if (encoded.startsWith(V2_PREFIX)) {
    const bytes = base64ToBytes(encoded.slice(V2_PREFIX.length));
    salt = bytes.slice(0, SALT_BYTE_LENGTH);
    iv = bytes.slice(SALT_BYTE_LENGTH, SALT_BYTE_LENGTH + IV_BYTE_LENGTH);
    ciphertext = bytes.slice(SALT_BYTE_LENGTH + IV_BYTE_LENGTH);
  } else {
    const bytes = base64ToBytes(encoded);
    salt = LEGACY_ENCRYPTION_SALT;
    iv = bytes.slice(0, IV_BYTE_LENGTH);
    ciphertext = bytes.slice(IV_BYTE_LENGTH);
    iterations = LEGACY_PBKDF2_ITERATIONS;
  }

  const key = await getCryptoKey(secret, salt, true, iterations);
  const decrypted = await cryptoContext.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as Uint8Array<ArrayBuffer> },
    key,
    ciphertext as Uint8Array<ArrayBuffer>,
  );
  return textDecoder.decode(decrypted);
}
