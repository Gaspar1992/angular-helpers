import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateId } from './id';

describe('generateId', () => {
  const originalCryptoDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalCryptoDescriptor) {
      Object.defineProperty(globalThis, 'crypto', originalCryptoDescriptor);
    }
  });

  it('uses globalThis.crypto.randomUUID when available', () => {
    const expected = '123e4567-e89b-12d3-a456-426614174000';
    const spy = vi.spyOn(globalThis.crypto, 'randomUUID').mockReturnValue(expected);

    expect(generateId()).toBe(expected);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('falls back to 32-character lowercase hex via crypto.getRandomValues when randomUUID is missing', () => {
    const getRandomValues = vi.fn((arr: Uint8Array) => {
      for (let i = 0; i < arr.length; i++) {
        arr[i] = i;
      }
      return arr;
    });

    Object.defineProperty(globalThis, 'crypto', {
      value: { getRandomValues },
      configurable: true,
      writable: true,
    });

    const id = generateId();
    expect(id).toBe('000102030405060708090a0b0c0d0e0f');
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(getRandomValues).toHaveBeenCalledTimes(1);
  });

  it('falls back to monotonic counter and timestamp when globalThis.crypto is undefined', () => {
    Object.defineProperty(globalThis, 'crypto', {
      value: undefined,
      configurable: true,
      writable: true,
    });

    const first = generateId();
    const second = generateId('req');

    expect(first).toMatch(/^id-\d+-\d+$/);
    expect(second).toMatch(/^req-\d+-\d+$/);
    expect(first).not.toBe(second);
  });
});
