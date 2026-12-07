import { bench, describe } from 'vitest';
import { base64ToBytes, bufferToHex, bytesToBase64, hexToBytes } from './binary';
import { detectTransferables } from './transferables';

const nestedPojo = {
  id: 'usr-1',
  prefs: { theme: 'dark', tags: ['a', 'b', 'c'], nested: { count: 42 } },
};

const nestedWithBuffer = {
  id: 'bin-1',
  meta: { size: 1024 },
  payload: new ArrayBuffer(1024),
};

const bytes1k = new Uint8Array(1024).fill(0xab);
const bytes64k = new Uint8Array(65536).fill(0xcd);

describe('core/utils benchmarks', () => {
  bench('detectTransferables: nested POJO (no transferables)', () => {
    detectTransferables(nestedPojo);
  });

  bench('detectTransferables: nested object with 1KB ArrayBuffer', () => {
    detectTransferables(nestedWithBuffer);
  });

  bench('bytesToBase64 + base64ToBytes: 1KB round-trip', () => {
    const encoded = bytesToBase64(bytes1k);
    base64ToBytes(encoded);
  });

  bench('bytesToBase64 + base64ToBytes: 64KB round-trip', () => {
    const encoded = bytesToBase64(bytes64k);
    base64ToBytes(encoded);
  });

  bench('bufferToHex + hexToBytes: 1KB round-trip', () => {
    const hex = bufferToHex(bytes1k);
    hexToBytes(hex);
  });
});
