import '@angular/compiler';
import { Component, Injector, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { webcrypto } from 'node:crypto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideSecurity } from '@angular-helpers/security';
import { withOAuthPkce } from '../index';
import { OAuthPkceService } from '../services/oauth-pkce.service';
import { injectOAuthPkce } from './inject-oauth-pkce';

describe('injectOAuthPkce', () => {
  beforeAll(() => {
    vi.stubGlobal('crypto', webcrypto);
    (window as unknown as { isSecureContext: boolean }).isSecureContext = true;
  });

  beforeEach(() => {
    sessionStorage.clear();
  });

  afterEach(() => {
    sessionStorage.clear();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('works zero-config without provideSecurity(withOAuthPkce()) and updates reactive signals', async () => {
    @Component({ template: '' })
    class LoginCmp {
      readonly pkce = injectOAuthPkce();
    }

    TestBed.configureTestingModule({
      imports: [LoginCmp],
    });

    expect(TestBed.inject(OAuthPkceService, null, { optional: true })).toBeNull();

    const fixture = TestBed.createComponent(LoginCmp);
    const cmp = fixture.componentInstance;

    expect(cmp.pkce.isSupported()).toBe(true);
    expect(cmp.pkce.busy()).toBe(false);
    expect(cmp.pkce.authorizationUrl()).toBeNull();
    expect(cmp.pkce.callbackResult()).toBeNull();
    expect(cmp.pkce.error()).toBeNull();

    const verifier = cmp.pkce.generateCodeVerifier();
    expect(verifier).toHaveLength(43);
    expect(await cmp.pkce.generateCodeChallenge(verifier)).toHaveLength(43);
    expect(cmp.pkce.generateState()).toHaveLength(43);

    const auth = await cmp.pkce.createAuthorizationUrl({
      authorizationEndpoint: 'https://auth.example.com/authorize',
      clientId: 'spa-app',
      redirectUri: 'https://app.example.com/callback',
      scope: 'openid',
    });

    expect(auth).not.toBeNull();
    expect(cmp.pkce.busy()).toBe(false);
    expect(cmp.pkce.authorizationUrl()).toBe(auth!.url);
    expect(cmp.pkce.error()).toBeNull();

    const callback = cmp.pkce.consumeCallback({ code: 'auth-code', state: auth!.state });
    expect(callback.ok).toBe(true);
    expect(cmp.pkce.callbackResult()).toEqual(callback);
    expect(cmp.pkce.error()).toBeNull();

    cmp.pkce.reset();
    expect(cmp.pkce.authorizationUrl()).toBeNull();
    expect(cmp.pkce.callbackResult()).toBeNull();
    expect(cmp.pkce.error()).toBeNull();
  });

  it('uses the shared configured OAuthPkceService when provideSecurity(withOAuthPkce()) is registered', async () => {
    TestBed.configureTestingModule({
      providers: [provideSecurity(withOAuthPkce({ storageKeyPrefix: 'shared_pkce:' }))],
    });

    const injector = TestBed.inject(Injector);
    const pkce = injectOAuthPkce({ injector });

    const auth = await pkce.createAuthorizationUrl({
      authorizationEndpoint: 'https://auth.example.com/authorize',
      clientId: 'spa-app',
      redirectUri: 'https://app.example.com/callback',
    });

    expect(sessionStorage.getItem(`shared_pkce:${auth!.state}`)).not.toBeNull();
    pkce.clearPendingState(auth!.state);
    expect(sessionStorage.getItem(`shared_pkce:${auth!.state}`)).toBeNull();
  });

  it('sets error signal on invalid authorizationEndpoint or failed callback', async () => {
    TestBed.configureTestingModule({});
    const injector = TestBed.inject(Injector);
    const pkce = injectOAuthPkce({ injector });

    const failedAuth = await pkce.createAuthorizationUrl({
      authorizationEndpoint: 'ftp://invalid.example.com/auth',
      clientId: 'spa-app',
      redirectUri: 'https://app.example.com/callback',
    });
    expect(failedAuth).toBeNull();
    expect(pkce.error()).toContain('http: or https:');
    expect(pkce.busy()).toBe(false);

    const failedCb = pkce.consumeCallback({ code: '123', state: 'bad-state' });
    expect(failedCb).toEqual({ ok: false, error: 'invalid_state', state: 'bad-state' });
    expect(pkce.error()).toBe('invalid_state');
  });

  it('ignores async resolution after injector destroy and handles non-Error rejections', async () => {
    let resolveAuth!: (value: null) => void;
    const pendingPromise = new Promise<null>((resolve) => {
      resolveAuth = resolve;
    });

    const mockService = {
      isSupported: vi.fn(() => true),
      generateCodeVerifier: vi.fn(() => ''),
      generateCodeChallenge: vi.fn(async () => ''),
      generateState: vi.fn(() => ''),
      createAuthorizationUrl: vi
        .fn()
        .mockRejectedValueOnce('string-failure')
        .mockReturnValueOnce(pendingPromise),
      consumeCallback: vi.fn(() => ({ ok: false as const, error: 'invalid_state' as const })),
      clearPendingState: vi.fn(),
    };

    @Component({ template: '' })
    class DestroyCmp {
      readonly pkce = injectOAuthPkce();
    }

    TestBed.configureTestingModule({
      imports: [DestroyCmp],
      providers: [{ provide: OAuthPkceService, useValue: mockService }],
    });

    const fixture = TestBed.createComponent(DestroyCmp);
    const cmp = fixture.componentInstance;

    const failed = await cmp.pkce.createAuthorizationUrl({
      authorizationEndpoint: 'https://auth.example.com/authorize',
      clientId: 'spa-app',
      redirectUri: 'https://app.example.com/callback',
    });
    expect(failed).toBeNull();
    expect(cmp.pkce.error()).toBe('Failed to create OAuth authorization URL.');

    const inflight = cmp.pkce.createAuthorizationUrl({
      authorizationEndpoint: 'https://auth.example.com/authorize',
      clientId: 'spa-app',
      redirectUri: 'https://app.example.com/callback',
    });
    expect(cmp.pkce.busy()).toBe(true);

    fixture.destroy();
    resolveAuth(null);
    await inflight;

    // Calling after destroy returns null without updating signals
    expect(
      await cmp.pkce.createAuthorizationUrl({
        authorizationEndpoint: 'https://auth.example.com/authorize',
        clientId: 'spa-app',
        redirectUri: 'https://app.example.com/callback',
      }),
    ).toBeNull();
  });

  it('handles SSR safely without throwing', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const injector = TestBed.inject(Injector);
    const pkce = injectOAuthPkce({ injector });

    expect(pkce.isSupported()).toBe(false);
    expect(pkce.generateCodeVerifier()).toBe('');
    expect(await pkce.generateCodeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      '',
    );
    expect(pkce.generateState()).toBe('');
    expect(
      await pkce.createAuthorizationUrl({
        authorizationEndpoint: 'https://auth.example.com/authorize',
        clientId: 'spa-app',
        redirectUri: 'https://app.example.com/callback',
      }),
    ).toBeNull();
    expect(pkce.error()).toBe('OAuth PKCE is not supported in this environment.');
    expect(pkce.consumeCallback('?code=123&state=abc')).toEqual({
      ok: false,
      error: 'unsupported',
    });
  });
});
