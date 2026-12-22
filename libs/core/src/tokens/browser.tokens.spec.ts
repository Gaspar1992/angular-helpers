import { describe, it, expect, afterEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DOCUMENT, PLATFORM_ID } from '@angular/core';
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
import {
  createUniversalCaches,
  createUniversalCrypto,
  createUniversalIndexedDB,
  createUniversalLocation,
  createUniversalNavigator,
  createUniversalPerformance,
  createUniversalStorage,
  createUniversalWindow,
  provideUniversalBrowserMocks,
} from './universal-browser-mocks';

describe('browser DI tokens', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  describe('browser platform defaults', () => {
    it('resolves all tokens from DOCUMENT.defaultView on browser platform', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      expect(TestBed.inject(WINDOW)).toBe(window);
      expect(TestBed.inject(NAVIGATOR)).toBe(window.navigator);
      expect(TestBed.inject(LOCAL_STORAGE)).toBe(window.localStorage);
      expect(TestBed.inject(SESSION_STORAGE)).toBe(window.sessionStorage);
      expect(TestBed.inject(LOCATION)).toBe(window.location);
      expect(TestBed.inject(PERFORMANCE)).toBe(window.performance);
      expect(TestBed.inject(CRYPTO)).toBe(window.crypto);
      expect(TestBed.inject(INDEXED_DB)).toBeDefined();
      expect(TestBed.inject(CACHES)).toBeDefined();
    });

    it('falls back safely when DOCUMENT.defaultView is null', () => {
      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'browser' },
          { provide: DOCUMENT, useValue: { defaultView: null } },
        ],
      });

      expect(TestBed.inject(WINDOW)).toEqual({});
      expect(TestBed.inject(NAVIGATOR)).toEqual({});
      expect(TestBed.inject(LOCAL_STORAGE)).toEqual({});
      expect(TestBed.inject(SESSION_STORAGE)).toEqual({});
      expect(TestBed.inject(LOCATION)).toEqual({});
      expect(TestBed.inject(PERFORMANCE)).toEqual({});
      expect(TestBed.inject(CRYPTO)).toEqual({});
      expect(TestBed.inject(INDEXED_DB)).toEqual({});
      expect(TestBed.inject(CACHES)).toEqual({});
    });

    it('catches SecurityError when accessing localStorage or sessionStorage throws', () => {
      const restrictedWindow = Object.defineProperties(
        {},
        {
          localStorage: {
            get() {
              throw new DOMException('Access denied', 'SecurityError');
            },
          },
          sessionStorage: {
            get() {
              throw new DOMException('Access denied', 'SecurityError');
            },
          },
        },
      );

      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'browser' },
          { provide: WINDOW, useValue: restrictedWindow },
        ],
      });

      expect(TestBed.inject(LOCAL_STORAGE)).toEqual({});
      expect(TestBed.inject(SESSION_STORAGE)).toEqual({});
    });
  });

  describe('server platform defaults (without universal mocks)', () => {
    it('returns empty object casts for tokens on server platform', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      expect(TestBed.inject(WINDOW)).toEqual({});
      expect(TestBed.inject(NAVIGATOR)).toEqual({});
      expect(TestBed.inject(LOCAL_STORAGE)).toEqual({});
      expect(TestBed.inject(SESSION_STORAGE)).toEqual({});
      expect(TestBed.inject(LOCATION)).toEqual({});
      expect(TestBed.inject(PERFORMANCE)).toEqual({});
      expect(TestBed.inject(CRYPTO)).toEqual({});
      expect(TestBed.inject(INDEXED_DB)).toEqual({});
      expect(TestBed.inject(CACHES)).toEqual({});
    });
  });

  describe('provideUniversalBrowserMocks()', () => {
    it('provides spec-compliant no-op mocks on server platform', async () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }, provideUniversalBrowserMocks()],
      });

      const win = TestBed.inject(WINDOW);
      const nav = TestBed.inject(NAVIGATOR);
      const local = TestBed.inject(LOCAL_STORAGE);
      const session = TestBed.inject(SESSION_STORAGE);
      const loc = TestBed.inject(LOCATION);
      const perf = TestBed.inject(PERFORMANCE);
      const cryp = TestBed.inject(CRYPTO);
      const idb = TestBed.inject(INDEXED_DB);
      const caches = TestBed.inject(CACHES);

      expect(win.navigator).toBe(nav);
      expect(win.localStorage).toBe(local);
      expect(win.sessionStorage).toBe(session);
      expect(win.location).toBe(loc);
      expect(win.performance).toBe(perf);
      expect(win.crypto).toBe(cryp);
      expect(win.indexedDB).toBe(idb);
      expect(win.caches).toBe(caches);

      // EventTarget & Window methods
      const noop = () => {};
      win.addEventListener('resize', noop);
      win.removeEventListener('resize', noop);
      expect(win.dispatchEvent(new Event('resize'))).toBe(true);
      const mq = win.matchMedia('(prefers-color-scheme: dark)');
      expect(mq.matches).toBe(false);
      expect(mq.media).toBe('(prefers-color-scheme: dark)');
      mq.addEventListener('change', noop);
      mq.removeEventListener('change', noop);
      expect(mq.dispatchEvent(new Event('change'))).toBe(true);
      win.scrollTo(0, 0);
      win.scroll(0, 0);
      win.scrollBy(0, 0);
      expect(win.requestAnimationFrame(() => {})).toBe(0);
      win.cancelAnimationFrame(0);
      expect(win.getComputedStyle(document.createElement('div'))).toEqual({});

      // Storage (stateless no-op)
      expect(local.length).toBe(0);
      local.setItem('k', 'v');
      expect(local.getItem('k')).toBeNull();
      expect(local.key(0)).toBeNull();
      local.removeItem('k');
      local.clear();

      // Location
      expect(loc.pathname).toBe('/');
      expect(loc.toString()).toBe('');
      expect(loc.ancestorOrigins.contains('https://example.com')).toBe(false);
      expect(loc.ancestorOrigins.item(0)).toBeNull();
      loc.assign('/a');
      loc.replace('/b');
      loc.reload();

      // Performance
      expect(perf.now()).toBe(0);
      expect(perf.mark('a')).toEqual({});
      expect(perf.measure('a')).toEqual({});
      expect(perf.getEntries()).toEqual([]);
      expect(perf.getEntriesByName('a')).toEqual([]);
      expect(perf.getEntriesByType('mark')).toEqual([]);
      expect(perf.toJSON()).toEqual({});
      expect(perf.dispatchEvent(new Event('resourcetimingbufferfull'))).toBe(true);

      // Crypto
      const bytes = new Uint8Array(4);
      expect(cryp.getRandomValues(bytes)).toBe(bytes);
      expect(cryp.randomUUID()).toBe('00000000-0000-4000-8000-000000000000');

      // Navigator
      expect(nav.onLine).toBe(false);
      expect(nav.vibrate(10)).toBe(false);
      expect(nav.sendBeacon('/ping')).toBe(false);
      expect(nav.geolocation.watchPosition(() => {})).toBe(0);
      nav.geolocation.clearWatch(0);
      expect(await nav.clipboard.readText()).toBe('');
      expect(await nav.clipboard.read()).toEqual([]);
      await nav.clipboard.writeText('hi');
      await nav.clipboard.write([]);
      expect(nav.clipboard.dispatchEvent(new Event('copy'))).toBe(true);
      const perm = await nav.permissions.query({ name: 'geolocation' });
      expect(perm.state).toBe('prompt');
      expect(perm.dispatchEvent(new Event('change'))).toBe(true);

      // IndexedDB
      const openReq = idb.open('test-db', 1);
      expect(openReq.readyState).toBe('done');
      expect(openReq.dispatchEvent(new Event('success'))).toBe(true);
      expect(idb.deleteDatabase('test-db').readyState).toBe('done');
      expect(idb.cmp(1, 1)).toBe(0);
      expect(idb.cmp(2, 1)).toBe(1);
      expect(idb.cmp(1, 2)).toBe(-1);
      expect(await idb.databases()).toEqual([]);

      // Caches
      expect(await caches.has('v1')).toBe(false);
      expect(await caches.delete('v1')).toBe(false);
      expect(await caches.keys()).toEqual([]);
      expect(await caches.match('/a')).toBeUndefined();
      const cache = await caches.open('v1');
      await cache.add('/a');
      await cache.addAll(['/a']);
      await cache.put('/a', {} as Response);
      expect(await cache.delete('/a')).toBe(false);
      expect(await cache.keys()).toEqual([]);
      expect(await cache.match('/a')).toBeUndefined();
      expect(await cache.matchAll('/a')).toEqual([]);
    });

    it('delegates to native browser objects on browser platform', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }, provideUniversalBrowserMocks()],
      });

      expect(TestBed.inject(WINDOW)).toBe(window);
      expect(TestBed.inject(NAVIGATOR)).toBe(window.navigator);
      expect(TestBed.inject(LOCAL_STORAGE)).toBe(window.localStorage);
      expect(TestBed.inject(SESSION_STORAGE)).toBe(window.sessionStorage);
      expect(TestBed.inject(LOCATION)).toBe(window.location);
      expect(TestBed.inject(PERFORMANCE)).toBe(window.performance);
      expect(TestBed.inject(CRYPTO)).toBe(window.crypto);
      expect(TestBed.inject(INDEXED_DB)).toBeDefined();
      expect(TestBed.inject(CACHES)).toBeDefined();
    });

    it('falls back to universal mocks on browser platform when DOCUMENT.defaultView lacks APIs or throws', () => {
      const restrictedWindow = Object.defineProperties(
        {},
        {
          localStorage: {
            get() {
              throw new DOMException('Denied', 'SecurityError');
            },
          },
          sessionStorage: {
            get() {
              throw new DOMException('Denied', 'SecurityError');
            },
          },
        },
      );

      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'browser' },
          { provide: DOCUMENT, useValue: { defaultView: restrictedWindow } },
          provideUniversalBrowserMocks(),
        ],
      });

      expect(TestBed.inject(LOCAL_STORAGE).getItem('x')).toBeNull();
      expect(TestBed.inject(SESSION_STORAGE).getItem('x')).toBeNull();
      expect(TestBed.inject(LOCATION).pathname).toBe('/');
      expect(TestBed.inject(PERFORMANCE).now()).toBe(0);
      expect(TestBed.inject(CRYPTO).randomUUID()).toBe('00000000-0000-4000-8000-000000000000');
      expect(TestBed.inject(NAVIGATOR).onLine).toBe(false);
      expect(TestBed.inject(INDEXED_DB).cmp('a', 'a')).toBe(0);
      expect(TestBed.inject(CACHES)).toBeDefined();
    });

    it('supports standalone universal factory helpers', () => {
      const win = createUniversalWindow();
      expect(win.isSecureContext).toBe(false);
      expect(createUniversalStorage().length).toBe(0);
      expect(createUniversalLocation().pathname).toBe('/');
      expect(createUniversalPerformance().now()).toBe(0);
      expect(createUniversalCrypto().randomUUID()).toBe('00000000-0000-4000-8000-000000000000');
      expect(createUniversalIndexedDB().cmp(1, 1)).toBe(0);
      expect(createUniversalCaches()).toBeDefined();
      expect(createUniversalNavigator().onLine).toBe(false);
    });
  });
});
