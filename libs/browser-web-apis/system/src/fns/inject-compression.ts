import { DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import type { CompressionFormat } from '../services/compression.service';
import {
  getCompressionGlobals,
  hasCompressionStreamsApi,
  runTransformStream,
} from '../utils/compression-stream.internal';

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

    const globals = getCompressionGlobals();
    const supported = isBrowser && hasCompressionStreamsApi(globals);

    const isSupported = signal<boolean>(supported);
    const busy = signal<boolean>(false);
    const error = signal<string | null>(null);
    let disposed = false;

    destroyRef.onDestroy(() => {
      disposed = true;
    });

    const runOperation = async (
      ctorKey: 'CompressionStream' | 'DecompressionStream',
      fallbackError: string,
      data: Uint8Array | ArrayBuffer,
      format: CompressionFormat = 'gzip',
    ): Promise<Uint8Array> => {
      const StreamCtor = globals[ctorKey];
      if (!supported || !StreamCtor) {
        const message = 'Compression Streams API not supported in this browser';
        if (!disposed) error.set(message);
        throw new Error(message);
      }
      if (!disposed) {
        busy.set(true);
        error.set(null);
      }
      try {
        const stream = new StreamCtor(format);
        return await runTransformStream(data, stream);
      } catch (err) {
        if (!disposed) {
          error.set(err instanceof Error ? err.message : fallbackError);
        }
        throw err;
      } finally {
        if (!disposed) busy.set(false);
      }
    };

    const compress = (
      data: Uint8Array | ArrayBuffer,
      format: CompressionFormat = 'gzip',
    ): Promise<Uint8Array> => runOperation('CompressionStream', 'Compression failed', data, format);

    const decompress = (
      data: Uint8Array | ArrayBuffer,
      format: CompressionFormat = 'gzip',
    ): Promise<Uint8Array> =>
      runOperation('DecompressionStream', 'Decompression failed', data, format);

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
