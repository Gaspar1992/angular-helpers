import { DOCUMENT, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd, Router } from '@angular/router';
import { Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ANALYTICS_CONFIG,
  AnalyticsService,
  extractUtmParams,
  type PlausibleFn,
} from './analytics.service';

interface PlausibleWindow extends Window {
  plausible?: PlausibleFn;
}

describe('AnalyticsService', () => {
  const originalUrl = window.location.href;

  afterEach(() => {
    window.history.replaceState({}, '', originalUrl);
    delete (window as PlausibleWindow).plausible;
    document.head.querySelectorAll('base[data-test-analytics]').forEach((el) => el.remove());
    vi.restoreAllMocks();
  });

  describe('extractUtmParams', () => {
    it('extracts all four UTM parameters from a query string or full URL', () => {
      expect(
        extractUtmParams(
          '?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.8.0&utm_content=es',
        ),
      ).toEqual({
        utm_source: 'linkedin',
        utm_medium: 'social',
        utm_campaign: 'core-v22.8.0',
        utm_content: 'es',
      });

      expect(
        extractUtmParams(
          'https://gaspar1992.github.io/angular-helpers/docs?utm_source=linkedin&utm_content=en#install',
        ),
      ).toEqual({
        utm_source: 'linkedin',
        utm_content: 'en',
      });
    });

    it('ignores blank values and unrelated query parameters', () => {
      expect(extractUtmParams('')).toEqual({});
      expect(extractUtmParams('?foo=bar&utm_source=%20%20&utm_campaign=')).toEqual({});
    });
  });

  it('is SSR-safe and never dispatches when PLATFORM_ID is server', () => {
    const plausibleMock = vi.fn();
    (window as PlausibleWindow).plausible = plausibleMock;
    window.history.replaceState(
      {},
      '',
      '/?utm_source=linkedin&utm_medium=social&utm_campaign=ssr-test&utm_content=en',
    );

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        {
          provide: ANALYTICS_CONFIG,
          useValue: { hostname: 'gaspar1992.github.io', allowInTests: true },
        },
      ],
    });

    const service = TestBed.inject(AnalyticsService);
    expect(service.isEnabled()).toBe(false);

    expect(() => service.init()).not.toThrow();
    expect(() => service.trackPageview('/docs')).not.toThrow();
    expect(() =>
      service.trackEvent('copy_install_command', { package: '@angular-helpers/core' }),
    ).not.toThrow();
    expect(plausibleMock).not.toHaveBeenCalled();
  });

  it('suppresses telemetry dispatch by default during unit test runs', () => {
    const plausibleMock = vi.fn();
    (window as PlausibleWindow).plausible = plausibleMock;

    TestBed.configureTestingModule({
      providers: [
        {
          provide: ANALYTICS_CONFIG,
          useValue: { hostname: 'gaspar1992.github.io' },
        },
      ],
    });

    const service = TestBed.inject(AnalyticsService);
    expect(service.isEnabled()).toBe(false);

    service.trackPageview('/docs');
    service.trackEvent('copy_install_command', { package: '@angular-helpers/core' });
    expect(plausibleMock).not.toHaveBeenCalled();
  });

  it.each(['localhost', '127.0.0.1', '0.0.0.0', '::1', '[::1]', 'preview.localhost', ''])(
    'suppresses telemetry dispatch on local hostname "%s"',
    (hostname) => {
      const plausibleMock = vi.fn();
      (window as PlausibleWindow).plausible = plausibleMock;

      TestBed.configureTestingModule({
        providers: [
          {
            provide: ANALYTICS_CONFIG,
            useValue: { hostname, allowInTests: true },
          },
        ],
      });

      const service = TestBed.inject(AnalyticsService);
      expect(service.isEnabled()).toBe(false);

      service.trackPageview('/docs');
      service.trackEvent('open_stackblitz', { title: 'Battery Demo' });
      expect(plausibleMock).not.toHaveBeenCalled();
    },
  );

  it('captures landing UTM params in memory and attaches them to pageviews and conversion events', () => {
    const plausibleMock = vi.fn();
    (window as PlausibleWindow).plausible = plausibleMock;
    window.history.replaceState(
      {},
      '',
      '/docs?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.8.0&utm_content=es',
    );

    const routerEvents$ = new Subject<NavigationEnd>();
    const baseEl = document.createElement('base');
    baseEl.href = 'https://gaspar1992.github.io/angular-helpers/';
    baseEl.setAttribute('data-test-analytics', 'true');
    document.head.appendChild(baseEl);

    TestBed.configureTestingModule({
      providers: [
        { provide: Router, useValue: { events: routerEvents$.asObservable() } },
        {
          provide: ANALYTICS_CONFIG,
          useValue: { hostname: 'gaspar1992.github.io', allowInTests: true },
        },
      ],
    });

    const service = TestBed.inject(AnalyticsService);
    expect(service.isEnabled()).toBe(true);

    service.init();
    // Calling init() twice is idempotent and does not duplicate router subscriptions
    service.init();

    routerEvents$.next(
      new NavigationEnd(
        1,
        '/docs?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.8.0&utm_content=es',
        '/docs?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.8.0&utm_content=es',
      ),
    );

    expect(plausibleMock).toHaveBeenNthCalledWith(1, 'pageview', {
      u: 'https://gaspar1992.github.io/angular-helpers/docs?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.8.0&utm_content=es',
      props: {
        utm_source: 'linkedin',
        utm_medium: 'social',
        utm_campaign: 'core-v22.8.0',
        utm_content: 'es',
      },
    });

    // Navigate to /demo and /blog without query params — SPA pageviews and conversion events retain landing UTMs
    routerEvents$.next(new NavigationEnd(2, '/demo', '/demo'));
    routerEvents$.next(new NavigationEnd(3, '/demo', '/demo')); // Duplicate URL is skipped
    routerEvents$.next(new NavigationEnd(4, '/blog', '/blog'));

    expect(plausibleMock).toHaveBeenCalledTimes(3);
    expect(plausibleMock).toHaveBeenNthCalledWith(2, 'pageview', {
      u: 'https://gaspar1992.github.io/angular-helpers/demo',
      props: {
        utm_source: 'linkedin',
        utm_medium: 'social',
        utm_campaign: 'core-v22.8.0',
        utm_content: 'es',
      },
    });
    expect(plausibleMock).toHaveBeenNthCalledWith(3, 'pageview', {
      u: 'https://gaspar1992.github.io/angular-helpers/blog',
      props: {
        utm_source: 'linkedin',
        utm_medium: 'social',
        utm_campaign: 'core-v22.8.0',
        utm_content: 'es',
      },
    });

    service.trackEvent('copy_install_command', {
      package: '@angular-helpers/core',
      package_manager: 'pnpm',
    });

    expect(plausibleMock).toHaveBeenNthCalledWith(4, 'copy_install_command', {
      props: {
        utm_source: 'linkedin',
        utm_medium: 'social',
        utm_campaign: 'core-v22.8.0',
        utm_content: 'es',
        package: '@angular-helpers/core',
        package_manager: 'pnpm',
      },
    });
  });

  it('captures UTM params from initial NavigationEnd when window.location.search is empty', () => {
    const plausibleMock = vi.fn();
    (window as PlausibleWindow).plausible = plausibleMock;
    window.history.replaceState({}, '', '/');

    const routerEvents$ = new Subject<NavigationEnd>();

    TestBed.configureTestingModule({
      providers: [
        { provide: Router, useValue: { events: routerEvents$.asObservable() } },
        {
          provide: ANALYTICS_CONFIG,
          useValue: { hostname: 'gaspar1992.github.io', allowInTests: true },
        },
      ],
    });

    const service = TestBed.inject(AnalyticsService);
    service.trackEvent('pre_navigation_event');
    expect(plausibleMock).toHaveBeenNthCalledWith(1, 'pre_navigation_event');

    service.init();
    routerEvents$.next(
      new NavigationEnd(
        1,
        '/blog?utm_source=linkedin&utm_medium=social&utm_campaign=blog-launch&utm_content=en',
        '/blog?utm_source=linkedin&utm_medium=social&utm_campaign=blog-launch&utm_content=en',
      ),
    );

    expect(plausibleMock).toHaveBeenNthCalledWith(2, 'pageview', {
      u: expect.stringContaining(
        '/blog?utm_source=linkedin&utm_medium=social&utm_campaign=blog-launch&utm_content=en',
      ),
      props: {
        utm_source: 'linkedin',
        utm_medium: 'social',
        utm_campaign: 'blog-launch',
        utm_content: 'en',
      },
    });

    service.trackEvent('post_navigation_event');
    expect(plausibleMock).toHaveBeenNthCalledWith(3, 'post_navigation_event', {
      props: {
        utm_source: 'linkedin',
        utm_medium: 'social',
        utm_campaign: 'blog-launch',
        utm_content: 'en',
      },
    });
  });

  it('gracefully no-ops when window.plausible is absent or throws', () => {
    delete (window as PlausibleWindow).plausible;

    TestBed.configureTestingModule({
      providers: [
        {
          provide: ANALYTICS_CONFIG,
          useValue: { hostname: 'gaspar1992.github.io', allowInTests: true },
        },
      ],
    });

    const service = TestBed.inject(AnalyticsService);
    expect(() => service.trackPageview('/docs')).not.toThrow();
    expect(() => service.trackEvent('share_linkedin', { channel: 'linkedin' })).not.toThrow();

    // Also swallow errors if the third-party provider throws
    (window as PlausibleWindow).plausible = vi.fn(() => {
      throw new Error('Blocked by extension');
    });

    expect(() => service.trackPageview('/demo')).not.toThrow();
    expect(() => service.trackEvent('open_stackblitz', { title: 'Test' })).not.toThrow();
  });

  it('ignores empty event names and handles documents without defaultView', () => {
    const plausibleMock = vi.fn();
    (window as PlausibleWindow).plausible = plausibleMock;

    TestBed.configureTestingModule({
      providers: [
        {
          provide: ANALYTICS_CONFIG,
          useValue: { hostname: 'gaspar1992.github.io', allowInTests: true },
        },
      ],
    });

    const service = TestBed.inject(AnalyticsService);
    service.trackEvent('   ');
    expect(plausibleMock).not.toHaveBeenCalled();

    service.trackEvent('plain_event');
    expect(plausibleMock).toHaveBeenCalledWith('plain_event');

    // Verify null defaultView safety
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: DOCUMENT, useValue: { defaultView: null } },
        {
          provide: ANALYTICS_CONFIG,
          useValue: { hostname: 'gaspar1992.github.io', allowInTests: true },
        },
      ],
    });
    const detachedService = TestBed.inject(AnalyticsService);
    expect(detachedService.isEnabled()).toBe(false);
    expect(() => detachedService.trackPageview('/docs')).not.toThrow();
  });
});
