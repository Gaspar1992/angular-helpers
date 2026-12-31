import { TestBed } from '@angular/core/testing';
import { createEnvironmentInjector, EnvironmentInjector, PLATFORM_ID } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WINDOW } from '@angular-helpers/core';
import { injectWebStorage } from './inject-web-storage';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe('injectWebStorage', () => {
  let localStore: Storage;
  let sessionStore: Storage;
  let listeners: Map<string, Set<EventListener>>;
  let mockWindow: Partial<Window>;

  beforeEach(() => {
    localStore = createMemoryStorage();
    sessionStore = createMemoryStorage();
    listeners = new Map();
    mockWindow = {
      localStorage: localStore,
      sessionStorage: sessionStore,
      addEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
        if (typeof listener === 'function') {
          if (!listeners.has(type)) listeners.set(type, new Set());
          listeners.get(type)!.add(listener);
        }
      }),
      removeEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
        if (typeof listener === 'function') {
          listeners.get(type)?.delete(listener);
        }
      }),
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should throw when called outside injection context', () => {
    expect(() => injectWebStorage()).toThrow(/injectWebStorage/);
  });

  it('should support set, get, has, keys, size, remove, and clear for localStorage', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: WINDOW, useValue: mockWindow },
      ],
    });

    TestBed.runInInjectionContext(() => {
      const storage = injectWebStorage({ prefix: 'app:' });
      expect(storage.area).toBe('localStorage');
      expect(storage.isSupported()).toBe(true);
      expect(storage.lastEvent()).toBeNull();

      expect(storage.set('user', { id: 1, name: 'Ada' })).toBe(true);
      expect(storage.get<{ id: number; name: string }>('user')).toEqual({ id: 1, name: 'Ada' });
      expect(storage.has('user')).toBe(true);
      expect(storage.keys()).toEqual(['user']);
      expect(storage.size()).toBe(1);
      expect(storage.lastEvent()).toEqual({
        key: 'app:user',
        newValue: { id: 1, name: 'Ada' },
        oldValue: null,
        storageArea: 'localStorage',
      });

      expect(storage.get('missing', 'fallback')).toBe('fallback');
      expect(storage.remove('user')).toBe(true);
      expect(storage.has('user')).toBe(false);
      expect(storage.lastEvent()?.newValue).toBeNull();

      storage.set('a', 1);
      storage.set('b', 2);
      localStore.setItem('other:c', '3');
      expect(storage.size()).toBe(2);
      expect(storage.clear()).toBe(true);
      expect(storage.size()).toBe(0);
      expect(localStore.getItem('other:c')).toBe('3');
    });
  });

  it('should support sessionStorage area and custom serializers', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: WINDOW, useValue: mockWindow },
      ],
    });

    TestBed.runInInjectionContext(() => {
      const storage = injectWebStorage({ area: 'sessionStorage' });
      expect(storage.area).toBe('sessionStorage');
      expect(storage.isSupported()).toBe(true);

      storage.set('token', 'abc', {
        serialize: (v) => `enc:${String(v)}`,
      });
      expect(sessionStore.getItem('token')).toBe('enc:abc');
      expect(
        storage.get<string>('token', null, {
          deserialize: (raw) => raw.replace(/^enc:/, ''),
        }),
      ).toBe('abc');
      expect(storage.clear()).toBe(true);
      expect(storage.size()).toBe(0);
    });
  });

  it('should react to cross-tab storage events and clean up listener on destroy', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: WINDOW, useValue: mockWindow },
      ],
    });

    const parent = TestBed.inject(EnvironmentInjector);
    const child = createEnvironmentInjector([], parent);

    const storage = injectWebStorage({ injector: child });
    expect(listeners.get('storage')?.size).toBe(1);

    const handler = Array.from(listeners.get('storage')!)[0];
    handler({
      key: 'theme',
      newValue: '"dark"',
      oldValue: '"light"',
      storageArea: localStore,
    } as unknown as Event);

    expect(storage.lastEvent()).toEqual({
      key: 'theme',
      newValue: 'dark',
      oldValue: 'light',
      storageArea: 'localStorage',
    });

    // Events from another storage area are ignored
    handler({
      key: 'other',
      newValue: '"ignored"',
      oldValue: null,
      storageArea: sessionStore,
    } as unknown as Event);
    expect(storage.lastEvent()?.key).toBe('theme');

    child.destroy();
    expect(listeners.get('storage')?.size).toBe(0);
  });

  it('should degrade gracefully on SecurityError (e.g., private browsing)', () => {
    const blockedWindow = {
      get localStorage(): Storage {
        throw new DOMException('Blocked', 'SecurityError');
      },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: WINDOW, useValue: blockedWindow },
      ],
    });

    TestBed.runInInjectionContext(() => {
      const storage = injectWebStorage();
      expect(storage.isSupported()).toBe(false);
      expect(storage.set('k', 'v')).toBe(false);
      expect(storage.get('k', 'def')).toBe('def');
      expect(storage.remove('k')).toBe(false);
      expect(storage.clear()).toBe(false);
      expect(storage.has('k')).toBe(false);
      expect(storage.keys()).toEqual([]);
      expect(storage.size()).toBe(0);
    });
  });

  it('should be SSR-safe on server platform', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    TestBed.runInInjectionContext(() => {
      const storage = injectWebStorage();
      expect(storage.isSupported()).toBe(false);
      expect(storage.set('k', 'v')).toBe(false);
      expect(storage.get('k', 'default')).toBe('default');
      expect(storage.keys()).toEqual([]);
      expect(storage.size()).toBe(0);
    });
  });
});
