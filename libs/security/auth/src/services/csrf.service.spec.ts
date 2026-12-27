import '@angular/compiler';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DOCUMENT, PLATFORM_ID } from '@angular/core';
import {
  HttpClient,
  HttpRequest,
  HttpHandlerFn,
  type HttpEvent,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { of } from 'rxjs';
import { CsrfService, CSRF_CONFIG, withCsrfHeader } from './csrf.service';
import { WebCryptoService } from '@angular-helpers/security/crypto';
import { provideSecurity } from '@angular-helpers/security';
import { withCsrf } from '@angular-helpers/security';

describe('CsrfService & withCsrfHeader', () => {
  let service: CsrfService;
  let mockWebCrypto: {
    generateRandomBytes: ReturnType<typeof vi.fn>;
    isSupported: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();

    mockWebCrypto = {
      generateRandomBytes: vi.fn().mockReturnValue(new Uint8Array([0xaa, 0xbb, 0xcc, 0xdd])),
      isSupported: vi.fn().mockReturnValue(true),
    };

    TestBed.configureTestingModule({
      providers: [
        CsrfService,
        { provide: WebCryptoService, useValue: mockWebCrypto },
        { provide: PLATFORM_ID, useValue: 'browser' },
      ],
    });
    service = TestBed.inject(CsrfService);
  });

  afterEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    TestBed.resetTestingModule();
  });

  describe('isSupported', () => {
    it('returns true in browser environment', () => {
      expect(service.isSupported()).toBe(true);
    });

    it('returns false in server environment (SSR)', () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          CsrfService,
          { provide: WebCryptoService, useValue: mockWebCrypto },
          { provide: PLATFORM_ID, useValue: 'server' },
        ],
      });
      const ssrService = TestBed.inject(CsrfService);
      expect(ssrService.isSupported()).toBe(false);
    });
  });

  describe('generateToken', () => {
    it('generates a hex string from random bytes', () => {
      const token = service.generateToken();
      expect(mockWebCrypto.generateRandomBytes).toHaveBeenCalledWith(32);
      expect(token).toBe('aabbccdd');
    });
  });

  describe('storeToken, getToken, clearToken (default sessionStorage)', () => {
    it('stores token in sessionStorage with default key', () => {
      service.storeToken('secret-csrf-token');
      expect(sessionStorage.getItem('__csrf_token__')).toBe('secret-csrf-token');
      expect(service.getToken()).toBe('secret-csrf-token');
    });

    it('clears token from sessionStorage', () => {
      service.storeToken('token-to-clear');
      service.clearToken();
      expect(sessionStorage.getItem('__csrf_token__')).toBeNull();
      expect(service.getToken()).toBeNull();
    });

    it('returns null and no-ops when outside browser', () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          CsrfService,
          { provide: WebCryptoService, useValue: mockWebCrypto },
          { provide: PLATFORM_ID, useValue: 'server' },
        ],
      });
      const ssrService = TestBed.inject(CsrfService);

      expect(ssrService.getToken()).toBeNull();
      ssrService.storeToken('any');
      ssrService.clearToken();
    });
  });

  describe('custom config (localStorage & custom key)', () => {
    it('persists in localStorage when configured', () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          CsrfService,
          { provide: WebCryptoService, useValue: mockWebCrypto },
          { provide: PLATFORM_ID, useValue: 'browser' },
          {
            provide: CSRF_CONFIG,
            useValue: { storage: 'local', storageKey: 'custom_csrf_key' },
          },
        ],
      });
      const customService = TestBed.inject(CsrfService);

      customService.storeToken('custom-token');
      expect(localStorage.getItem('custom_csrf_key')).toBe('custom-token');
      expect(sessionStorage.getItem('custom_csrf_key')).toBeNull();
      expect(customService.getToken()).toBe('custom-token');

      customService.clearToken();
      expect(localStorage.getItem('custom_csrf_key')).toBeNull();
    });
  });

  describe('withCsrfHeader interceptor', () => {
    it('injects X-CSRF-Token header on POST/PUT/PATCH/DELETE when token is present', () => {
      service.storeToken('valid-csrf-token');

      const interceptor = withCsrfHeader();
      const nextHandler: HttpHandlerFn = vi.fn().mockReturnValue(of({} as HttpEvent<unknown>));

      const postReq = new HttpRequest('POST', '/api/data', { item: 1 });
      TestBed.runInInjectionContext(() => {
        interceptor(postReq, nextHandler);
      });

      expect(nextHandler).toHaveBeenCalledWith(
        expect.objectContaining({
          headers: expect.objectContaining({
            lazyUpdate: expect.arrayContaining([
              expect.objectContaining({ name: 'X-CSRF-Token', value: 'valid-csrf-token' }),
            ]),
          }),
        }),
      );
    });

    it('does NOT inject header on GET/HEAD requests', () => {
      service.storeToken('valid-csrf-token');

      const interceptor = withCsrfHeader();
      const nextHandler: HttpHandlerFn = vi.fn().mockReturnValue(of({} as HttpEvent<unknown>));

      const getReq = new HttpRequest('GET', '/api/data');
      TestBed.runInInjectionContext(() => {
        interceptor(getReq, nextHandler);
      });

      expect(nextHandler).toHaveBeenCalledWith(getReq);
    });

    it('does NOT inject header when no token is stored', () => {
      const interceptor = withCsrfHeader();
      const nextHandler: HttpHandlerFn = vi.fn().mockReturnValue(of({} as HttpEvent<unknown>));

      const postReq = new HttpRequest('POST', '/api/data', {});
      TestBed.runInInjectionContext(() => {
        interceptor(postReq, nextHandler);
      });

      expect(nextHandler).toHaveBeenCalledWith(postReq);
    });

    it('supports custom headerName and custom methods', () => {
      service.storeToken('my-token');

      const interceptor = withCsrfHeader({
        headerName: 'X-Custom-CSRF',
        methods: ['POST', 'GET'],
      });
      const nextHandler: HttpHandlerFn = vi.fn().mockReturnValue(of({} as HttpEvent<unknown>));

      const getReq = new HttpRequest('GET', '/api/data');
      TestBed.runInInjectionContext(() => {
        interceptor(getReq, nextHandler);
      });

      expect(nextHandler).toHaveBeenCalledWith(
        expect.objectContaining({
          headers: expect.objectContaining({
            lazyUpdate: expect.arrayContaining([
              expect.objectContaining({ name: 'X-Custom-CSRF', value: 'my-token' }),
            ]),
          }),
        }),
      );
    });

    it('injects header on same-origin absolute URLs and relative paths', () => {
      service.storeToken('valid-csrf-token');

      const interceptor = withCsrfHeader();
      const nextHandler: HttpHandlerFn = vi.fn().mockReturnValue(of({} as HttpEvent<unknown>));

      const sameOriginReq = new HttpRequest('POST', `${window.location.origin}/api/orders`, {});
      TestBed.runInInjectionContext(() => {
        interceptor(sameOriginReq, nextHandler);
      });

      expect(nextHandler).toHaveBeenCalledWith(
        expect.objectContaining({
          headers: expect.objectContaining({
            lazyUpdate: expect.arrayContaining([
              expect.objectContaining({ name: 'X-CSRF-Token', value: 'valid-csrf-token' }),
            ]),
          }),
        }),
      );
    });

    it('does NOT inject header on cross-origin absolute URLs or protocol-relative URLs', () => {
      service.storeToken('valid-csrf-token');

      const interceptor = withCsrfHeader();
      const nextHandler: HttpHandlerFn = vi.fn().mockReturnValue(of({} as HttpEvent<unknown>));

      const crossOriginReq = new HttpRequest('POST', 'https://third-party.example/collect', {});
      const protocolRelativeReq = new HttpRequest('POST', '//third-party.example/collect', {});

      TestBed.runInInjectionContext(() => {
        interceptor(crossOriginReq, nextHandler);
        interceptor(protocolRelativeReq, nextHandler);
      });

      expect(nextHandler).toHaveBeenNthCalledWith(1, crossOriginReq);
      expect(nextHandler).toHaveBeenNthCalledWith(2, protocolRelativeReq);
    });

    it('injects header on explicitly allowlisted cross-origin URLs and ignores invalid entries', () => {
      service.storeToken('valid-csrf-token');

      const interceptor = withCsrfHeader({
        allowedOrigins: [
          'https://api.example.com/v1/ignored-path',
          'HTTPS://PARTNER.EXAMPLE.COM:8443/',
          'not-a-valid-url',
          'data:text/plain,ignored',
        ],
      });
      const nextHandler: HttpHandlerFn = vi.fn().mockReturnValue(of({} as HttpEvent<unknown>));

      const allowedReq = new HttpRequest('POST', 'https://api.example.com/orders', {});
      const allowedPortReq = new HttpRequest('PUT', 'https://partner.example.com:8443/sync', {});
      const disallowedReq = new HttpRequest('POST', 'https://untrusted.example.com/collect', {});

      TestBed.runInInjectionContext(() => {
        interceptor(allowedReq, nextHandler);
        interceptor(allowedPortReq, nextHandler);
        interceptor(disallowedReq, nextHandler);
      });

      expect(nextHandler).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          headers: expect.objectContaining({
            lazyUpdate: expect.arrayContaining([
              expect.objectContaining({ name: 'X-CSRF-Token', value: 'valid-csrf-token' }),
            ]),
          }),
        }),
      );
      expect(nextHandler).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          headers: expect.objectContaining({
            lazyUpdate: expect.arrayContaining([
              expect.objectContaining({ name: 'X-CSRF-Token', value: 'valid-csrf-token' }),
            ]),
          }),
        }),
      );
      expect(nextHandler).toHaveBeenNthCalledWith(3, disallowedReq);
    });

    it('does NOT inject header on non-HTTP(S) schemes or malformed URLs', () => {
      service.storeToken('valid-csrf-token');

      const interceptor = withCsrfHeader();
      const nextHandler: HttpHandlerFn = vi.fn().mockReturnValue(of({} as HttpEvent<unknown>));

      const dataReq = new HttpRequest('POST', 'data:text/plain,hello', {});
      const blobReq = new HttpRequest('POST', `blob:${window.location.origin}/abc-123`, {});
      const malformedReq = new HttpRequest('POST', 'http://[::1', {});

      TestBed.runInInjectionContext(() => {
        interceptor(dataReq, nextHandler);
        interceptor(blobReq, nextHandler);
        interceptor(malformedReq, nextHandler);
      });

      expect(nextHandler).toHaveBeenNthCalledWith(1, dataReq);
      expect(nextHandler).toHaveBeenNthCalledWith(2, blobReq);
      expect(nextHandler).toHaveBeenNthCalledWith(3, malformedReq);
    });

    it('fails closed in SSR or when document origin is unavailable or opaque', () => {
      service.storeToken('valid-csrf-token');
      const interceptor = withCsrfHeader();
      const postReq = new HttpRequest('POST', '/api/data', {});

      // SSR platform
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          CsrfService,
          { provide: WebCryptoService, useValue: mockWebCrypto },
          { provide: PLATFORM_ID, useValue: 'server' },
        ],
      });
      const ssrNext: HttpHandlerFn = vi.fn().mockReturnValue(of({} as HttpEvent<unknown>));
      TestBed.runInInjectionContext(() => {
        interceptor(postReq, ssrNext);
      });
      expect(ssrNext).toHaveBeenCalledWith(postReq);

      // Opaque ('null') origin
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          CsrfService,
          { provide: WebCryptoService, useValue: mockWebCrypto },
          { provide: PLATFORM_ID, useValue: 'browser' },
          { provide: DOCUMENT, useValue: { location: { origin: 'null' } } },
        ],
      });
      const opaqueNext: HttpHandlerFn = vi.fn().mockReturnValue(of({} as HttpEvent<unknown>));
      TestBed.runInInjectionContext(() => {
        interceptor(postReq, opaqueNext);
      });
      expect(opaqueNext).toHaveBeenCalledWith(postReq);

      // Missing location
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          CsrfService,
          { provide: WebCryptoService, useValue: mockWebCrypto },
          { provide: PLATFORM_ID, useValue: 'browser' },
          { provide: DOCUMENT, useValue: {} },
        ],
      });
      const missingOriginNext: HttpHandlerFn = vi
        .fn()
        .mockReturnValue(of({} as HttpEvent<unknown>));
      TestBed.runInInjectionContext(() => {
        interceptor(postReq, missingOriginNext);
      });
      expect(missingOriginNext).toHaveBeenCalledWith(postReq);
    });

    it('restricts X-CSRF-Token via HttpClient integration with provideSecurity', () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          provideSecurity(withCsrf()),
          provideHttpClient(withInterceptors([withCsrfHeader()])),
          provideHttpClientTesting(),
        ],
      });

      const csrf = TestBed.inject(CsrfService);
      const http = TestBed.inject(HttpClient);
      const httpMock = TestBed.inject(HttpTestingController);

      csrf.storeToken('inert-csrf-marker-token-9f8e7d6c');

      http.post('/api/account', { ping: 'same-origin' }).subscribe();
      expect(httpMock.expectOne('/api/account').request.headers.get('X-CSRF-Token')).toBe(
        'inert-csrf-marker-token-9f8e7d6c',
      );

      http.post('https://third-party.example/collect', { ping: 'marker' }).subscribe();
      expect(
        httpMock
          .expectOne('https://third-party.example/collect')
          .request.headers.get('X-CSRF-Token'),
      ).toBeNull();

      http.post('//third-party.example/collect', { ping: 'marker' }).subscribe();
      expect(
        httpMock.expectOne('//third-party.example/collect').request.headers.get('X-CSRF-Token'),
      ).toBeNull();

      httpMock.verify();
    });
  });
});
