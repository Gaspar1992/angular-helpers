import { base64ToBytes, bytesToBase64 } from '@angular-helpers/core/utils';
import type {
  StorageCompressionFormat,
  StorageCompressionOptions,
  StorageCompressionStrategy,
} from '../interfaces/storage-options.types';

export const STORAGE_COMPRESSION_PREFIX = '__ah_cmp_v1__:' as const;
const DEFAULT_COMPRESSION_FORMAT: StorageCompressionFormat = 'gzip';
const DEFAULT_MIN_BYTES = 1024;
const VALID_FORMATS: ReadonlySet<string> = new Set<StorageCompressionFormat>([
  'gzip',
  'deflate',
  'deflate-raw',
]);

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function hasCompressionStream(): boolean {
  return typeof CompressionStream === 'function';
}

function hasDecompressionStream(): boolean {
  return typeof DecompressionStream === 'function';
}

async function transformWithStream(
  input: Uint8Array,
  stream: CompressionStream | DecompressionStream,
): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  const writePromise = writer
    .write(input as Uint8Array<ArrayBuffer>)
    .then(() => writer.close())
    .catch((err: unknown) => {
      throw err;
    });
  // Prevent unhandled rejection if reader fails before writePromise is awaited
  writePromise.catch(() => {});

  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let totalLength = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (value) {
        chunks.push(value);
        totalLength += value.byteLength;
      }
    }
  } finally {
    reader.releaseLock();
  }

  await writePromise;

  const output = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

/**
 * Returns `true` when `value` carries the versioned storage compression prefix.
 */
export function isCompressedPayload(value: string): boolean {
  return value.startsWith(STORAGE_COMPRESSION_PREFIX);
}

/**
 * Creates a zero-dependency `StorageCompressionStrategy` backed by browser-native
 * `CompressionStream` and `DecompressionStream`.
 *
 * Falls back cleanly to storing uncompressed payloads when `CompressionStream` is unavailable
 * (e.g. SSR or older runtimes) or when payloads are smaller than `minBytes`.
 * Uncompressed legacy entries pass through untouched on `decompress()`.
 */
export function createCompressionStrategy(
  options?: StorageCompressionOptions,
): StorageCompressionStrategy {
  const format: StorageCompressionFormat = options?.format ?? DEFAULT_COMPRESSION_FORMAT;
  const minBytes = options?.minBytes ?? DEFAULT_MIN_BYTES;

  return {
    async compress(text: string): Promise<string> {
      if (!hasCompressionStream()) {
        return text;
      }

      const encoded = textEncoder.encode(text);
      if (encoded.byteLength < minBytes) {
        return text;
      }

      const compressed = await transformWithStream(encoded, new CompressionStream(format));
      return `${STORAGE_COMPRESSION_PREFIX}${format}:${bytesToBase64(compressed)}`;
    },

    async decompress(text: string): Promise<string> {
      if (!isCompressedPayload(text)) {
        return text;
      }

      const remainder = text.slice(STORAGE_COMPRESSION_PREFIX.length);
      const separatorIndex = remainder.indexOf(':');
      if (separatorIndex <= 0) {
        throw new Error('[StorageCompression] Malformed compressed payload header.');
      }

      const payloadFormat = remainder.slice(0, separatorIndex);
      if (!VALID_FORMATS.has(payloadFormat)) {
        throw new Error(`[StorageCompression] Unsupported compression format "${payloadFormat}".`);
      }

      if (!hasDecompressionStream()) {
        throw new Error(
          '[StorageCompression] DecompressionStream API is not available in this environment.',
        );
      }

      const base64Body = remainder.slice(separatorIndex + 1);
      const compressedBytes = base64ToBytes(base64Body);
      const decompressed = await transformWithStream(
        compressedBytes,
        new DecompressionStream(payloadFormat as StorageCompressionFormat),
      );
      return textDecoder.decode(decompressed);
    },
  };
}
