import { bufferToHex, toArrayBuffer } from '@angular-helpers/core/utils';
import { buildCanonicalRequestUrl } from './canonical-request-url';
import type {
  HmacInterceptorConfig,
  SerializableRequest,
  WorkerInterceptorFn,
} from './worker-interceptor.types';

const textEncoder = new TextEncoder();

interface SerializedFormDataEntryLike {
  readonly name: string;
  readonly value: string | Blob;
  readonly filename?: string;
}

interface SerializedFormDataBodyLike {
  readonly __workerHttpBodyType: 'form-data';
  readonly entries: readonly SerializedFormDataEntryLike[];
}

interface SerializedUrlSearchParamsBodyLike {
  readonly __workerHttpBodyType: 'url-search-params';
  readonly value: string;
}

function isSerializedFormDataBody(body: unknown): body is SerializedFormDataBodyLike {
  return (
    typeof body === 'object' &&
    body !== null &&
    (body as { __workerHttpBodyType?: unknown }).__workerHttpBodyType === 'form-data' &&
    Array.isArray((body as { entries?: unknown }).entries)
  );
}

function isSerializedUrlSearchParamsBody(body: unknown): body is SerializedUrlSearchParamsBodyLike {
  return (
    typeof body === 'object' &&
    body !== null &&
    (body as { __workerHttpBodyType?: unknown }).__workerHttpBodyType === 'url-search-params' &&
    typeof (body as { value?: unknown }).value === 'string'
  );
}

function concatBytes(chunks: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  let totalLength = 0;
  for (const chunk of chunks) {
    totalLength += chunk.byteLength;
  }
  const result = new Uint8Array(new ArrayBuffer(totalLength));
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

async function encodeFormDataEntries(
  entries: readonly SerializedFormDataEntryLike[],
): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Uint8Array[] = [textEncoder.encode(`form-data:${entries.length}:`)];

  for (const entry of entries) {
    if (typeof Blob !== 'undefined' && entry.value instanceof Blob) {
      const bytes = new Uint8Array(await entry.value.arrayBuffer());
      const filename =
        entry.filename ??
        (typeof File !== 'undefined' && entry.value instanceof File ? entry.value.name : null);
      const meta = JSON.stringify([
        'blob',
        entry.name,
        filename,
        entry.value.type,
        bytes.byteLength,
      ]);
      const metaBytes = textEncoder.encode(meta);
      chunks.push(textEncoder.encode(`${metaBytes.byteLength}:`), metaBytes, bytes);
    } else {
      const meta = JSON.stringify(['string', entry.name, String(entry.value)]);
      const metaBytes = textEncoder.encode(meta);
      chunks.push(textEncoder.encode(`${metaBytes.byteLength}:`), metaBytes);
    }
  }

  return concatBytes(chunks);
}

async function serializeBodyForSigning(body: unknown): Promise<Uint8Array<ArrayBuffer>> {
  if (body === null || body === undefined) {
    return new Uint8Array(new ArrayBuffer(0));
  }

  if (isSerializedFormDataBody(body)) {
    return encodeFormDataEntries(body.entries);
  }

  if (typeof FormData !== 'undefined' && body instanceof FormData) {
    const entries: SerializedFormDataEntryLike[] = [];
    body.forEach((value, name) => {
      if (typeof File !== 'undefined' && value instanceof File) {
        entries.push({ name, value, filename: value.name });
      } else {
        entries.push({ name, value });
      }
    });
    return encodeFormDataEntries(entries);
  }

  if (isSerializedUrlSearchParamsBody(body)) {
    const encoded = new URLSearchParams(body.value).toString();
    return concatBytes([textEncoder.encode(`url-search-params:${encoded}`)]);
  }

  if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
    return concatBytes([textEncoder.encode(`url-search-params:${body.toString()}`)]);
  }

  if (typeof Blob !== 'undefined' && body instanceof Blob) {
    const bytes = new Uint8Array(await body.arrayBuffer());
    return concatBytes([textEncoder.encode(`blob:${body.type}:${bytes.byteLength}:`), bytes]);
  }

  if (body instanceof ArrayBuffer) {
    const bytes = new Uint8Array(body);
    return concatBytes([textEncoder.encode(`binary:${bytes.byteLength}:`), bytes]);
  }

  if (ArrayBuffer.isView(body)) {
    const bytes = new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
    return concatBytes([textEncoder.encode(`binary:${bytes.byteLength}:`), bytes]);
  }

  return concatBytes([textEncoder.encode(JSON.stringify(body) ?? '')]);
}

async function defaultPayloadBuilder(req: SerializableRequest): Promise<Uint8Array<ArrayBuffer>> {
  const canonicalUrl = buildCanonicalRequestUrl(req.url, req.params);
  const prefixBytes = textEncoder.encode(`${req.method}:${canonicalUrl}:`);
  const bodyBytes = await serializeBodyForSigning(req.body);
  return concatBytes([prefixBytes, bodyBytes]);
}

/**
 * Creates an HMAC signing interceptor that adds a signature header to outgoing requests.
 *
 * Uses WebCrypto `SubtleCrypto` (native in web workers). The `CryptoKey` is
 * imported lazily on the first request and reused for all subsequent requests
 * in the same factory instance.
 *
 * @example
 * ```typescript
 * createWorkerPipeline([
 *   hmacSigningInterceptor({
 *     keyMaterial: new TextEncoder().encode('my-secret-key'),
 *     algorithm: 'SHA-256',
 *     headerName: 'X-HMAC-Signature',
 *   }),
 * ]);
 * ```
 */
export function hmacSigningInterceptor(config: HmacInterceptorConfig): WorkerInterceptorFn {
  const algorithm = config.algorithm ?? 'SHA-256';
  const headerName = config.headerName ?? 'X-HMAC-Signature';
  const payloadBuilder = config.payloadBuilder ?? defaultPayloadBuilder;

  let cryptoKeyPromise: Promise<CryptoKey> | null = null;

  function getCryptoKey(): Promise<CryptoKey> {
    if (!cryptoKeyPromise) {
      const keyMaterial =
        config.keyMaterial instanceof Uint8Array
          ? (config.keyMaterial as Uint8Array<ArrayBuffer>)
          : new Uint8Array(config.keyMaterial);

      cryptoKeyPromise = crypto.subtle.importKey(
        'raw',
        keyMaterial,
        { name: 'HMAC', hash: algorithm },
        false,
        ['sign'],
      );
    }
    return cryptoKeyPromise;
  }

  return async (req: SerializableRequest, next) => {
    const ctx = req.context;
    if (
      ctx &&
      (ctx['hmacBypass'] === true || ctx['skipHmac'] === true || ctx['hmacSigning'] === false)
    ) {
      return next(req);
    }

    const rawHeaderName = ctx?.['hmacHeaderName'];
    const effectiveHeaderName =
      typeof rawHeaderName === 'string' && rawHeaderName.length > 0 ? rawHeaderName : headerName;

    const key = await getCryptoKey();
    const payload = await payloadBuilder(req);
    const signatureBuffer = await crypto.subtle.sign('HMAC', key, toArrayBuffer(payload));
    const signatureHex = bufferToHex(signatureBuffer);

    const signedReq: SerializableRequest = {
      ...req,
      headers: {
        ...req.headers,
        [effectiveHeaderName]: [signatureHex],
      },
    };

    return next(signedReq);
  };
}
