import type { SerializableResponse } from './worker-interceptor.types';

/**
 * Returns true if the body is a single-use stream (native `ReadableStream` or
 * polyfilled stream port wrapper) that cannot be safely cloned or replayed
 * across multiple cache hits.
 */
export function isNonCacheableStreamBody(body: unknown): boolean {
  if (typeof ReadableStream !== 'undefined' && body instanceof ReadableStream) {
    return true;
  }
  return typeof body === 'object' && body !== null && '__isStreamPolyfillPort' in body;
}

function cloneArrayBufferView(view: ArrayBufferView): ArrayBufferView {
  const copiedBuffer = new ArrayBuffer(view.byteLength);
  new Uint8Array(copiedBuffer).set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
  if (view instanceof DataView) {
    return new DataView(copiedBuffer);
  }
  const TypedArrayCtor = view.constructor as new (buffer: ArrayBuffer) => ArrayBufferView;
  return new TypedArrayCtor(copiedBuffer);
}

function cloneTransferableLeaf(value: unknown): unknown {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (typeof ArrayBuffer !== 'undefined') {
    if (value instanceof ArrayBuffer) {
      return value.slice(0);
    }
    if (ArrayBuffer.isView(value)) {
      return cloneArrayBufferView(value);
    }
  }
  return value;
}

function cloneResponseBody(body: unknown): unknown {
  if (body === null || body === undefined || typeof body !== 'object') {
    return body;
  }

  const clonedLeaf = cloneTransferableLeaf(body);
  if (clonedLeaf !== body) {
    return clonedLeaf;
  }

  if (Array.isArray(body)) {
    let cloned: unknown[] | null = null;
    for (let i = 0; i < body.length; i++) {
      const item = body[i];
      const clonedItem = cloneTransferableLeaf(item);
      if (clonedItem !== item) {
        if (cloned === null) {
          cloned = body.slice();
        }
        cloned[i] = clonedItem;
      }
    }
    return cloned ?? body;
  }

  const proto = Object.getPrototypeOf(body);
  if (proto === Object.prototype || proto === null) {
    const record = body as Record<string, unknown>;
    let cloned: Record<string, unknown> | null = null;
    for (const key of Object.keys(record)) {
      const value = record[key];
      const clonedValue = cloneTransferableLeaf(value);
      if (clonedValue !== value) {
        if (cloned === null) {
          cloned =
            proto === null
              ? (Object.assign(Object.create(null), record) as Record<string, unknown>)
              : { ...record };
        }
        cloned[key] = clonedValue;
      }
    }
    return cloned ?? body;
  }

  return body;
}

function cloneHeaders(headers: Record<string, string[]>): Record<string, string[]> {
  if (!headers || typeof headers !== 'object') {
    return headers;
  }
  const cloned: Record<string, string[]> = {};
  for (const [key, values] of Object.entries(headers)) {
    cloned[key] = Array.isArray(values) ? values.slice() : values;
  }
  return cloned;
}

/**
 * Clones a `SerializableResponse` envelope and any transferable `ArrayBuffer` /
 * `ArrayBufferView` payloads (at the root or one level deep in plain objects/arrays)
 * so cached or deduplicated responses cannot be detached or mutated by `postMessage`
 * transfers or concurrent callers. Immutable string bodies are preserved by reference.
 */
export function cloneSerializableResponse(response: SerializableResponse): SerializableResponse {
  return {
    ...response,
    headers: cloneHeaders(response.headers),
    body: cloneResponseBody(response.body),
  };
}
