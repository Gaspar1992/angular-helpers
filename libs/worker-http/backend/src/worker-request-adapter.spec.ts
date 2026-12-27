import {
  HttpContext,
  HttpContextToken,
  HttpErrorResponse,
  HttpEventType,
  HttpHeaderResponse,
  HttpHeaders,
  HttpParams,
  HttpRequest,
} from '@angular/common/http';
import { describe, expect, it, vi } from 'vitest';

import {
  applySerializableRequest,
  isSerializableProgressEvent,
  matchWorkerRoute,
  toHttpErrorResponse,
  toHttpProgressEvent,
  toHttpResponse,
  toSerializableRequest,
} from './worker-request-adapter';
import { WORKER_HTTP_CONTEXT } from './worker-http-tokens';
import type {
  SerializableResponse,
  SerializedFormDataBody,
  SerializedUrlSearchParamsBody,
  WorkerContextSerializer,
} from './worker-http-backend.types';

const baseUrl = 'https://api.example.com/users';

function makeSerializableResponse(
  partial: Partial<SerializableResponse> = {},
): SerializableResponse {
  return {
    status: 200,
    statusText: 'OK',
    headers: {},
    body: null,
    url: baseUrl,
    ...partial,
  };
}

// ---------------------------------------------------------------------------
// toSerializableRequest
// ---------------------------------------------------------------------------

describe('toSerializableRequest', () => {
  it('converts method and url', () => {
    const req = new HttpRequest('GET', baseUrl);
    const result = toSerializableRequest(req);

    expect(result.method).toBe('GET');
    expect(result.url).toBe(baseUrl);
  });

  it('keeps url clean and maps HttpParams to params record when set', () => {
    const params = new HttpParams({ fromObject: { page: '1', limit: '20' } });
    const req = new HttpRequest('GET', baseUrl, { params });
    const result = toSerializableRequest(req);

    expect(result.url).toBe(baseUrl);
    expect(result.params['page']).toStrictEqual(['1']);
    expect(result.params['limit']).toStrictEqual(['20']);
  });

  it('converts headers to Record<string, string[]>', () => {
    const headers = new HttpHeaders({
      Authorization: 'Bearer token123',
      'X-Custom': 'value',
    });
    const req = new HttpRequest('GET', baseUrl, { headers });
    const result = toSerializableRequest(req);

    expect(result.headers['authorization']).toEqual(['Bearer token123']);
    expect(result.headers['x-custom']).toEqual(['value']);
  });

  it('converts params to Record<string, string[]>', () => {
    const params = new HttpParams({ fromObject: { ids: ['1', '2', '3'] } });
    const req = new HttpRequest('GET', baseUrl, { params });
    const result = toSerializableRequest(req);

    expect(result.params['ids']).toEqual(['1', '2', '3']);
  });

  it('preserves body for POST requests', () => {
    const body = { name: 'Alice', age: 30 };
    const req = new HttpRequest('POST', baseUrl, body);
    const result = toSerializableRequest(req);

    expect(result.body).toEqual(body);
    expect(result.method).toBe('POST');
  });

  it('sets body to null for GET requests', () => {
    const req = new HttpRequest('GET', baseUrl);
    const result = toSerializableRequest(req);

    expect(result.body).toBeNull();
  });

  it('preserves responseType', () => {
    const req = new HttpRequest('GET', baseUrl, { responseType: 'text' });
    const result = toSerializableRequest(req);

    expect(result.responseType).toBe('text');
  });

  it('defaults responseType to json', () => {
    const req = new HttpRequest('GET', baseUrl);
    const result = toSerializableRequest(req);

    expect(result.responseType).toBe('json');
  });

  it('preserves withCredentials flag', () => {
    const req = new HttpRequest('GET', baseUrl, { withCredentials: true });
    const result = toSerializableRequest(req);

    expect(result.withCredentials).toBe(true);
  });

  it('always sets context to empty object (not transferable via postMessage)', () => {
    const req = new HttpRequest('GET', baseUrl);
    const result = toSerializableRequest(req);

    expect(result.context).toEqual({});
  });

  it('preserves reportProgress flag', () => {
    const reqWithProgress = new HttpRequest('GET', baseUrl, { reportProgress: true });
    expect(toSerializableRequest(reqWithProgress).reportProgress).toBe(true);

    const reqWithoutProgress = new HttpRequest('GET', baseUrl);
    expect(toSerializableRequest(reqWithoutProgress).reportProgress).toBe(false);
  });

  it('encodes FormData bodies into structured-clone-safe descriptors', () => {
    const formData = new FormData();
    formData.append('name', 'Alice');
    const file = new File(['hello'], 'greeting.txt', { type: 'text/plain' });
    formData.append('file', file);

    const req = new HttpRequest('POST', baseUrl, formData);
    const result = toSerializableRequest(req);
    const encoded = result.body as SerializedFormDataBody;

    expect(encoded.__workerHttpBodyType).toBe('form-data');
    expect(encoded.entries).toHaveLength(2);
    expect(encoded.entries[0]).toEqual({ name: 'name', value: 'Alice' });
    expect(encoded.entries[1].name).toBe('file');
    expect(encoded.entries[1].filename).toBe('greeting.txt');
    expect(encoded.entries[1].value).toBeInstanceOf(Blob);
  });

  it('encodes URLSearchParams bodies into structured-clone-safe descriptors', () => {
    const params = new URLSearchParams({ a: '1', b: 'two words' });
    const req = new HttpRequest('POST', baseUrl, params);
    const result = toSerializableRequest(req);
    const encoded = result.body as SerializedUrlSearchParamsBody;

    expect(encoded).toEqual({
      __workerHttpBodyType: 'url-search-params',
      value: 'a=1&b=two+words',
    });
  });

  it('passes Blob, ArrayBuffer, and Uint8Array bodies through untouched', () => {
    const blob = new Blob(['data'], { type: 'application/octet-stream' });
    expect(toSerializableRequest(new HttpRequest('POST', baseUrl, blob)).body).toBe(blob);

    const buffer = new ArrayBuffer(4);
    expect(toSerializableRequest(new HttpRequest('POST', baseUrl, buffer)).body).toBe(buffer);

    const view = new Uint8Array([1, 2, 3, 4]);
    expect(toSerializableRequest(new HttpRequest('POST', baseUrl, view)).body).toBe(view);
  });

  it('forwards WORKER_HTTP_CONTEXT entries into SerializableRequest.context', () => {
    const context = new HttpContext().set(WORKER_HTTP_CONTEXT, {
      cacheBypass: true,
      retryMaxRetries: 1,
      meta: { tag: 'dashboard', ids: [1, 2] },
    });
    const req = new HttpRequest('GET', baseUrl, { context });
    const result = toSerializableRequest(req);

    expect(result.context).toEqual({
      cacheBypass: true,
      retryMaxRetries: 1,
      meta: { tag: 'dashboard', ids: [1, 2] },
    });
  });

  it('maps registered HttpContextToken serializers and skips unset tokens', () => {
    const IS_CACHE_ENABLED = new HttpContextToken<boolean>(() => true);
    const TRACE_ID = new HttpContextToken<string | null>(() => null);
    const UNSET_TOKEN = new HttpContextToken<string>(() => 'default');

    const serializers: WorkerContextSerializer[] = [
      {
        token: IS_CACHE_ENABLED,
        key: 'cacheBypass',
        serialize: (enabled: boolean) => !enabled,
      },
      { token: TRACE_ID, key: 'traceId' },
      { token: UNSET_TOKEN, key: 'unsetKey' },
    ];

    const context = new HttpContext().set(IS_CACHE_ENABLED, false).set(TRACE_ID, 'trace-123');
    const req = new HttpRequest('GET', baseUrl, { context });
    const result = toSerializableRequest(req, serializers);

    expect(result.context).toEqual({
      cacheBypass: true,
      traceId: 'trace-123',
    });
    expect('unsetKey' in result.context).toBe(false);
  });

  it('lets explicit WORKER_HTTP_CONTEXT entries override serialized token collisions', () => {
    const RETRIES = new HttpContextToken<number>(() => 3);
    const serializers: WorkerContextSerializer[] = [{ token: RETRIES, key: 'retryMaxRetries' }];

    const context = new HttpContext()
      .set(RETRIES, 5)
      .set(WORKER_HTTP_CONTEXT, { retryMaxRetries: 0, cacheBypass: true });
    const req = new HttpRequest('GET', baseUrl, { context });
    const result = toSerializableRequest(req, serializers);

    expect(result.context).toEqual({
      retryMaxRetries: 0,
      cacheBypass: true,
    });
  });

  it('rejects non-serializable context values with a clear diagnostic error instead of DataCloneError', () => {
    const fnContext = new HttpContext().set(WORKER_HTTP_CONTEXT, {
      callback: () => 'nope',
    });
    expect(() =>
      toSerializableRequest(new HttpRequest('GET', baseUrl, { context: fnContext })),
    ).toThrow(
      /\[WorkerHttpBackend\] Context entry "callback" has non-serializable type "function"/,
    );

    const symContext = new HttpContext().set(WORKER_HTTP_CONTEXT, {
      sym: Symbol('secret'),
    });
    expect(() =>
      toSerializableRequest(new HttpRequest('GET', baseUrl, { context: symContext })),
    ).toThrow(/\[WorkerHttpBackend\] Context entry "sym" has non-serializable type "symbol"/);

    const nestedFnContext = new HttpContext().set(WORKER_HTTP_CONTEXT, {
      nested: { invalid: () => 1 },
    });
    expect(() =>
      toSerializableRequest(new HttpRequest('GET', baseUrl, { context: nestedFnContext })),
    ).toThrow(/\[WorkerHttpBackend\] Context entry "nested" is not structured-clone serializable/);
  });

  it('wraps errors thrown by a custom context serializer with key diagnostics', () => {
    const BROKEN = new HttpContextToken<string>(() => '');
    const serializers: WorkerContextSerializer[] = [
      {
        token: BROKEN,
        key: 'brokenKey',
        serialize: () => {
          throw new Error('serializer failed');
        },
      },
    ];
    const context = new HttpContext().set(BROKEN, 'val');
    const req = new HttpRequest('GET', baseUrl, { context });

    expect(() => toSerializableRequest(req, serializers)).toThrow(
      /\[WorkerHttpBackend\] Context serializer for key "brokenKey" threw: serializer failed/,
    );
  });
});

describe('applySerializableRequest', () => {
  it('returns the original HttpRequest reference when nothing changed', () => {
    const req = new HttpRequest('GET', baseUrl);
    const initial = toSerializableRequest(req);
    expect(applySerializableRequest(req, initial, initial)).toBe(req);
  });

  it('clones the HttpRequest with modified headers, url, and body', () => {
    const req = new HttpRequest('POST', baseUrl, { a: 1 });
    const initial = toSerializableRequest(req);
    const modified = {
      ...initial,
      url: 'https://api.example.com/v2/users',
      headers: { ...initial.headers, 'x-hmac-signature': ['deadbeef'] },
      body: { a: 2 },
    };

    const nextReq = applySerializableRequest(req, initial, modified);
    expect(nextReq).not.toBe(req);
    expect(nextReq.url).toBe('https://api.example.com/v2/users');
    expect(nextReq.headers.get('x-hmac-signature')).toBe('deadbeef');
    expect(nextReq.body).toEqual({ a: 2 });
  });
});

// ---------------------------------------------------------------------------
// toHttpResponse
// ---------------------------------------------------------------------------

describe('toHttpResponse', () => {
  it('maps status and statusText correctly', () => {
    const req = new HttpRequest('GET', baseUrl);
    const res = makeSerializableResponse({ status: 201, statusText: 'Created' });
    const result = toHttpResponse(res, req);

    expect(result.status).toBe(201);
    expect(result.statusText).toBe('Created');
  });

  it('maps response body', () => {
    const req = new HttpRequest('GET', baseUrl);
    const body = [{ id: 1, name: 'Alice' }];
    const res = makeSerializableResponse({ body });
    const result = toHttpResponse(res, req);

    expect(result.body).toEqual(body);
  });

  it('maps response url', () => {
    const req = new HttpRequest('GET', baseUrl);
    const res = makeSerializableResponse({ url: 'https://api.example.com/users?redirected=true' });
    const result = toHttpResponse(res, req);

    expect(result.url).toBe('https://api.example.com/users?redirected=true');
  });

  it('falls back to request url when response url is empty', () => {
    const req = new HttpRequest('GET', baseUrl);
    const res = makeSerializableResponse({ url: '' });
    const result = toHttpResponse(res, req);

    expect(result.url).toBe(baseUrl);
  });

  it('converts multi-value headers', () => {
    const req = new HttpRequest('GET', baseUrl);
    const res = makeSerializableResponse({
      headers: {
        'content-type': ['application/json'],
        'set-cookie': ['a=1; Path=/', 'b=2; Path=/'],
      },
    });
    const result = toHttpResponse(res, req);

    expect(result.headers.get('content-type')).toBe('application/json');
    expect(result.headers.getAll('set-cookie')).toEqual(['a=1; Path=/', 'b=2; Path=/']);
  });

  it('returns an HttpResponse with an empty body for 204 No Content', () => {
    const req = new HttpRequest('DELETE', baseUrl);
    const res = makeSerializableResponse({ status: 204, statusText: 'No Content', body: null });
    const result = toHttpResponse(res, req);

    expect(result.status).toBe(204);
    expect(result.body).toBeNull();
  });

  it('ignores header keys whose value array is empty', () => {
    const req = new HttpRequest('GET', baseUrl);
    const res = makeSerializableResponse({
      headers: {
        'content-type': ['application/json'],
        'x-empty': [],
      },
    });
    const result = toHttpResponse(res, req);

    expect(result.headers.has('x-empty')).toBe(false);
    expect(result.headers.get('x-empty')).toBeNull();
    expect(result.headers.getAll('x-empty')).toBeNull();
    expect(result.headers.keys()).toEqual(['content-type']);
    expect(result.headers.get('content-type')).toBe('application/json');
  });

  it('preserves get and getAll parity and case-insensitive lookups', () => {
    const req = new HttpRequest('GET', baseUrl);
    const res = makeSerializableResponse({
      headers: {
        'Content-Type': ['application/json; charset=utf-8'],
        'Set-Cookie': ['a=1; Path=/', 'b=2; Path=/'],
        'X-Request-Id': ['req-123'],
      },
    });
    const result = toHttpResponse(res, req);

    expect(result.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(result.headers.get('CONTENT-TYPE')).toBe('application/json; charset=utf-8');
    expect(result.headers.getAll('content-type')).toEqual(['application/json; charset=utf-8']);
    expect(result.headers.get('set-cookie')).toBe('a=1; Path=/');
    expect(result.headers.getAll('set-cookie')).toEqual(['a=1; Path=/', 'b=2; Path=/']);
    expect(result.headers.getAll('SET-COOKIE')).toEqual(['a=1; Path=/', 'b=2; Path=/']);
    expect(result.headers.get('x-request-id')).toBe('req-123');
    expect(result.headers.has('x-request-id')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// toHttpErrorResponse & toHttpProgressEvent
// ---------------------------------------------------------------------------

describe('toHttpErrorResponse', () => {
  it('maps status, statusText, headers, url, and error payload', () => {
    const req = new HttpRequest('GET', baseUrl);
    const res = makeSerializableResponse({
      status: 404,
      statusText: 'Not Found',
      headers: { 'x-error-id': ['err-1'] },
      body: { message: 'User missing' },
      url: baseUrl,
      ok: false,
    });

    const error = toHttpErrorResponse(res, req);
    expect(error).toBeInstanceOf(HttpErrorResponse);
    expect(error.status).toBe(404);
    expect(error.statusText).toBe('Not Found');
    expect(error.headers.get('x-error-id')).toBe('err-1');
    expect(error.error).toEqual({ message: 'User missing' });
    expect(error.url).toBe(baseUrl);
  });
});

describe('toHttpProgressEvent', () => {
  it('identifies SerializableProgressEvent objects via type guard', () => {
    expect(isSerializableProgressEvent({ kind: 'sent' })).toBe(true);
    expect(
      isSerializableProgressEvent({
        kind: 'response-header',
        status: 200,
        statusText: 'OK',
        headers: {},
        url: baseUrl,
      }),
    ).toBe(true);
    expect(isSerializableProgressEvent({ kind: 'download-progress', loaded: 10 })).toBe(true);
    expect(isSerializableProgressEvent(makeSerializableResponse())).toBe(false);
    expect(isSerializableProgressEvent(null)).toBe(false);
  });

  it('converts sent, response-header, and download-progress events to Angular HttpEvents', () => {
    const req = new HttpRequest('GET', baseUrl);

    expect(toHttpProgressEvent({ kind: 'sent' }, req)).toEqual({ type: HttpEventType.Sent });

    const headerEvent = toHttpProgressEvent(
      {
        kind: 'response-header',
        status: 200,
        statusText: 'OK',
        headers: { 'content-length': ['100'] },
        url: '',
      },
      req,
    );
    expect(headerEvent).toBeInstanceOf(HttpHeaderResponse);
    expect((headerEvent as HttpHeaderResponse).status).toBe(200);
    expect((headerEvent as HttpHeaderResponse).headers.get('content-length')).toBe('100');
    expect((headerEvent as HttpHeaderResponse).url).toBe(baseUrl);

    const progressEvent = toHttpProgressEvent(
      { kind: 'download-progress', loaded: 50, total: 100, partialText: 'hello' },
      req,
    );
    expect(progressEvent).toEqual({
      type: HttpEventType.DownloadProgress,
      loaded: 50,
      total: 100,
      partialText: 'hello',
    });
  });

  it('accumulates partialTextDelta into cumulative partialText using the provided buffer', () => {
    const req = new HttpRequest('GET', baseUrl, { responseType: 'text' });
    const buffer = { text: '' };

    const ev1 = toHttpProgressEvent(
      { kind: 'download-progress', loaded: 5, total: 15, partialTextDelta: 'Hello' },
      req,
      buffer,
    );
    const ev2 = toHttpProgressEvent(
      { kind: 'download-progress', loaded: 7, total: 15, partialTextDelta: '' },
      req,
      buffer,
    );
    const ev3 = toHttpProgressEvent(
      { kind: 'download-progress', loaded: 15, total: 15, partialTextDelta: ' 🌍!' },
      req,
      buffer,
    );

    expect(ev1).toEqual({
      type: HttpEventType.DownloadProgress,
      loaded: 5,
      total: 15,
      partialText: 'Hello',
    });
    expect(ev2).toEqual({
      type: HttpEventType.DownloadProgress,
      loaded: 7,
      total: 15,
      partialText: 'Hello',
    });
    expect(ev3).toEqual({
      type: HttpEventType.DownloadProgress,
      loaded: 15,
      total: 15,
      partialText: 'Hello 🌍!',
    });

    // Without a buffer, partialTextDelta maps directly to partialText
    expect(
      toHttpProgressEvent({ kind: 'download-progress', loaded: 5, partialTextDelta: 'Hello' }, req),
    ).toEqual({
      type: HttpEventType.DownloadProgress,
      loaded: 5,
      partialText: 'Hello',
    });
  });

  it('resets the accumulated partialText buffer on sent and response-header events', () => {
    const req = new HttpRequest('GET', baseUrl, { responseType: 'text' });
    const buffer = { text: '' };

    toHttpProgressEvent(
      { kind: 'download-progress', loaded: 5, partialTextDelta: 'stale' },
      req,
      buffer,
    );
    expect(buffer.text).toBe('stale');

    // Reset via 'sent'
    toHttpProgressEvent({ kind: 'sent' }, req, buffer);
    expect(buffer.text).toBe('');

    const afterSent = toHttpProgressEvent(
      { kind: 'download-progress', loaded: 4, partialTextDelta: 'try2' },
      req,
      buffer,
    );
    expect(afterSent).toEqual({
      type: HttpEventType.DownloadProgress,
      loaded: 4,
      partialText: 'try2',
    });

    // Reset via 'response-header'
    toHttpProgressEvent(
      {
        kind: 'response-header',
        status: 200,
        statusText: 'OK',
        headers: {},
        url: baseUrl,
      },
      req,
      buffer,
    );
    expect(buffer.text).toBe('');

    const afterHeader = toHttpProgressEvent(
      { kind: 'download-progress', loaded: 4, partialTextDelta: 'try3' },
      req,
      buffer,
    );
    expect(afterHeader).toEqual({
      type: HttpEventType.DownloadProgress,
      loaded: 4,
      partialText: 'try3',
    });
  });

  it('preserves backward-compatible legacy partialText pass-through when partialTextDelta is absent', () => {
    const req = new HttpRequest('GET', baseUrl, { responseType: 'text' });
    const buffer = { text: '' };

    const ev1 = toHttpProgressEvent(
      { kind: 'download-progress', loaded: 5, partialText: 'hello' },
      req,
      buffer,
    );
    const ev2 = toHttpProgressEvent(
      { kind: 'download-progress', loaded: 11, partialText: 'hello world' },
      req,
      buffer,
    );

    expect(ev1).toEqual({
      type: HttpEventType.DownloadProgress,
      loaded: 5,
      partialText: 'hello',
    });
    expect(ev2).toEqual({
      type: HttpEventType.DownloadProgress,
      loaded: 11,
      partialText: 'hello world',
    });
    expect(buffer.text).toBe('hello world');
  });
});

// ---------------------------------------------------------------------------
// matchWorkerRoute
// ---------------------------------------------------------------------------

describe('matchWorkerRoute', () => {
  const routes = [
    { pattern: /\/api\/secure\//, worker: 'secure', priority: 10 },
    { pattern: /\/api\//, worker: 'public', priority: 1 },
  ];

  it('returns null when no routes are provided', () => {
    expect(matchWorkerRoute('https://api.example.com/data', [])).toBeNull();
  });

  it('returns null when no route matches', () => {
    expect(matchWorkerRoute('https://cdn.example.com/image.png', routes)).toBeNull();
  });

  it('matches the highest-priority route first', () => {
    const url = 'https://api.example.com/api/secure/reports';
    expect(matchWorkerRoute(url, routes)).toBe('secure');
  });

  it('falls through to lower-priority route when high-priority does not match', () => {
    const url = 'https://api.example.com/api/public/users';
    expect(matchWorkerRoute(url, routes)).toBe('public');
  });

  it('accepts string patterns (converted to RegExp)', () => {
    const stringRoutes = [{ pattern: '/api/', worker: 'public', priority: 0 }];
    expect(matchWorkerRoute('https://api.example.com/api/data', stringRoutes)).toBe('public');
  });

  it('handles routes without explicit priority (default 0)', () => {
    const noPriorityRoutes = [
      { pattern: /\/api\//, worker: 'public' },
      { pattern: /\/secure\//, worker: 'secure' },
    ];
    expect(matchWorkerRoute('https://api.example.com/api/data', noPriorityRoutes)).toBe('public');
  });

  it('returns the first match when priorities are equal', () => {
    const samePriorityRoutes = [
      { pattern: /\/first\//, worker: 'first', priority: 5 },
      { pattern: /\/second\//, worker: 'second', priority: 5 },
    ];
    expect(matchWorkerRoute('https://api.example.com/first/data', samePriorityRoutes)).toBe(
      'first',
    );
  });

  it('does not mutate the original routes array', () => {
    const original = [
      { pattern: /\/b\//, worker: 'b', priority: 1 },
      { pattern: /\/a\//, worker: 'a', priority: 2 },
    ];
    const copy = [...original];
    matchWorkerRoute('https://api.example.com/a/data', original);

    expect(original).toEqual(copy);
  });

  it('preserves stable ordering for equal priorities when multiple rules match', () => {
    const equalPriority = [
      { pattern: '/api/', worker: 'first', priority: 5 },
      { pattern: '/api/items', worker: 'second', priority: 5 },
    ];

    expect(matchWorkerRoute('https://api.example.com/api/items', equalPriority)).toBe('first');
  });

  it('returns identical results across repeated calls with the same array without mutating it', () => {
    const sharedRoutes = [
      { pattern: '/api/', worker: 'public', priority: 1 },
      { pattern: '/api/admin/', worker: 'admin', priority: 10 },
    ];
    const snapshot = [...sharedRoutes];
    const sortSpy = vi.spyOn(Array.prototype, 'sort');

    try {
      expect(matchWorkerRoute('https://api.example.com/api/admin/users', sharedRoutes)).toBe(
        'admin',
      );
      expect(matchWorkerRoute('https://api.example.com/api/public/users', sharedRoutes)).toBe(
        'public',
      );
      expect(matchWorkerRoute('https://api.example.com/api/admin/roles', sharedRoutes)).toBe(
        'admin',
      );

      expect(sortSpy).toHaveBeenCalledTimes(1);
      expect(sharedRoutes).toEqual(snapshot);
    } finally {
      sortSpy.mockRestore();
    }
  });

  it('invalidates the cache when the caller mutates the routes array in place', () => {
    const mutableRoutes: Array<{ pattern: RegExp | string; worker: string; priority?: number }> = [
      { pattern: '/api/', worker: 'public', priority: 1 },
    ];

    expect(matchWorkerRoute('https://api.example.com/api/secret', mutableRoutes)).toBe('public');

    // Push a higher-priority route in place
    mutableRoutes.push({ pattern: '/api/secret', worker: 'secure', priority: 10 });
    expect(matchWorkerRoute('https://api.example.com/api/secret', mutableRoutes)).toBe('secure');

    // Mutate an existing route property in place
    mutableRoutes[1].worker = 'vault';
    expect(matchWorkerRoute('https://api.example.com/api/secret', mutableRoutes)).toBe('vault');

    // Replace an element in place
    mutableRoutes[1] = { pattern: '/api/secret', worker: 'replaced', priority: 20 };
    expect(matchWorkerRoute('https://api.example.com/api/secret', mutableRoutes)).toBe('replaced');
  });
});
