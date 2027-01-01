import { DOCUMENT, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd, Router } from '@angular/router';
import { Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ANALYTICS_CONFIG,
  AnalyticsService,
  extractUtmParams,
  LANDING_UTM_STORAGE_KEY,
  type PlausibleFn,
} from './analytics.service';

interface PlausibleWindow extends Window {
  plausible?: PlausibleFn;
}

describe('AnalyticsService', () => {
  const originalUrl = window.location.href;

  afterEach(() => {
    window.history.replaceState({}, '', originalUrl);
    window.sessionStorage.removeItem(LANDING_UTM_STORAGE_KEY);
    delete (window as PlausibleWindow).plausible;
    document.head.querySelectorAll('base[data-test-analytics]').forEach((el) => el.remove());
    document.body.querySelectorAll('[data-test-analytics-link]').forEach((el) => el.remove());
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

  it('persists landing UTMs in sessionStorage and restores them across reload without query params', () => {
    const plausibleMock = vi.fn();
    (window as PlausibleWindow).plausible = plausibleMock;
    window.history.replaceState(
      {},
      '',
      '/es?utm_source=linkedin&utm_medium=social&utm_campaign=es-hub-share&utm_content=es',
    );

    TestBed.configureTestingModule({
      providers: [
        {
          provide: ANALYTICS_CONFIG,
          useValue: { hostname: 'gaspar1992.github.io', allowInTests: true },
        },
      ],
    });

    const firstSessionService = TestBed.inject(AnalyticsService);
    firstSessionService.init();

    expect(JSON.parse(window.sessionStorage.getItem(LANDING_UTM_STORAGE_KEY) ?? '{}')).toEqual({
      utm_source: 'linkedin',
      utm_medium: 'social',
      utm_campaign: 'es-hub-share',
      utm_content: 'es',
    });

    // Simulate a full page reload onto an English docs route with no UTM query params
    TestBed.resetTestingModule();
    window.history.replaceState({}, '', '/docs/core');

    TestBed.configureTestingModule({
      providers: [
        {
          provide: ANALYTICS_CONFIG,
          useValue: { hostname: 'gaspar1992.github.io', allowInTests: true },
        },
      ],
    });

    const reloadedService = TestBed.inject(AnalyticsService);
    reloadedService.init();
    reloadedService.trackPageview('/docs/core');
    reloadedService.trackEvent('copy_install_command', { package: '@angular-helpers/core' });

    expect(plausibleMock).toHaveBeenNthCalledWith(1, 'pageview', {
      u: expect.stringContaining('/docs/core'),
      props: {
        utm_source: 'linkedin',
        utm_medium: 'social',
        utm_campaign: 'es-hub-share',
        utm_content: 'es',
      },
    });
    expect(plausibleMock).toHaveBeenNthCalledWith(2, 'copy_install_command', {
      props: {
        utm_source: 'linkedin',
        utm_medium: 'social',
        utm_campaign: 'es-hub-share',
        utm_content: 'es',
        package: '@angular-helpers/core',
      },
    });
  });

  it('overwrites stored session UTMs when a later NavigationEnd carries fresh UTM params', () => {
    const plausibleMock = vi.fn();
    (window as PlausibleWindow).plausible = plausibleMock;
    window.history.replaceState(
      {},
      '',
      '/docs?utm_source=linkedin&utm_medium=social&utm_campaign=initial-campaign&utm_content=es',
    );

    const routerEvents$ = new Subject<NavigationEnd>();
    TestBed.configureTestingModule({
      providers: [
        { provide: Router, useValue: { events: routerEvents$.asObservable(), url: '/docs' } },
        {
          provide: ANALYTICS_CONFIG,
          useValue: { hostname: 'gaspar1992.github.io', allowInTests: true },
        },
      ],
    });

    const service = TestBed.inject(AnalyticsService);
    service.init();

    routerEvents$.next(
      new NavigationEnd(
        2,
        '/blog?utm_source=newsletter&utm_medium=email&utm_campaign=spring-release',
        '/blog?utm_source=newsletter&utm_medium=email&utm_campaign=spring-release',
      ),
    );

    expect(JSON.parse(window.sessionStorage.getItem(LANDING_UTM_STORAGE_KEY) ?? '{}')).toEqual({
      utm_source: 'newsletter',
      utm_medium: 'email',
      utm_campaign: 'spring-release',
    });

    expect(plausibleMock).toHaveBeenCalledWith('pageview', {
      u: expect.stringContaining('/blog?utm_source=newsletter'),
      props: {
        utm_source: 'newsletter',
        utm_medium: 'email',
        utm_campaign: 'spring-release',
      },
    });
  });

  it('validates stored UTM keys and handles invalid JSON or throwing sessionStorage gracefully', () => {
    const plausibleMock = vi.fn();
    (window as PlausibleWindow).plausible = plausibleMock;
    window.history.replaceState({}, '', '/docs');

    // Stored payload with unknown/PII keys and invalid value types
    window.sessionStorage.setItem(
      LANDING_UTM_STORAGE_KEY,
      JSON.stringify({
        utm_source: '  linkedin  ',
        utm_content: 'es',
        utm_medium: 123,
        email: 'user@example.com',
        fbclid: 'abc123',
      }),
    );

    TestBed.configureTestingModule({
      providers: [
        {
          provide: ANALYTICS_CONFIG,
          useValue: { hostname: 'gaspar1992.github.io', allowInTests: true },
        },
      ],
    });

    const service = TestBed.inject(AnalyticsService);
    service.trackEvent('validated_event');

    expect(plausibleMock).toHaveBeenCalledWith('validated_event', {
      props: {
        utm_source: 'linkedin',
        utm_content: 'es',
      },
    });

    // Invalid JSON in sessionStorage does not throw
    TestBed.resetTestingModule();
    plausibleMock.mockClear();
    window.sessionStorage.setItem(LANDING_UTM_STORAGE_KEY, '{not-valid-json');

    TestBed.configureTestingModule({
      providers: [
        {
          provide: ANALYTICS_CONFIG,
          useValue: { hostname: 'gaspar1992.github.io', allowInTests: true },
        },
      ],
    });

    const invalidJsonService = TestBed.inject(AnalyticsService);
    expect(() => invalidJsonService.init()).not.toThrow();
    invalidJsonService.trackEvent('after_invalid_json');
    expect(plausibleMock).toHaveBeenCalledWith('after_invalid_json');

    // Throwing sessionStorage.getItem and setItem do not break initialization or dispatch
    TestBed.resetTestingModule();
    plausibleMock.mockClear();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError: storage blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError: storage blocked');
    });
    window.history.replaceState({}, '', '/docs?utm_source=linkedin&utm_content=es');

    TestBed.configureTestingModule({
      providers: [
        {
          provide: ANALYTICS_CONFIG,
          useValue: { hostname: 'gaspar1992.github.io', allowInTests: true },
        },
      ],
    });

    const throwingStorageService = TestBed.inject(AnalyticsService);
    expect(() => throwingStorageService.init()).not.toThrow();
    throwingStorageService.trackEvent('in_memory_fallback');
    expect(plausibleMock).toHaveBeenCalledWith('in_memory_fallback', {
      props: {
        utm_source: 'linkedin',
        utm_content: 'es',
      },
    });
  });

  it('tracks delegated clicks for GitHub, npm, author LinkedIn, feeds, and /demo while skipping share-offsite and cleaning up on destroy', () => {
    const plausibleMock = vi.fn();
    (window as PlausibleWindow).plausible = plausibleMock;
    window.history.replaceState(
      {},
      '',
      '/blog/signals-guide?utm_source=linkedin&utm_medium=social&utm_campaign=blog-share&utm_content=es',
    );

    const addListenerSpy = vi.spyOn(document, 'addEventListener');
    const removeListenerSpy = vi.spyOn(document, 'removeEventListener');

    const routerMock = { url: '/blog/signals-guide', events: new Subject<NavigationEnd>() };
    TestBed.configureTestingModule({
      providers: [
        { provide: Router, useValue: routerMock },
        {
          provide: ANALYTICS_CONFIG,
          useValue: { hostname: 'gaspar1992.github.io', allowInTests: true },
        },
      ],
    });

    const service = TestBed.inject(AnalyticsService);
    service.init();

    expect(addListenerSpy).toHaveBeenCalledWith('click', expect.any(Function), { passive: true });

    const appendAndClick = (href: string, nestedChild = false): void => {
      const anchor = document.createElement('a');
      anchor.setAttribute('href', href);
      anchor.setAttribute('data-test-analytics-link', 'true');
      anchor.addEventListener('click', (event) => event.preventDefault());
      if (nestedChild) {
        const span = document.createElement('span');
        span.textContent = 'Click me';
        anchor.appendChild(span);
        document.body.appendChild(anchor);
        span.click();
      } else {
        document.body.appendChild(anchor);
        anchor.click();
      }
    };

    const expectedUtms = {
      utm_source: 'linkedin',
      utm_medium: 'social',
      utm_campaign: 'blog-share',
      utm_content: 'es',
    };

    // 1. GitHub link (with nested child element and query string stripped from href)
    appendAndClick(
      'https://github.com/Gaspar1992/angular-helpers/issues/new?template=bug.md',
      true,
    );
    expect(plausibleMock).toHaveBeenLastCalledWith('outbound_github', {
      props: {
        ...expectedUtms,
        destination: 'github',
        href: 'https://github.com/Gaspar1992/angular-helpers/issues/new',
        source_path: '/blog/signals-guide',
      },
    });

    // 2. npm package link
    appendAndClick('https://www.npmjs.com/package/@angular-helpers/core');
    expect(plausibleMock).toHaveBeenLastCalledWith('outbound_npm', {
      props: {
        ...expectedUtms,
        destination: 'npm',
        href: 'https://www.npmjs.com/package/@angular-helpers/core',
        source_path: '/blog/signals-guide',
      },
    });

    // 3. Author LinkedIn profile link
    appendAndClick('https://www.linkedin.com/in/grodriguez1992');
    expect(plausibleMock).toHaveBeenLastCalledWith('outbound_linkedin_profile', {
      props: {
        ...expectedUtms,
        destination: 'linkedin_profile',
        href: 'https://www.linkedin.com/in/grodriguez1992',
        source_path: '/blog/signals-guide',
      },
    });

    // 4. LinkedIn share-offsite must NOT emit a duplicate outbound event
    const callsBeforeShare = plausibleMock.mock.calls.length;
    appendAndClick(
      'https://www.linkedin.com/sharing/share-offsite/?url=https%3A%2F%2Fgaspar1992.github.io%2Fangular-helpers%2Fes',
    );
    expect(plausibleMock).toHaveBeenCalledTimes(callsBeforeShare);

    // 5. Feed links (rss.xml, rss-es.xml, feed.json)
    appendAndClick('rss-es.xml');
    expect(plausibleMock).toHaveBeenLastCalledWith('outbound_feed', {
      props: {
        ...expectedUtms,
        destination: 'feed',
        href: '/rss-es.xml',
        source_path: '/blog/signals-guide',
      },
    });

    appendAndClick('/feed.json');
    expect(plausibleMock).toHaveBeenLastCalledWith('outbound_feed', {
      props: {
        ...expectedUtms,
        destination: 'feed',
        href: '/feed.json',
        source_path: '/blog/signals-guide',
      },
    });

    // 6. Internal /demo CTA from non-demo page
    appendAndClick('/demo/core?tab=signals#example');
    expect(plausibleMock).toHaveBeenLastCalledWith('open_demo', {
      props: {
        ...expectedUtms,
        destination: 'demo',
        href: '/demo/core',
        source_path: '/blog/signals-guide',
      },
    });

    // 7. Internal /demo link clicked while already on a /demo page must NOT emit open_demo
    routerMock.url = '/demo/core';
    const callsBeforeInternalDemo = plausibleMock.mock.calls.length;
    appendAndClick('/demo/storage');
    expect(plausibleMock).toHaveBeenCalledTimes(callsBeforeInternalDemo);

    // 8. Listener is removed on DestroyRef cleanup
    TestBed.resetTestingModule();
    expect(removeListenerSpy).toHaveBeenCalledWith('click', expect.any(Function));

    plausibleMock.mockClear();
    appendAndClick('https://github.com/Gaspar1992/angular-helpers');
    expect(plausibleMock).not.toHaveBeenCalled();
  });
});
