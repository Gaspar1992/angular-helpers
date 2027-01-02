import { describe, it, expect, beforeEach, vi } from 'vitest';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  LOCAL_STORAGE,
  provideUniversalBrowserMocks,
  SESSION_STORAGE,
  WINDOW,
} from '@angular-helpers/core';
import { WebStorageTransport } from './web-storage.transport';
import { DefaultStorageTransport } from './default.transport';
import { STORAGE_CRYPTO, STORAGE_SERIALIZERS } from './storage.tokens';
import { encrypt, decrypt, serializeData, deserializeData } from '@angular-helpers/storage/worker';

describe('WebStorageTransport', () => {
  let mockLocalStorage: any;
  let mockSessionStorage: any;
  let mockWindow: EventTarget;
  let localStore: Record<string, string>;
  let sessionStore: Record<string, string>;
  const passphrase = 'test-web-storage-secret-passphrase';

  beforeEach(() => {
    localStore = {};
    sessionStore = {};
    mockWindow = new EventTarget();

    mockLocalStorage = {
      get length() {
        return Object.keys(localStore).length;
      },
      key: vi.fn((index: number) => Object.keys(localStore)[index] ?? null),
      getItem: vi.fn((key: string) => localStore[key] ?? null),
      setItem: vi.fn((key: string, val: string) => {
        localStore[key] = val;
      }),
      removeItem: vi.fn((key: string) => {
        delete localStore[key];
      }),
      clear: vi.fn(() => {
        localStore = {};
      }),
    };

    mockSessionStorage = {
      get length() {
        return Object.keys(sessionStore).length;
      },
      key: vi.fn((index: number) => Object.keys(sessionStore)[index] ?? null),
      getItem: vi.fn((key: string) => sessionStore[key] ?? null),
      setItem: vi.fn((key: string, val: string) => {
        sessionStore[key] = val;
      }),
      removeItem: vi.fn((key: string) => {
        delete sessionStore[key];
      }),
      clear: vi.fn(() => {
        sessionStore = {};
      }),
    };

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: WINDOW, useValue: mockWindow },
        { provide: LOCAL_STORAGE, useValue: mockLocalStorage },
        { provide: SESSION_STORAGE, useValue: mockSessionStorage },
      ],
    });
  });

  it('should write and read from localStorage by default', async () => {
    await TestBed.runInInjectionContext(async () => {
      const transport = new WebStorageTransport();
      const payload = { id: 1, name: 'Angular' };

      await transport.write('app_config', payload);
      expect(mockLocalStorage.setItem).toHaveBeenCalledWith('app_config', JSON.stringify(payload));

      const result = await transport.read<typeof payload>('app_config');
      expect(result).toEqual(payload);
    });
  });

  it('should write and read from sessionStorage when storageType is session', async () => {
    await TestBed.runInInjectionContext(async () => {
      const transport = new WebStorageTransport();
      const payload = { token: 'session-xyz' };
      const options = { storageType: 'session' as const };

      await transport.write('session_token', payload, options);
      expect(mockSessionStorage.setItem).toHaveBeenCalledWith(
        'session_token',
        JSON.stringify(payload),
      );

      const result = await transport.read<typeof payload>('session_token', options);
      expect(result).toEqual(payload);
    });
  });

  it('should return undefined when key does not exist', async () => {
    await TestBed.runInInjectionContext(async () => {
      const transport = new WebStorageTransport();
      const result = await transport.read('missing_key');
      expect(result).toBeUndefined();
    });
  });

  it('should delete from localStorage and sessionStorage', async () => {
    await TestBed.runInInjectionContext(async () => {
      const transport = new WebStorageTransport();

      await transport.write('key_local', 'data');
      await transport.delete('key_local');
      expect(mockLocalStorage.removeItem).toHaveBeenCalledWith('key_local');

      await transport.write('key_session', 'data', { storageType: 'session' });
      await transport.delete('key_session', { storageType: 'session' });
      expect(mockSessionStorage.removeItem).toHaveBeenCalledWith('key_session');
    });
  });

  it('should encrypt data on write and decrypt on read with a passphrase', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: WINDOW, useValue: mockWindow },
        { provide: LOCAL_STORAGE, useValue: mockLocalStorage },
        { provide: SESSION_STORAGE, useValue: mockSessionStorage },
        { provide: STORAGE_CRYPTO, useValue: { encrypt, decrypt } },
      ],
    });

    await TestBed.runInInjectionContext(async () => {
      const transport = new WebStorageTransport(passphrase);
      const secret = { apiKey: 'ultra-secret-key' };
      const options = { encrypt: true };

      await transport.write('secure_conf', secret, options);

      // Verify the raw item stored is encrypted
      const rawStored = localStore['secure_conf'];
      expect(rawStored).toBeDefined();
      expect(rawStored).not.toContain('ultra-secret-key');

      const decrypted = await transport.read<typeof secret>('secure_conf', options);
      expect(decrypted).toEqual(secret);
    });
  });

  it('should throw clear errors when encrypt or toon is requested without strategy providers', async () => {
    await TestBed.runInInjectionContext(async () => {
      const transport = new WebStorageTransport(passphrase);

      await expect(transport.write('k', { a: 1 }, { encrypt: true })).rejects.toThrow(
        /withCrypto\(\)/,
      );
      await expect(transport.read('k', { encrypt: true })).rejects.toThrow(/withCrypto\(\)/);
      await expect(transport.write('k', { a: 1 }, { serializer: 'toon' })).rejects.toThrow(
        /withToon\(\)/,
      );
      await expect(transport.read('k', { serializer: 'toon' })).rejects.toThrow(/withToon\(\)/);
    });
  });

  it('should throw on write and return undefined on read when passphrase is missing', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: WINDOW, useValue: mockWindow },
        { provide: LOCAL_STORAGE, useValue: mockLocalStorage },
        { provide: SESSION_STORAGE, useValue: mockSessionStorage },
        { provide: STORAGE_CRYPTO, useValue: { encrypt, decrypt } },
      ],
    });

    await TestBed.runInInjectionContext(async () => {
      const transport = new WebStorageTransport(); // No passphrase

      await expect(
        transport.write('secure_key', { secret: 123 }, { encrypt: true }),
      ).rejects.toThrow('Encryption passphrase not provided');

      localStore['encrypted_data'] = 'some-cipher';
      const readRes = await transport.read('encrypted_data', { encrypt: true });
      expect(readRes).toBeUndefined();
    });
  });

  it('should handle corrupted JSON data gracefully on read', async () => {
    await TestBed.runInInjectionContext(async () => {
      const logger = { warn: vi.fn(), error: vi.fn() };
      const transport = new WebStorageTransport(undefined, logger);
      const consoleSpy = logger.error;

      localStore['corrupt_json'] = 'invalid{json:data';
      const result = await transport.read('corrupt_json');
      expect(result).toBeUndefined();
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('[WebStorageTransport] Error reading key:'),
        'corrupt_json',
        expect.any(Error),
      );
    });
  });

  it('should support multi-tab synchronization via onChange listener', async () => {
    await TestBed.runInInjectionContext(async () => {
      const transport = new WebStorageTransport();
      const callback = vi.fn();
      const unsubscribe = transport.onChange('synced_key', callback);

      // Simulate a storage event for this key
      const event = new StorageEvent('storage', {
        key: 'synced_key',
        newValue: JSON.stringify({ synced: true }),
      });
      mockWindow.dispatchEvent(event);

      // Wait for async deserializeData to finish
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(callback).toHaveBeenCalledWith({ synced: true });

      // Simulate an event with a different key
      const otherEvent = new StorageEvent('storage', {
        key: 'other_key',
        newValue: JSON.stringify({ synced: false }),
      });
      mockWindow.dispatchEvent(otherEvent);
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(callback).toHaveBeenCalledTimes(1);

      // Simulate an event with newValue: null (deletion)
      const nullEvent = new StorageEvent('storage', {
        key: 'synced_key',
        newValue: null,
      });
      mockWindow.dispatchEvent(nullEvent);
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(callback).toHaveBeenCalledTimes(2);
      expect(callback).toHaveBeenLastCalledWith(undefined);

      // Simulate an event with invalid JSON (error ignored)
      const corruptEvent = new StorageEvent('storage', {
        key: 'synced_key',
        newValue: '{corrupt',
      });
      mockWindow.dispatchEvent(corruptEvent);
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(callback).toHaveBeenCalledTimes(2);

      // Unsubscribe
      unsubscribe();
      mockWindow.dispatchEvent(event);
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(callback).toHaveBeenCalledTimes(2);
    });
  });

  it('should filter event.storageArea, emit undefined on storage clear, and decrypt/deserialize encrypted TOON and custom named serializers in onChange', async () => {
    const customStrategy = {
      name: 'pipe-kv',
      serialize: <T>(data: T) => `PIPE:${JSON.stringify(data)}`,
      deserialize: <T>(text: string) => JSON.parse(text.replace(/^PIPE:/, '')) as T,
    };
    const toonStrategy = {
      name: 'toon',
      serialize: <T>(data: T) => serializeData(data, true),
      deserialize: <T>(text: string) => deserializeData<T>(text, true),
    };

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: WINDOW, useValue: mockWindow },
        { provide: LOCAL_STORAGE, useValue: mockLocalStorage },
        { provide: SESSION_STORAGE, useValue: mockSessionStorage },
        { provide: STORAGE_CRYPTO, useValue: { encrypt, decrypt } },
        { provide: STORAGE_SERIALIZERS, multi: true, useValue: toonStrategy },
        { provide: STORAGE_SERIALIZERS, multi: true, useValue: customStrategy },
      ],
    });

    await TestBed.runInInjectionContext(async () => {
      const transport = new WebStorageTransport(passphrase);

      // Named serializer round-trip
      await transport.write('custom_key', { ok: 42 }, { serializer: 'pipe-kv' });
      expect(localStore['custom_key']).toBe('PIPE:{"ok":42}');
      expect(await transport.read('custom_key', { serializer: 'pipe-kv' })).toEqual({ ok: 42 });

      // Unregistered named serializer throws clear error
      await expect(transport.write('bad_key', { a: 1 }, { serializer: 'msgpack' })).rejects.toThrow(
        /Serializer "msgpack" is not registered/,
      );

      // storageArea filtering: sessionStorage event must NOT trigger localStorage listener
      const localCb = vi.fn();
      const unsubLocal = transport.onChange('shared_key', localCb, { storageType: 'local' });

      const sessionEvt = new Event('storage') as any;
      sessionEvt.key = 'shared_key';
      sessionEvt.newValue = JSON.stringify({ from: 'session' });
      sessionEvt.storageArea = mockSessionStorage;
      mockWindow.dispatchEvent(sessionEvt);
      await new Promise((r) => setTimeout(r, 10));
      expect(localCb).not.toHaveBeenCalled();

      // Storage clear (key === null) triggers undefined
      const clearEvt = new Event('storage') as any;
      clearEvt.key = null;
      clearEvt.newValue = null;
      clearEvt.storageArea = mockLocalStorage;
      mockWindow.dispatchEvent(clearEvt);
      expect(localCb).toHaveBeenCalledWith(undefined);
      unsubLocal();

      // Encrypted + TOON onChange
      await transport.write('enc_toon', { secret: 'yes' }, { encrypt: true, serializer: 'toon' });
      const encCb = vi.fn();
      const unsubEnc = transport.onChange('enc_toon', encCb, {
        encrypt: true,
        serializer: 'toon',
      });
      const encEvt = new Event('storage') as any;
      encEvt.key = 'enc_toon';
      encEvt.newValue = localStore['enc_toon'];
      encEvt.storageArea = mockLocalStorage;
      mockWindow.dispatchEvent(encEvt);
      await vi.waitFor(
        () => {
          expect(encCb).toHaveBeenCalledWith({ secret: 'yes' });
        },
        { timeout: 3000 },
      );
      unsubEnc();

      // Custom named serializer onChange
      const customCb = vi.fn();
      const unsubCustom = transport.onChange('custom_key', customCb, { serializer: 'pipe-kv' });
      const customEvt = new Event('storage') as any;
      customEvt.key = 'custom_key';
      customEvt.newValue = 'PIPE:{"updated":true}';
      customEvt.storageArea = mockLocalStorage;
      mockWindow.dispatchEvent(customEvt);
      await new Promise((r) => setTimeout(r, 10));
      expect(customCb).toHaveBeenCalledWith({ updated: true });
      unsubCustom();
    });
  });

  it('should handle SSR / non-browser environments gracefully', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }, provideUniversalBrowserMocks()],
    });

    await TestBed.runInInjectionContext(async () => {
      const transport = new WebStorageTransport();

      expect(await transport.read('key')).toBeUndefined();
      await transport.write('key', 'value');
      await transport.delete('key');
      const unsub = transport.onChange('key', () => {});
      expect(typeof unsub).toBe('function');
      unsub();
    });
  });

  it('should attach 1 window storage listener across N subscriptions, parse once, and deliver once per K subscribers', async () => {
    await TestBed.runInInjectionContext(async () => {
      const addSpy = vi.spyOn(mockWindow, 'addEventListener');
      const removeSpy = vi.spyOn(mockWindow, 'removeEventListener');
      const parseSpy = vi.spyOn(JSON, 'parse');

      const transport = new WebStorageTransport();
      const unsubs: (() => void)[] = [];
      const callbacks: ReturnType<typeof vi.fn>[] = [];

      for (let i = 0; i < 100; i++) {
        const key = i < 10 ? 'hot_key' : `cold_key_${i}`;
        const cb = vi.fn();
        if (i < 10) callbacks.push(cb);
        unsubs.push(transport.onChange(key, cb));
      }

      expect(addSpy.mock.calls.filter(([type]) => type === 'storage')).toHaveLength(1);

      parseSpy.mockClear();
      mockLocalStorage.getItem.mockClear();

      const payload = { version: 2, items: [1, 2, 3] };
      mockWindow.dispatchEvent(
        new StorageEvent('storage', {
          key: 'hot_key',
          newValue: JSON.stringify(payload),
        }),
      );
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(mockLocalStorage.getItem).not.toHaveBeenCalled();
      expect(parseSpy).toHaveBeenCalledTimes(1);
      for (const cb of callbacks) {
        expect(cb).toHaveBeenCalledTimes(1);
        expect(cb).toHaveBeenCalledWith(payload);
      }

      // Unrelated key does not parse
      parseSpy.mockClear();
      mockWindow.dispatchEvent(
        new StorageEvent('storage', {
          key: 'not_subscribed',
          newValue: JSON.stringify(payload),
        }),
      );
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(parseSpy).not.toHaveBeenCalled();

      // Unsubscribe all detaches the single listener
      unsubs.forEach((u) => u());
      // Calling unsubscribe a second time is idempotent
      unsubs[0]();
      expect(removeSpy.mock.calls.filter(([type]) => type === 'storage')).toHaveLength(1);

      parseSpy.mockRestore();
      addSpy.mockRestore();
      removeSpy.mockRestore();
    });
  });

  it('should isolate callback errors and skip callbacks unsubscribed while async parse is pending', async () => {
    await TestBed.runInInjectionContext(async () => {
      const transport = new WebStorageTransport();
      const throwingCb = vi.fn(() => {
        throw new Error('subscriber failure');
      });
      const healthyCb = vi.fn();
      const cancelledCb = vi.fn();

      const unsubThrowing = transport.onChange('resilient_key', throwingCb);
      const unsubHealthy = transport.onChange('resilient_key', healthyCb);
      const unsubCancelled = transport.onChange('resilient_key', cancelledCb);

      mockWindow.dispatchEvent(
        new StorageEvent('storage', {
          key: 'resilient_key',
          newValue: JSON.stringify({ ok: true }),
        }),
      );
      // Unsubscribe before async deserializeWithStrategies microtask resolves
      unsubCancelled();

      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(throwingCb).toHaveBeenCalledTimes(1);
      expect(healthyCb).toHaveBeenCalledTimes(1);
      expect(healthyCb).toHaveBeenCalledWith({ ok: true });
      expect(cancelledCb).not.toHaveBeenCalled();

      unsubThrowing();
      unsubHealthy();
    });
  });

  it('should notify same-tab listeners on write and delete, isolate local vs session storage, isolate errors, and clone payloads per listener', async () => {
    await TestBed.runInInjectionContext(async () => {
      const transport = new WebStorageTransport();
      const receivedLocal1: Array<{ nested: { count: number } } | undefined> = [];
      const receivedLocal2: Array<{ nested: { count: number } } | undefined> = [];
      const throwingLocal = vi.fn(() => {
        throw new Error('local subscriber boom');
      });
      const sessionCb = vi.fn();

      const unsub1 = transport.onChange<{ nested: { count: number } }>(
        'same_tab_key',
        (val) => {
          if (val) {
            val.nested.count = 999;
          }
          receivedLocal1.push(val);
        },
        { storageType: 'local' },
      );
      const unsubThrow = transport.onChange('same_tab_key', throwingLocal, {
        storageType: 'local',
      });
      const unsub2 = transport.onChange<{ nested: { count: number } }>(
        'same_tab_key',
        (val) => receivedLocal2.push(val),
        { storageType: 'local' },
      );
      const unsubSession = transport.onChange('same_tab_key', sessionCb, {
        storageType: 'session',
      });

      const sourcePayload = { nested: { count: 1 } };
      await transport.write('same_tab_key', sourcePayload, { storageType: 'local' });

      expect(throwingLocal).toHaveBeenCalledTimes(1);
      expect(receivedLocal1).toHaveLength(1);
      expect(receivedLocal2).toEqual([{ nested: { count: 1 } }]);
      expect(sourcePayload.nested.count).toBe(1);
      expect(sessionCb).not.toHaveBeenCalled();

      // Session write must only notify session listeners
      await transport.write('same_tab_key', { nested: { count: 2 } }, { storageType: 'session' });
      expect(sessionCb).toHaveBeenCalledTimes(1);
      expect(sessionCb).toHaveBeenCalledWith({ nested: { count: 2 } });
      expect(receivedLocal2).toHaveLength(1);

      // Delete notifies matching area only
      await transport.delete('same_tab_key', { storageType: 'local' });
      expect(receivedLocal2).toEqual([{ nested: { count: 1 } }, undefined]);
      expect(sessionCb).toHaveBeenCalledTimes(1);

      await transport.delete('same_tab_key', { storageType: 'session' });
      expect(sessionCb).toHaveBeenCalledTimes(2);
      expect(sessionCb).toHaveBeenLastCalledWith(undefined);

      unsub1();
      unsubThrow();
      unsub2();
      unsubSession();
    });
  });

  it('should notify same-tab listeners on write and delete in DefaultStorageTransport with storageArea isolation, error isolation, and payload cloning', async () => {
    await TestBed.runInInjectionContext(async () => {
      const transport = new DefaultStorageTransport();
      const receivedLocal1: Array<{ items: number[] } | undefined> = [];
      const receivedLocal2: Array<{ items: number[] } | undefined> = [];
      const throwingCb = vi.fn(() => {
        throw new Error('default listener boom');
      });
      const sessionCb = vi.fn();

      const unsub1 = transport.onChange<{ items: number[] }>(
        'default_same_tab',
        (val) => {
          if (val) {
            val.items.push(999);
          }
          receivedLocal1.push(val);
        },
        { storageType: 'local' },
      );
      const unsubThrow = transport.onChange('default_same_tab', throwingCb, {
        storageType: 'local',
      });
      const unsub2 = transport.onChange<{ items: number[] }>(
        'default_same_tab',
        (val) => receivedLocal2.push(val),
        { storageType: 'local' },
      );
      const unsubSession = transport.onChange('default_same_tab', sessionCb, {
        storageType: 'session',
      });

      await transport.write('default_same_tab', { items: [1, 2] }, { storageType: 'local' });
      expect(throwingCb).toHaveBeenCalledTimes(1);
      expect(receivedLocal2).toEqual([{ items: [1, 2] }]);
      expect(sessionCb).not.toHaveBeenCalled();

      await transport.write('default_same_tab', { items: [3] }, { storageType: 'session' });
      expect(sessionCb).toHaveBeenCalledWith({ items: [3] });
      expect(receivedLocal2).toHaveLength(1);

      await transport.delete('default_same_tab', { storageType: 'local' });
      expect(receivedLocal2).toEqual([{ items: [1, 2] }, undefined]);
      expect(sessionCb).toHaveBeenCalledTimes(1);

      unsub1();
      unsubThrow();
      unsub2();
      unsubSession();
    });
  });

  it('should suppress same-origin local write/delete echoes in WebStorageTransport without JSON.parse while preserving sibling and cross-tab delivery', async () => {
    await TestBed.runInInjectionContext(async () => {
      const transport = new WebStorageTransport();
      const writerCb = vi.fn();

      const unsubWriter = transport.onChange('origin_ws_key', writerCb, {
        storageType: 'local',
        origin: 'store-a',
      });

      const parseSpy = vi.spyOn(JSON, 'parse');
      await transport.write(
        'origin_ws_key',
        { count: 1 },
        { storageType: 'local', origin: 'store-a' },
      );
      expect(writerCb).not.toHaveBeenCalled();
      expect(parseSpy).not.toHaveBeenCalled();

      await transport.delete('origin_ws_key', { storageType: 'local', origin: 'store-a' });
      expect(writerCb).not.toHaveBeenCalled();
      parseSpy.mockRestore();

      const siblingCb = vi.fn();
      const untaggedCb = vi.fn();
      const unsubSibling = transport.onChange('origin_ws_key', siblingCb, {
        storageType: 'local',
        origin: 'store-b',
      });
      const unsubUntagged = transport.onChange('origin_ws_key', untaggedCb, {
        storageType: 'local',
      });

      await transport.write(
        'origin_ws_key',
        { count: 2 },
        { storageType: 'local', origin: 'store-a' },
      );
      expect(writerCb).not.toHaveBeenCalled();
      expect(siblingCb).toHaveBeenCalledWith({ count: 2 });
      expect(untaggedCb).toHaveBeenCalledWith({ count: 2 });

      await transport.delete('origin_ws_key', { storageType: 'local', origin: 'store-a' });
      expect(writerCb).not.toHaveBeenCalled();
      expect(siblingCb).toHaveBeenLastCalledWith(undefined);
      expect(untaggedCb).toHaveBeenLastCalledWith(undefined);

      // Cross-tab StorageEvent must never be suppressed even for tagged listeners
      const storageEvent = Object.assign(new Event('storage'), {
        key: 'origin_ws_key',
        newValue: JSON.stringify({ count: 3 }),
        storageArea: mockLocalStorage,
      });
      mockWindow.dispatchEvent(storageEvent);
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(writerCb).toHaveBeenCalledWith({ count: 3 });

      unsubWriter();
      unsubSibling();
      unsubUntagged();
    });
  });

  it('should suppress same-origin local write/delete echoes in DefaultStorageTransport without JSON.parse', async () => {
    await TestBed.runInInjectionContext(async () => {
      const transport = new DefaultStorageTransport();
      const writerCb = vi.fn();
      const unsubWriter = transport.onChange('origin_default_key', writerCb, {
        storageType: 'local',
        origin: 'store-a',
      });

      const parseSpy = vi.spyOn(JSON, 'parse');
      await transport.write(
        'origin_default_key',
        { count: 1 },
        { storageType: 'local', origin: 'store-a' },
      );
      expect(writerCb).not.toHaveBeenCalled();
      expect(parseSpy).not.toHaveBeenCalled();
      parseSpy.mockRestore();

      const siblingCb = vi.fn();
      const unsubSibling = transport.onChange('origin_default_key', siblingCb, {
        storageType: 'local',
        origin: 'store-b',
      });

      await transport.write(
        'origin_default_key',
        { count: 2 },
        { storageType: 'local', origin: 'store-a' },
      );
      expect(writerCb).not.toHaveBeenCalled();
      expect(siblingCb).toHaveBeenCalledWith({ count: 2 });

      await transport.delete('origin_default_key', { storageType: 'local', origin: 'store-a' });
      expect(writerCb).not.toHaveBeenCalled();
      expect(siblingCb).toHaveBeenLastCalledWith(undefined);

      unsubWriter();
      unsubSibling();
    });
  });

  it('should support readMany, writeMany, deleteMany, clear, keys, values, and entries with area-scoped onChange notifications', async () => {
    await TestBed.runInInjectionContext(async () => {
      const transport = new WebStorageTransport();
      const localCb = vi.fn();
      const sessionCb = vi.fn();
      const unsubLocal = transport.onChange('b1', localCb, { storageType: 'local' });
      const unsubSession = transport.onChange('b1', sessionCb, { storageType: 'session' });

      await transport.writeMany([
        ['b1', { a: 1 }],
        ['b2', { a: 2 }],
      ]);
      expect(localCb).toHaveBeenCalledWith({ a: 1 });
      expect(sessionCb).not.toHaveBeenCalled();

      expect(await transport.readMany<{ a: number }>(['b1', 'missing', 'b2'])).toEqual([
        { a: 1 },
        undefined,
        { a: 2 },
      ]);
      expect(await transport.keys()).toEqual(expect.arrayContaining(['b1', 'b2']));
      expect(await transport.values<{ a: number }>()).toEqual(
        expect.arrayContaining([{ a: 1 }, { a: 2 }]),
      );
      expect(await transport.entries<{ a: number }>()).toEqual(
        expect.arrayContaining([
          ['b1', { a: 1 }],
          ['b2', { a: 2 }],
        ]),
      );

      await transport.deleteMany(['b2']);
      expect(await transport.keys()).toEqual(['b1']);

      await transport.clear();
      expect(await transport.keys()).toEqual([]);
      expect(localCb).toHaveBeenLastCalledWith(undefined);
      expect(sessionCb).not.toHaveBeenCalled();

      unsubLocal();
      unsubSession();
    });
  });

  it('should read entries() concurrently while preserving order and skipping corrupted items', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const asyncCrypto = {
      encrypt: vi.fn(async (plain: string) => `enc:${plain}`),
      decrypt: vi.fn(async (raw: string) => {
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        const delayMs = raw.includes('"id":1') ? 20 : 5;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        inFlight--;
        if (!raw.startsWith('enc:')) {
          throw new Error('corrupt');
        }
        return raw.slice(4);
      }),
    };

    await TestBed.runInInjectionContext(async () => {
      const transport = new WebStorageTransport('secret', undefined, { crypto: asyncCrypto });
      localStore['ns:k1'] = 'enc:{"id":1}';
      localStore['ns:bad'] = 'corrupt';
      localStore['ns:k2'] = 'enc:{"id":2}';
      localStore['ns:k3'] = 'enc:{"id":3}';

      const entries = await transport.entries<{ id: number }>({ encrypt: true, prefix: 'ns' });
      expect(entries).toEqual([
        ['k1', { id: 1 }],
        ['k2', { id: 2 }],
        ['k3', { id: 3 }],
      ]);
      expect(maxInFlight).toBe(4);
    });
  });

  it('should run writeMany() local notifications concurrently across distinct keys while serializing duplicate keys', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const asyncSerializer = {
      name: 'async-ser',
      serialize: vi.fn((data: unknown) => JSON.stringify(data)),
      deserialize: vi.fn(async (text: string) => {
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        const parsed = JSON.parse(text) as { step: string };
        // Give the first duplicate write a longer delay than the second
        const delayMs = parsed.step === 'dup-1' ? 20 : 5;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        inFlight--;
        return parsed;
      }),
    };

    await TestBed.runInInjectionContext(async () => {
      const transport = new WebStorageTransport(undefined, undefined, {
        serializers: [asyncSerializer],
      });
      const dupEvents: Array<{ step: string }> = [];
      const otherEvents: Array<{ step: string }> = [];

      const unsubDup = transport.onChange<{ step: string }>(
        'dup',
        (val) => {
          if (val) dupEvents.push(val);
        },
        { serializer: 'async-ser' },
      );
      const unsubOther = transport.onChange<{ step: string }>(
        'other',
        (val) => {
          if (val) otherEvents.push(val);
        },
        { serializer: 'async-ser' },
      );

      await transport.writeMany(
        [
          ['dup', { step: 'dup-1' }],
          ['other', { step: 'other-1' }],
          ['dup', { step: 'dup-2' }],
        ],
        { serializer: 'async-ser' },
      );

      expect(maxInFlight).toBe(2);
      expect(dupEvents).toEqual([{ step: 'dup-1' }, { step: 'dup-2' }]);
      expect(otherEvents).toEqual([{ step: 'other-1' }]);
      expect(await transport.read('dup', { serializer: 'async-ser' })).toEqual({ step: 'dup-2' });

      unsubDup();
      unsubOther();
    });
  });

  it('should support atomic update() in DefaultStorageTransport across local, session, and memory modes', async () => {
    await TestBed.runInInjectionContext(async () => {
      const transport = new DefaultStorageTransport();
      const localCb = vi.fn();
      const unsub = transport.onChange<number>('default_counter', localCb, {
        storageType: 'local',
        origin: 'listener-1',
      });

      const results = await Promise.all(
        Array.from({ length: 10 }, () =>
          transport.update<number>('default_counter', (n = 0) => n + 1, {
            storageType: 'local',
            origin: 'writer-1',
          }),
        ),
      );

      expect(results).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      expect(await transport.read<number>('default_counter', { storageType: 'local' })).toBe(10);
      expect(localCb).toHaveBeenCalledTimes(10);
      expect(localCb).toHaveBeenLastCalledWith(10);

      // Memory mode
      const memResults = await Promise.all([
        transport.update<number>('mem_counter', (n = 0) => n + 1, { storageType: 'memory' }),
        transport.update<number>('mem_counter', (n = 0) => n + 2, { storageType: 'memory' }),
      ]);
      expect(memResults).toEqual([1, 3]);
      expect(await transport.read<number>('mem_counter', { storageType: 'memory' })).toBe(3);

      // Updater throws -> skips write and rejects
      await expect(
        transport.update<number>(
          'default_counter',
          () => {
            throw new Error('default update failed');
          },
          { storageType: 'local' },
        ),
      ).rejects.toThrow('default update failed');
      expect(await transport.read<number>('default_counter', { storageType: 'local' })).toBe(10);

      unsub();
    });
  });

  it('should support atomic update() in WebStorageTransport for plain JSON, encrypted, and async serializer paths', async () => {
    const asyncCrypto = {
      encrypt: vi.fn(async (plain: string) => {
        await new Promise((resolve) => setTimeout(resolve, 2));
        return `enc:${plain}`;
      }),
      decrypt: vi.fn(async (raw: string) => {
        await new Promise((resolve) => setTimeout(resolve, 2));
        return raw.slice(4);
      }),
    };
    const asyncSerializer = {
      name: 'async-ws',
      serialize: vi.fn(async (data: unknown) => {
        await new Promise((resolve) => setTimeout(resolve, 2));
        return `ser:${JSON.stringify(data)}`;
      }),
      deserialize: vi.fn(async <T>(raw: string) => {
        await new Promise((resolve) => setTimeout(resolve, 2));
        return JSON.parse(raw.slice(4)) as T;
      }),
    };

    await TestBed.runInInjectionContext(async () => {
      const transport = new WebStorageTransport('ws-secret', undefined, {
        crypto: asyncCrypto,
        serializers: [asyncSerializer],
      });

      const listener = vi.fn();
      const unsub = transport.onChange<number>('ws_counter', listener, { storageType: 'local' });

      // Plain JSON concurrent updates
      const plainResults = await Promise.all(
        Array.from({ length: 10 }, () =>
          transport.update<number>('ws_counter', (n = 0) => n + 1, { storageType: 'local' }),
        ),
      );
      expect(plainResults).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      expect(listener).toHaveBeenLastCalledWith(10);

      // Encrypted concurrent updates serialized per key
      const encResults = await Promise.all(
        Array.from({ length: 6 }, () =>
          transport.update<number>('ws_enc_counter', (n = 0) => n + 1, {
            storageType: 'local',
            encrypt: true,
          }),
        ),
      );
      expect(encResults).toEqual([1, 2, 3, 4, 5, 6]);
      expect(await transport.read<number>('ws_enc_counter', { encrypt: true })).toBe(6);

      // Async serializer concurrent updates serialized per key
      const serResults = await Promise.all(
        Array.from({ length: 6 }, () =>
          transport.update<number>('ws_ser_counter', (n = 0) => n + 1, {
            storageType: 'local',
            serializer: 'async-ws',
          }),
        ),
      );
      expect(serResults).toEqual([1, 2, 3, 4, 5, 6]);

      // Throwing updater skips write, releases lock, and rejects
      await expect(
        transport.update<number>(
          'ws_enc_counter',
          () => {
            throw new Error('ws boom');
          },
          { encrypt: true },
        ),
      ).rejects.toThrow('ws boom');
      expect(
        await transport.update<number>('ws_enc_counter', (n = 0) => n + 1, { encrypt: true }),
      ).toBe(7);

      unsub();
    });
  });
});
