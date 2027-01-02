import '@angular/compiler';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { PLATFORM_ID } from '@angular/core';
import {
  type ActivatedRouteSnapshot,
  provideRouter,
  type Route,
  Router,
  type RouterStateSnapshot,
  UrlSegment,
  UrlTree,
} from '@angular/router';
import { of, throwError } from 'rxjs';
import { authGuard, authMatchGuard } from './auth.guard';

function createJwt(payload: Record<string, unknown>): string {
  const encode = (obj: Record<string, unknown>): string =>
    btoa(JSON.stringify(obj)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.signature`;
}

describe('authGuard & authMatchGuard', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }, provideRouter([])],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('allows activation when sync, Promise, or Observable isAuthenticated returns true', async () => {
    const route = {} as ActivatedRouteSnapshot;
    const state = { url: '/account' } as RouterStateSnapshot;

    const syncRes = await TestBed.runInInjectionContext(() =>
      authGuard({ isAuthenticated: () => true })(route, state),
    );
    const promiseRes = await TestBed.runInInjectionContext(() =>
      authGuard({ isAuthenticated: async () => true })(route, state),
    );
    const obsRes = await TestBed.runInInjectionContext(() =>
      authGuard({ isAuthenticated: () => of(true) })(route, state),
    );

    expect(syncRes).toBe(true);
    expect(promiseRes).toBe(true);
    expect(obsRes).toBe(true);
  });

  it('redirects to login UrlTree with sanitized returnUrl when unauthenticated', async () => {
    const router = TestBed.inject(Router);
    const route = {} as ActivatedRouteSnapshot;
    const state = { url: '/admin/billing?tab=invoices#summary' } as RouterStateSnapshot;

    const result = await TestBed.runInInjectionContext(() =>
      authGuard({ isAuthenticated: () => false })(route, state),
    );

    expect(result).toBeInstanceOf(UrlTree);
    expect(router.serializeUrl(result as UrlTree)).toBe(
      '/login?returnUrl=%2Fadmin%2Fbilling%3Ftab%3Dinvoices%23summary',
    );
  });

  it('strips external or protocol-relative attempted URLs from returnUrl query parameter', async () => {
    const router = TestBed.inject(Router);
    const route = {} as ActivatedRouteSnapshot;
    const evilState = { url: '//evil.example/phish' } as RouterStateSnapshot;

    const result = await TestBed.runInInjectionContext(() =>
      authGuard({ isAuthenticated: () => false })(route, evilState),
    );

    expect(result).toBeInstanceOf(UrlTree);
    expect(router.serializeUrl(result as UrlTree)).toBe('/login');
  });

  it('fails closed when redirectTo is an external or protocol-relative URL', async () => {
    const route = {} as ActivatedRouteSnapshot;
    const state = { url: '/dashboard' } as RouterStateSnapshot;

    const externalStr = await TestBed.runInInjectionContext(() =>
      authGuard({ isAuthenticated: () => false, redirectTo: 'https://evil.example/login' })(
        route,
        state,
      ),
    );
    const protoRelArr = await TestBed.runInInjectionContext(() =>
      authGuard({ isAuthenticated: () => false, redirectTo: ['//evil.example'] })(route, state),
    );

    expect(externalStr).toBe(false);
    expect(protoRelArr).toBe(false);
  });

  it('supports commands array redirectTo, extra queryParams, disabling returnUrlParam, and redirectTo: false', async () => {
    const router = TestBed.inject(Router);
    const route = {} as ActivatedRouteSnapshot;
    const state = { url: '/settings' } as RouterStateSnapshot;

    const commandsRedirect = await TestBed.runInInjectionContext(() =>
      authGuard({
        isAuthenticated: () => false,
        redirectTo: ['/auth', 'sign-in'],
        returnUrlParam: 'next',
        queryParams: { reason: 'session' },
      })(route, state),
    );
    expect(router.serializeUrl(commandsRedirect as UrlTree)).toBe(
      '/auth/sign-in?reason=session&next=%2Fsettings',
    );

    const noReturnUrl = await TestBed.runInInjectionContext(() =>
      authGuard({
        isAuthenticated: () => false,
        redirectTo: '/login',
        returnUrlParam: false,
      })(route, state),
    );
    expect(router.serializeUrl(noReturnUrl as UrlTree)).toBe('/login');

    const denied = await TestBed.runInInjectionContext(() =>
      authGuard({
        isAuthenticated: () => false,
        redirectTo: false,
      })(route, state),
    );
    expect(denied).toBe(false);
  });

  it('avoids self-redirect returnUrl loops when attemptedUrl equals redirectTo', async () => {
    const router = TestBed.inject(Router);
    const route = {} as ActivatedRouteSnapshot;
    const state = { url: '/login' } as RouterStateSnapshot;

    const result = await TestBed.runInInjectionContext(() =>
      authGuard({ isAuthenticated: () => false, redirectTo: '/login' })(route, state),
    );

    expect(router.serializeUrl(result as UrlTree)).toBe('/login');
  });

  it('integrates with JwtService via getToken and rejects expired or malformed tokens', async () => {
    const route = {} as ActivatedRouteSnapshot;
    const state = { url: '/profile' } as RouterStateSnapshot;
    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    const pastExp = Math.floor(Date.now() / 1000) - 60;

    const validToken = createJwt({ sub: 'user-1', exp: futureExp });
    const expiredToken = createJwt({ sub: 'user-1', exp: pastExp });

    const validRes = await TestBed.runInInjectionContext(() =>
      authGuard({ getToken: () => validToken })(route, state),
    );
    const expiredRes = await TestBed.runInInjectionContext(() =>
      authGuard({ getToken: () => expiredToken, redirectTo: null })(route, state),
    );
    const malformedRes = await TestBed.runInInjectionContext(() =>
      authGuard({ getToken: () => 'not-a-jwt', redirectTo: null })(route, state),
    );
    const emptyRes = await TestBed.runInInjectionContext(() =>
      authGuard({ getToken: () => null, redirectTo: null })(route, state),
    );

    expect(validRes).toBe(true);
    expect(expiredRes).toBe(false);
    expect(malformedRes).toBe(false);
    expect(emptyRes).toBe(false);
  });

  it('fails closed when predicate throws or neither isAuthenticated nor getToken is provided', async () => {
    const route = {} as ActivatedRouteSnapshot;
    const state = { url: '/secure' } as RouterStateSnapshot;

    const errorRes = await TestBed.runInInjectionContext(() =>
      authGuard({
        isAuthenticated: () => throwError(() => new Error('store unavailable')),
        redirectTo: false,
      })(route, state),
    );
    const emptyConfigRes = await TestBed.runInInjectionContext(() =>
      authGuard({ redirectTo: false })(route, state),
    );

    expect(errorRes).toBe(false);
    expect(emptyConfigRes).toBe(false);
  });

  it('supports CanMatchFn via authMatchGuard with URL segments', async () => {
    const router = TestBed.inject(Router);
    const route: Route = { path: 'admin' };
    const segments = [new UrlSegment('admin', {}), new UrlSegment('reports', {})];

    const denied = await TestBed.runInInjectionContext(() =>
      authMatchGuard({ isAuthenticated: () => false })(route, segments),
    );
    expect(denied).toBeInstanceOf(UrlTree);
    expect(router.serializeUrl(denied as UrlTree)).toBe('/login?returnUrl=%2Fadmin%2Freports');

    const allowed = await TestBed.runInInjectionContext(() =>
      authMatchGuard({ isAuthenticated: () => true })(route, segments),
    );
    expect(allowed).toBe(true);
  });

  it('honors explicit SSR policies (deny default, allow, redirect, execute) without calling client-only stores', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }, provideRouter([])],
    });

    const router = TestBed.inject(Router);
    const route = {} as ActivatedRouteSnapshot;
    const state = { url: '/dashboard' } as RouterStateSnapshot;
    const clientOnlyCheck = vi.fn(() => {
      throw new Error('Must not run on server');
    });

    const defaultDeny = TestBed.runInInjectionContext(() =>
      authGuard({ isAuthenticated: clientOnlyCheck })(route, state),
    );
    expect(defaultDeny).toBe(false);

    const allow = TestBed.runInInjectionContext(() =>
      authGuard({ isAuthenticated: clientOnlyCheck, ssrPolicy: 'allow' })(route, state),
    );
    expect(allow).toBe(true);

    const redirect = TestBed.runInInjectionContext(() =>
      authGuard({ isAuthenticated: clientOnlyCheck, ssrPolicy: 'redirect' })(route, state),
    );
    expect(redirect).toBeInstanceOf(UrlTree);
    expect(router.serializeUrl(redirect as UrlTree)).toBe('/login?returnUrl=%2Fdashboard');
    expect(clientOnlyCheck).not.toHaveBeenCalled();

    const execute = await TestBed.runInInjectionContext(() =>
      authGuard({ isAuthenticated: () => true, ssrPolicy: 'execute' })(route, state),
    );
    expect(execute).toBe(true);
  });
});
