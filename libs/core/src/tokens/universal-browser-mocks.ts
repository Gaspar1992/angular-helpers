import {
  DOCUMENT,
  type EnvironmentProviders,
  PLATFORM_ID,
  inject,
  makeEnvironmentProviders,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import {
  CACHES,
  CRYPTO,
  INDEXED_DB,
  LOCAL_STORAGE,
  LOCATION,
  NAVIGATOR,
  PERFORMANCE,
  SESSION_STORAGE,
  WINDOW,
} from './browser.tokens';

const NOOP = (): void => {};

/**
 * Creates a stateless, spec-compliant no-op `Storage` implementation safe for SSR.
 * Stateless by design to prevent cross-request data leakage on the server.
 */
export function createUniversalStorage(): Storage {
  return {
    get length(): number {
      return 0;
    },
    clear: NOOP,
    getItem: () => null,
    key: () => null,
    removeItem: NOOP,
    setItem: NOOP,
  };
}

/**
 * Creates a spec-compliant no-op `Location` implementation safe for SSR.
 */
export function createUniversalLocation(): Location {
  const ancestorOrigins = {
    length: 0,
    contains: () => false,
    item: () => null,
  } as unknown as DOMStringList;

  return {
    ancestorOrigins,
    hash: '',
    host: '',
    hostname: '',
    href: '',
    origin: '',
    pathname: '/',
    port: '',
    protocol: '',
    search: '',
    assign: NOOP,
    reload: NOOP,
    replace: NOOP,
    toString: () => '',
  };
}

/**
 * Creates a spec-compliant no-op `Performance` implementation safe for SSR.
 */
export function createUniversalPerformance(): Performance {
  return {
    timeOrigin: 0,
    now: () => 0,
    mark: () => ({}) as PerformanceMark,
    measure: () => ({}) as PerformanceMeasure,
    clearMarks: NOOP,
    clearMeasures: NOOP,
    clearResourceTimings: NOOP,
    getEntries: () => [],
    getEntriesByName: () => [],
    getEntriesByType: () => [],
    setResourceTimingBufferSize: NOOP,
    toJSON: () => ({}),
    addEventListener: NOOP,
    removeEventListener: NOOP,
    dispatchEvent: () => true,
  } as unknown as Performance;
}

/**
 * Creates a spec-compliant no-op `Crypto` implementation safe for SSR.
 */
export function createUniversalCrypto(): Crypto {
  return {
    getRandomValues: <T extends ArrayBufferView>(array: T): T => array,
    randomUUID: () => '00000000-0000-4000-8000-000000000000',
    subtle: {} as SubtleCrypto,
  } as unknown as Crypto;
}

/**
 * Creates a spec-compliant no-op `IDBFactory` implementation safe for SSR.
 */
export function createUniversalIndexedDB(): IDBFactory {
  const makeRequest = (): IDBOpenDBRequest => {
    const req: Record<string, unknown> = {
      result: undefined,
      error: null,
      readyState: 'done',
      onsuccess: null,
      onerror: null,
      onupgradeneeded: null,
      onblocked: null,
      addEventListener: NOOP,
      removeEventListener: NOOP,
      dispatchEvent: () => true,
    };
    return req as unknown as IDBOpenDBRequest;
  };

  return {
    open: () => makeRequest(),
    deleteDatabase: () => makeRequest(),
    cmp: (first: unknown, second: unknown) =>
      first === second ? 0 : String(first) > String(second) ? 1 : -1,
    databases: () => Promise.resolve([]),
  };
}

/**
 * Creates a spec-compliant no-op `CacheStorage` implementation safe for SSR.
 */
export function createUniversalCaches(): CacheStorage {
  const emptyCache: Cache = {
    add: () => Promise.resolve(),
    addAll: () => Promise.resolve(),
    delete: () => Promise.resolve(false),
    keys: () => Promise.resolve([]),
    match: () => Promise.resolve(undefined),
    matchAll: () => Promise.resolve([]),
    put: () => Promise.resolve(),
  };

  return {
    delete: () => Promise.resolve(false),
    has: () => Promise.resolve(false),
    keys: () => Promise.resolve([]),
    match: () => Promise.resolve(undefined),
    open: () => Promise.resolve(emptyCache),
  };
}

/**
 * Creates a spec-compliant no-op `Navigator` implementation safe for SSR.
 */
export function createUniversalNavigator(): Navigator {
  const geolocation: Geolocation = {
    getCurrentPosition: NOOP,
    watchPosition: () => 0,
    clearWatch: NOOP,
  };

  const clipboard = {
    read: () => Promise.resolve([]),
    readText: () => Promise.resolve(''),
    write: () => Promise.resolve(),
    writeText: () => Promise.resolve(),
    addEventListener: NOOP,
    removeEventListener: NOOP,
    dispatchEvent: () => true,
  } as unknown as Clipboard;

  const permissions = {
    query: () =>
      Promise.resolve({
        name: '',
        state: 'prompt' as PermissionState,
        onchange: null,
        addEventListener: NOOP,
        removeEventListener: NOOP,
        dispatchEvent: () => true,
      } as unknown as PermissionStatus),
  } as unknown as Permissions;

  return {
    userAgent: '',
    language: 'en-US',
    languages: ['en-US'],
    onLine: false,
    cookieEnabled: false,
    hardwareConcurrency: 1,
    maxTouchPoints: 0,
    geolocation,
    clipboard,
    permissions,
    vibrate: () => false,
    sendBeacon: () => false,
  } as unknown as Navigator;
}

/**
 * Creates a spec-compliant no-op `Window` implementation safe for SSR.
 */
export function createUniversalWindow(deps?: {
  navigator?: Navigator;
  localStorage?: Storage;
  sessionStorage?: Storage;
  location?: Location;
  performance?: Performance;
  crypto?: Crypto;
  indexedDB?: IDBFactory;
  caches?: CacheStorage;
}): Window {
  const nav = deps?.navigator ?? createUniversalNavigator();
  const local = deps?.localStorage ?? createUniversalStorage();
  const session = deps?.sessionStorage ?? createUniversalStorage();
  const loc = deps?.location ?? createUniversalLocation();
  const perf = deps?.performance ?? createUniversalPerformance();
  const cryp = deps?.crypto ?? createUniversalCrypto();
  const idb = deps?.indexedDB ?? createUniversalIndexedDB();
  const cacheStorage = deps?.caches ?? createUniversalCaches();

  return {
    navigator: nav,
    localStorage: local,
    sessionStorage: session,
    location: loc,
    performance: perf,
    crypto: cryp,
    indexedDB: idb,
    caches: cacheStorage,
    isSecureContext: false,
    innerWidth: 0,
    innerHeight: 0,
    outerWidth: 0,
    outerHeight: 0,
    scrollX: 0,
    scrollY: 0,
    pageXOffset: 0,
    pageYOffset: 0,
    devicePixelRatio: 1,
    addEventListener: NOOP,
    removeEventListener: NOOP,
    dispatchEvent: () => true,
    matchMedia: (query: string) =>
      ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: NOOP,
        removeEventListener: NOOP,
        addListener: NOOP,
        removeListener: NOOP,
        dispatchEvent: () => true,
      }) as unknown as MediaQueryList,
    scrollTo: NOOP,
    scroll: NOOP,
    scrollBy: NOOP,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: NOOP,
    getComputedStyle: () => ({}) as CSSStyleDeclaration,
  } as unknown as Window;
}

function getNativeWindow(): Window {
  const { defaultView } = inject(DOCUMENT);
  return defaultView ?? ({} as Window);
}

/**
 * Registers spec-compliant SSR mock providers for all browser DI tokens
 * (`WINDOW`, `NAVIGATOR`, `LOCAL_STORAGE`, `SESSION_STORAGE`, `LOCATION`,
 * `PERFORMANCE`, `CRYPTO`, `INDEXED_DB`, `CACHES`).
 *
 * Designed for `app.config.server.ts` and SSR unit tests. When running in a
 * browser platform, each provider delegates to the native browser object.
 */
export function provideUniversalBrowserMocks(): EnvironmentProviders {
  return makeEnvironmentProviders([
    {
      provide: LOCAL_STORAGE,
      useFactory: () => {
        if (isPlatformBrowser(inject(PLATFORM_ID))) {
          try {
            return getNativeWindow().localStorage ?? createUniversalStorage();
          } catch {
            return createUniversalStorage();
          }
        }
        return createUniversalStorage();
      },
    },
    {
      provide: SESSION_STORAGE,
      useFactory: () => {
        if (isPlatformBrowser(inject(PLATFORM_ID))) {
          try {
            return getNativeWindow().sessionStorage ?? createUniversalStorage();
          } catch {
            return createUniversalStorage();
          }
        }
        return createUniversalStorage();
      },
    },
    {
      provide: LOCATION,
      useFactory: () =>
        isPlatformBrowser(inject(PLATFORM_ID))
          ? (getNativeWindow().location ?? createUniversalLocation())
          : createUniversalLocation(),
    },
    {
      provide: PERFORMANCE,
      useFactory: () =>
        isPlatformBrowser(inject(PLATFORM_ID))
          ? (getNativeWindow().performance ?? createUniversalPerformance())
          : createUniversalPerformance(),
    },
    {
      provide: CRYPTO,
      useFactory: () =>
        isPlatformBrowser(inject(PLATFORM_ID))
          ? (getNativeWindow().crypto ?? createUniversalCrypto())
          : createUniversalCrypto(),
    },
    {
      provide: INDEXED_DB,
      useFactory: () =>
        isPlatformBrowser(inject(PLATFORM_ID))
          ? (getNativeWindow().indexedDB ?? createUniversalIndexedDB())
          : createUniversalIndexedDB(),
    },
    {
      provide: CACHES,
      useFactory: () =>
        isPlatformBrowser(inject(PLATFORM_ID))
          ? (getNativeWindow().caches ?? createUniversalCaches())
          : createUniversalCaches(),
    },
    {
      provide: NAVIGATOR,
      useFactory: () =>
        isPlatformBrowser(inject(PLATFORM_ID))
          ? (getNativeWindow().navigator ?? createUniversalNavigator())
          : createUniversalNavigator(),
    },
    {
      provide: WINDOW,
      useFactory: () => {
        if (isPlatformBrowser(inject(PLATFORM_ID))) {
          return getNativeWindow();
        }
        return createUniversalWindow({
          navigator: inject(NAVIGATOR),
          localStorage: inject(LOCAL_STORAGE),
          sessionStorage: inject(SESSION_STORAGE),
          location: inject(LOCATION),
          performance: inject(PERFORMANCE),
          crypto: inject(CRYPTO),
          indexedDB: inject(INDEXED_DB),
          caches: inject(CACHES),
        });
      },
    },
  ]);
}
