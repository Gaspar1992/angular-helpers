import { DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import type { CompressionFormat } from '../services/compression.service';

interface CompressionStreamCtor {
  new (format: CompressionFormat): GenericTransformStream;
}

interface DecompressionStreamCtor {
  new (format: CompressionFormat): GenericTransformStream;
}

interface GlobalWithCompression {
  CompressionStream?: CompressionStreamCtor;
  DecompressionStream?: DecompressionStreamCtor;
}

export interface CompressionRef {
  /** True when `CompressionStream` and `DecompressionStream` are available. */
  readonly isSupported: Signal<boolean>;
  /** True while a compress/decompress operation is in flight. */
  readonly busy: Signal<boolean>;
  /** Last error message from a failed compress/decompress operation, or `null`. */
  readonly error: Signal<string | null>;
  compress(data: Uint8Array | ArrayBuffer, format?: CompressionFormat): Promise<Uint8Array>;
  decompress(data: Uint8Array | ArrayBuffer, format?: CompressionFormat): Promise<Uint8Array>;
  compressString(value: string, format?: CompressionFormat): Promise<Uint8Array>;
  decompressString(data: Uint8Array | ArrayBuffer, format?: CompressionFormat): Promise<string>;
}

async function runTransformStream(
  data: Uint8Array | ArrayBuffer,
  stream: GenericTransformStream,
): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  const writePromise = writer.write(data instanceof Uint8Array ? data : new Uint8Array(data));
  const closePromise = writer.close();

  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = value as Uint8Array;
    chunks.push(chunk);
    total += chunk.byteLength;
  }
  await writePromise;
  await closePromise;

  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

/**
 * Signal-first injection primitive for the Compression Streams API
 * (`CompressionStream` / `DecompressionStream`).
 * SSR-safe: reports `isSupported() === false` on the server.
 */
export function injectCompression(options?: InjectorOptions): CompressionRef {
  return assertInjector(injectCompression, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const destroyRef = inject(DestroyRef);
    const isBrowser = isPlatformBrowser(platformId);

    const g = globalThis as unknown as GlobalWithCompression;
    const supported =
      isBrowser &&
      typeof g.CompressionStream === 'function' &&
      typeof g.DecompressionStream === 'function';

    const isSupported = signal<boolean>(supported);
    const busy = signal<boolean>(false);
    const error = signal<string | null>(null);
    let disposed = false;

    destroyRef.onDestroy(() => {
      disposed = true;
    });

    const compress = async (
      data: Uint8Array | ArrayBuffer,
      format: CompressionFormat = 'gzip',
    ): Promise<Uint8Array> => {
      if (!supported || !g.CompressionStream) {
        const message = 'Compression Streams API not supported in this browser';
        if (!disposed) error.set(message);
        throw new Error(message);
      }
      if (!disposed) {
        busy.set(true);
        error.set(null);
      }
      try {
        const stream = new g.CompressionStream(format);
        return await runTransformStream(data, stream);
      } catch (err) {
        if (!disposed) {
          error.set(err instanceof Error ? err.message : 'Compression failed');
        }
        throw err;
      } finally {
        if (!disposed) busy.set(false);
      }
    };

    const decompress = async (
      data: Uint8Array | ArrayBuffer,
      format: CompressionFormat = 'gzip',
    ): Promise<Uint8Array> => {
      if (!supported || !g.DecompressionStream) {
        const message = 'Compression Streams API not supported in this browser';
        if (!disposed) error.set(message);
        throw new Error(message);
      }
      if (!disposed) {
        busy.set(true);
        error.set(null);
      }
      try {
        const stream = new g.DecompressionStream(format);
        return await runTransformStream(data, stream);
      } catch (err) {
        if (!disposed) {
          error.set(err instanceof Error ? err.message : 'Decompression failed');
        }
        throw err;
      } finally {
        if (!disposed) busy.set(false);
      }
    };

    const compressString = async (
      value: string,
      format: CompressionFormat = 'gzip',
    ): Promise<Uint8Array> => compress(new TextEncoder().encode(value), format);

    const decompressString = async (
      data: Uint8Array | ArrayBuffer,
      format: CompressionFormat = 'gzip',
    ): Promise<string> => {
      const bytes = await decompress(data, format);
      return new TextDecoder().decode(bytes);
    };

    return {
      isSupported: isSupported.asReadonly(),
      busy: busy.asReadonly(),
      error: error.asReadonly(),
      compress,
      decompress,
      compressString,
      decompressString,
    };
  });
}
