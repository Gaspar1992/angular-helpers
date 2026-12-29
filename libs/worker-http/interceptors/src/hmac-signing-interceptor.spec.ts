import { describe, it, expect, beforeAll, vi } from 'vitest';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { webcrypto } from 'node:crypto';
import { bufferToHex } from '@angular-helpers/core/utils';
import { hmacSigningInterceptor } from './hmac-signing-interceptor';
import { resolveSpec } from './configurable-pipeline';
import { workerHmacSigning } from './interceptor-specs';
import { buildChain, executeFetch } from './worker-fetch-executor';
import type { SerializableRequest } from './worker-interceptor.types';

const keyMaterial = new TextEncoder().encode('test-secret-key-32bytes-padding!!');

const baseReq: SerializableRequest = {
  method: 'GET',
  url: 'https://api.example.com/data',
  headers: {},
  params: {},
  body: null,
  responseType: 'json',
  withCredentials: false,
  context: {},
};

const okResponse = { status: 200, statusText: 'OK', headers: {}, body: null, url: baseReq.url };

async function signRequest(
  req: Partial<SerializableRequest>,
  interceptor = hmacSigningInterceptor({ keyMaterial }),
): Promise<string> {
  let capturedReq: SerializableRequest | null = null;
  await interceptor({ ...baseReq, ...req }, (r) => {
    capturedReq = r;
    return Promise.resolve(okResponse);
  });
  return capturedReq!.headers['X-HMAC-Signature'][0];
}

describe('hmacSigningInterceptor', () => {
  beforeAll(() => {
    vi.stubGlobal('crypto', webcrypto);
  });
  it('adds HMAC signature header to outgoing request', async () => {
    let capturedReq: SerializableRequest | null = null;
    const next = (r: SerializableRequest) => {
      capturedReq = r;
      return Promise.resolve(okResponse);
    };

    const interceptor = hmacSigningInterceptor({ keyMaterial });
    await interceptor(baseReq, next);

    expect(capturedReq).not.toBeNull();
    expect(capturedReq!.headers['X-HMAC-Signature']).toBeDefined();
    expect(capturedReq!.headers['X-HMAC-Signature'][0]).toMatch(/^[0-9a-f]{64}$/);
  });

  it('uses custom header name from config', async () => {
    let capturedReq: SerializableRequest | null = null;
    const next = (r: SerializableRequest) => {
      capturedReq = r;
      return Promise.resolve(okResponse);
    };

    const interceptor = hmacSigningInterceptor({ keyMaterial, headerName: 'X-Custom-Sig' });
    await interceptor(baseReq, next);

    expect(capturedReq!.headers['X-Custom-Sig']).toBeDefined();
    expect(capturedReq!.headers['X-HMAC-Signature']).toBeUndefined();
  });

  it('produces different signatures for different request bodies', async () => {
    const signatures: string[] = [];
    const next = (r: SerializableRequest) => {
      signatures.push(r.headers['X-HMAC-Signature'][0]);
      return Promise.resolve(okResponse);
    };

    const interceptor = hmacSigningInterceptor({ keyMaterial });
    await interceptor({ ...baseReq, method: 'POST', body: { a: 1 } }, next);
    await interceptor({ ...baseReq, method: 'POST', body: { a: 2 } }, next);

    expect(signatures[0]).not.toEqual(signatures[1]);
  });

  it('same interceptor instance produces identical signatures for the same request (lazy init caches key)', async () => {
    const signatures: string[] = [];
    const next = (r: SerializableRequest) => {
      signatures.push(r.headers['X-HMAC-Signature'][0]);
      return Promise.resolve(okResponse);
    };

    const interceptor = hmacSigningInterceptor({ keyMaterial });
    await interceptor(baseReq, next);
    await interceptor(baseReq, next);
    await interceptor(baseReq, next);

    // All three calls with the same request produce the same signature
    expect(signatures[0]).toEqual(signatures[1]);
    expect(signatures[1]).toEqual(signatures[2]);
  });

  it('skips signing when req.context sets hmacBypass, skipHmac, or hmacSigning=false', async () => {
    const interceptor = hmacSigningInterceptor({ keyMaterial });

    for (const ctx of [{ hmacBypass: true }, { skipHmac: true }, { hmacSigning: false }]) {
      let capturedReq: SerializableRequest | null = null;
      await interceptor({ ...baseReq, context: ctx }, (r) => {
        capturedReq = r;
        return Promise.resolve(okResponse);
      });
      expect(capturedReq!.headers['X-HMAC-Signature']).toBeUndefined();
    }
  });

  it('honors per-request hmacHeaderName override from req.context', async () => {
    let capturedReq: SerializableRequest | null = null;
    const interceptor = hmacSigningInterceptor({ keyMaterial });

    await interceptor({ ...baseReq, context: { hmacHeaderName: 'X-Per-Request-Sig' } }, (r) => {
      capturedReq = r;
      return Promise.resolve(okResponse);
    });

    expect(capturedReq!.headers['X-Per-Request-Sig']).toBeDefined();
    expect(capturedReq!.headers['X-Per-Request-Sig'][0]).toMatch(/^[0-9a-f]{64}$/);
    expect(capturedReq!.headers['X-HMAC-Signature']).toBeUndefined();
  });

  it('produces different signatures when req.params change', async () => {
    const interceptor = hmacSigningInterceptor({ keyMaterial });
    const sig1 = await signRequest(
      { url: 'https://api.example.com/items', params: { tenant: ['alpha'], role: ['viewer'] } },
      interceptor,
    );
    const sig2 = await signRequest(
      { url: 'https://api.example.com/items', params: { tenant: ['beta'], role: ['admin'] } },
      interceptor,
    );

    expect(sig1).not.toEqual(sig2);
  });

  it('produces identical signatures for equivalent inline query parameters and req.params', async () => {
    const interceptor = hmacSigningInterceptor({ keyMaterial });
    const inlineSig = await signRequest(
      { url: 'https://api.example.com/items?role=viewer&tenant=alpha', params: {} },
      interceptor,
    );
    const paramsSig = await signRequest(
      { url: 'https://api.example.com/items', params: { tenant: ['alpha'], role: ['viewer'] } },
      interceptor,
    );
    const mixedSig = await signRequest(
      { url: 'https://api.example.com/items?tenant=alpha', params: { role: ['viewer'] } },
      interceptor,
    );

    expect(paramsSig).toEqual(inlineSig);
    expect(mixedSig).toEqual(inlineSig);
  });

  it('produces different signatures for different ArrayBuffer bodies', async () => {
    const interceptor = hmacSigningInterceptor({ keyMaterial });
    const sig1 = await signRequest(
      { method: 'POST', body: new Uint8Array([1, 2, 3, 4]).buffer },
      interceptor,
    );
    const sig2 = await signRequest(
      { method: 'POST', body: new Uint8Array([9, 8, 7, 6]).buffer },
      interceptor,
    );

    expect(sig1).not.toEqual(sig2);
  });

  it('signs only the active byte range of TypedArray and DataView views with non-zero byteOffset', async () => {
    const interceptor = hmacSigningInterceptor({ keyMaterial });
    const backing = new Uint8Array([99, 1, 2, 3, 4, 88]).buffer;
    const subView = new Uint8Array(backing, 1, 4);
    const dataView = new DataView(backing, 1, 4);
    const differentSlice = new Uint8Array(backing, 0, 4);
    const exactBuffer = new Uint8Array([1, 2, 3, 4]).buffer;

    const subViewSig = await signRequest({ method: 'POST', body: subView }, interceptor);
    const dataViewSig = await signRequest({ method: 'POST', body: dataView }, interceptor);
    const exactBufferSig = await signRequest({ method: 'POST', body: exactBuffer }, interceptor);
    const differentSliceSig = await signRequest(
      { method: 'POST', body: differentSlice },
      interceptor,
    );

    expect(subViewSig).toEqual(exactBufferSig);
    expect(dataViewSig).toEqual(exactBufferSig);
    expect(differentSliceSig).not.toEqual(exactBufferSig);
  });

  it('produces different signatures for different Blob contents and MIME types', async () => {
    const interceptor = hmacSigningInterceptor({ keyMaterial });
    const sig1 = await signRequest(
      {
        method: 'POST',
        body: new Blob([new Uint8Array([1, 2, 3])], { type: 'application/octet-stream' }),
      },
      interceptor,
    );
    const sig2 = await signRequest(
      {
        method: 'POST',
        body: new Blob([new Uint8Array([4, 5, 6])], { type: 'application/octet-stream' }),
      },
      interceptor,
    );
    const sig3 = await signRequest(
      { method: 'POST', body: new Blob([new Uint8Array([1, 2, 3])], { type: 'text/plain' }) },
      interceptor,
    );

    expect(sig1).not.toEqual(sig2);
    expect(sig1).not.toEqual(sig3);
  });

  it('produces different signatures for different FormData file contents, filenames, and entry boundaries', async () => {
    const interceptor = hmacSigningInterceptor({ keyMaterial });

    const fd1 = new FormData();
    fd1.append('file', new Blob(['payload-A'], { type: 'text/plain' }), 'a.txt');
    fd1.append('note', 'hello');

    const fd2 = new FormData();
    fd2.append('file', new Blob(['payload-B'], { type: 'text/plain' }), 'a.txt');
    fd2.append('note', 'hello');

    const fd3 = new FormData();
    fd3.append('file', new Blob(['payload-A'], { type: 'text/plain' }), 'b.txt');
    fd3.append('note', 'hello');

    const fdBoundary1 = new FormData();
    fdBoundary1.append('a', '12');
    fdBoundary1.append('b', '3');

    const fdBoundary2 = new FormData();
    fdBoundary2.append('a', '1');
    fdBoundary2.append('b', '23');

    const sig1 = await signRequest({ method: 'POST', body: fd1 }, interceptor);
    const sig2 = await signRequest({ method: 'POST', body: fd2 }, interceptor);
    const sig3 = await signRequest({ method: 'POST', body: fd3 }, interceptor);
    const sigBoundary1 = await signRequest({ method: 'POST', body: fdBoundary1 }, interceptor);
    const sigBoundary2 = await signRequest({ method: 'POST', body: fdBoundary2 }, interceptor);

    expect(sig1).not.toEqual(sig2);
    expect(sig1).not.toEqual(sig3);
    expect(sigBoundary1).not.toEqual(sigBoundary2);
  });

  it('produces identical signatures for equivalent FormData and SerializedFormDataBody descriptors', async () => {
    const interceptor = hmacSigningInterceptor({ keyMaterial });

    const fd = new FormData();
    fd.append('file', new File(['hello-bytes'], 'report.txt', { type: 'text/plain' }));
    fd.append('meta', 'v1');

    const serialized = {
      __workerHttpBodyType: 'form-data',
      entries: [
        {
          name: 'file',
          value: new Blob(['hello-bytes'], { type: 'text/plain' }),
          filename: 'report.txt',
        },
        { name: 'meta', value: 'v1' },
      ],
    };

    const serializedDifferentBytes = {
      __workerHttpBodyType: 'form-data',
      entries: [
        {
          name: 'file',
          value: new Blob(['tampered-bytes'], { type: 'text/plain' }),
          filename: 'report.txt',
        },
        { name: 'meta', value: 'v1' },
      ],
    };

    const fdSig = await signRequest({ method: 'POST', body: fd }, interceptor);
    const serializedSig = await signRequest({ method: 'POST', body: serialized }, interceptor);
    const tamperedSig = await signRequest(
      { method: 'POST', body: serializedDifferentBytes },
      interceptor,
    );

    expect(serializedSig).toEqual(fdSig);
    expect(tamperedSig).not.toEqual(serializedSig);
  });

  it('signs URLSearchParams and SerializedUrlSearchParamsBody deterministically', async () => {
    const interceptor = hmacSigningInterceptor({ keyMaterial });

    const params1 = new URLSearchParams({ a: '1', b: '2' });
    const params2 = new URLSearchParams({ a: '1', b: '3' });
    const serialized1 = {
      __workerHttpBodyType: 'url-search-params',
      value: 'a=1&b=2',
    };

    const sig1 = await signRequest({ method: 'POST', body: params1 }, interceptor);
    const sig2 = await signRequest({ method: 'POST', body: params2 }, interceptor);
    const serializedSig = await signRequest({ method: 'POST', body: serialized1 }, interceptor);

    expect(sig1).not.toEqual(sig2);
    expect(serializedSig).toEqual(sig1);
  });

  it('preserves legacy ${method}:${url}:${body} signing format for plain JSON, string, and null bodies without req.params', async () => {
    const interceptor = hmacSigningInterceptor({ keyMaterial });
    const key = await webcrypto.subtle.importKey(
      'raw',
      keyMaterial,
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );

    const cases: Array<{ method: string; url: string; body: unknown; expectedPayload: string }> = [
      {
        method: 'GET',
        url: 'https://api.example.com/data',
        body: null,
        expectedPayload: 'GET:https://api.example.com/data:',
      },
      {
        method: 'POST',
        url: 'https://api.example.com/data',
        body: { a: 1, b: 'two' },
        expectedPayload: 'POST:https://api.example.com/data:{"a":1,"b":"two"}',
      },
      {
        method: 'POST',
        url: 'https://api.example.com/data',
        body: 'raw-text',
        expectedPayload: 'POST:https://api.example.com/data:"raw-text"',
      },
    ];

    for (const testCase of cases) {
      const actualSig = await signRequest(
        { method: testCase.method, url: testCase.url, body: testCase.body, params: {} },
        interceptor,
      );
      const expectedBuf = await webcrypto.subtle.sign(
        'HMAC',
        key,
        new TextEncoder().encode(testCase.expectedPayload),
      );
      expect(actualSig).toEqual(bufferToHex(expectedBuf));
    }
  });

  it('supports synchronous string, async string, Uint8Array, and ArrayBuffer custom payloadBuilders', async () => {
    const bytes = new TextEncoder().encode('custom-payload');
    const padded = new Uint8Array([0, ...bytes, 0]);
    const subView = padded.subarray(1, 1 + bytes.byteLength);

    const syncStringSig = await signRequest(
      {},
      hmacSigningInterceptor({ keyMaterial, payloadBuilder: () => 'custom-payload' }),
    );
    const asyncStringSig = await signRequest(
      {},
      hmacSigningInterceptor({
        keyMaterial,
        payloadBuilder: () => Promise.resolve('custom-payload'),
      }),
    );
    const uint8Sig = await signRequest(
      {},
      hmacSigningInterceptor({ keyMaterial, payloadBuilder: () => subView }),
    );
    const asyncArrayBufferSig = await signRequest(
      {},
      hmacSigningInterceptor({
        keyMaterial,
        payloadBuilder: () => Promise.resolve(bytes.buffer.slice(0)),
      }),
    );

    expect(asyncStringSig).toEqual(syncStringSig);
    expect(uint8Sig).toEqual(syncStringSig);
    expect(asyncArrayBufferSig).toEqual(syncStringSig);
  });

  it('emits distinct signatures end-to-end through buildChain + executeFetch for params, ArrayBuffer, Blob, and FormData', async () => {
    const receivedSignatures: string[] = [];
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      const sig = req.headers['x-hmac-signature'];
      receivedSignatures.push(typeof sig === 'string' ? sig : '');
      req.resume();
      req.on('end', () => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const hmacInterceptor = resolveSpec(workerHmacSigning({ keyMaterial }));
      const chain = buildChain([hmacInterceptor], executeFetch);

      await chain({
        method: 'GET',
        url: `${baseUrl}/api/items`,
        headers: {},
        params: { tenant: ['alpha'], role: ['viewer'] },
        body: null,
        responseType: 'json',
        withCredentials: false,
        context: {},
      });
      await chain({
        method: 'GET',
        url: `${baseUrl}/api/items`,
        headers: {},
        params: { tenant: ['beta'], role: ['admin'] },
        body: null,
        responseType: 'json',
        withCredentials: false,
        context: {},
      });

      await chain({
        method: 'POST',
        url: `${baseUrl}/api/upload`,
        headers: {},
        params: {},
        body: new Uint8Array([1, 2, 3, 4]).buffer,
        responseType: 'json',
        withCredentials: false,
        context: {},
      });
      await chain({
        method: 'POST',
        url: `${baseUrl}/api/upload`,
        headers: {},
        params: {},
        body: new Uint8Array([9, 8, 7, 6]).buffer,
        responseType: 'json',
        withCredentials: false,
        context: {},
      });

      await chain({
        method: 'POST',
        url: `${baseUrl}/api/upload`,
        headers: {},
        params: {},
        body: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'application/octet-stream' }),
        responseType: 'json',
        withCredentials: false,
        context: {},
      });
      await chain({
        method: 'POST',
        url: `${baseUrl}/api/upload`,
        headers: {},
        params: {},
        body: new Blob([new Uint8Array([9, 8, 7, 6])], { type: 'application/octet-stream' }),
        responseType: 'json',
        withCredentials: false,
        context: {},
      });

      const fd1 = new FormData();
      fd1.append('file', new Blob(['alpha-file'], { type: 'text/plain' }), 'upload.txt');
      const fd2 = new FormData();
      fd2.append('file', new Blob(['beta-file'], { type: 'text/plain' }), 'upload.txt');

      await chain({
        method: 'POST',
        url: `${baseUrl}/api/upload`,
        headers: {},
        params: {},
        body: fd1,
        responseType: 'json',
        withCredentials: false,
        context: {},
      });
      await chain({
        method: 'POST',
        url: `${baseUrl}/api/upload`,
        headers: {},
        params: {},
        body: fd2,
        responseType: 'json',
        withCredentials: false,
        context: {},
      });

      expect(receivedSignatures).toHaveLength(8);
      expect(receivedSignatures[0]).not.toEqual(receivedSignatures[1]);
      expect(receivedSignatures[2]).not.toEqual(receivedSignatures[3]);
      expect(receivedSignatures[4]).not.toEqual(receivedSignatures[5]);
      expect(receivedSignatures[6]).not.toEqual(receivedSignatures[7]);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
