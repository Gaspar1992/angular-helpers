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
  createMockIndexedDB,
  createMockStorage,
  provideBrowserApiMocks,
} from './browser-api-mocks';

describe('browser-api-mocks', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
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
