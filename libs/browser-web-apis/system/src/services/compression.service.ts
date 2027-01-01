import { Injectable } from '@angular/core';
import { BrowserApiBaseService } from '@angular-helpers/browser-web-apis/common';
import {
  getCompressionGlobals,
  hasCompressionStreamsApi,
  runTransformStream,
} from '../utils/compression-stream.internal';

export type CompressionFormat = 'gzip' | 'deflate' | 'deflate-raw';

/**
 * Service wrapping `CompressionStream` and `DecompressionStream`.
 *
 * ```ts
 * const cmp = inject(CompressionService);
 * const compressed = await cmp.compress(jsonBytes, 'gzip');
 * const original = await cmp.decompress(compressed, 'gzip');
 * ```
 */
@Injectable()
export class CompressionService extends BrowserApiBaseService {
  protected override getApiName(): string {
    return 'compression-streams';
  }

  /** Returns true when CompressionStream and DecompressionStream are available in the browser. */
  override isSupported(): boolean {
    return this.isBrowserEnvironment() && hasCompressionStreamsApi();
  }

  /** Compress a `Uint8Array`/`ArrayBuffer` using the given format. */
  async compress(
    data: Uint8Array | ArrayBuffer,
    format: CompressionFormat = 'gzip',
  ): Promise<Uint8Array> {
    this.ensureSupported();
    const g = getCompressionGlobals();
    const stream = new g.CompressionStream!(format);
    return runTransformStream(data, stream);
  }

  /** Decompress a `Uint8Array`/`ArrayBuffer` using the given format. */
  async decompress(
    data: Uint8Array | ArrayBuffer,
    format: CompressionFormat = 'gzip',
  ): Promise<Uint8Array> {
    this.ensureSupported();
    const g = getCompressionGlobals();
    const stream = new g.DecompressionStream!(format);
    return runTransformStream(data, stream);
  }

  /** Convenience: compress a UTF-8 string and return the compressed bytes. */
  async compressString(value: string, format: CompressionFormat = 'gzip'): Promise<Uint8Array> {
    return this.compress(new TextEncoder().encode(value), format);
  }

  /** Convenience: decompress bytes into a UTF-8 string. */
  async decompressString(
    data: Uint8Array | ArrayBuffer,
    format: CompressionFormat = 'gzip',
  ): Promise<string> {
    const bytes = await this.decompress(data, format);
    return new TextDecoder().decode(bytes);
  }

  protected override ensureSupported(): void {
    super.ensureSupported();
    if (!this.isSupported()) {
      throw this.createError(
        'Compression Streams API not supported in this browser',
        undefined,
        'NOT_SUPPORTED',
      );
    }
  }
}
