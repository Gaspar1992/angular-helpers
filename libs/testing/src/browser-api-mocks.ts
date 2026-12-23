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
 * Interactive `MediaQueryList` double with a {@link setMatches} trigger helper.
 */
export interface MockMediaQueryList extends MediaQueryList {
  setMatches(matches: boolean): void;
}

/**
 * Callable `matchMedia` double that caches {@link MockMediaQueryList} instances
 * per query string and exposes a {@link setMatches} trigger helper.
 */
export interface MockMatchMedia {
  (query: string): MockMediaQueryList;
  setMatches(query: string, matches: boolean): void;
}

/**
 * Stateful in-memory `Clipboard` double.
 */
export type MockClipboard = Clipboard;

/**
 * Interactive `Geolocation` double with {@link emitPosition} and {@link emitError}
 * trigger helpers.
 */
export interface MockGeolocation extends Geolocation {
  emitPosition(position: Partial<GeolocationPosition>): void;
  emitError(error: Partial<GeolocationPositionError>): void;
  getActiveWatchCount(): number;
}

/**
 * Interactive `Permissions` double returning cached {@link MockPermissionStatus} instances.
 */
export interface MockPermissions extends Permissions {
  query(permissionDesc: PermissionDescriptor): Promise<MockPermissionStatus>;
  setState(name: string, state: PermissionState): MockPermissionStatus;
  getStatus(name: string): MockPermissionStatus | undefined;
}

/**
 * Creates a stateful `EventTarget` implementation with isolated listener storage
 * suitable for composing interactive browser API mocks.
 */
export function createMockEventTarget(): EventTarget {
  const listeners = new Map<string, Map<EventListenerOrEventListenerObject, boolean>>();

  return {
    addEventListener(
      type: string,
      listener: EventListenerOrEventListenerObject | null,
      options?: boolean | AddEventListenerOptions,
    ): void {
      if (!listener) return;
      let typeListeners = listeners.get(type);
      if (!typeListeners) {
        typeListeners = new Map();
        listeners.set(type, typeListeners);
      }
      const once = typeof options === 'object' && options !== null ? Boolean(options.once) : false;
      typeListeners.set(listener, once);
    },

    removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null): void {
      if (!listener) return;
      listeners.get(type)?.delete(listener);
    },

    dispatchEvent(event: Event): boolean {
      const typeListeners = listeners.get(event.type);
      if (!typeListeners || typeListeners.size === 0) return !event.defaultPrevented;

      for (const [listener, once] of Array.from(typeListeners.entries())) {
        if (once) {
          typeListeners.delete(listener);
        }
        if (typeof listener === 'function') {
          listener.call(this, event);
        } else {
          listener.handleEvent(event);
        }
      }

      return !event.defaultPrevented;
    },
  };
}

/**
 * Creates an interactive `MediaQueryList` mock whose `matches` state can be
 * updated via `setMatches()`, firing `onchange` and `'change'` event listeners.
 */
export function createMockMediaQueryList(
  query: string,
  initialMatches = false,
): MockMediaQueryList {
  let currentMatches = initialMatches;
  const target = createMockEventTarget();

  const mql: MockMediaQueryList = {
    get matches(): boolean {
      return currentMatches;
    },
    media: query,
    onchange: null,
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
    addListener(
      listener: ((this: MediaQueryList, ev: MediaQueryListEvent) => unknown) | null,
    ): void {
      target.addEventListener('change', listener as EventListener | null);
    },
    removeListener(
      listener: ((this: MediaQueryList, ev: MediaQueryListEvent) => unknown) | null,
    ): void {
      target.removeEventListener('change', listener as EventListener | null);
    },
    setMatches(matches: boolean): void {
      currentMatches = matches;
      const event = Object.assign(new Event('change'), {
        matches,
        media: query,
      }) as MediaQueryListEvent;
      if (typeof mql.onchange === 'function') {
        mql.onchange.call(mql, event);
      }
      target.dispatchEvent(event);
    },
  };

  return mql;
}

/**
 * Creates an interactive `window.matchMedia` mock that caches
 * {@link MockMediaQueryList} instances per query string.
 */
export function createMockMatchMedia(
  initialMatches?: Record<string, boolean> | ((query: string) => boolean),
): MockMatchMedia {
  const queries = new Map<string, MockMediaQueryList>();

  const resolveInitial = (query: string): boolean => {
    if (typeof initialMatches === 'function') {
      return initialMatches(query);
    }
    return Boolean(initialMatches?.[query]);
  };

  const matchMedia = ((query: string): MockMediaQueryList => {
    let mql = queries.get(query);
    if (!mql) {
      mql = createMockMediaQueryList(query, resolveInitial(query));
      queries.set(query, mql);
    }
    return mql;
  }) as MockMatchMedia;

  matchMedia.setMatches = (query: string, matches: boolean): void => {
    matchMedia(query).setMatches(matches);
  };

  return matchMedia;
}

/**
 * Creates a stateful in-memory `Clipboard` mock supporting text and item
 * read/write round-trips without mutating `globalThis`.
 */
export function createMockClipboard(initialText = ''): MockClipboard {
  let currentText = initialText;
  let currentItems: ClipboardItem[] = [];
  const target = createMockEventTarget();

  return {
    readText(): Promise<string> {
      return Promise.resolve(currentText);
    },
    writeText(data: string): Promise<void> {
      currentText = String(data);
      return Promise.resolve();
    },
    read(): Promise<ClipboardItems> {
      return Promise.resolve([...currentItems]);
    },
    write(data: ClipboardItems): Promise<void> {
      currentItems = Array.from(data);
      return Promise.resolve();
    },
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
  };
}

function normalizeGeolocationPosition(position: Partial<GeolocationPosition>): GeolocationPosition {
  const coords: GeolocationCoordinates = {
    latitude: position.coords?.latitude ?? 0,
    longitude: position.coords?.longitude ?? 0,
    altitude: position.coords?.altitude ?? null,
    accuracy: position.coords?.accuracy ?? 1,
    altitudeAccuracy: position.coords?.altitudeAccuracy ?? null,
    heading: position.coords?.heading ?? null,
    speed: position.coords?.speed ?? null,
    toJSON: () => ({}),
  };

  return {
    coords,
    timestamp: position.timestamp ?? Date.now(),
    toJSON: () => ({}),
  };
}

function normalizeGeolocationError(
  error: Partial<GeolocationPositionError>,
): GeolocationPositionError {
  return {
    code: error.code ?? 1,
    message: error.message ?? 'Geolocation error',
    PERMISSION_DENIED: 1,
    POSITION_UNAVAILABLE: 2,
    TIMEOUT: 3,
  };
}

/**
 * Creates an interactive `Geolocation` mock supporting `getCurrentPosition`,
 * `watchPosition`, `clearWatch`, and trigger helpers `emitPosition()` / `emitError()`.
 */
export function createMockGeolocation(
  initialPosition?: Partial<GeolocationPosition>,
): MockGeolocation {
  let currentPosition: GeolocationPosition | null = initialPosition
    ? normalizeGeolocationPosition(initialPosition)
    : null;
  let nextWatchId = 1;

  const watches = new Map<
    number,
    { success: PositionCallback; error?: PositionErrorCallback | null }
  >();
  const pendingRequests: Array<{
    success: PositionCallback;
    error?: PositionErrorCallback | null;
  }> = [];

  return {
    getCurrentPosition(
      successCallback: PositionCallback,
      errorCallback?: PositionErrorCallback | null,
    ): void {
      if (currentPosition) {
        successCallback(currentPosition);
        return;
      }
      pendingRequests.push({ success: successCallback, error: errorCallback });
    },

    watchPosition(
      successCallback: PositionCallback,
      errorCallback?: PositionErrorCallback | null,
    ): number {
      const watchId = nextWatchId++;
      watches.set(watchId, { success: successCallback, error: errorCallback });
      if (currentPosition) {
        successCallback(currentPosition);
      }
      return watchId;
    },

    clearWatch(watchId: number): void {
      watches.delete(watchId);
    },

    emitPosition(position: Partial<GeolocationPosition>): void {
      const normalized = normalizeGeolocationPosition(position);
      currentPosition = normalized;

      const queued = pendingRequests.splice(0, pendingRequests.length);
      for (const req of queued) {
        req.success(normalized);
      }

      for (const watcher of Array.from(watches.values())) {
        watcher.success(normalized);
      }
    },

    emitError(error: Partial<GeolocationPositionError>): void {
      const normalized = normalizeGeolocationError(error);

      const queued = pendingRequests.splice(0, pendingRequests.length);
      for (const req of queued) {
        req.error?.(normalized);
      }

      for (const watcher of Array.from(watches.values())) {
        watcher.error?.(normalized);
      }
    },

    getActiveWatchCount(): number {
      return watches.size;
    },
  };
}

/**
 * Interactive `PermissionStatus` double with {@link simulateStateChange} to
 * trigger `onchange` and `'change'` event listeners in unit tests.
 */
export class MockPermissionStatus implements PermissionStatus {
  readonly name: string;
  private _state: PermissionState;
  onchange: ((this: PermissionStatus, ev: Event) => unknown) | null = null;
  private readonly target = createMockEventTarget();

  constructor(name: string, state: PermissionState = 'prompt') {
    this.name = name;
    this._state = state;
  }

  get state(): PermissionState {
    return this._state;
  }

  simulateStateChange(state: PermissionState): void {
    this._state = state;
    const event = new Event('change');
    if (typeof this.onchange === 'function') {
      this.onchange.call(this, event);
    }
    this.target.dispatchEvent(event);
  }

  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | AddEventListenerOptions,
  ): void {
    this.target.addEventListener(type, listener, options);
  }

  removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null): void {
    this.target.removeEventListener(type, listener);
  }

  dispatchEvent(event: Event): boolean {
    return this.target.dispatchEvent(event);
  }
}

/**
 * Creates an interactive `Permissions` mock that returns and caches
 * {@link MockPermissionStatus} instances per permission name.
 */
export function createMockPermissions(
  initialStates?: Partial<Record<string, PermissionState>>,
): MockPermissions {
  const statuses = new Map<string, MockPermissionStatus>();

  if (initialStates) {
    for (const [name, state] of Object.entries(initialStates)) {
      if (state) {
        statuses.set(name, new MockPermissionStatus(name, state));
      }
    }
  }

  const getOrCreate = (name: string): MockPermissionStatus => {
    let status = statuses.get(name);
    if (!status) {
      status = new MockPermissionStatus(name, 'prompt');
      statuses.set(name, status);
    }
    return status;
  };

  return {
    query(permissionDesc: PermissionDescriptor): Promise<MockPermissionStatus> {
      return Promise.resolve(getOrCreate(permissionDesc.name));
    },
    setState(name: string, state: PermissionState): MockPermissionStatus {
      const status = getOrCreate(name);
      status.simulateStateChange(state);
      return status;
    },
    getStatus(name: string): MockPermissionStatus | undefined {
      return statuses.get(name);
    },
  };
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

interface MockIDBStoreRecord {
  name: string;
  keyPath: string | string[] | null;
  autoIncrement: boolean;
  nextAutoKey: number;
  data: Map<unknown, unknown>;
  indexes: Map<string, { name: string; keyPath: string | string[] }>;
}

interface MockIDBDatabaseRecord {
  name: string;
  version: number;
  stores: Map<string, MockIDBStoreRecord>;
}

function createDOMStringList(getNames: () => string[]): DOMStringList {
  return {
    get length(): number {
      return getNames().length;
    },
    contains(str: string): boolean {
      return getNames().includes(str);
    },
    item(index: number): string | null {
      return getNames()[index] ?? null;
    },
    [Symbol.iterator](): ArrayIterator<string> {
      return getNames()[Symbol.iterator]();
    },
  } as unknown as DOMStringList;
}

function createIDBRequestEvent(type: string, target: unknown): Event {
  const event = new Event(type);
  Object.defineProperty(event, 'target', {
    value: target,
    configurable: true,
  });
  return event;
}

function resolveStoreKey(
  store: MockIDBStoreRecord,
  value: unknown,
  explicitKey?: unknown,
): unknown {
  if (explicitKey !== undefined) {
    return explicitKey;
  }
  if (typeof store.keyPath === 'string' && typeof value === 'object' && value !== null) {
    const extracted = (value as Record<string, unknown>)[store.keyPath];
    if (extracted !== undefined) {
      return extracted;
    }
  }
  return store.nextAutoKey++;
}

function createIDBRequest<T>(
  executor: () => { ok: true; value: T } | { ok: false; error: DOMException },
): IDBRequest<T> {
  const target = createMockEventTarget();
  const req: Record<string, unknown> = {
    result: undefined,
    error: null,
    readyState: 'pending',
    onsuccess: null,
    onerror: null,
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
  };

  queueMicrotask(() => {
    const outcome = executor();
    req['readyState'] = 'done';
    if (outcome.ok) {
      req['result'] = outcome.value;
      const event = createIDBRequestEvent('success', req);
      if (typeof req['onsuccess'] === 'function') {
        (req['onsuccess'] as (ev: Event) => void)(event);
      }
      target.dispatchEvent(event);
    } else {
      req['error'] = outcome.error;
      const event = createIDBRequestEvent('error', req);
      if (typeof req['onerror'] === 'function') {
        (req['onerror'] as (ev: Event) => void)(event);
      }
      target.dispatchEvent(event);
    }
  });

  return req as unknown as IDBRequest<T>;
}

function createMockObjectStore(store: MockIDBStoreRecord): IDBObjectStore {
  return {
    name: store.name,
    keyPath: store.keyPath,
    autoIncrement: store.autoIncrement,
    indexNames: createDOMStringList(() => Array.from(store.indexes.keys())),
    get(key: IDBValidKey | IDBKeyRange): IDBRequest {
      return createIDBRequest(() => ({ ok: true, value: store.data.get(key) }));
    },
    getAll(): IDBRequest<unknown[]> {
      return createIDBRequest(() => ({ ok: true, value: Array.from(store.data.values()) }));
    },
    getAllKeys(): IDBRequest<IDBValidKey[]> {
      return createIDBRequest(() => ({
        ok: true,
        value: Array.from(store.data.keys()) as IDBValidKey[],
      }));
    },
    put(value: unknown, key?: IDBValidKey): IDBRequest<IDBValidKey> {
      return createIDBRequest(() => {
        const resolvedKey = resolveStoreKey(store, value, key);
        store.data.set(resolvedKey, value);
        return { ok: true, value: resolvedKey as IDBValidKey };
      });
    },
    add(value: unknown, key?: IDBValidKey): IDBRequest<IDBValidKey> {
      return createIDBRequest(() => {
        const resolvedKey = resolveStoreKey(store, value, key);
        if (store.data.has(resolvedKey)) {
          return {
            ok: false,
            error: new DOMException('Key already exists in the object store.', 'ConstraintError'),
          };
        }
        store.data.set(resolvedKey, value);
        return { ok: true, value: resolvedKey as IDBValidKey };
      });
    },
    delete(key: IDBValidKey | IDBKeyRange): IDBRequest<undefined> {
      return createIDBRequest(() => {
        store.data.delete(key);
        return { ok: true, value: undefined };
      });
    },
    clear(): IDBRequest<undefined> {
      return createIDBRequest(() => {
        store.data.clear();
        return { ok: true, value: undefined };
      });
    },
    count(key?: IDBValidKey | IDBKeyRange): IDBRequest<number> {
      return createIDBRequest(() => ({
        ok: true,
        value: key !== undefined ? (store.data.has(key) ? 1 : 0) : store.data.size,
      }));
    },
    openCursor(): IDBRequest<IDBCursorWithValue | null> {
      return createIDBRequest<IDBCursorWithValue | null>(() => ({ ok: true, value: null }));
    },
    openKeyCursor(): IDBRequest<IDBCursor | null> {
      return createIDBRequest<IDBCursor | null>(() => ({ ok: true, value: null }));
    },
    createIndex(name: string, keyPath: string | string[]): IDBIndex {
      const index = { name, keyPath };
      store.indexes.set(name, index);
      return index as unknown as IDBIndex;
    },
  } as unknown as IDBObjectStore;
}

/**
 * Creates a stateful, in-memory `IDBFactory` mock suitable for DI overrides of
 * `INDEXED_DB` and headless tests without mutating `globalThis`.
 *
 * Each call creates an isolated database map and dispatches `onupgradeneeded`
 * and `onsuccess` asynchronously via `queueMicrotask`.
 */
export function createMockIndexedDB(overrides?: Partial<IDBFactory>): IDBFactory {
  const databases = new Map<string, MockIDBDatabaseRecord>();

  const buildDatabaseHandle = (dbRecord: MockIDBDatabaseRecord): IDBDatabase => {
    const dbTarget = createMockEventTarget();
    return {
      name: dbRecord.name,
      get version(): number {
        return dbRecord.version;
      },
      objectStoreNames: createDOMStringList(() => Array.from(dbRecord.stores.keys())),
      createObjectStore(name: string, options?: IDBObjectStoreParameters): IDBObjectStore {
        const storeRecord: MockIDBStoreRecord = {
          name,
          keyPath: options?.keyPath ?? null,
          autoIncrement: Boolean(options?.autoIncrement),
          nextAutoKey: 1,
          data: new Map(),
          indexes: new Map(),
        };
        dbRecord.stores.set(name, storeRecord);
        return createMockObjectStore(storeRecord);
      },
      deleteObjectStore(name: string): void {
        dbRecord.stores.delete(name);
      },
      transaction(): IDBTransaction {
        const txTarget = createMockEventTarget();
        let aborted = false;
        const tx: Record<string, unknown> = {
          oncomplete: null,
          onerror: null,
          onabort: null,
          objectStore(storeName: string): IDBObjectStore {
            let storeRecord = dbRecord.stores.get(storeName);
            if (!storeRecord) {
              storeRecord = {
                name: storeName,
                keyPath: null,
                autoIncrement: false,
                nextAutoKey: 1,
                data: new Map(),
                indexes: new Map(),
              };
              dbRecord.stores.set(storeName, storeRecord);
            }
            return createMockObjectStore(storeRecord);
          },
          abort(): void {
            aborted = true;
            const event = createIDBRequestEvent('abort', tx);
            if (typeof tx['onabort'] === 'function') {
              (tx['onabort'] as (ev: Event) => void)(event);
            }
            txTarget.dispatchEvent(event);
          },
          addEventListener: txTarget.addEventListener.bind(txTarget),
          removeEventListener: txTarget.removeEventListener.bind(txTarget),
          dispatchEvent: txTarget.dispatchEvent.bind(txTarget),
        };

        queueMicrotask(() => {
          if (aborted) return;
          queueMicrotask(() => {
            if (aborted) return;
            const event = createIDBRequestEvent('complete', tx);
            if (typeof tx['oncomplete'] === 'function') {
              (tx['oncomplete'] as (ev: Event) => void)(event);
            }
            txTarget.dispatchEvent(event);
          });
        });

        return tx as unknown as IDBTransaction;
      },
      close(): void {},
      addEventListener: dbTarget.addEventListener.bind(dbTarget),
      removeEventListener: dbTarget.removeEventListener.bind(dbTarget),
      dispatchEvent: dbTarget.dispatchEvent.bind(dbTarget),
    } as unknown as IDBDatabase;
  };

  const factory: IDBFactory = {
    open(name: string, version?: number): IDBOpenDBRequest {
      const existing = databases.get(name);
      const requestedVersion = version ?? existing?.version ?? 1;
      const needsUpgrade = !existing || requestedVersion > existing.version;

      let dbRecord = existing;
      if (!dbRecord) {
        dbRecord = { name, version: requestedVersion, stores: new Map() };
        databases.set(name, dbRecord);
      } else if (requestedVersion > dbRecord.version) {
        dbRecord.version = requestedVersion;
      }

      const dbHandle = buildDatabaseHandle(dbRecord);
      const reqTarget = createMockEventTarget();
      const req: Record<string, unknown> = {
        result: dbHandle,
        error: null,
        readyState: 'pending',
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
        onblocked: null,
        addEventListener: reqTarget.addEventListener.bind(reqTarget),
        removeEventListener: reqTarget.removeEventListener.bind(reqTarget),
        dispatchEvent: reqTarget.dispatchEvent.bind(reqTarget),
      };

      queueMicrotask(() => {
        req['readyState'] = 'done';
        if (needsUpgrade) {
          const upgradeEvent = createIDBRequestEvent('upgradeneeded', req);
          if (typeof req['onupgradeneeded'] === 'function') {
            (req['onupgradeneeded'] as (ev: Event) => void)(upgradeEvent);
          }
          reqTarget.dispatchEvent(upgradeEvent);
        }
        const successEvent = createIDBRequestEvent('success', req);
        if (typeof req['onsuccess'] === 'function') {
          (req['onsuccess'] as (ev: Event) => void)(successEvent);
        }
        reqTarget.dispatchEvent(successEvent);
      });

      return req as unknown as IDBOpenDBRequest;
    },

    deleteDatabase(name: string): IDBOpenDBRequest {
      databases.delete(name);
      const reqTarget = createMockEventTarget();
      const req: Record<string, unknown> = {
        result: undefined,
        error: null,
        readyState: 'done',
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
        onblocked: null,
        addEventListener: reqTarget.addEventListener.bind(reqTarget),
        removeEventListener: reqTarget.removeEventListener.bind(reqTarget),
        dispatchEvent: reqTarget.dispatchEvent.bind(reqTarget),
      };

      queueMicrotask(() => {
        const successEvent = createIDBRequestEvent('success', req);
        if (typeof req['onsuccess'] === 'function') {
          (req['onsuccess'] as (ev: Event) => void)(successEvent);
        }
        reqTarget.dispatchEvent(successEvent);
      });

      return req as unknown as IDBOpenDBRequest;
    },

    cmp(first: unknown, second: unknown): number {
      return first === second ? 0 : String(first) > String(second) ? 1 : -1;
    },

    databases(): Promise<IDBDatabaseInfo[]> {
      return Promise.resolve(
        Array.from(databases.values()).map((db) => ({
          name: db.name,
          version: db.version,
        })),
      );
    },
  };

  return {
    ...factory,
    ...overrides,
  };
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
 * Provides DI-based interactive mock implementations for all centralized browser
 * tokens from `@angular-helpers/core` (`WINDOW`, `NAVIGATOR`, `LOCAL_STORAGE`,
 * `SESSION_STORAGE`, `LOCATION`, `PERFORMANCE`, `CRYPTO`, `INDEXED_DB`, `CACHES`)
 * in `TestBed` without mutating `globalThis`.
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
    geolocation: createMockGeolocation(),
    clipboard: createMockClipboard(),
    permissions: createMockPermissions(),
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

  const windowEvents = createMockEventTarget();
  const windowMock = {
    ...createUniversalWindow(),
    addEventListener: windowEvents.addEventListener.bind(windowEvents),
    removeEventListener: windowEvents.removeEventListener.bind(windowEvents),
    dispatchEvent: windowEvents.dispatchEvent.bind(windowEvents),
    matchMedia: createMockMatchMedia(),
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
