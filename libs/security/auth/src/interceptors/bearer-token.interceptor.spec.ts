import '@angular/compiler';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DOCUMENT, PLATFORM_ID } from '@angular/core';
import {
  HttpClient,
  HttpHeaders,
  HttpRequest,
  type HttpEvent,
  type HttpHandlerFn,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom, of } from 'rxjs';
import { withBearerToken } from './bearer-token.interceptor';

describe('withBearerToken', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('attaches Authorization: Bearer <token> on same-origin relative and absolute URLs (sync getter)', () => {
    const interceptor = withBearerToken(() => 'access-token-123');
    const nextHandler = vi.fn<HttpHandlerFn>().mockReturnValue(of({} as HttpEvent<unknown>));

    const relativeReq = new HttpRequest('GET', '/api/profile');
    const sameOriginReq = new HttpRequest('POST', `${window.location.origin}/api/orders`, {});

    TestBed.runInInjectionContext(() => {
      interceptor(relativeReq, nextHandler).subscribe();
      interceptor(sameOriginReq, nextHandler).subscribe();
    });

    const firstReq = nextHandler.mock.calls[0][0];
    const secondReq = nextHandler.mock.calls[1][0];
    expect(firstReq.headers.get('Authorization')).toBe('Bearer access-token-123');
    expect(secondReq.headers.get('Authorization')).toBe('Bearer access-token-123');
  });

  it('supports async Promise token getters', async () => {
    const interceptor = withBearerToken(async () => 'async-token-456');
    const nextHandler = vi.fn<HttpHandlerFn>().mockReturnValue(of({} as HttpEvent<unknown>));

    const req = new HttpRequest('GET', '/api/async');
    const obs$ = TestBed.runInInjectionContext(() => interceptor(req, nextHandler));
    await firstValueFrom(obs$);

    expect(nextHandler).toHaveBeenCalledTimes(1);
    expect(nextHandler.mock.calls[0][0].headers.get('Authorization')).toBe(
      'Bearer async-token-456',
    );
  });

  it('omits Authorization header silently when sync or async getter returns null, undefined, or blank', async () => {
    const syncNext = vi.fn<HttpHandlerFn>().mockReturnValue(of({} as HttpEvent<unknown>));
    const req = new HttpRequest('GET', '/api/public');

    TestBed.runInInjectionContext(() => {
      withBearerToken(() => null)(req, syncNext).subscribe();
      withBearerToken(() => undefined)(req, syncNext).subscribe();
      withBearerToken(() => '   ')(req, syncNext).subscribe();
    });

    expect(syncNext).toHaveBeenNthCalledWith(1, req);
    expect(syncNext).toHaveBeenNthCalledWith(2, req);
    expect(syncNext).toHaveBeenNthCalledWith(3, req);

    const asyncNext = vi.fn<HttpHandlerFn>().mockReturnValue(of({} as HttpEvent<unknown>));
    const obs$ = TestBed.runInInjectionContext(() =>
      withBearerToken(async () => null)(req, asyncNext),
    );
    await firstValueFrom(obs$);
    expect(asyncNext).toHaveBeenCalledWith(req);
  });

  it('does NOT overwrite an existing Authorization header', () => {
    const getToken = vi.fn(() => 'should-not-be-used');
    const interceptor = withBearerToken(getToken);
    const nextHandler = vi.fn<HttpHandlerFn>().mockReturnValue(of({} as HttpEvent<unknown>));

    const req = new HttpRequest('GET', '/api/data', {
      headers: new HttpHeaders({ Authorization: 'Basic dXNlcjpwYXNz' }),
    });

    TestBed.runInInjectionContext(() => {
      interceptor(req, nextHandler).subscribe();
    });

    expect(getToken).not.toHaveBeenCalled();
    expect(nextHandler).toHaveBeenCalledWith(req);
    expect(nextHandler.mock.calls[0][0].headers.get('Authorization')).toBe('Basic dXNlcjpwYXNz');
  });

  it('blocks cross-origin, protocol-relative, non-HTTP(S), and malformed URLs by default', () => {
    const getToken = vi.fn(() => 'secret-token');
    const interceptor = withBearerToken(getToken);
    const nextHandler = vi.fn<HttpHandlerFn>().mockReturnValue(of({} as HttpEvent<unknown>));

    const crossOriginReq = new HttpRequest('GET', 'https://untrusted.example/api');
    const protocolRelativeReq = new HttpRequest('GET', '//untrusted.example/api');
    const dataReq = new HttpRequest('GET', 'data:text/plain,hello');
    const blobReq = new HttpRequest('GET', `blob:${window.location.origin}/abc`);
    const malformedReq = new HttpRequest('GET', 'http://[::1');

    TestBed.runInInjectionContext(() => {
      interceptor(crossOriginReq, nextHandler).subscribe();
      interceptor(protocolRelativeReq, nextHandler).subscribe();
      interceptor(dataReq, nextHandler).subscribe();
      interceptor(blobReq, nextHandler).subscribe();
      interceptor(malformedReq, nextHandler).subscribe();
    });

    expect(getToken).not.toHaveBeenCalled();
    expect(nextHandler).toHaveBeenNthCalledWith(1, crossOriginReq);
    expect(nextHandler).toHaveBeenNthCalledWith(2, protocolRelativeReq);
    expect(nextHandler).toHaveBeenNthCalledWith(3, dataReq);
    expect(nextHandler).toHaveBeenNthCalledWith(4, blobReq);
    expect(nextHandler).toHaveBeenNthCalledWith(5, malformedReq);
  });

  it('attaches header on explicitly allowlisted origins and ignores invalid allowlist entries', () => {
    const interceptor = withBearerToken(() => 'api-token', {
      allowedOrigins: [
        'https://api.example.com/v2/ignored-path',
        'HTTPS://PARTNER.EXAMPLE.COM:8443/',
        'not-a-valid-url',
        'javascript:alert(1)',
      ],
    });
    const nextHandler = vi.fn<HttpHandlerFn>().mockReturnValue(of({} as HttpEvent<unknown>));

    const allowedReq = new HttpRequest('GET', 'https://api.example.com/users');
    const allowedPortReq = new HttpRequest('POST', 'https://partner.example.com:8443/sync', {});
    const disallowedReq = new HttpRequest('GET', 'https://other.example.com/users');

    TestBed.runInInjectionContext(() => {
      interceptor(allowedReq, nextHandler).subscribe();
      interceptor(allowedPortReq, nextHandler).subscribe();
      interceptor(disallowedReq, nextHandler).subscribe();
    });

    expect(nextHandler.mock.calls[0][0].headers.get('Authorization')).toBe('Bearer api-token');
    expect(nextHandler.mock.calls[1][0].headers.get('Authorization')).toBe('Bearer api-token');
    expect(nextHandler).toHaveBeenNthCalledWith(3, disallowedReq);
  });

  it('supports custom headerName and custom or empty scheme prefix', () => {
    const nextHandler = vi.fn<HttpHandlerFn>().mockReturnValue(of({} as HttpEvent<unknown>));
    const req = new HttpRequest('GET', '/api/custom');

    TestBed.runInInjectionContext(() => {
      withBearerToken(() => 'tok-1', { headerName: 'X-Auth-Token', scheme: 'Token' })(
        req,
        nextHandler,
      ).subscribe();
      withBearerToken(() => 'tok-2', { headerName: 'X-Api-Key', scheme: '' })(
        req,
        nextHandler,
      ).subscribe();
    });

    expect(nextHandler.mock.calls[0][0].headers.get('X-Auth-Token')).toBe('Token tok-1');
    expect(nextHandler.mock.calls[1][0].headers.get('X-Api-Key')).toBe('tok-2');
  });

  it('fails closed in SSR and when document origin is opaque or missing', () => {
    const getToken = vi.fn(() => 'secret-token');
    const interceptor = withBearerToken(getToken);
    const req = new HttpRequest('GET', '/api/me');

    // SSR
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });
    const ssrNext = vi.fn<HttpHandlerFn>().mockReturnValue(of({} as HttpEvent<unknown>));
    TestBed.runInInjectionContext(() => {
      interceptor(req, ssrNext).subscribe();
    });
    expect(ssrNext).toHaveBeenCalledWith(req);
    expect(getToken).not.toHaveBeenCalled();

    // Opaque origin
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: DOCUMENT, useValue: { location: { origin: 'null' } } },
      ],
    });
    const opaqueNext = vi.fn<HttpHandlerFn>().mockReturnValue(of({} as HttpEvent<unknown>));
    TestBed.runInInjectionContext(() => {
      interceptor(req, opaqueNext).subscribe();
    });
    expect(opaqueNext).toHaveBeenCalledWith(req);
    expect(getToken).not.toHaveBeenCalled();
  });

  it('integrates cleanly with Angular HttpClient and HttpTestingController', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(
          withInterceptors([
            withBearerToken(() => 'jwt-access-token', {
              allowedOrigins: ['https://api.example.com'],
            }),
          ]),
        ),
        provideHttpClientTesting(),
      ],
    });

    const http = TestBed.inject(HttpClient);
    const httpMock = TestBed.inject(HttpTestingController);

    http.get('/api/profile').subscribe();
    expect(httpMock.expectOne('/api/profile').request.headers.get('Authorization')).toBe(
      'Bearer jwt-access-token',
    );

    http.get('https://api.example.com/v1/items').subscribe();
    expect(
      httpMock.expectOne('https://api.example.com/v1/items').request.headers.get('Authorization'),
    ).toBe('Bearer jwt-access-token');

    http.get('https://third-party.example/track').subscribe();
    expect(
      httpMock.expectOne('https://third-party.example/track').request.headers.get('Authorization'),
    ).toBeNull();

    httpMock.verify();
  });
});
