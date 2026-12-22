import { HttpHeaders, HttpParams, HttpRequest } from '@angular/common/http';
import { describe, expect, it, vi } from 'vitest';

import { matchWorkerRoute, toHttpResponse, toSerializableRequest } from './worker-request-adapter';
import type { SerializableResponse } from './worker-http-backend.types';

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
