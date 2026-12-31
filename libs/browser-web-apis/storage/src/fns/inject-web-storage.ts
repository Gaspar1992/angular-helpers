import { DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions, WINDOW } from '@angular-helpers/core';
import type { StorageValue } from '@angular-helpers/browser-web-apis/common';
import type { StorageArea, StorageEvent, StorageOptions } from '../storage/storage-namespace';

export interface WebStorageOptions extends InjectorOptions {
  /** Which Web Storage area to target. Defaults to `'localStorage'`. */
  area?: StorageArea;
  /** Optional default key prefix applied to all operations unless overridden per call. */
  prefix?: string;
}

export interface WebStorageRef {
  /** Which Web Storage area this ref targets (`'localStorage'` or `'sessionStorage'`). */
  readonly area: StorageArea;
  /** True when the target Web Storage area is usable in the current environment. */
  readonly isSupported: Signal<boolean>;
  /** Most recent storage mutation observed in this tab or via cross-tab `storage` events. */
  readonly lastEvent: Signal<StorageEvent | null>;
  set<T extends StorageValue>(key: string, value: T, opts?: StorageOptions): boolean;
  get<T extends StorageValue>(
    key: string,
    defaultValue?: T | null,
    opts?: StorageOptions,
  ): T | null;
  remove(key: string, opts?: StorageOptions): boolean;
  clear(opts?: StorageOptions): boolean;
  has(key: string, opts?: StorageOptions): boolean;
  keys(opts?: StorageOptions): string[];
  size(opts?: StorageOptions): number;
}

function safeParseValue(raw: string): StorageValue {
  try {
    return JSON.parse(raw) as StorageValue;
  } catch {
    return raw;
  }
}

/**
 * Signal-first injection primitive for the Web Storage API (`localStorage` / `sessionStorage`).
 * SSR-safe and SecurityError-safe (Safari private mode / sandboxed iframes degrade gracefully).
 */
export function injectWebStorage(options?: WebStorageOptions): WebStorageRef {
  return assertInjector(injectWebStorage, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const win = inject(WINDOW);
    const destroyRef = inject(DestroyRef);
    const isBrowser = isPlatformBrowser(platformId);

    const area: StorageArea = options?.area ?? 'localStorage';
    const defaultPrefix = options?.prefix ?? '';

    const resolveStore = (): Storage | null => {
      if (!isBrowser || !win) return null;
      try {
        return area === 'localStorage' ? win.localStorage : win.sessionStorage;
      } catch {
        return null;
      }
    };

    const probeSupport = (): boolean => {
      const store = resolveStore();
      if (!store || typeof store.setItem !== 'function' || typeof store.removeItem !== 'function') {
        return false;
      }
      try {
        const probe = `__bwa_probe_${Date.now()}__`;
        store.setItem(probe, '1');
        store.removeItem(probe);
        return true;
      } catch {
        return false;
      }
    };

    const supported = probeSupport();
    const isSupported = signal<boolean>(supported);
    const lastEvent = signal<StorageEvent | null>(null);
    let disposed = false;

    const getKey = (key: string, opts?: StorageOptions): string => {
      const prefix = opts?.prefix ?? defaultPrefix;
      return prefix ? `${prefix}${key}` : key;
    };

    const serializeValue = (value: StorageValue, opts?: StorageOptions): string => {
      if (opts?.serialize) return opts.serialize(value);
      return JSON.stringify(value);
    };

    const deserializeValue = (raw: string, opts?: StorageOptions): StorageValue => {
      if (opts?.deserialize) return opts.deserialize(raw);
      return safeParseValue(raw);
    };

    const onStorageEvent = (event: globalThis.StorageEvent): void => {
      if (disposed) return;
      const store = resolveStore();
      if (store && event.storageArea && event.storageArea !== store) {
        return;
      }
      lastEvent.set({
        key: event.key,
        newValue: event.newValue !== null ? safeParseValue(event.newValue) : null,
        oldValue: event.oldValue !== null ? safeParseValue(event.oldValue) : null,
        storageArea: area,
      });
    };

    if (isBrowser && win && typeof win.addEventListener === 'function') {
      win.addEventListener('storage', onStorageEvent);
    }

    destroyRef.onDestroy(() => {
      disposed = true;
      if (isBrowser && win && typeof win.removeEventListener === 'function') {
        win.removeEventListener('storage', onStorageEvent);
      }
    });

    const set = <T extends StorageValue>(key: string, value: T, opts?: StorageOptions): boolean => {
      if (!supported) return false;
      const store = resolveStore();
      if (!store) return false;
      try {
        const fullKey = getKey(key, opts);
        const oldRaw = store.getItem(fullKey);
        const oldValue = oldRaw !== null ? deserializeValue(oldRaw, opts) : null;
        store.setItem(fullKey, serializeValue(value, opts));
        if (!disposed) {
          lastEvent.set({ key: fullKey, newValue: value, oldValue, storageArea: area });
        }
        return true;
      } catch {
        return false;
      }
    };

    const get = <T extends StorageValue>(
      key: string,
      defaultValue: T | null = null,
      opts?: StorageOptions,
    ): T | null => {
      if (!supported) return defaultValue;
      const store = resolveStore();
      if (!store) return defaultValue;
      try {
        const fullKey = getKey(key, opts);
        const raw = store.getItem(fullKey);
        return raw !== null ? (deserializeValue(raw, opts) as T) : defaultValue;
      } catch {
        return defaultValue;
      }
    };

    const remove = (key: string, opts?: StorageOptions): boolean => {
      if (!supported) return false;
      const store = resolveStore();
      if (!store) return false;
      try {
        const fullKey = getKey(key, opts);
        const oldRaw = store.getItem(fullKey);
        const oldValue = oldRaw !== null ? deserializeValue(oldRaw, opts) : null;
        store.removeItem(fullKey);
        if (!disposed) {
          lastEvent.set({ key: fullKey, newValue: null, oldValue, storageArea: area });
        }
        return true;
      } catch {
        return false;
      }
    };

    const clear = (opts?: StorageOptions): boolean => {
      if (!supported) return false;
      const store = resolveStore();
      if (!store) return false;
      try {
        const prefix = opts?.prefix ?? defaultPrefix;
        if (prefix) {
          const toRemove: string[] = [];
          for (let i = 0; i < store.length; i++) {
            const k = store.key(i);
            if (k && k.startsWith(prefix)) {
              toRemove.push(k);
            }
          }
          for (const k of toRemove) {
            store.removeItem(k);
          }
        } else {
          store.clear();
        }
        if (!disposed) {
          lastEvent.set({ key: null, newValue: null, oldValue: null, storageArea: area });
        }
        return true;
      } catch {
        return false;
      }
    };

    const has = (key: string, opts?: StorageOptions): boolean => {
      if (!supported) return false;
      const store = resolveStore();
      if (!store) return false;
      try {
        return store.getItem(getKey(key, opts)) !== null;
      } catch {
        return false;
      }
    };

    const keys = (opts?: StorageOptions): string[] => {
      if (!supported) return [];
      const store = resolveStore();
      if (!store) return [];
      try {
        const prefix = opts?.prefix ?? defaultPrefix;
        const result: string[] = [];
        for (let i = 0; i < store.length; i++) {
          const k = store.key(i);
          if (k === null) continue;
          if (!prefix || k.startsWith(prefix)) {
            result.push(prefix ? k.slice(prefix.length) : k);
          }
        }
        return result;
      } catch {
        return [];
      }
    };

    const size = (opts?: StorageOptions): number => {
      if (!supported) return 0;
      const store = resolveStore();
      if (!store) return 0;
      try {
        const prefix = opts?.prefix ?? defaultPrefix;
        if (!prefix) return store.length;
        let count = 0;
        for (let i = 0; i < store.length; i++) {
          const k = store.key(i);
          if (k && k.startsWith(prefix)) {
            count++;
          }
        }
        return count;
      } catch {
        return 0;
      }
    };

    return {
      area,
      isSupported: isSupported.asReadonly(),
      lastEvent: lastEvent.asReadonly(),
      set,
      get,
      remove,
      clear,
      has,
      keys,
      size,
    };
  });
}
