import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DefaultStorageTransport,
  InMemoryStorageTransport,
  STORAGE_TRANSPORT,
  createStorageNamespace,
  injectStorageNamespace,
  type StorageTransport,
} from '../public-api';

describe('StorageNamespace (createStorageNamespace & injectStorageNamespace)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  describe('prefix validation', () => {
    it('rejects empty and whitespace-only prefixes in createStorageNamespace, injectStorageNamespace, and scope()', () => {
      const transport = new InMemoryStorageTransport();

      expect(() => createStorageNamespace(transport, '')).toThrow(/non-empty/i);
      expect(() => createStorageNamespace(transport, '   ')).toThrow(/non-empty/i);
      expect(() => createStorageNamespace(transport, '\t\n')).toThrow(/non-empty/i);

      const validNs = createStorageNamespace(transport, 'checkout');
      expect(() => validNs.scope('')).toThrow(/non-empty/i);
      expect(() => validNs.scope('   ')).toThrow(/non-empty/i);

      TestBed.configureTestingModule({});
      TestBed.runInInjectionContext(() => {
        expect(() => injectStorageNamespace('')).toThrow(/non-empty/i);
        expect(() => injectStorageNamespace('   ')).toThrow(/non-empty/i);
        const injected = injectStorageNamespace('checkout');
        expect(() => injected.scope('')).toThrow(/non-empty/i);
        expect(() => injected.scope('  ')).toThrow(/non-empty/i);
      });
    });

    it('trims surrounding whitespace on valid prefixes', () => {
      const transport = new InMemoryStorageTransport();
      const ns = createStorageNamespace(transport, '  checkout  ');
      expect(ns.prefix).toBe('checkout');
      expect(ns.scope('  cart  ').prefix).toBe('checkout:cart');
    });
  });

  describe('createStorageNamespace', () => {
    it('isolates CRUD, aliases, batch operations, clear, listing, and onChange listeners', async () => {
      const transport = new InMemoryStorageTransport();
      const checkout = createStorageNamespace(transport, 'checkout');
      const auth = createStorageNamespace(transport, 'auth');

      await checkout.set('cart', { items: ['shoe'] });
      await checkout.write('coupon', 'SAVE10');
      await auth.set('token', 'jwt-123');

      expect(await transport.read('checkout:cart')).toEqual({ items: ['shoe'] });
      expect(await checkout.get('cart')).toEqual({ items: ['shoe'] });
      expect(await checkout.read('coupon')).toBe('SAVE10');
      expect(await auth.read('token')).toBe('jwt-123');

      // Batch operations
      await checkout.writeMany([
        ['step', 2],
        ['currency', 'USD'],
      ]);
      expect(await checkout.readMany(['cart', 'step', 'missing'])).toEqual([
        { items: ['shoe'] },
        2,
        undefined,
      ]);

      expect(await checkout.keys()).toEqual(['cart', 'coupon', 'step', 'currency']);
      expect(await checkout.values()).toEqual([{ items: ['shoe'] }, 'SAVE10', 2, 'USD']);
      expect(await checkout.entries()).toEqual([
        ['cart', { items: ['shoe'] }],
        ['coupon', 'SAVE10'],
        ['step', 2],
        ['currency', 'USD'],
      ]);

      await checkout.deleteMany(['coupon', 'currency']);
      expect(await checkout.keys()).toEqual(['cart', 'step']);

      await checkout.remove('step');
      expect(await checkout.keys()).toEqual(['cart']);

      // Listener isolation on clear()
      const checkoutCb = vi.fn();
      const authCb = vi.fn();
      const unsubCheckout = checkout.onChange('cart', checkoutCb);
      const unsubAuth = auth.onChange('token', authCb);

      await checkout.clear();
      await new Promise((r) => setTimeout(r, 0));

      expect(await checkout.keys()).toEqual([]);
      expect(await auth.read('token')).toBe('jwt-123');
      expect(checkoutCb).toHaveBeenCalledTimes(1);
      expect(checkoutCb).toHaveBeenCalledWith(undefined);
      expect(authCb).not.toHaveBeenCalled();

      unsubCheckout();
      unsubAuth();
    });

    it('falls back cleanly when underlying transport does not implement optional batch or onChange methods', async () => {
      const store = new Map<string, unknown>();
      const minimalTransport: StorageTransport = {
        read: vi.fn(async <T>(key: string) => store.get(key) as T | undefined),
        write: vi.fn(async <T>(key: string, data: T) => {
          store.set(key, data);
        }),
        delete: vi.fn(async (key: string) => {
          store.delete(key);
        }),
      };

      const ns = createStorageNamespace(minimalTransport, 'mini');
      await ns.writeMany([
        ['a', 1],
        ['b', 2],
      ]);
      expect(await ns.readMany(['a', 'b', 'c'])).toEqual([1, 2, undefined]);
      await ns.deleteMany(['a']);
      expect(store.has('mini:a')).toBe(false);
      expect(store.get('mini:b')).toBe(2);

      const unsub = ns.onChange('b', vi.fn());
      expect(() => unsub()).not.toThrow();

      expect(() => ns.clear()).toThrow(/does not support clear/);
      expect(() => ns.keys()).toThrow(/does not support keys/);
      expect(() => ns.values()).toThrow(/does not support values/);
      expect(() => ns.entries()).toThrow(/does not support entries/);
    });

    it('runs fallback writeMany and deleteMany concurrently across distinct keys while serializing duplicate-key writes', async () => {
      const store = new Map<string, unknown>();
      let writeInFlight = 0;
      let maxWriteInFlight = 0;
      let deleteInFlight = 0;
      let maxDeleteInFlight = 0;
      const dupWriteOrder: unknown[] = [];

      const minimalTransport: StorageTransport = {
        read: vi.fn(async <T>(key: string) => store.get(key) as T | undefined),
        write: vi.fn(async <T>(key: string, data: T) => {
          writeInFlight++;
          maxWriteInFlight = Math.max(maxWriteInFlight, writeInFlight);
          const delayMs = key === 'conc:dup' && data === 'first' ? 20 : 5;
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          writeInFlight--;
          if (key === 'conc:dup') {
            dupWriteOrder.push(data);
          }
          store.set(key, data);
        }),
        delete: vi.fn(async (key: string) => {
          deleteInFlight++;
          maxDeleteInFlight = Math.max(maxDeleteInFlight, deleteInFlight);
          await new Promise((resolve) => setTimeout(resolve, 10));
          deleteInFlight--;
          store.delete(key);
        }),
      };

      const ns = createStorageNamespace(minimalTransport, 'conc');

      await ns.writeMany([
        ['dup', 'first'],
        ['a', 1],
        ['b', 2],
        ['dup', 'second'],
      ]);
      expect(maxWriteInFlight).toBe(3);
      expect(dupWriteOrder).toEqual(['first', 'second']);
      expect(store.get('conc:dup')).toBe('second');

      await ns.deleteMany(['a', 'b', 'dup']);
      expect(maxDeleteInFlight).toBe(3);
      expect(store.size).toBe(0);
    });

    it('supports nested sub-namespaces via scope() without deleting sibling keys', async () => {
      const transport = new InMemoryStorageTransport();
      const feature = createStorageNamespace(transport, 'checkout');
      const drafts = feature.scope('drafts');
      const nested = drafts.scope('v2');

      expect(drafts.prefix).toBe('checkout:drafts');
      expect(nested.prefix).toBe('checkout:drafts:v2');

      await feature.set('summary', { total: 99 });
      await drafts.set('doc1', 'hello');
      await nested.set('item', 'deep');
      await transport.write('other:key', 'untouched');

      expect(await nested.keys()).toEqual(['item']);
      expect(await drafts.keys()).toEqual(['doc1', 'v2:item']);
      expect(await feature.keys()).toEqual(['summary', 'drafts:doc1', 'drafts:v2:item']);

      // Clearing child namespace preserves parent sibling keys
      await drafts.clear();
      expect(await drafts.keys()).toEqual([]);
      expect(await nested.keys()).toEqual([]);
      expect(await feature.read('summary')).toEqual({ total: 99 });
      expect(await transport.read('other:key')).toBe('untouched');

      // Clearing parent namespace removes remaining parent keys without affecting other namespaces
      await feature.clear();
      expect(await feature.keys()).toEqual([]);
      expect(await transport.read('other:key')).toBe('untouched');
    });

    it('works with DefaultStorageTransport on local and session storage', async () => {
      TestBed.configureTestingModule({});
      const transport = TestBed.inject(DefaultStorageTransport);
      const ns = createStorageNamespace(transport, 'cache', { storageType: 'local' });

      await ns.set('profile', { name: 'Ada' });
      localStorage.setItem('unrelated', JSON.stringify('keep'));

      expect(localStorage.getItem('cache:profile')).toBe(JSON.stringify({ name: 'Ada' }));
      expect(await ns.keys()).toEqual(['profile']);

      await ns.clear();
      expect(localStorage.getItem('cache:profile')).toBeNull();
      expect(localStorage.getItem('unrelated')).toBe(JSON.stringify('keep'));
    });
  });

  describe('injectStorageNamespace', () => {
    it('resolves active DI transport and binds signal() and resource() without double-prefixing', async () => {
      const mem = new InMemoryStorageTransport();
      TestBed.configureTestingModule({
        providers: [{ provide: STORAGE_TRANSPORT, useValue: mem }],
      });

      const checkout = TestBed.runInInjectionContext(() =>
        injectStorageNamespace('checkout', { storageType: 'memory' }),
      );
      const auth = TestBed.runInInjectionContext(() =>
        injectStorageNamespace('auth', { storageType: 'memory' }),
      );

      const cartSignal = checkout.signal('cart', [] as string[]);
      const tokenSignal = auth.signal('token', 'guest');

      await new Promise((r) => setTimeout(r, 10));
      cartSignal.set(['book']);
      tokenSignal.set('jwt-xyz');
      await new Promise((r) => setTimeout(r, 10));

      // Verify exact physical keys — no double-prefixing (checkout:cart, NOT checkout:checkout:cart)
      expect(await mem.keys()).toEqual(['checkout:cart', 'auth:token']);
      expect(await checkout.keys()).toEqual(['cart']);
      expect(await checkout.read('cart')).toEqual(['book']);

      // Scoped resource() also avoids double-prefixing
      const summaryResource = checkout.resource({
        key: 'summary',
        defaultValue: { total: 0 },
      });
      await summaryResource.set({ total: 42 });
      expect(await mem.read('checkout:summary')).toEqual({ total: 42 });
      expect(await mem.read('checkout:checkout:summary')).toBeUndefined();

      // Dynamic key signal works without double-prefixing
      const activeId = signal('a');
      const itemSignal = checkout.signal(activeId, 'init');
      await new Promise((r) => setTimeout(r, 10));
      itemSignal.set('alpha');
      await new Promise((r) => setTimeout(r, 10));
      expect(await mem.read('checkout:a')).toBe('alpha');

      // Scoped clear() resets checkout signals/resources without affecting auth
      await checkout.clear();
      await new Promise((r) => setTimeout(r, 10));

      expect(cartSignal()).toEqual([]);
      expect(summaryResource.value()).toEqual({ total: 0 });
      expect(tokenSignal()).toBe('jwt-xyz');
      expect(await auth.read('token')).toBe('jwt-xyz');
    });

    it('supports nested DI sub-namespaces via scope() with signal() and isolated clear()', async () => {
      const mem = new InMemoryStorageTransport();
      TestBed.configureTestingModule({
        providers: [{ provide: STORAGE_TRANSPORT, useValue: mem }],
      });

      const checkout = TestBed.runInInjectionContext(() =>
        injectStorageNamespace('checkout', { storageType: 'memory' }),
      );
      const shipping = checkout.scope('shipping');

      const cartSig = checkout.signal('cart', 'empty');
      const addrSig = shipping.signal('address', 'none');
      await new Promise((r) => setTimeout(r, 10));

      cartSig.set('full');
      addrSig.set('123 Main St');
      await new Promise((r) => setTimeout(r, 10));

      expect(await mem.read('checkout:cart')).toBe('full');
      expect(await mem.read('checkout:shipping:address')).toBe('123 Main St');

      await shipping.clear();
      await new Promise((r) => setTimeout(r, 10));

      expect(addrSig()).toBe('none');
      expect(cartSig()).toBe('full');
      expect(await checkout.read('cart')).toBe('full');
    });
  });

  describe('atomic update()', () => {
    it('prefixes the key, returns the updated value, and delegates to native transport.update()', async () => {
      const transport = new InMemoryStorageTransport();
      const updateSpy = vi.spyOn(transport, 'update');
      const ns = createStorageNamespace(transport, 'analytics');
      const sub = ns.scope('page');

      const results = await Promise.all(
        Array.from({ length: 10 }, () => ns.update<number>('hits', (n = 0) => n + 1)),
      );

      expect(results).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      expect(updateSpy).toHaveBeenCalledTimes(10);
      expect(updateSpy).toHaveBeenCalledWith(
        'analytics:hits',
        expect.any(Function),
        expect.objectContaining({ prefix: 'analytics' }),
      );
      expect(await transport.read<number>('analytics:hits')).toBe(10);

      const subNext = await sub.update<string[]>('views', (list = []) => [...list, 'home']);
      expect(subNext).toEqual(['home']);
      expect(await transport.read<string[]>('analytics:page:views')).toEqual(['home']);
    });

    it('falls back to per-key serialized read/write when transport.update() is absent', async () => {
      const store = new Map<string, unknown>();
      const minimalTransport: StorageTransport = {
        read: vi.fn(async <T>(key: string) => {
          await new Promise((resolve) => setTimeout(resolve, 2));
          return store.get(key) as T | undefined;
        }),
        write: vi.fn(async <T>(key: string, data: T) => {
          await new Promise((resolve) => setTimeout(resolve, 2));
          store.set(key, data);
        }),
        delete: vi.fn(async (key: string) => {
          store.delete(key);
        }),
      };

      const ns = createStorageNamespace(minimalTransport, 'custom');
      const results = await Promise.all(
        Array.from({ length: 8 }, () => ns.update<number>('hits', (n = 0) => n + 1)),
      );

      expect(results).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
      expect(store.get('custom:hits')).toBe(8);

      // Throwing updater skips write, releases lock, and rejects
      await expect(
        ns.update<number>('hits', () => {
          throw new Error('namespace updater failed');
        }),
      ).rejects.toThrow('namespace updater failed');
      expect(store.get('custom:hits')).toBe(8);
      expect(await ns.update<number>('hits', (n = 0) => n + 2)).toBe(10);
    });
  });
});
