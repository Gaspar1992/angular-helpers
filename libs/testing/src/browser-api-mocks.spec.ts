import { describe, it, expect, beforeEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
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
} from '@angular-helpers/core';
import {
  MockPermissionStatus,
  createMockClipboard,
  createMockEventTarget,
  createMockGeolocation,
  createMockIndexedDB,
  createMockMatchMedia,
  createMockMediaQueryList,
  createMockPermissions,
  createMockStorage,
  provideBrowserApiMocks,
  type MockGeolocation,
  type MockMatchMedia,
  type MockPermissions,
} from './browser-api-mocks';

function waitForRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

describe('browser-api-mocks', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
  });

  describe('createMockEventTarget', () => {
    it('should register, dispatch, and remove function and object listeners', () => {
      const target = createMockEventTarget();
      const fnListener = vi.fn();
      const objListener = { handleEvent: vi.fn() };
      const onceListener = vi.fn();

      // Guards against null listeners and unknown removals
      target.addEventListener('custom', null);
      target.removeEventListener('custom', null);
      target.removeEventListener('unknown', fnListener);
      expect(target.dispatchEvent(new Event('unregistered'))).toBe(true);

      target.addEventListener('custom', fnListener);
      target.addEventListener('custom', objListener);
      target.addEventListener('custom', onceListener, { once: true });

      const ev1 = new Event('custom');
      expect(target.dispatchEvent(ev1)).toBe(true);
      expect(fnListener).toHaveBeenCalledTimes(1);
      expect(objListener.handleEvent).toHaveBeenCalledTimes(1);
      expect(onceListener).toHaveBeenCalledTimes(1);

      target.removeEventListener('custom', fnListener);
      target.dispatchEvent(new Event('custom'));
      expect(fnListener).toHaveBeenCalledTimes(1);
      expect(objListener.handleEvent).toHaveBeenCalledTimes(2);
      expect(onceListener).toHaveBeenCalledTimes(1);
    });

    it('should return false when event is defaultPrevented', () => {
      const target = createMockEventTarget();
      target.addEventListener('cancelable', (ev) => ev.preventDefault());
      const ev = new Event('cancelable', { cancelable: true });
      expect(target.dispatchEvent(ev)).toBe(false);
    });
  });

  describe('createMockMediaQueryList and createMockMatchMedia', () => {
    it('should track matches state and notify onchange, change listeners, and legacy listeners', () => {
      const mql = createMockMediaQueryList('(prefers-color-scheme: dark)', false);
      expect(mql.matches).toBe(false);
      expect(mql.media).toBe('(prefers-color-scheme: dark)');

      const onChangeSpy = vi.fn();
      const listenerSpy = vi.fn();
      const legacySpy = vi.fn();

      mql.onchange = onChangeSpy;
      mql.addEventListener('change', listenerSpy);
      mql.addListener(legacySpy);

      mql.setMatches(true);
      expect(mql.matches).toBe(true);
      expect(onChangeSpy).toHaveBeenCalledTimes(1);
      expect(listenerSpy).toHaveBeenCalledTimes(1);
      expect(legacySpy).toHaveBeenCalledTimes(1);
      const changeEvent = listenerSpy.mock.calls[0][0] as MediaQueryListEvent;
      expect(changeEvent.matches).toBe(true);
      expect(changeEvent.media).toBe('(prefers-color-scheme: dark)');

      mql.removeListener(legacySpy);
      mql.removeEventListener('change', listenerSpy);
      mql.setMatches(false);
      expect(mql.matches).toBe(false);
      expect(onChangeSpy).toHaveBeenCalledTimes(2);
      expect(listenerSpy).toHaveBeenCalledTimes(1);
      expect(legacySpy).toHaveBeenCalledTimes(1);
    });

    it('should cache MediaQueryList per query and support record or predicate initializers', () => {
      const recordMatchMedia = createMockMatchMedia({ '(min-width: 768px)': true });
      const q1 = recordMatchMedia('(min-width: 768px)');
      const q1Again = recordMatchMedia('(min-width: 768px)');
      expect(q1).toBe(q1Again);
      expect(q1.matches).toBe(true);
      expect(recordMatchMedia('(max-width: 400px)').matches).toBe(false);

      const spy = vi.fn();
      q1.addEventListener('change', spy);
      recordMatchMedia.setMatches('(min-width: 768px)', false);
      expect(q1.matches).toBe(false);
      expect(spy).toHaveBeenCalledTimes(1);

      const predicateMatchMedia = createMockMatchMedia((query) => query.includes('dark'));
      expect(predicateMatchMedia('(prefers-color-scheme: dark)').matches).toBe(true);
      expect(predicateMatchMedia('(prefers-color-scheme: light)').matches).toBe(false);
    });
  });

  describe('createMockClipboard', () => {
    it('should persist text and ClipboardItems in memory with per-instance isolation', async () => {
      const clipA = createMockClipboard('seed');
      const clipB = createMockClipboard();

      expect(await clipA.readText()).toBe('seed');
      expect(await clipB.readText()).toBe('');

      await clipA.writeText('copied text');
      expect(await clipA.readText()).toBe('copied text');
      expect(await clipB.readText()).toBe('');

      const fakeItem = { types: ['text/plain'] } as unknown as ClipboardItem;
      await clipA.write([fakeItem]);
      expect(await clipA.read()).toEqual([fakeItem]);
      expect(await clipB.read()).toEqual([]);
    });
  });

  describe('createMockGeolocation', () => {
    it('should resolve pending getCurrentPosition and watchPosition callbacks via emitPosition and emitError', () => {
      const geo = createMockGeolocation();
      const pendingSuccess = vi.fn();
      const pendingError = vi.fn();
      const watchSuccess = vi.fn();
      const watchError = vi.fn();

      geo.getCurrentPosition(pendingSuccess, pendingError);
      const watchId = geo.watchPosition(watchSuccess, watchError);
      expect(geo.getActiveWatchCount()).toBe(1);

      geo.emitPosition({
        coords: { latitude: 51.5074, longitude: -0.1278 } as GeolocationCoordinates,
        timestamp: 1000,
      });

      expect(pendingSuccess).toHaveBeenCalledTimes(1);
      expect(pendingSuccess.mock.calls[0]?.[0].coords.latitude).toBe(51.5074);
      expect(watchSuccess).toHaveBeenCalledTimes(1);
      expect(watchSuccess.mock.calls[0]?.[0].coords.longitude).toBe(-0.1278);

      // Subsequent getCurrentPosition resolves immediately with last emitted position
      const immediateSuccess = vi.fn();
      geo.getCurrentPosition(immediateSuccess);
      expect(immediateSuccess).toHaveBeenCalledTimes(1);
      expect(immediateSuccess.mock.calls[0]?.[0].coords.latitude).toBe(51.5074);

      // Emit error to active watchers
      geo.emitError({ code: 1, message: 'User denied' });
      expect(watchError).toHaveBeenCalledWith(
        expect.objectContaining({ code: 1, message: 'User denied', PERMISSION_DENIED: 1 }),
      );

      // clearWatch removes active watch and ignores unknown IDs
      geo.clearWatch(9999);
      expect(geo.getActiveWatchCount()).toBe(1);
      geo.clearWatch(watchId);
      expect(geo.getActiveWatchCount()).toBe(0);

      geo.emitPosition({ coords: { latitude: 0, longitude: 0 } as GeolocationCoordinates });
      expect(watchSuccess).toHaveBeenCalledTimes(1);
    });

    it('should deliver initialPosition immediately and emitError to pending getCurrentPosition', () => {
      const seededGeo = createMockGeolocation({
        coords: { latitude: 40.4168, longitude: -3.7038 } as GeolocationCoordinates,
        timestamp: 2000,
      });
      const watchCb = vi.fn();
      seededGeo.watchPosition(watchCb);
      expect(watchCb).toHaveBeenCalledTimes(1);
      expect(watchCb.mock.calls[0]?.[0].coords.latitude).toBe(40.4168);

      const errorGeo = createMockGeolocation();
      const errCb = vi.fn();
      errorGeo.getCurrentPosition(vi.fn(), errCb);
      errorGeo.emitError({});
      expect(errCb).toHaveBeenCalledWith(
        expect.objectContaining({ code: 1, message: 'Geolocation error' }),
      );
    });
  });

  describe('MockPermissionStatus and createMockPermissions', () => {
    it('should trigger onchange and change listeners on simulateStateChange', () => {
      const status = new MockPermissionStatus('notifications', 'prompt');
      expect(status.name).toBe('notifications');
      expect(status.state).toBe('prompt');

      const onchangeSpy = vi.fn();
      const listenerSpy = vi.fn();
      status.onchange = onchangeSpy;
      status.addEventListener('change', listenerSpy);

      status.simulateStateChange('granted');
      expect(status.state).toBe('granted');
      expect(onchangeSpy).toHaveBeenCalledTimes(1);
      expect(listenerSpy).toHaveBeenCalledTimes(1);

      status.removeEventListener('change', listenerSpy);
      status.simulateStateChange('denied');
      expect(status.state).toBe('denied');
      expect(onchangeSpy).toHaveBeenCalledTimes(2);
      expect(listenerSpy).toHaveBeenCalledTimes(1);
    });

    it('should cache queried permissions and update them via setState', async () => {
      const permissions = createMockPermissions({ geolocation: 'granted' });
      const geoStatus = await permissions.query({ name: 'geolocation' as PermissionName });
      expect(geoStatus.state).toBe('granted');
      expect(permissions.getStatus('geolocation')).toBe(geoStatus);

      const camStatus = await permissions.query({ name: 'camera' as PermissionName });
      expect(camStatus.state).toBe('prompt');

      const changeSpy = vi.fn();
      camStatus.addEventListener('change', changeSpy);
      const updated = permissions.setState('camera', 'denied');
      expect(updated).toBe(camStatus);
      expect(camStatus.state).toBe('denied');
      expect(changeSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('createMockStorage', () => {
    it('should provide an in-memory Storage implementation', () => {
      const storage = createMockStorage({ initial: 'value' });
      expect(storage.length).toBe(1);
      expect(storage.getItem('initial')).toBe('value');
      expect(storage.getItem('missing')).toBeNull();
      expect(storage.key(0)).toBe('initial');
      expect(storage.key(99)).toBeNull();

      storage.setItem('foo', 'bar');
      expect(storage.length).toBe(2);
      expect(storage.getItem('foo')).toBe('bar');

      storage.removeItem('initial');
      expect(storage.length).toBe(1);
      expect(storage.getItem('initial')).toBeNull();

      storage.clear();
      expect(storage.length).toBe(0);
    });
  });

  describe('createMockIndexedDB', () => {
    it('should provide a default IDBFactory stub and accept overrides', () => {
      const defaultIdb = createMockIndexedDB();
      expect(typeof defaultIdb.open).toBe('function');

      const openSpy = vi.fn();
      const customIdb = createMockIndexedDB({ open: openSpy });
      customIdb.open('test-db', 1);
      expect(openSpy).toHaveBeenCalledWith('test-db', 1);
    });

    it('should support stateful object store CRUD, upgrades, duplicate add errors, and isolation', async () => {
      const idbA = createMockIndexedDB();
      const idbB = createMockIndexedDB();

      const upgradeSpy = vi.fn();
      const db = await new Promise<IDBDatabase>((resolve) => {
        const req = idbA.open('app-db', 1);
        req.onupgradeneeded = () => {
          upgradeSpy();
          const store = req.result.createObjectStore('items', { keyPath: 'id' });
          store.createIndex('by_name', 'name');
        };
        req.onsuccess = () => resolve(req.result);
      });

      expect(upgradeSpy).toHaveBeenCalledTimes(1);
      expect(db.name).toBe('app-db');
      expect(db.version).toBe(1);
      expect(db.objectStoreNames.contains('items')).toBe(true);
      expect(db.objectStoreNames.length).toBe(1);
      expect(db.objectStoreNames.item(0)).toBe('items');
      expect(db.objectStoreNames.item(5)).toBeNull();
      expect(Array.from(db.objectStoreNames)).toEqual(['items']);

      const tx = db.transaction('items', 'readwrite');
      const onComplete = vi.fn();
      tx.oncomplete = onComplete;
      const store = tx.objectStore('items');

      await waitForRequest(store.put({ id: '1', name: 'Alpha' }));
      await waitForRequest(store.add({ id: '2', name: 'Beta' }));

      // Duplicate add triggers onerror with ConstraintError
      await expect(waitForRequest(store.add({ id: '2', name: 'Duplicate' }))).rejects.toThrow(
        /Key already exists/,
      );

      expect(await waitForRequest(store.get('1'))).toEqual({ id: '1', name: 'Alpha' });
      expect(await waitForRequest(store.getAll())).toEqual([
        { id: '1', name: 'Alpha' },
        { id: '2', name: 'Beta' },
      ]);
      expect(await waitForRequest(store.getAllKeys())).toEqual(['1', '2']);
      expect(await waitForRequest(store.count())).toBe(2);
      expect(await waitForRequest(store.count('1'))).toBe(1);
      expect(await waitForRequest(store.count('missing'))).toBe(0);

      await waitForRequest(store.delete('1'));
      expect(await waitForRequest(store.count())).toBe(1);

      await waitForRequest(store.clear());
      expect(await waitForRequest(store.count())).toBe(0);
      expect(await waitForRequest(store.openCursor())).toBeNull();
      expect(await waitForRequest(store.openKeyCursor())).toBeNull();

      // Allow transaction oncomplete microtask to settle
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(onComplete).toHaveBeenCalledTimes(1);

      // Re-opening at the same version should NOT trigger onupgradeneeded
      const reopenUpgradeSpy = vi.fn();
      await new Promise<IDBDatabase>((resolve) => {
        const req = idbA.open('app-db', 1);
        req.onupgradeneeded = reopenUpgradeSpy;
        req.onsuccess = () => resolve(req.result);
      });
      expect(reopenUpgradeSpy).not.toHaveBeenCalled();

      // Opening at a higher version triggers onupgradeneeded
      const v2UpgradeSpy = vi.fn();
      const dbV2 = await new Promise<IDBDatabase>((resolve) => {
        const req = idbA.open('app-db', 2);
        req.onupgradeneeded = () => {
          v2UpgradeSpy();
          req.result.deleteObjectStore('items');
        };
        req.onsuccess = () => resolve(req.result);
      });
      expect(v2UpgradeSpy).toHaveBeenCalledTimes(1);
      expect(dbV2.version).toBe(2);
      expect(dbV2.objectStoreNames.contains('items')).toBe(false);

      // Per-instance isolation: idbB does not see idbA databases
      expect(await idbA.databases()).toEqual([{ name: 'app-db', version: 2 }]);
      expect(await idbB.databases()).toEqual([]);

      // deleteDatabase removes the database and fires onsuccess
      const delSuccess = vi.fn();
      const delReq = idbA.deleteDatabase('app-db');
      delReq.onsuccess = delSuccess;
      await new Promise((resolve) => queueMicrotask(() => resolve(undefined)));
      expect(delSuccess).toHaveBeenCalledTimes(1);
      expect(await idbA.databases()).toEqual([]);
    });
  });

  describe('provideBrowserApiMocks', () => {
    it('should override all 9 @angular-helpers/core tokens in TestBed without touching globalThis', () => {
      const originalGlobalNavigator = globalThis.navigator;
      const originalGlobalLocalStorage = globalThis.localStorage;

      TestBed.configureTestingModule({
        providers: [provideBrowserApiMocks()],
      });

      const win = TestBed.inject(WINDOW);
      const nav = TestBed.inject(NAVIGATOR);
      const local = TestBed.inject(LOCAL_STORAGE);
      const session = TestBed.inject(SESSION_STORAGE);
      const loc = TestBed.inject(LOCATION);
      const perf = TestBed.inject(PERFORMANCE);
      const cryptoRef = TestBed.inject(CRYPTO);
      const idb = TestBed.inject(INDEXED_DB);
      const cachesRef = TestBed.inject(CACHES);

      expect(win).toBeDefined();
      expect(nav).toBeDefined();
      expect(local).toBeDefined();
      expect(session).toBeDefined();
      expect(loc).toBeDefined();
      expect(perf).toBeDefined();
      expect(cryptoRef).toBeDefined();
      expect(idb).toBeDefined();
      expect(cachesRef).toBeDefined();

      // Local storage mock works in-memory and is linked to window mock
      local.setItem('k', 'v');
      expect(local.getItem('k')).toBe('v');
      expect(win.localStorage).toBe(local);
      expect(win.sessionStorage).toBe(session);
      expect(win.navigator).toBe(nav);

      // globalThis was not mutated
      expect(globalThis.navigator).toBe(originalGlobalNavigator);
      expect(globalThis.localStorage).toBe(originalGlobalLocalStorage);
    });

    it('should provide interactive defaults for window events, matchMedia, clipboard, geolocation, permissions, and IndexedDB', async () => {
      TestBed.configureTestingModule({
        providers: [provideBrowserApiMocks()],
      });

      const win = TestBed.inject(WINDOW);
      const nav = TestBed.inject(NAVIGATOR);
      const idb = TestBed.inject(INDEXED_DB)!;

      // Window event dispatch
      const resizeSpy = vi.fn();
      win.addEventListener('resize', resizeSpy);
      win.dispatchEvent(new Event('resize'));
      expect(resizeSpy).toHaveBeenCalledTimes(1);

      // matchMedia interactive updates
      const darkMql = win.matchMedia('(prefers-color-scheme: dark)');
      const mediaSpy = vi.fn();
      darkMql.addEventListener('change', mediaSpy);
      (win.matchMedia as unknown as MockMatchMedia).setMatches(
        '(prefers-color-scheme: dark)',
        true,
      );
      expect(darkMql.matches).toBe(true);
      expect(mediaSpy).toHaveBeenCalledTimes(1);

      // Clipboard round-trip
      await nav.clipboard.writeText('hello DI');
      expect(await nav.clipboard.readText()).toBe('hello DI');

      // Geolocation trigger
      const posSpy = vi.fn();
      nav.geolocation.watchPosition(posSpy);
      (nav.geolocation as MockGeolocation).emitPosition({
        coords: { latitude: 35.6762, longitude: 139.6503 } as GeolocationCoordinates,
      });
      expect(posSpy).toHaveBeenCalledTimes(1);

      // Permissions state change
      const perm = await (nav.permissions as MockPermissions).query({
        name: 'geolocation' as PermissionName,
      });
      const permSpy = vi.fn();
      perm.addEventListener('change', permSpy);
      perm.simulateStateChange('granted');
      expect(perm.state).toBe('granted');
      expect(permSpy).toHaveBeenCalledTimes(1);

      // IndexedDB round-trip
      const db = await new Promise<IDBDatabase>((resolve) => {
        const req = idb.open('di-db', 1);
        req.onupgradeneeded = () => {
          req.result.createObjectStore('kv');
        };
        req.onsuccess = () => resolve(req.result);
      });
      const store = db.transaction('kv', 'readwrite').objectStore('kv');
      await waitForRequest(store.put('hello', 'greeting'));
      expect(await waitForRequest(store.get('greeting'))).toBe('hello');
    });

    it('should apply partial overrides including record shorthand for storage and null for indexedDB/caches', () => {
      const customGetItem = vi.fn().mockReturnValue('custom-session');
      const customNow = vi.fn().mockReturnValue(4242);
      const customRandomUUID = vi.fn().mockReturnValue('00000000-0000-4000-8000-000000000000');

      TestBed.configureTestingModule({
        providers: [
          provideBrowserApiMocks({
            window: { innerWidth: 1440 },
            navigator: { onLine: false, language: 'es-ES' },
            localStorage: { theme: 'dark' },
            sessionStorage: { getItem: customGetItem },
            location: { href: 'https://example.test/dashboard' },
            performance: { now: customNow },
            crypto: { randomUUID: customRandomUUID },
            indexedDB: null,
            caches: null,
          }),
        ],
      });

      const win = TestBed.inject(WINDOW);
      const nav = TestBed.inject(NAVIGATOR);
      const local = TestBed.inject(LOCAL_STORAGE);
      const session = TestBed.inject(SESSION_STORAGE);
      const loc = TestBed.inject(LOCATION);
      const perf = TestBed.inject(PERFORMANCE);
      const cryptoRef = TestBed.inject(CRYPTO);
      const idb = TestBed.inject(INDEXED_DB);
      const cachesRef = TestBed.inject(CACHES);

      expect(win.innerWidth).toBe(1440);
      expect(nav.onLine).toBe(false);
      expect(nav.language).toBe('es-ES');
      expect(local.getItem('theme')).toBe('dark');
      expect(session.getItem('any')).toBe('custom-session');
      expect(customGetItem).toHaveBeenCalledWith('any');
      expect(loc.href).toBe('https://example.test/dashboard');
      expect(perf.now()).toBe(4242);
      expect(cryptoRef.randomUUID()).toBe('00000000-0000-4000-8000-000000000000');
      expect(idb).toBeNull();
      expect(cachesRef).toBeNull();
    });
  });
});
