import '@angular/compiler';
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { PLATFORM_ID } from '@angular/core';
import { webcrypto } from 'node:crypto';
import { WebCryptoService } from '@angular-helpers/security/crypto';
import { OAuthPkceService, OAUTH_PKCE_CONFIG } from './oauth-pkce.service';

describe('OAuthPkceService', () => {
  let service: OAuthPkceService;

  beforeAll(() => {
    vi.stubGlobal('crypto', webcrypto);
    (window as unknown as { isSecureContext: boolean }).isSecureContext = true;
  });

  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        WebCryptoService,
        OAuthPkceService,
        { provide: PLATFORM_ID, useValue: 'browser' },
      ],
    });
    service = TestBed.inject(OAuthPkceService);
  });

  afterEach(() => {
    sessionStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  describe('isSupported', () => {
    it('returns true in a browser environment with Web Crypto and sessionStorage', () => {
      expect(service.isSupported()).toBe(true);
    });

    it('returns false in SSR (server platform)', () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          WebCryptoService,
          OAuthPkceService,
          { provide: PLATFORM_ID, useValue: 'server' },
        ],
      });
      const ssrService = TestBed.inject(OAuthPkceService);
      expect(ssrService.isSupported()).toBe(false);
    });

    it('returns false when sessionStorage access throws', () => {
      const spy = vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
        throw new Error('SecurityError');
      });
      expect(service.isSupported()).toBe(false);
      spy.mockRestore();
    });
  });

  describe('generateCodeVerifier', () => {
    it('generates an RFC 7636 compliant 43-character base64url verifier by default', () => {
      const verifier = service.generateCodeVerifier();
      expect(verifier).toHaveLength(43);
      expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    });

    it('supports custom byte lengths between 32 and 96', () => {
      const verifier64 = service.generateCodeVerifier(64);
      const verifier96 = service.generateCodeVerifier(96);
      expect(verifier64).toHaveLength(86);
      expect(verifier96).toHaveLength(128);
      expect(verifier96).toMatch(/^[A-Za-z0-9_-]{128}$/);
    });

    it('produces distinct values across calls', () => {
      const a = service.generateCodeVerifier();
      const b = service.generateCodeVerifier();
      expect(a).not.toBe(b);
    });

    it('throws RangeError for invalid byteLength', () => {
      expect(() => service.generateCodeVerifier(16)).toThrow(RangeError);
      expect(() => service.generateCodeVerifier(97)).toThrow(RangeError);
      expect(() => service.generateCodeVerifier(32.5)).toThrow(RangeError);
    });

    it('returns empty string in SSR without throwing', () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [OAuthPkceService, { provide: PLATFORM_ID, useValue: 'server' }],
      });
      const ssrService = TestBed.inject(OAuthPkceService);
      expect(ssrService.generateCodeVerifier()).toBe('');
    });
  });

  describe('generateCodeChallenge', () => {
    it('matches the IETF RFC 7636 Appendix B SHA-256 S256 test vector', async () => {
      // RFC 7636 Appendix B:
      // code_verifier = dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk
      // code_challenge = E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM
      const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
      const challenge = await service.generateCodeChallenge(verifier);
      expect(challenge).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
    });

    it('rejects invalid code_verifier inputs', async () => {
      await expect(service.generateCodeChallenge('too-short')).rejects.toThrow(
        /Invalid PKCE code_verifier/,
      );
      await expect(service.generateCodeChallenge('a'.repeat(129))).rejects.toThrow(
        /Invalid PKCE code_verifier/,
      );
      await expect(service.generateCodeChallenge(`${'a'.repeat(42)}!`)).rejects.toThrow(
        /Invalid PKCE code_verifier/,
      );
    });

    it('returns empty string in SSR without throwing', async () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [OAuthPkceService, { provide: PLATFORM_ID, useValue: 'server' }],
      });
      const ssrService = TestBed.inject(OAuthPkceService);
      expect(await ssrService.generateCodeChallenge('short')).toBe('');
    });
  });

  describe('generateState', () => {
    it('generates a base64url state string with default 32 bytes', () => {
      const state = service.generateState();
      expect(state).toHaveLength(43);
      expect(state).toMatch(/^[A-Za-z0-9_-]{43}$/);
    });

    it('throws RangeError for byteLength < 16 or non-integer', () => {
      expect(() => service.generateState(8)).toThrow(RangeError);
      expect(() => service.generateState(16.5)).toThrow(RangeError);
    });

    it('returns empty string in SSR without throwing', () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [OAuthPkceService, { provide: PLATFORM_ID, useValue: 'server' }],
      });
      const ssrService = TestBed.inject(OAuthPkceService);
      expect(ssrService.generateState()).toBe('');
    });
  });

  describe('createAuthorizationUrl & consumeCallback', () => {
    it('builds a valid S256 authorization URL, persists ephemeral state, and validates callback once', async () => {
      const auth = await service.createAuthorizationUrl({
        authorizationEndpoint: 'https://auth.example.com/oauth/authorize',
        clientId: 'spa-client-123',
        redirectUri: 'https://app.example.com/callback',
        scope: ['openid', 'profile', 'email'],
        extraParams: {
          prompt: 'login',
          audience: 'https://api.example.com',
          // Reserved parameters in extraParams must not overwrite PKCE parameters
          code_challenge_method: 'plain',
          response_type: 'token',
        },
      });

      expect(auth).not.toBeNull();
      const parsed = new URL(auth!.url);
      expect(parsed.origin).toBe('https://auth.example.com');
      expect(parsed.pathname).toBe('/oauth/authorize');
      expect(parsed.searchParams.get('response_type')).toBe('code');
      expect(parsed.searchParams.get('client_id')).toBe('spa-client-123');
      expect(parsed.searchParams.get('redirect_uri')).toBe('https://app.example.com/callback');
      expect(parsed.searchParams.get('code_challenge')).toBe(auth!.codeChallenge);
      expect(parsed.searchParams.get('code_challenge_method')).toBe('S256');
      expect(parsed.searchParams.get('state')).toBe(auth!.state);
      expect(parsed.searchParams.get('scope')).toBe('openid profile email');
      expect(parsed.searchParams.get('prompt')).toBe('login');
      expect(parsed.searchParams.get('audience')).toBe('https://api.example.com');
      expect(auth!.codeChallengeMethod).toBe('S256');

      const storageKey = `__oauth_pkce__:${auth!.state}`;
      expect(sessionStorage.getItem(storageKey)).not.toBeNull();

      // Consume callback via full URL
      const consumed = service.consumeCallback(
        `https://app.example.com/callback?code=auth-code-999&state=${encodeURIComponent(auth!.state)}`,
      );
      expect(consumed).toEqual({
        ok: true,
        code: 'auth-code-999',
        state: auth!.state,
        codeVerifier: auth!.codeVerifier,
        redirectUri: 'https://app.example.com/callback',
      });

      // Entry must be cleared from sessionStorage (single-use)
      expect(sessionStorage.getItem(storageKey)).toBeNull();

      // Replaying the same callback must fail with invalid_state
      const replayed = service.consumeCallback({ code: 'auth-code-999', state: auth!.state });
      expect(replayed).toEqual({
        ok: false,
        error: 'invalid_state',
        state: auth!.state,
      });
    });

    it('supports string scopes, URLSearchParams, and query string callback inputs', async () => {
      const auth = await service.createAuthorizationUrl({
        authorizationEndpoint: 'https://auth.example.com/authorize',
        clientId: 'client-1',
        redirectUri: 'https://app.example.com/cb',
        scope: '  read:items write:items  ',
      });

      const url = new URL(auth!.url);
      expect(url.searchParams.get('scope')).toBe('read:items write:items');

      const params = new URLSearchParams({ code: 'code-abc', state: auth!.state });
      const result = service.consumeCallback(params);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.code).toBe('code-abc');
        expect(result.codeVerifier).toBe(auth!.codeVerifier);
      }

      const auth2 = await service.createAuthorizationUrl({
        authorizationEndpoint: 'https://auth.example.com/authorize',
        clientId: 'client-1',
        redirectUri: 'https://app.example.com/cb',
      });
      const result2 = service.consumeCallback(`?code=code-def&state=${auth2!.state}`);
      expect(result2.ok).toBe(true);
    });

    it('rejects missing state, mismatched state, missing code, and OAuth error responses', async () => {
      expect(service.consumeCallback('?code=abc')).toEqual({
        ok: false,
        error: 'missing_state',
      });

      expect(service.consumeCallback({ code: 'abc', state: 'unknown-state' })).toEqual({
        ok: false,
        error: 'invalid_state',
        state: 'unknown-state',
      });

      const authForMissingCode = await service.createAuthorizationUrl({
        authorizationEndpoint: 'https://auth.example.com/authorize',
        clientId: 'client-1',
        redirectUri: 'https://app.example.com/cb',
      });
      expect(service.consumeCallback({ state: authForMissingCode!.state })).toEqual({
        ok: false,
        error: 'missing_code',
        state: authForMissingCode!.state,
      });
      expect(sessionStorage.getItem(`__oauth_pkce__:${authForMissingCode!.state}`)).toBeNull();

      const authForOAuthError = await service.createAuthorizationUrl({
        authorizationEndpoint: 'https://auth.example.com/authorize',
        clientId: 'client-1',
        redirectUri: 'https://app.example.com/cb',
      });
      expect(
        service.consumeCallback({
          state: authForOAuthError!.state,
          error: 'access_denied',
          error_description: 'User denied consent',
        }),
      ).toEqual({
        ok: false,
        error: 'oauth_error',
        oauthError: 'access_denied',
        errorDescription: 'User denied consent',
        state: authForOAuthError!.state,
      });
      expect(sessionStorage.getItem(`__oauth_pkce__:${authForOAuthError!.state}`)).toBeNull();
    });

    it('rejects expired state and malformed sessionStorage records while clearing storage', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2027-01-01T00:00:00Z'));

      const auth = await service.createAuthorizationUrl({
        authorizationEndpoint: 'https://auth.example.com/authorize',
        clientId: 'client-1',
        redirectUri: 'https://app.example.com/cb',
      });

      vi.advanceTimersByTime(11 * 60 * 1000);

      const expired = service.consumeCallback({ code: 'abc', state: auth!.state });
      expect(expired).toEqual({
        ok: false,
        error: 'expired_state',
        state: auth!.state,
      });
      expect(sessionStorage.getItem(`__oauth_pkce__:${auth!.state}`)).toBeNull();

      // Malformed JSON in sessionStorage
      sessionStorage.setItem('__oauth_pkce__:corrupt-state', '{bad-json');
      expect(service.consumeCallback({ code: 'abc', state: 'corrupt-state' })).toEqual({
        ok: false,
        error: 'invalid_state',
        state: 'corrupt-state',
      });
      expect(sessionStorage.getItem('__oauth_pkce__:corrupt-state')).toBeNull();

      // Invalid record shape in sessionStorage
      sessionStorage.setItem(
        '__oauth_pkce__:bad-shape',
        JSON.stringify({
          codeVerifier: 'short',
          state: 'bad-shape',
          redirectUri: '/',
          createdAt: 1,
        }),
      );
      expect(service.consumeCallback({ code: 'abc', state: 'bad-shape' })).toEqual({
        ok: false,
        error: 'invalid_state',
        state: 'bad-shape',
      });
    });

    it('rejects invalid or non-HTTP(S) authorizationEndpoint and empty explicit state', async () => {
      await expect(
        service.createAuthorizationUrl({
          authorizationEndpoint: 'not-a-url',
          clientId: 'client-1',
          redirectUri: 'https://app.example.com/cb',
        }),
      ).rejects.toThrow(/Invalid OAuth authorizationEndpoint URL/);

      await expect(
        service.createAuthorizationUrl({
          authorizationEndpoint: 'javascript:alert(1)',
          clientId: 'client-1',
          redirectUri: 'https://app.example.com/cb',
        }),
      ).rejects.toThrow(/must use http: or https: protocol/);

      await expect(
        service.createAuthorizationUrl({
          authorizationEndpoint: 'https://auth.example.com/authorize',
          clientId: 'client-1',
          redirectUri: 'https://app.example.com/cb',
          state: '',
        }),
      ).rejects.toThrow(/OAuth state must be a non-empty string/);
    });

    it('supports custom OAUTH_PKCE_CONFIG storageKeyPrefix and clearPendingState', async () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          WebCryptoService,
          OAuthPkceService,
          { provide: PLATFORM_ID, useValue: 'browser' },
          {
            provide: OAUTH_PKCE_CONFIG,
            useValue: {
              storageKeyPrefix: 'custom_pkce:',
              verifierByteLength: 48,
              stateByteLength: 24,
              stateTtlMs: 0,
            },
          },
        ],
      });
      const customService = TestBed.inject(OAuthPkceService);

      const auth = await customService.createAuthorizationUrl({
        authorizationEndpoint: 'https://auth.example.com/authorize',
        clientId: 'client-1',
        redirectUri: 'https://app.example.com/cb',
      });

      expect(auth!.codeVerifier).toHaveLength(64);
      expect(auth!.state).toHaveLength(32);
      expect(sessionStorage.getItem(`custom_pkce:${auth!.state}`)).not.toBeNull();

      customService.clearPendingState(auth!.state);
      expect(sessionStorage.getItem(`custom_pkce:${auth!.state}`)).toBeNull();
    });

    it('returns safe no-op results in SSR without throwing', async () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [OAuthPkceService, { provide: PLATFORM_ID, useValue: 'server' }],
      });
      const ssrService = TestBed.inject(OAuthPkceService);

      expect(
        await ssrService.createAuthorizationUrl({
          authorizationEndpoint: 'https://auth.example.com/authorize',
          clientId: 'client-1',
          redirectUri: 'https://app.example.com/cb',
        }),
      ).toBeNull();

      expect(ssrService.consumeCallback('?code=123&state=abc')).toEqual({
        ok: false,
        error: 'unsupported',
      });

      expect(() => ssrService.clearPendingState('abc')).not.toThrow();
    });
  });
});
