import '@angular/compiler';
import { PLATFORM_ID, type EnvironmentProviders, type Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  type ActivatedRouteSnapshot,
  provideRouter,
  Router,
  type RouterStateSnapshot,
  UrlTree,
} from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BROWSER_API_LOGGER,
  type BrowserApiLogger,
  PermissionsService,
  type PermissionNameExt,
} from '@angular-helpers/browser-web-apis/common';
import {
  createPermissionGuard,
  PERMISSION_GUARD_CONFIG,
  permissionGuard,
  providePermissionGuardConfig,
} from './permission.guard';

describe('permissionGuard', () => {
  let mockPermissionsService: { query: ReturnType<typeof vi.fn> };
  let mockLogger: {
    debug: ReturnType<typeof vi.fn>;
    info: ReturnType<typeof vi.fn>;
    warn: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
  };

  const mockRoute = {} as ActivatedRouteSnapshot;
  const mockRouterState = { url: '/protected' } as RouterStateSnapshot;

  function configureTestingModule(
    extraProviders: Array<Provider | EnvironmentProviders> = [],
    platformId: 'browser' | 'server' = 'browser',
  ): {
    router: Router;
    navigateSpy: ReturnType<typeof vi.spyOn>;
    createUrlTreeSpy: ReturnType<typeof vi.spyOn>;
  } {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: PLATFORM_ID, useValue: platformId },
        { provide: PermissionsService, useValue: mockPermissionsService },
        { provide: BROWSER_API_LOGGER, useValue: mockLogger as BrowserApiLogger },
        ...extraProviders,
      ],
    });

    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigate');
    const createUrlTreeSpy = vi.spyOn(router, 'createUrlTree');

    return { router, navigateSpy, createUrlTreeSpy };
  }

  beforeEach(() => {
    mockPermissionsService = {
      query: vi.fn(),
    };
    mockLogger = {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    };
  });

  describe('browser platform', () => {
    it('allows access and returns true when no permission is specified', async () => {
      const { navigateSpy, createUrlTreeSpy } = configureTestingModule();

      const guard = permissionGuard('' as unknown as PermissionNameExt);
      const result = await TestBed.runInInjectionContext(() => guard(mockRoute, mockRouterState));

      expect(result).toBe(true);
      expect(mockPermissionsService.query).not.toHaveBeenCalled();
      expect(navigateSpy).not.toHaveBeenCalled();
      expect(createUrlTreeSpy).not.toHaveBeenCalled();
    });

    it('allows access when permission state is granted', async () => {
      const { navigateSpy, createUrlTreeSpy } = configureTestingModule();
      mockPermissionsService.query.mockResolvedValue({ state: 'granted' });

      const guard = permissionGuard('camera');
      const result = await TestBed.runInInjectionContext(() => guard(mockRoute, mockRouterState));

      expect(result).toBe(true);
      expect(mockPermissionsService.query).toHaveBeenCalledWith({ name: 'camera' });
      expect(navigateSpy).not.toHaveBeenCalled();
      expect(createUrlTreeSpy).not.toHaveBeenCalled();
    });

    it('returns a UrlTree to /permission-denied with permission query param when denied by default', async () => {
      const { router, navigateSpy, createUrlTreeSpy } = configureTestingModule();
      mockPermissionsService.query.mockResolvedValue({ state: 'denied' });

      const guard = permissionGuard('camera');
      const result = await TestBed.runInInjectionContext(() => guard(mockRoute, mockRouterState));

      expect(result).toBeInstanceOf(UrlTree);
      expect(router.serializeUrl(result as UrlTree)).toBe('/permission-denied?permission=camera');
      expect(createUrlTreeSpy).toHaveBeenCalledWith(['/permission-denied'], {
        queryParams: { permission: 'camera' },
      });
      expect(navigateSpy).not.toHaveBeenCalled();
    });

    it('denies prompt state by default and allows it when included in allowedStates', async () => {
      const { router, navigateSpy } = configureTestingModule();
      mockPermissionsService.query.mockResolvedValue({ state: 'prompt' });

      const defaultGuard = permissionGuard('microphone');
      const defaultResult = await TestBed.runInInjectionContext(() =>
        defaultGuard(mockRoute, mockRouterState),
      );
      expect(defaultResult).toBeInstanceOf(UrlTree);
      expect(router.serializeUrl(defaultResult as UrlTree)).toBe(
        '/permission-denied?permission=microphone',
      );
      expect(navigateSpy).not.toHaveBeenCalled();

      const promptAllowedGuard = permissionGuard('microphone', {
        allowedStates: ['granted', 'prompt'],
      });
      const promptAllowedResult = await TestBed.runInInjectionContext(() =>
        promptAllowedGuard(mockRoute, mockRouterState),
      );
      expect(promptAllowedResult).toBe(true);
    });

    it('logs query errors through BROWSER_API_LOGGER instead of console.error and returns fallback UrlTree', async () => {
      const { router, navigateSpy } = configureTestingModule();
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const queryError = new Error('Permission API not supported');
      mockPermissionsService.query.mockRejectedValue(queryError);

      try {
        const guard = permissionGuard('geolocation');
        const result = await TestBed.runInInjectionContext(() => guard(mockRoute, mockRouterState));

        expect(result).toBeInstanceOf(UrlTree);
        expect(router.serializeUrl(result as UrlTree)).toBe(
          '/permission-denied?permission=geolocation',
        );
        expect(mockLogger.error).toHaveBeenCalledWith('Permission guard error:', queryError);
        expect(consoleErrorSpy).not.toHaveBeenCalled();
        expect(navigateSpy).not.toHaveBeenCalled();
      } finally {
        consoleErrorSpy.mockRestore();
      }
    });

    it('returns false without navigating or creating a UrlTree when redirectTo is null or false', async () => {
      const { navigateSpy, createUrlTreeSpy } = configureTestingModule();
      mockPermissionsService.query.mockResolvedValue({ state: 'denied' });

      const nullRedirectGuard = permissionGuard('camera', { redirectTo: null });
      const nullResult = await TestBed.runInInjectionContext(() =>
        nullRedirectGuard(mockRoute, mockRouterState),
      );
      expect(nullResult).toBe(false);

      const falseRedirectGuard = permissionGuard('camera', { redirectTo: false });
      const falseResult = await TestBed.runInInjectionContext(() =>
        falseRedirectGuard(mockRoute, mockRouterState),
      );
      expect(falseResult).toBe(false);

      expect(navigateSpy).not.toHaveBeenCalled();
      expect(createUrlTreeSpy).not.toHaveBeenCalled();
    });

    it('supports string and command array redirectTo targets', async () => {
      const { router, navigateSpy } = configureTestingModule();
      mockPermissionsService.query.mockResolvedValue({ state: 'denied' });

      const stringGuard = permissionGuard('geolocation', { redirectTo: '/location-help' });
      const stringResult = await TestBed.runInInjectionContext(() =>
        stringGuard(mockRoute, mockRouterState),
      );
      expect(router.serializeUrl(stringResult as UrlTree)).toBe(
        '/location-help?permission=geolocation',
      );

      const arrayGuard = permissionGuard('geolocation', {
        redirectTo: ['/settings', 'permissions'],
      });
      const arrayResult = await TestBed.runInInjectionContext(() =>
        arrayGuard(mockRoute, mockRouterState),
      );
      expect(router.serializeUrl(arrayResult as UrlTree)).toBe(
        '/settings/permissions?permission=geolocation',
      );
      expect(navigateSpy).not.toHaveBeenCalled();
    });

    it('supports custom, callback, and omitted queryParams', async () => {
      const { router } = configureTestingModule();
      mockPermissionsService.query.mockResolvedValue({ state: 'denied' });

      const omittedNullGuard = permissionGuard('camera', {
        redirectTo: '/access-denied',
        queryParams: null,
      });
      const omittedNullResult = await TestBed.runInInjectionContext(() =>
        omittedNullGuard(mockRoute, mockRouterState),
      );
      expect(router.serializeUrl(omittedNullResult as UrlTree)).toBe('/access-denied');

      const omittedFalseGuard = permissionGuard('camera', {
        redirectTo: '/access-denied',
        queryParams: false,
      });
      const omittedFalseResult = await TestBed.runInInjectionContext(() =>
        omittedFalseGuard(mockRoute, mockRouterState),
      );
      expect(router.serializeUrl(omittedFalseResult as UrlTree)).toBe('/access-denied');

      const customObjectGuard = permissionGuard('camera', {
        redirectTo: '/access-denied',
        queryParams: { reason: 'missing-camera' },
      });
      const customObjectResult = await TestBed.runInInjectionContext(() =>
        customObjectGuard(mockRoute, mockRouterState),
      );
      expect(router.serializeUrl(customObjectResult as UrlTree)).toBe(
        '/access-denied?reason=missing-camera',
      );

      const dynamicGuard = permissionGuard('camera', {
        redirectTo: '/access-denied',
        queryParams: ({ permission, state, routerState }) => ({
          missing: permission,
          state: state ?? 'unknown',
          returnUrl: routerState.url,
        }),
      });
      const dynamicResult = await TestBed.runInInjectionContext(() =>
        dynamicGuard(mockRoute, mockRouterState),
      );
      expect(router.serializeUrl(dynamicResult as UrlTree)).toBe(
        '/access-denied?missing=camera&state=denied&returnUrl=%2Fprotected',
      );

      const dynamicNullGuard = permissionGuard('camera', {
        redirectTo: '/access-denied',
        queryParams: () => null,
      });
      const dynamicNullResult = await TestBed.runInInjectionContext(() =>
        dynamicNullGuard(mockRoute, mockRouterState),
      );
      expect(router.serializeUrl(dynamicNullResult as UrlTree)).toBe('/access-denied');
    });

    it('supports typed fallback callback returning boolean or UrlTree on denial and error', async () => {
      const { router } = configureTestingModule();
      mockPermissionsService.query.mockResolvedValue({ state: 'denied' });

      const denyFallback = vi.fn(({ permission, reason, state, router: r }) => {
        expect(permission).toBe('camera');
        expect(reason).toBe('denied');
        expect(state).toBe('denied');
        return r.createUrlTree(['/custom-fallback'], { queryParams: { from: permission } });
      });

      const guard = permissionGuard('camera', { fallback: denyFallback });
      const result = await TestBed.runInInjectionContext(() => guard(mockRoute, mockRouterState));

      expect(denyFallback).toHaveBeenCalledTimes(1);
      expect(result).toBeInstanceOf(UrlTree);
      expect(router.serializeUrl(result as UrlTree)).toBe('/custom-fallback?from=camera');

      const errorObj = new Error('boom');
      mockPermissionsService.query.mockRejectedValue(errorObj);

      const errorFallback = vi.fn(({ reason, error }) => {
        expect(reason).toBe('error');
        expect(error).toBe(errorObj);
        return false;
      });
      const errorGuard = permissionGuard('camera', { fallback: errorFallback });
      const errorResult = await TestBed.runInInjectionContext(() =>
        errorGuard(mockRoute, mockRouterState),
      );

      expect(errorFallback).toHaveBeenCalledTimes(1);
      expect(errorResult).toBe(false);
    });
  });

  describe('SSR platform', () => {
    it('allows access by default (ssrPolicy: allow) without querying PermissionsService or logging errors', async () => {
      const { navigateSpy, createUrlTreeSpy } = configureTestingModule([], 'server');

      const guard = permissionGuard('camera');
      const result = await TestBed.runInInjectionContext(() => guard(mockRoute, mockRouterState));

      expect(result).toBe(true);
      expect(mockPermissionsService.query).not.toHaveBeenCalled();
      expect(mockLogger.error).not.toHaveBeenCalled();
      expect(navigateSpy).not.toHaveBeenCalled();
      expect(createUrlTreeSpy).not.toHaveBeenCalled();
    });

    it('returns false when ssrPolicy is deny without querying PermissionsService or creating a UrlTree', async () => {
      const { navigateSpy, createUrlTreeSpy } = configureTestingModule([], 'server');

      const guard = permissionGuard('camera', { ssrPolicy: 'deny' });
      const result = await TestBed.runInInjectionContext(() => guard(mockRoute, mockRouterState));

      expect(result).toBe(false);
      expect(mockPermissionsService.query).not.toHaveBeenCalled();
      expect(mockLogger.error).not.toHaveBeenCalled();
      expect(navigateSpy).not.toHaveBeenCalled();
      expect(createUrlTreeSpy).not.toHaveBeenCalled();
    });

    it('returns configured UrlTree when ssrPolicy is redirect without querying PermissionsService', async () => {
      const { router, navigateSpy } = configureTestingModule(
        [providePermissionGuardConfig({ redirectTo: '/ssr-fallback', ssrPolicy: 'redirect' })],
        'server',
      );

      const guard = permissionGuard('camera');
      const result = await TestBed.runInInjectionContext(() => guard(mockRoute, mockRouterState));

      expect(result).toBeInstanceOf(UrlTree);
      expect(router.serializeUrl(result as UrlTree)).toBe('/ssr-fallback?permission=camera');
      expect(mockPermissionsService.query).not.toHaveBeenCalled();
      expect(mockLogger.error).not.toHaveBeenCalled();
      expect(navigateSpy).not.toHaveBeenCalled();
    });
  });

  describe('DI configuration and precedence', () => {
    it('applies app-wide defaults provided via providePermissionGuardConfig', async () => {
      const { router, navigateSpy } = configureTestingModule([
        providePermissionGuardConfig({
          redirectTo: '/access-denied',
          allowedStates: ['granted', 'prompt'],
          queryParams: { source: 'app-default' },
        }),
      ]);

      mockPermissionsService.query.mockResolvedValue({ state: 'prompt' });
      const guard = permissionGuard('camera');
      const promptResult = await TestBed.runInInjectionContext(() =>
        guard(mockRoute, mockRouterState),
      );
      expect(promptResult).toBe(true);

      mockPermissionsService.query.mockResolvedValue({ state: 'denied' });
      const deniedResult = await TestBed.runInInjectionContext(() =>
        guard(mockRoute, mockRouterState),
      );
      expect(deniedResult).toBeInstanceOf(UrlTree);
      expect(router.serializeUrl(deniedResult as UrlTree)).toBe(
        '/access-denied?source=app-default',
      );
      expect(navigateSpy).not.toHaveBeenCalled();
    });

    it('lets per-route options override providePermissionGuardConfig including null/false values', async () => {
      const globalFallback = vi.fn(() => false);
      const { router, createUrlTreeSpy, navigateSpy } = configureTestingModule([
        providePermissionGuardConfig({
          redirectTo: '/access-denied',
          queryParams: { from: 'global' },
          allowedStates: ['granted', 'prompt'],
          fallback: globalFallback,
        }),
      ]);

      mockPermissionsService.query.mockResolvedValue({ state: 'denied' });

      // Override global fallback with null and override redirectTo & queryParams
      const routeOverrideGuard = permissionGuard('geolocation', {
        redirectTo: '/location-help',
        queryParams: false,
        fallback: null,
      });
      const routeOverrideResult = await TestBed.runInInjectionContext(() =>
        routeOverrideGuard(mockRoute, mockRouterState),
      );
      expect(globalFallback).not.toHaveBeenCalled();
      expect(router.serializeUrl(routeOverrideResult as UrlTree)).toBe('/location-help');

      // Override redirectTo with null to disable redirect completely
      createUrlTreeSpy.mockClear();
      const silentDenyGuard = permissionGuard('geolocation', {
        redirectTo: null,
        fallback: null,
      });
      const silentResult = await TestBed.runInInjectionContext(() =>
        silentDenyGuard(mockRoute, mockRouterState),
      );
      expect(silentResult).toBe(false);
      expect(createUrlTreeSpy).not.toHaveBeenCalled();
      expect(navigateSpy).not.toHaveBeenCalled();
    });

    it('exposes PERMISSION_GUARD_CONFIG token with empty object default', () => {
      configureTestingModule();
      const config = TestBed.inject(PERMISSION_GUARD_CONFIG);
      expect(config).toEqual({});
    });
  });

  it('createPermissionGuard is an alias to permissionGuard', () => {
    expect(createPermissionGuard).toBe(permissionGuard);
  });
});
