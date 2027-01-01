import type { CompressionFormat } from '../services/compression.service';

export interface CompressionStreamCtor {
  new (format: CompressionFormat): GenericTransformStream;
}

export interface DecompressionStreamCtor {
  new (format: CompressionFormat): GenericTransformStream;
}

export interface GlobalWithCompression {
  CompressionStream?: CompressionStreamCtor;
  DecompressionStream?: DecompressionStreamCtor;
}

export function getCompressionGlobals(): GlobalWithCompression {
  return globalThis as unknown as GlobalWithCompression;
}

export function hasCompressionStreamsApi(
  globals: GlobalWithCompression = getCompressionGlobals(),
): boolean {
  return (
    typeof globals.CompressionStream === 'function' &&
    typeof globals.DecompressionStream === 'function'
  );
}

export async function runTransformStream(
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
