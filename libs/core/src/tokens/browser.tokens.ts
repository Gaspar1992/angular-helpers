import { DOCUMENT, InjectionToken, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

/**
 * InjectionToken for the browser `window` object derived from Angular's `DOCUMENT.defaultView`.
 * Returns the native `window` in browser environments, or an empty object cast on SSR
 * (override with `provideUniversalBrowserMocks()` for spec-compliant SSR mocks).
 */
export const WINDOW = new InjectionToken<Window>('An abstraction over global window object', {
  providedIn: 'root',
  factory: () => {
    const platformId = inject(PLATFORM_ID);
    if (!isPlatformBrowser(platformId)) {
      return {} as Window;
    }
    const { defaultView } = inject(DOCUMENT);
    return defaultView ?? ({} as Window);
  },
});

/**
 * InjectionToken for `window.navigator` derived from `WINDOW`.
 */
export const NAVIGATOR = new InjectionToken<Navigator>(
  'An abstraction over window.navigator object',
  {
    providedIn: 'root',
    factory: () => inject(WINDOW).navigator ?? ({} as Navigator),
  },
);

/**
 * InjectionToken for `window.localStorage` derived from `WINDOW`.
 * Safely catches `SecurityError` in sandboxed iframes or restricted private browsing modes.
 */
export const LOCAL_STORAGE = new InjectionToken<Storage>(
  'An abstraction over window.localStorage object',
  {
    providedIn: 'root',
    factory: () => {
      try {
        return inject(WINDOW).localStorage ?? ({} as Storage);
      } catch {
        return {} as Storage;
      }
    },
  },
);

/**
 * InjectionToken for `window.sessionStorage` derived from `WINDOW`.
 * Safely catches `SecurityError` in sandboxed iframes or restricted private browsing modes.
 */
export const SESSION_STORAGE = new InjectionToken<Storage>(
  'An abstraction over window.sessionStorage object',
  {
    providedIn: 'root',
    factory: () => {
      try {
        return inject(WINDOW).sessionStorage ?? ({} as Storage);
      } catch {
        return {} as Storage;
      }
    },
  },
);

/**
 * InjectionToken for `window.location` derived from `WINDOW`.
 */
export const LOCATION = new InjectionToken<Location>('An abstraction over window.location object', {
  providedIn: 'root',
  factory: () => inject(WINDOW).location ?? ({} as Location),
});

/**
 * InjectionToken for `window.performance` derived from `WINDOW`.
 */
export const PERFORMANCE = new InjectionToken<Performance>(
  'An abstraction over window.performance object',
  {
    providedIn: 'root',
    factory: () => inject(WINDOW).performance ?? ({} as Performance),
  },
);

/**
 * InjectionToken for `window.crypto` derived from `WINDOW`.
 */
export const CRYPTO = new InjectionToken<Crypto>('An abstraction over window.crypto object', {
  providedIn: 'root',
  factory: () => inject(WINDOW).crypto ?? ({} as Crypto),
});

/**
 * InjectionToken for `window.indexedDB` derived from `WINDOW`.
 */
export const INDEXED_DB = new InjectionToken<IDBFactory>(
  'An abstraction over window.indexedDB object',
  {
    providedIn: 'root',
    factory: () => inject(WINDOW).indexedDB ?? ({} as IDBFactory),
  },
);

/**
 * InjectionToken for `window.caches` derived from `WINDOW`.
 */
export const CACHES = new InjectionToken<CacheStorage>('An abstraction over window.caches object', {
  providedIn: 'root',
  factory: () => inject(WINDOW).caches ?? ({} as CacheStorage),
});
