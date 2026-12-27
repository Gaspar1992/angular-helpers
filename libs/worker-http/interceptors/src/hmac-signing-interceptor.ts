import { bufferToHex } from '@angular-helpers/core/utils';
import type {
  HmacInterceptorConfig,
  SerializableRequest,
  WorkerInterceptorFn,
} from './worker-interceptor.types';

function defaultPayloadBuilder(req: SerializableRequest): string {
  const body = req.body !== null && req.body !== undefined ? JSON.stringify(req.body) : '';
  return `${req.method}:${req.url}:${body}`;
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
    const payload = payloadBuilder(req);
    const signatureBuffer = await crypto.subtle.sign(
      'HMAC',
      key,
      new TextEncoder().encode(payload),
    );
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
