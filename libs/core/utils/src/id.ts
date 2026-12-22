/**
 * Pure, worker-safe ID generation utility.
 * Zero Angular runtime dependencies so it can be safely imported in Web Workers and main thread alike.
 */

import { bufferToHex } from './binary';

let fallbackCounter = 0;

/**
 * Generates a unique identifier string using Web Crypto when available:
 * 1. `globalThis.crypto.randomUUID()`
 * 2. 16 random bytes encoded as a 32-character lowercase hex string via `globalThis.crypto.getRandomValues()`
 * 3. A monotonic counter + timestamp fallback (`${prefix}-${counter}-${Date.now()}`)
 */
export function generateId(prefix = 'id'): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    return bufferToHex(globalThis.crypto.getRandomValues(new Uint8Array(16)));
  }
  return `${prefix}-${++fallbackCounter}-${Date.now()}`;
}
