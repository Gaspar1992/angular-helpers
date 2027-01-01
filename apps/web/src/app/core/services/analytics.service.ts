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

export const LANDING_UTM_STORAGE_KEY = 'ah-landing-utm';

const LOCAL_HOSTNAMES = new Set(['', 'localhost', '127.0.0.1', '0.0.0.0', '::1', '[::1]']);

const FEED_FILENAMES = new Set(['rss.xml', 'rss-es.xml', 'feed.json', 'feed-es.json']);

interface DelegatedClickMatch {
  readonly eventName:
    | 'outbound_github'
    | 'outbound_npm'
    | 'outbound_linkedin_profile'
    | 'outbound_feed'
    | 'open_demo';
  readonly destination: 'github' | 'npm' | 'linkedin_profile' | 'feed' | 'demo';
  readonly href: string;
}

function isLocalHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return LOCAL_HOSTNAMES.has(normalized) || normalized.endsWith('.localhost');
}

function isUnitTestRuntime(): boolean {
  return '__vitest_worker__' in globalThis;
}

function normalizePathname(rawPath: string): string {
  const withoutHash = rawPath.split('#', 1)[0] ?? '';
  const withoutQuery = withoutHash.split('?', 1)[0] ?? '';
  const trimmed = withoutQuery.replace(/\/+$/, '');
  if (!trimmed) {
    return '/';
  }
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

function stripBasePathPrefix(pathname: string, basePathPrefix: string): string {
  const normalized = normalizePathname(pathname);
  if (!basePathPrefix || basePathPrefix === '/') {
    return normalized;
  }
  if (normalized === basePathPrefix) {
    return '/';
  }
  if (normalized.startsWith(`${basePathPrefix}/`)) {
    return normalized.slice(basePathPrefix.length) || '/';
  }
  return normalized;
}

function isDemoPath(path: string): boolean {
  return path === '/demo' || path.startsWith('/demo/');
}

function sanitizeExternalHref(parsed: URL): string {
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${cleanPath || '/'}`;
}

function parseStoredUtm(raw: string | null): UtmParams {
  if (!raw) {
    return {};
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return {};
  }

  const record = parsed as Record<string, unknown>;
  const result: { -readonly [K in keyof UtmParams]: string } = {};

  for (const key of UTM_KEYS) {
    const value = record[key];
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed) {
        result[key] = trimmed;
      }
    }
  }

  return result;
}

function findAnchorElement(target: EventTarget | null): HTMLAnchorElement | null {
  if (!target) {
    return null;
  }
  if (typeof (target as Partial<Element>).closest === 'function') {
    return (target as Element).closest<HTMLAnchorElement>('a[href]');
  }
  const parentElement = (target as Partial<Node>).parentElement;
  if (parentElement && typeof parentElement.closest === 'function') {
    return parentElement.closest<HTMLAnchorElement>('a[href]');
  }
  return null;
}

function classifyAnchorUrl(
  parsed: URL,
  currentOrigins: ReadonlySet<string>,
  basePathPrefix: string,
  sourcePath: string,
): DelegatedClickMatch | null {
  const hostname = parsed.hostname.toLowerCase();
  const pathnameLower = parsed.pathname.toLowerCase();

  if (
    (hostname === 'github.com' || hostname === 'www.github.com') &&
    (pathnameLower === '/gaspar1992/angular-helpers' ||
      pathnameLower.startsWith('/gaspar1992/angular-helpers/'))
  ) {
    return {
      eventName: 'outbound_github',
      destination: 'github',
      href: sanitizeExternalHref(parsed),
    };
  }

  if (
    (hostname === 'npmjs.com' || hostname === 'www.npmjs.com') &&
    pathnameLower.startsWith('/package/')
  ) {
    return {
      eventName: 'outbound_npm',
      destination: 'npm',
      href: sanitizeExternalHref(parsed),
    };
  }

  if (
    (hostname === 'linkedin.com' || hostname === 'www.linkedin.com') &&
    pathnameLower.startsWith('/in/') &&
    !pathnameLower.startsWith('/sharing/')
  ) {
    return {
      eventName: 'outbound_linkedin_profile',
      destination: 'linkedin_profile',
      href: sanitizeExternalHref(parsed),
    };
  }

  const normalizedTargetPath = stripBasePathPrefix(parsed.pathname, basePathPrefix);
  const filename = normalizedTargetPath.split('/').pop()?.toLowerCase() ?? '';
  if (FEED_FILENAMES.has(filename)) {
    const isSameOrigin = currentOrigins.has(parsed.origin);
    return {
      eventName: 'outbound_feed',
      destination: 'feed',
      href: isSameOrigin ? normalizedTargetPath : sanitizeExternalHref(parsed),
    };
  }

  if (
    currentOrigins.has(parsed.origin) &&
    isDemoPath(normalizedTargetPath) &&
    !isDemoPath(sourcePath)
  ) {
    return {
      eventName: 'open_demo',
      destination: 'demo',
      href: normalizedTargetPath,
    };
  }

  return null;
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
    this.attachDelegatedClickListener();

    if (!this.router) {
      return;
    }

    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((event) => {
        const navUtm = extractUtmParams(event.urlAfterRedirects);
        if (hasUtmParams(navUtm)) {
          this.setLandingUtm(navUtm);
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
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }
    const search = this.document.defaultView?.location?.search ?? '';
    const utm = extractUtmParams(search);
    if (hasUtmParams(utm)) {
      this.setLandingUtm(utm);
      return;
    }
    if (!hasUtmParams(this.landingUtmSignal())) {
      const storedUtm = this.readStoredUtm();
      if (hasUtmParams(storedUtm)) {
        this.landingUtmSignal.set(storedUtm);
      }
    }
  }

  private setLandingUtm(utm: UtmParams): void {
    this.landingUtmSignal.set(utm);
    this.persistLandingUtm(utm);
  }

  private readStoredUtm(): UtmParams {
    if (!isPlatformBrowser(this.platformId)) {
      return {};
    }
    try {
      const raw = this.document.defaultView?.sessionStorage?.getItem(LANDING_UTM_STORAGE_KEY);
      return parseStoredUtm(raw ?? null);
    } catch {
      return {};
    }
  }

  private persistLandingUtm(utm: UtmParams): void {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }
    try {
      this.document.defaultView?.sessionStorage?.setItem(
        LANDING_UTM_STORAGE_KEY,
        JSON.stringify(utm),
      );
    } catch {
      // Ignore storage failures (e.g., private browsing or disabled storage)
    }
  }

  private attachDelegatedClickListener(): void {
    if (
      !isPlatformBrowser(this.platformId) ||
      typeof this.document.addEventListener !== 'function'
    ) {
      return;
    }

    const onDocumentClick = (event: Event): void => {
      this.handleDelegatedClick(event);
    };

    this.document.addEventListener('click', onDocumentClick, { passive: true });
    this.destroyRef.onDestroy(() => {
      if (typeof this.document.removeEventListener === 'function') {
        this.document.removeEventListener('click', onDocumentClick);
      }
    });
  }

  private handleDelegatedClick(event: Event): void {
    const anchor = findAnchorElement(event.target);
    if (!anchor) {
      return;
    }

    const rawHref = anchor.getAttribute('href')?.trim();
    if (!rawHref || /^(#|mailto:|tel:|javascript:)/i.test(rawHref)) {
      return;
    }

    const win = this.document.defaultView;
    if (!win) {
      return;
    }

    const { baseHref, basePathPrefix, currentOrigins } = this.getBasePathInfo(win);
    let parsed: URL;
    try {
      parsed = new URL(rawHref, baseHref || win.location?.href || undefined);
    } catch {
      return;
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return;
    }

    const sourcePath = this.getCurrentSourcePath(win, basePathPrefix);
    const match = classifyAnchorUrl(parsed, currentOrigins, basePathPrefix, sourcePath);
    if (!match) {
      return;
    }

    this.trackEvent(match.eventName, {
      destination: match.destination,
      href: match.href,
      source_path: sourcePath,
    });
  }

  private getBasePathInfo(win: Window): {
    readonly baseHref: string;
    readonly basePathPrefix: string;
    readonly currentOrigins: ReadonlySet<string>;
  } {
    const origins = new Set<string>();
    const winOrigin = win.location?.origin ?? '';
    if (winOrigin) {
      origins.add(winOrigin);
    }

    const baseEl =
      typeof this.document.querySelector === 'function'
        ? this.document.querySelector('base')
        : null;
    const baseHref = baseEl?.href || (winOrigin ? `${winOrigin}/` : '');

    let basePathPrefix = '';
    if (baseHref) {
      try {
        const parsedBase = new URL(baseHref);
        origins.add(parsedBase.origin);
        const normalizedBasePath = normalizePathname(parsedBase.pathname);
        basePathPrefix = normalizedBasePath === '/' ? '' : normalizedBasePath;
      } catch {
        // Ignore malformed base href
      }
    }

    return {
      baseHref,
      basePathPrefix,
      currentOrigins: origins,
    };
  }

  private getCurrentSourcePath(win: Window, basePathPrefix: string): string {
    const routerUrl = typeof this.router?.url === 'string' ? this.router.url : '';
    if (routerUrl) {
      return stripBasePathPrefix(routerUrl, basePathPrefix);
    }
    const pathname = win.location?.pathname ?? '/';
    return stripBasePathPrefix(pathname, basePathPrefix);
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
