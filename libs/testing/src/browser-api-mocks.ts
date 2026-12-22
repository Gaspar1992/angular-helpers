import { makeEnvironmentProviders, type EnvironmentProviders } from '@angular/core';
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
  createUniversalCaches,
  createUniversalCrypto,
  createUniversalIndexedDB,
  createUniversalLocation,
  createUniversalNavigator,
  createUniversalPerformance,
  createUniversalWindow,
} from '@angular-helpers/core';

/**
 * Configuration for overriding centralized browser DI tokens in `TestBed`
 * via {@link provideBrowserApiMocks}.
 */
export interface BrowserApiMocksConfig {
  window?: Partial<Window> | Window;
  navigator?: Partial<Navigator> | Navigator;
  localStorage?: Partial<Storage> | Storage | Record<string, string>;
  sessionStorage?: Partial<Storage> | Storage | Record<string, string>;
  location?: Partial<Location> | Location;
  performance?: Partial<Performance> | Performance;
  crypto?: Partial<Crypto> | Crypto;
  indexedDB?: Partial<IDBFactory> | IDBFactory | null;
  caches?: Partial<CacheStorage> | CacheStorage | null;
}

/**
 * Creates an in-memory `Storage` implementation suitable for DI overrides of
 * `LOCAL_STORAGE` and `SESSION_STORAGE` in unit tests without mutating `globalThis`.
 */
export function createMockStorage(initial?: Record<string, string>): Storage {
  const store = new Map<string, string>(initial ? Object.entries(initial) : []);

  return {
    get length(): number {
      return store.size;
    },
    clear(): void {
      store.clear();
    },
    getItem(key: string): string | null {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number): string | null {
      const keys = Array.from(store.keys());
      return keys[index] ?? null;
    },
    removeItem(key: string): void {
      store.delete(key);
    },
    setItem(key: string, value: string): void {
      store.set(key, String(value));
    },
  };
}

/**
 * Creates a lightweight `IDBFactory` mock suitable for DI overrides of
 * `INDEXED_DB` in unit tests without mutating `globalThis`.
 */
export function createMockIndexedDB(overrides?: Partial<IDBFactory>): IDBFactory {
  return {
    ...createUniversalIndexedDB(),
    ...overrides,
  } as IDBFactory;
}

function isStorageLike(value: unknown): value is Partial<Storage> {
  return (
    typeof value === 'object' &&
    value !== null &&
    ('getItem' in value || 'setItem' in value || 'removeItem' in value || 'clear' in value)
  );
}

function resolveMockStorage(input?: Partial<Storage> | Storage | Record<string, string>): Storage {
  if (!input) {
    return createMockStorage();
  }
  if (isStorageLike(input)) {
    return {
      ...createMockStorage(),
      ...input,
    } as Storage;
  }
  return createMockStorage(input);
}

/**
 * Provides DI-based mock implementations for all centralized browser tokens from
 * `@angular-helpers/core` (`WINDOW`, `NAVIGATOR`, `LOCAL_STORAGE`, `SESSION_STORAGE`,
 * `LOCATION`, `PERFORMANCE`, `CRYPTO`, `INDEXED_DB`, `CACHES`) in `TestBed` without
 * mutating `globalThis`.
 *
 * @example
 * ```ts
 * TestBed.configureTestingModule({
 *   providers: [
 *     provideBrowserApiMocks({
 *       navigator: { onLine: false },
 *       localStorage: { theme: 'dark' },
 *     }),
 *   ],
 * });
 * ```
 */
export function provideBrowserApiMocks(config: BrowserApiMocksConfig = {}): EnvironmentProviders {
  const localStorageMock = resolveMockStorage(config.localStorage);
  const sessionStorageMock = resolveMockStorage(config.sessionStorage);
  const navigatorMock = {
    ...createUniversalNavigator(),
    ...config.navigator,
  } as Navigator;
  const locationMock = {
    ...createUniversalLocation(),
    ...config.location,
  } as Location;
  const performanceMock = {
    ...createUniversalPerformance(),
    ...config.performance,
  } as Performance;
  const cryptoMock = {
    ...createUniversalCrypto(),
    ...config.crypto,
  } as Crypto;
  const indexedDBMock =
    config.indexedDB === null
      ? null
      : createMockIndexedDB(config.indexedDB as Partial<IDBFactory> | undefined);
  const cachesMock =
    config.caches === null
      ? null
      : ({
          ...createUniversalCaches(),
          ...config.caches,
        } as CacheStorage);

  const windowMock = {
    ...createUniversalWindow(),
    navigator: navigatorMock,
    localStorage: localStorageMock,
    sessionStorage: sessionStorageMock,
    location: locationMock,
    performance: performanceMock,
    crypto: cryptoMock,
    indexedDB: indexedDBMock,
    caches: cachesMock,
    ...config.window,
  } as unknown as Window;

  return makeEnvironmentProviders([
    { provide: WINDOW, useValue: windowMock },
    { provide: NAVIGATOR, useValue: navigatorMock },
    { provide: LOCAL_STORAGE, useValue: localStorageMock },
    { provide: SESSION_STORAGE, useValue: sessionStorageMock },
    { provide: LOCATION, useValue: locationMock },
    { provide: PERFORMANCE, useValue: performanceMock },
    { provide: CRYPTO, useValue: cryptoMock },
    { provide: INDEXED_DB, useValue: indexedDBMock },
    { provide: CACHES, useValue: cachesMock },
  ]);
}
