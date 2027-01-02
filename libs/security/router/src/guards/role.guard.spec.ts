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
import { roleGuard, roleMatchGuard } from './role.guard';

function createJwt(payload: Record<string, unknown>): string {
  const encode = (obj: Record<string, unknown>): string =>
    btoa(JSON.stringify(obj)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.signature`;
}

describe('roleGuard & roleMatchGuard', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }, provideRouter([])],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('matches required roles using getRoles with match: any (default) and match: all', async () => {
    const router = TestBed.inject(Router);
    const route = {} as ActivatedRouteSnapshot;
    const state = { url: '/admin' } as RouterStateSnapshot;

    const anyAllowed = await TestBed.runInInjectionContext(() =>
      roleGuard({
        roles: ['admin', 'editor'],
        getRoles: () => ['editor'],
      })(route, state),
    );
    expect(anyAllowed).toBe(true);

    const allDenied = await TestBed.runInInjectionContext(() =>
      roleGuard({
        roles: ['admin', 'editor'],
        match: 'all',
        getRoles: async () => ['editor'],
      })(route, state),
    );
    expect(allDenied).toBeInstanceOf(UrlTree);
    expect(router.serializeUrl(allDenied as UrlTree)).toBe('/unauthorized');

    const allAllowed = await TestBed.runInInjectionContext(() =>
      roleGuard({
        roles: ['admin', 'editor'],
        match: 'all',
        getRoles: () => of(['admin', 'editor', 'viewer']),
      })(route, state),
    );
    expect(allAllowed).toBe(true);
  });

  it('extracts roles and typed claims from JWT via JwtService and rejects expired tokens', async () => {
    const route = {} as ActivatedRouteSnapshot;
    const state = { url: '/org/billing' } as RouterStateSnapshot;
    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    const pastExp = Math.floor(Date.now() / 1000) - 30;

    const validJwt = createJwt({
      sub: 'user-42',
      exp: futureExp,
      roles: ['billing-admin'],
      tenant: 'acme',
    });
    const singleRoleJwt = createJwt({
      sub: 'user-43',
      exp: futureExp,
      role: 'superadmin',
    });
    const expiredJwt = createJwt({
      sub: 'user-42',
      exp: pastExp,
      roles: ['billing-admin'],
    });

    const allowed = await TestBed.runInInjectionContext(() =>
      roleGuard<{ sub?: string; exp?: number; roles?: string[]; tenant?: string }>({
        roles: ['billing-admin'],
        getToken: () => validJwt,
        hasAccess: (claims) => claims?.tenant === 'acme',
      })(route, state),
    );
    expect(allowed).toBe(true);

    const customClaimAllowed = await TestBed.runInInjectionContext(() =>
      roleGuard({
        roles: ['superadmin'],
        rolesClaim: 'role',
        getToken: () => singleRoleJwt,
      })(route, state),
    );
    expect(customClaimAllowed).toBe(true);

    const expiredDenied = await TestBed.runInInjectionContext(() =>
      roleGuard({
        roles: ['billing-admin'],
        getToken: () => expiredJwt,
        redirectTo: false,
      })(route, state),
    );
    expect(expiredDenied).toBe(false);
  });

  it('supports custom hasAccess predicate without getToken and optional returnUrlParam', async () => {
    const router = TestBed.inject(Router);
    const route = {} as ActivatedRouteSnapshot;
    const state = { url: '/reports/q4' } as RouterStateSnapshot;

    const deniedWithReturnUrl = await TestBed.runInInjectionContext(() =>
      roleGuard({
        hasAccess: () => of(false),
        redirectTo: '/forbidden',
        returnUrlParam: 'from',
      })(route, state),
    );
    expect(deniedWithReturnUrl).toBeInstanceOf(UrlTree);
    expect(router.serializeUrl(deniedWithReturnUrl as UrlTree)).toBe(
      '/forbidden?from=%2Freports%2Fq4',
    );

    const allowed = await TestBed.runInInjectionContext(() =>
      roleGuard({
        hasAccess: async () => true,
      })(route, state),
    );
    expect(allowed).toBe(true);
  });

  it('fails closed when roles/token getters throw or no check is configured', async () => {
    const route = {} as ActivatedRouteSnapshot;
    const state = { url: '/admin' } as RouterStateSnapshot;

    const noSource = await TestBed.runInInjectionContext(() =>
      roleGuard({ roles: ['admin'], redirectTo: false })(route, state),
    );
    const noCheck = await TestBed.runInInjectionContext(() =>
      roleGuard({ redirectTo: false })(route, state),
    );
    const errorPredicate = await TestBed.runInInjectionContext(() =>
      roleGuard({
        hasAccess: () => throwError(() => new Error('boom')),
        redirectTo: false,
      })(route, state),
    );

    expect(noSource).toBe(false);
    expect(noCheck).toBe(false);
    expect(errorPredicate).toBe(false);
  });

  it('supports CanMatchFn via roleMatchGuard with URL segments', async () => {
    const router = TestBed.inject(Router);
    const route: Route = { path: 'admin' };
    const segments = [new UrlSegment('admin', {}), new UrlSegment('users', {})];

    const denied = await TestBed.runInInjectionContext(() =>
      roleMatchGuard({
        roles: ['admin'],
        getRoles: () => ['viewer'],
        redirectTo: '/unauthorized',
        returnUrlParam: 'returnUrl',
      })(route, segments),
    );
    expect(denied).toBeInstanceOf(UrlTree);
    expect(router.serializeUrl(denied as UrlTree)).toBe('/unauthorized?returnUrl=%2Fadmin%2Fusers');

    const allowed = await TestBed.runInInjectionContext(() =>
      roleMatchGuard({
        roles: ['admin'],
        getRoles: () => ['admin'],
      })(route, segments),
    );
    expect(allowed).toBe(true);
  });

  it('honors explicit SSR policies (deny default, allow, redirect, execute)', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }, provideRouter([])],
    });

    const router = TestBed.inject(Router);
    const route = {} as ActivatedRouteSnapshot;
    const state = { url: '/admin' } as RouterStateSnapshot;
    const clientOnlyRoles = vi.fn(() => {
      throw new Error('Must not run on server');
    });

    expect(
      TestBed.runInInjectionContext(() =>
        roleGuard({ roles: ['admin'], getRoles: clientOnlyRoles })(route, state),
      ),
    ).toBe(false);

    expect(
      TestBed.runInInjectionContext(() =>
        roleGuard({ roles: ['admin'], getRoles: clientOnlyRoles, ssrPolicy: 'allow' })(
          route,
          state,
        ),
      ),
    ).toBe(true);

    const redirect = TestBed.runInInjectionContext(() =>
      roleGuard({
        roles: ['admin'],
        getRoles: clientOnlyRoles,
        ssrPolicy: 'redirect',
        redirectTo: '/login',
        returnUrlParam: 'returnUrl',
      })(route, state),
    );
    expect(router.serializeUrl(redirect as UrlTree)).toBe('/login?returnUrl=%2Fadmin');
    expect(clientOnlyRoles).not.toHaveBeenCalled();

    const execute = await TestBed.runInInjectionContext(() =>
      roleGuard({
        roles: ['admin'],
        getRoles: () => ['admin'],
        ssrPolicy: 'execute',
      })(route, state),
    );
    expect(execute).toBe(true);
  });
});
