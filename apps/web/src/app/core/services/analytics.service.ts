import { isPlatformBrowser } from '@angular/common';
import {
  DOCUMENT,
  DestroyRef,
  Injectable,
  InjectionToken,
  PLATFORM_ID,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';

export interface UtmParams {
  readonly utm_source?: string;
  readonly utm_medium?: string;
  readonly utm_campaign?: string;
  readonly utm_content?: string;
}

export type AnalyticsEventProps = Record<string, string | number | boolean>;

export interface PlausibleOptions {
  readonly u?: string;
  readonly props?: AnalyticsEventProps;
}

export type PlausibleFn = (eventName: string, options?: PlausibleOptions) => void;

export interface AnalyticsConfig {
  /**
   * Override hostname for telemetry suppression checks (primarily for unit tests).
   */
  readonly hostname?: string;
  /**
   * Allow telemetry dispatch inside Vitest unit test runs (defaults to `false`).
   */
  readonly allowInTests?: boolean;
}

export const ANALYTICS_CONFIG = new InjectionToken<AnalyticsConfig>('ANALYTICS_CONFIG', {
  factory: () => ({}),
});

interface PlausibleWindow extends Window {
  plausible?: PlausibleFn;
}

const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'] as const;

const LOCAL_HOSTNAMES = new Set(['', 'localhost', '127.0.0.1', '0.0.0.0', '::1', '[::1]']);

function isLocalHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return LOCAL_HOSTNAMES.has(normalized) || normalized.endsWith('.localhost');
}

function isUnitTestRuntime(): boolean {
  return '__vitest_worker__' in globalThis;
}

export function extractUtmParams(searchOrUrl: string): UtmParams {
  if (!searchOrUrl) {
    return {};
  }

  let queryString = searchOrUrl;
  const queryIndex = searchOrUrl.indexOf('?');
  if (queryIndex !== -1) {
    queryString = searchOrUrl.slice(queryIndex + 1);
  }
  const hashIndex = queryString.indexOf('#');
  if (hashIndex !== -1) {
    queryString = queryString.slice(0, hashIndex);
  }

  if (!queryString) {
    return {};
  }

  const params = new URLSearchParams(queryString);
  const result: { -readonly [K in keyof UtmParams]: string } = {};

  for (const key of UTM_KEYS) {
    const value = params.get(key)?.trim();
    if (value) {
      result[key] = value;
    }
  }

  return result;
}

function hasUtmParams(utm: UtmParams): boolean {
  return Object.keys(utm).length > 0;
}

@Injectable({ providedIn: 'root' })
export class AnalyticsService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  private readonly config = inject(ANALYTICS_CONFIG);

  private readonly landingUtmSignal = signal<UtmParams>({});
  readonly landingUtm = this.landingUtmSignal.asReadonly();

  private initialized = false;
  private lastTrackedUrl: string | null = null;

  constructor() {
    this.captureLandingUtmFromLocation();
  }

  init(): void {
    if (this.initialized || !isPlatformBrowser(this.platformId)) {
      return;
    }
    this.initialized = true;
    this.captureLandingUtmFromLocation();

    if (!this.router) {
      return;
    }

    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((event) => {
        if (!hasUtmParams(this.landingUtmSignal())) {
          const navUtm = extractUtmParams(event.urlAfterRedirects);
          if (hasUtmParams(navUtm)) {
            this.landingUtmSignal.set(navUtm);
          }
        }
        this.trackPageview(event.urlAfterRedirects);
      });
  }

  trackPageview(url?: string): void {
    if (!this.canDispatch()) {
      return;
    }

    const resolvedUrl = this.resolvePageUrl(url);
    if (!resolvedUrl || resolvedUrl === this.lastTrackedUrl) {
      return;
    }
    this.lastTrackedUrl = resolvedUrl;

    const utm = this.landingUtmSignal();
    const options: PlausibleOptions = hasUtmParams(utm)
      ? { u: resolvedUrl, props: { ...utm } }
      : { u: resolvedUrl };

    this.dispatch('pageview', options);
  }

  trackEvent(eventName: string, props?: AnalyticsEventProps): void {
    const trimmedName = eventName.trim();
    if (!trimmedName || !this.canDispatch()) {
      return;
    }

    const mergedProps: AnalyticsEventProps = {
      ...this.landingUtmSignal(),
      ...props,
    };

    const options: PlausibleOptions | undefined =
      Object.keys(mergedProps).length > 0 ? { props: mergedProps } : undefined;

    this.dispatch(trimmedName, options);
  }

  isEnabled(): boolean {
    return this.canDispatch();
  }

  private captureLandingUtmFromLocation(): void {
    if (!isPlatformBrowser(this.platformId) || hasUtmParams(this.landingUtmSignal())) {
      return;
    }
    const search = this.document.defaultView?.location?.search ?? '';
    const utm = extractUtmParams(search);
    if (hasUtmParams(utm)) {
      this.landingUtmSignal.set(utm);
    }
  }

  private canDispatch(): boolean {
    if (!isPlatformBrowser(this.platformId)) {
      return false;
    }
    if (!this.config.allowInTests && isUnitTestRuntime()) {
      return false;
    }
    const win = this.document.defaultView;
    if (!win) {
      return false;
    }
    const hostname = this.config.hostname ?? win.location?.hostname ?? '';
    return !isLocalHostname(hostname);
  }

  private resolvePageUrl(url?: string): string {
    const win = this.document.defaultView;
    if (!win) {
      return '';
    }

    if (!url) {
      return win.location?.href ?? '';
    }

    if (/^https?:\/\//i.test(url)) {
      return url;
    }

    try {
      const baseEl = this.document.querySelector('base');
      const baseHref = baseEl?.href || `${win.location.origin}/`;
      const normalizedBase = baseHref.endsWith('/') ? baseHref : `${baseHref}/`;
      const relative = url.startsWith('/') ? url.slice(1) : url;
      return new URL(relative, normalizedBase).toString();
    } catch {
      return win.location?.href ?? '';
    }
  }

  private dispatch(eventName: string, options?: PlausibleOptions): void {
    const win = this.document.defaultView as PlausibleWindow | null;
    const plausible = win?.plausible;
    if (typeof plausible !== 'function') {
      return;
    }

    try {
      if (options) {
        plausible(eventName, options);
      } else {
        plausible(eventName);
      }
    } catch {
      // Telemetry failures must never disrupt navigation or user actions.
    }
  }
}
