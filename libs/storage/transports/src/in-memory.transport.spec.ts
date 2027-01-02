import { describe, it, expect, beforeEach, vi } from 'vitest';
import { InMemoryStorageTransport } from './in-memory.transport';
import { encrypt, decrypt } from '@angular-helpers/storage/worker';

describe('InMemoryStorageTransport', () => {
  let transport: InMemoryStorageTransport;
  const passphrase = 'test-secret-passphrase';
  const cryptoStrategies = { crypto: { encrypt, decrypt } };

  beforeEach(() => {
    transport = new InMemoryStorageTransport(passphrase, undefined, cryptoStrategies);
  });

  it('should write a value and read it back successfully', async () => {
    await transport.write('key1', { name: 'Angular' });
    const result = await transport.read<any>('key1');
    expect(result).toEqual({ name: 'Angular' });
  });

  it('should return undefined when reading non-existing key', async () => {
    const result = await transport.read('non_existing');
    expect(result).toBeUndefined();
  });

  it('should delete a value and verify read returns undefined', async () => {
    await transport.write('key2', 'val2');
    await transport.delete('key2');
    const result = await transport.read('key2');
    expect(result).toBeUndefined();
  });

  it('should ensure data isolation by returning deserialized clones (deep isolation verification)', async () => {
    const original = { list: [1, 2, 3] };
    await transport.write('key3', original);
    const retrieved = await transport.read<any>('key3');
    expect(retrieved).toEqual(original);
    expect(retrieved).not.toBe(original); // Should be a different reference

    retrieved.list.push(4);
    const secondRetrieval = await transport.read<any>('key3');
    expect(secondRetrieval.list).toEqual([1, 2, 3]); // Should not have been mutated
  });

  it('should support encryption and decrypt the underlying data in the internal map', async () => {
    const rawData = { secret: 'super-secret-payload-xyz' };
    await transport.write('secureKey', rawData, { encrypt: true } as any);

    // Verify it is encrypted in the internal store
    const internalMap = transport.getInternalMap();
    const storedString = internalMap.get('secureKey');
    expect(storedString).toBeDefined();
    expect(storedString).not.toContain('super-secret-payload-xyz');

    // Read back and ensure decrypted correctly
    const decrypted = await transport.read<any>('secureKey', { encrypt: true } as any);
    expect(decrypted).toEqual(rawData);
  });

  it('should handle encryption error when passphrase is not provided', async () => {
    const logger = { warn: vi.fn(), error: vi.fn() };
    const noPassTransport = new InMemoryStorageTransport(undefined, logger, cryptoStrategies); // No passphrase
    const consoleSpy = logger.error;

    await noPassTransport.write('encKey', { a: 1 }, { encrypt: true } as any);
    expect(consoleSpy).toHaveBeenCalledWith(
      expect.stringContaining('[InMemoryStorageTransport] Error writing key:'),
      'encKey',
      expect.any(Error),
    );

    // Store encrypted ciphertext manually and try to read
    noPassTransport.getInternalMap().set('readEncKey', 'some-encrypted-string');
    const readRes = await noPassTransport.read('readEncKey', { encrypt: true } as any);
    expect(readRes).toBeUndefined();
    expect(consoleSpy).toHaveBeenCalledWith(
      expect.stringContaining('[InMemoryStorageTransport] Error reading key:'),
      'readEncKey',
      expect.any(Error),
    );

    consoleSpy.mockRestore();
  });

  it('should support subscription events via onChange and unsubscribe function', async () => {
    const callback = vi.fn();
    const unsubscribe = transport.onChange<string>('subKey', callback);

    await transport.write('subKey', 'newData');

    // Allow callbacks to execute asynchronously
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(callback).toHaveBeenCalledWith('newData');

    // Unsubscribe and ensure no further calls
    unsubscribe();
    callback.mockClear();

    await transport.write('subKey', 'newerData');
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(callback).not.toHaveBeenCalled();
  });

  it('should trigger subscription callbacks with undefined when a key is deleted', async () => {
    const callback = vi.fn();
    transport.onChange<any>('subKeyDelete', callback);

    await transport.write('subKeyDelete', 'someData');
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(callback).toHaveBeenCalledWith('someData');
    callback.mockClear();

    await transport.delete('subKeyDelete');
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(callback).toHaveBeenCalledWith(undefined);
  });

  it('should handle multiple listeners on the same key and isolate callback failures', async () => {
    const cb1 = vi.fn().mockImplementation(() => {
      throw new Error('Listener 1 exploded');
    });
    const cb2 = vi.fn();

    const unsub1 = transport.onChange('multiKey', cb1);
    const unsub2 = transport.onChange('multiKey', cb2);

    await transport.write('multiKey', 'val');
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(cb1).toHaveBeenCalledWith('val');
    expect(cb2).toHaveBeenCalledWith('val');

    unsub1();
    unsub2();
  });

  it('should handle delete listener errors gracefully', async () => {
    const cb1 = vi.fn().mockImplementation(() => {
      throw new Error('Delete listener error');
    });
    transport.onChange('delKey', cb1);

    await transport.delete('delKey');
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(cb1).toHaveBeenCalledWith(undefined);
  });

  it.each([1, 3, 5])(
    'should encrypt once and skip decrypt and read on encrypted write with %i listener(s)',
    async (listenerCount) => {
      const encryptSpy = vi.fn(encrypt);
      const decryptSpy = vi.fn(decrypt);
      const spiedTransport = new InMemoryStorageTransport(passphrase, undefined, {
        crypto: { encrypt: encryptSpy, decrypt: decryptSpy },
      });
      const readSpy = vi.spyOn(spiedTransport, 'read');

      const received: Array<{ secret: string; nested: { count: number } }> = [];
      for (let i = 0; i < listenerCount; i++) {
        spiedTransport.onChange<{ secret: string; nested: { count: number } }>('encFanOut', (v) => {
          received.push(v);
        });
      }

      const payload = { secret: 'top-secret', nested: { count: 1 } };
      await spiedTransport.write('encFanOut', payload, { encrypt: true });
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(encryptSpy).toHaveBeenCalledTimes(1);
      expect(decryptSpy).not.toHaveBeenCalled();
      expect(readSpy).not.toHaveBeenCalled();
      expect(received).toHaveLength(listenerCount);
      for (const item of received) {
        expect(item).toEqual(payload);
        expect(item).not.toBe(payload);
      }
    },
  );

  it('should deserialize plaintext only once for 10 listeners with JSON and custom serializer', async () => {
    const jsonParseSpy = vi.spyOn(JSON, 'parse');
    const jsonReceived: Array<{ items: number[] }> = [];
    for (let i = 0; i < 10; i++) {
      transport.onChange<{ items: number[] }>('tenListenersJson', (val) => {
        jsonReceived.push(val);
      });
    }

    await transport.write('tenListenersJson', { items: [1, 2, 3] });
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(jsonParseSpy).toHaveBeenCalledTimes(1);
    expect(jsonReceived).toHaveLength(10);
    jsonParseSpy.mockRestore();

    const toonDeserialize = vi.fn((text: string) => JSON.parse(text));
    const toonSerialize = vi.fn((data: unknown) => JSON.stringify(data));
    const toonTransport = new InMemoryStorageTransport(passphrase, undefined, {
      serializers: [{ name: 'toon', serialize: toonSerialize, deserialize: toonDeserialize }],
    });
    const toonReceived: Array<{ items: number[] }> = [];
    for (let i = 0; i < 10; i++) {
      toonTransport.onChange<{ items: number[] }>('tenListenersToon', (val) => {
        toonReceived.push(val);
      });
    }

    await toonTransport.write('tenListenersToon', { items: [4, 5, 6] }, { serializer: 'toon' });
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(toonSerialize).toHaveBeenCalledTimes(1);
    expect(toonDeserialize).toHaveBeenCalledTimes(1);
    expect(toonReceived).toHaveLength(10);
  });

  it('should not perform an extra structuredClone when only one listener is registered', async () => {
    const cloneSpy = vi.spyOn(globalThis, 'structuredClone');
    const received: Array<{ a: number }> = [];

    transport.onChange<{ a: number }>('singleListenerKey', (val) => {
      received.push(val);
    });

    const original = { a: 42 };
    await transport.write('singleListenerKey', original);
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(cloneSpy).not.toHaveBeenCalled();
    expect(received).toEqual([{ a: 42 }]);
    expect(received[0]).not.toBe(original);
    cloneSpy.mockRestore();
  });

  it('should deeply isolate objects across multiple listeners, caller input, and later reads', async () => {
    const original = { nested: { items: [1, 2] } };
    const received1: Array<{ nested: { items: number[] } }> = [];
    const received2: Array<{ nested: { items: number[] } }> = [];
    const received3: Array<{ nested: { items: number[] } }> = [];

    transport.onChange<{ nested: { items: number[] } }>('isolatedKey', (val) => {
      val.nested.items.push(99);
      received1.push(val);
    });
    transport.onChange<{ nested: { items: number[] } }>('isolatedKey', (val) => {
      val.nested.items.push(100);
      received2.push(val);
    });
    transport.onChange<{ nested: { items: number[] } }>('isolatedKey', (val) => {
      received3.push(val);
    });

    await transport.write('isolatedKey', original);
    // Mutating caller object immediately after write must not affect listeners or store
    original.nested.items.push(777);
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(received1[0].nested.items).toEqual([1, 2, 99]);
    expect(received2[0].nested.items).toEqual([1, 2, 100]);
    expect(received3[0].nested.items).toEqual([1, 2]);

    const stored = await transport.read<{ nested: { items: number[] } }>('isolatedKey');
    expect(stored).toEqual({ nested: { items: [1, 2] } });
  });

  it('should preserve __proto__ own properties safely across multiple listeners', async () => {
    const received: Array<Record<string, unknown>> = [];
    transport.onChange<Record<string, unknown>>('protoKey', (val) => received.push(val));
    transport.onChange<Record<string, unknown>>('protoKey', (val) => received.push(val));

    const payload = JSON.parse('{"__proto__":{"polluted":true},"safe":1}') as Record<
      string,
      unknown
    >;
    await transport.write('protoKey', payload);
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(received).toHaveLength(2);
    expect(Object.prototype.hasOwnProperty.call(received[0], '__proto__')).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(received[1], '__proto__')).toBe(true);
    expect((received[0] as { polluted?: boolean }).polluted).toBeUndefined();
    expect(received[0]['safe']).toBe(1);
    expect(received[0]).not.toBe(received[1]);
  });

  it('should not invoke listeners when deserialized value or serialized plaintext is undefined', async () => {
    const jsonCallback = vi.fn();
    transport.onChange('undefJsonKey', jsonCallback);

    await transport.write('undefJsonKey', undefined);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(jsonCallback).not.toHaveBeenCalled();

    const customTransport = new InMemoryStorageTransport(passphrase, undefined, {
      serializers: [
        {
          name: 'toon',
          serialize: () => 'serialized-undef',
          deserialize: () => undefined as never,
        },
      ],
    });
    const toonCallback = vi.fn();
    customTransport.onChange('undefToonKey', toonCallback);

    await customTransport.write('undefToonKey', { value: 1 }, { serializer: 'toon' });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(toonCallback).not.toHaveBeenCalled();
  });

  it('should fall back to deserializeWithStrategies when structuredClone fails on custom serializer output', async () => {
    const deserialize = vi.fn((text: string) => {
      const parsed = JSON.parse(text) as { count: number };
      return {
        count: parsed.count,
        // Functions cannot be cloned by structuredClone
        compute: () => parsed.count * 2,
      };
    });
    const customTransport = new InMemoryStorageTransport(passphrase, undefined, {
      serializers: [
        {
          name: 'toon',
          serialize: (data) => JSON.stringify(data),
          deserialize,
        },
      ],
    });

    const received: Array<{ count: number; compute: () => number }> = [];
    customTransport.onChange<{ count: number; compute: () => number }>('fallbackKey', (val) => {
      val.count += 10;
      received.push(val);
    });
    customTransport.onChange<{ count: number; compute: () => number }>('fallbackKey', (val) => {
      received.push(val);
    });

    await customTransport.write('fallbackKey', { count: 5 }, { serializer: 'toon' });
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(received).toHaveLength(2);
    expect(received[0]).not.toBe(received[1]);
    expect(received[0].count).toBe(15);
    expect(received[1].count).toBe(5);
    expect(received[1].compute()).toBe(10);
    // 1 initial deserialize + 1 fallback deserialize for the first listener
    expect(deserialize).toHaveBeenCalledTimes(2);
  });

  it('should not reject write or block subsequent listeners when a listener throws synchronously or asynchronously', async () => {
    const syncThrow = vi.fn(() => {
      throw new Error('Sync failure');
    });
    const asyncThrow = vi.fn(async () => {
      throw new Error('Async failure');
    });
    const healthy = vi.fn();

    transport.onChange('errorIsolationKey', syncThrow);
    transport.onChange('errorIsolationKey', asyncThrow);
    transport.onChange('errorIsolationKey', healthy);

    await expect(transport.write('errorIsolationKey', { ok: true })).resolves.toBeUndefined();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(syncThrow).toHaveBeenCalledWith({ ok: true });
    expect(asyncThrow).toHaveBeenCalledWith({ ok: true });
    expect(healthy).toHaveBeenCalledWith({ ok: true });
  });

  it('should suppress same-origin local write/delete echoes without deserializing while notifying sibling and untagged listeners', async () => {
    const writerCb = vi.fn();
    const unsubWriter = transport.onChange('memOriginKey', writerCb, { origin: 'store-a' });

    const parseSpy = vi.spyOn(JSON, 'parse');
    await transport.write('memOriginKey', { count: 1 }, { origin: 'store-a' });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(writerCb).not.toHaveBeenCalled();
    expect(parseSpy).not.toHaveBeenCalled();
    parseSpy.mockRestore();

    const siblingCb = vi.fn();
    const untaggedCb = vi.fn();
    const unsubSibling = transport.onChange('memOriginKey', siblingCb, { origin: 'store-b' });
    const unsubUntagged = transport.onChange('memOriginKey', untaggedCb);

    await transport.write('memOriginKey', { count: 2 }, { origin: 'store-a' });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(writerCb).not.toHaveBeenCalled();
    expect(siblingCb).toHaveBeenCalledWith({ count: 2 });
    expect(untaggedCb).toHaveBeenCalledWith({ count: 2 });

    await transport.delete('memOriginKey', { origin: 'store-a' });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(writerCb).not.toHaveBeenCalled();
    expect(siblingCb).toHaveBeenLastCalledWith(undefined);
    expect(untaggedCb).toHaveBeenLastCalledWith(undefined);

    unsubWriter();
    unsubSibling();
    unsubUntagged();
  });

  it('should support readMany, writeMany, deleteMany, clear, keys, values, and entries with onChange notifications', async () => {
    const transport = new InMemoryStorageTransport();
    const cb1 = vi.fn();
    const cb2 = vi.fn();
    const unsub1 = transport.onChange('k1', cb1);
    const unsub2 = transport.onChange('k2', cb2, { origin: 'writer-1' });

    await transport.writeMany([
      ['k1', { a: 1 }],
      ['k2', { a: 2 }],
    ]);
    await Promise.resolve();

    expect(cb1).toHaveBeenCalledWith({ a: 1 });
    expect(cb2).toHaveBeenCalledWith({ a: 2 });

    expect(await transport.readMany<{ a: number }>(['k1', 'missing', 'k2'])).toEqual([
      { a: 1 },
      undefined,
      { a: 2 },
    ]);
    expect(await transport.keys()).toEqual(['k1', 'k2']);
    expect(await transport.values<{ a: number }>()).toEqual([{ a: 1 }, { a: 2 }]);
    expect(await transport.entries<{ a: number }>()).toEqual([
      ['k1', { a: 1 }],
      ['k2', { a: 2 }],
    ]);

    await transport.deleteMany(['k2']);
    await Promise.resolve();
    expect(await transport.keys()).toEqual(['k1']);
    expect(cb2).toHaveBeenLastCalledWith(undefined);

    await transport.clear({ origin: 'writer-1' });
    await Promise.resolve();
    expect(await transport.keys()).toEqual([]);
    expect(cb1).toHaveBeenLastCalledWith(undefined);
    // cb2 has origin 'writer-1' so clear with matching origin skips it
    expect(cb2).toHaveBeenCalledTimes(2);

    unsub1();
    unsub2();
  });

  it('should execute entries(), writeMany(), and deleteMany() concurrently while preserving duplicate-key write order', async () => {
    let encryptInFlight = 0;
    let maxEncryptInFlight = 0;
    let decryptInFlight = 0;
    let maxDecryptInFlight = 0;
    const asyncCrypto = {
      encrypt: vi.fn(async (plain: string) => {
        encryptInFlight++;
        maxEncryptInFlight = Math.max(maxEncryptInFlight, encryptInFlight);
        // Make first write for duplicate key slower than second write
        const delayMs = plain.includes('"v":1') ? 20 : 5;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        encryptInFlight--;
        return `enc:${plain}`;
      }),
      decrypt: vi.fn(async (raw: string) => {
        decryptInFlight++;
        maxDecryptInFlight = Math.max(maxDecryptInFlight, decryptInFlight);
        // Make the first stored key ('k2') resolve slowest to verify order preservation
        const delayMs = raw.includes('"v":20') ? 20 : 5;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        decryptInFlight--;
        if (!raw.startsWith('enc:')) {
          throw new Error('corrupt');
        }
        return raw.slice(4);
      }),
    };

    const mem = new InMemoryStorageTransport('secret', undefined, { crypto: asyncCrypto });

    await mem.writeMany(
      [
        ['dup', { v: 1 }],
        ['k2', { v: 20 }],
        ['k3', { v: 30 }],
        ['dup', { v: 2 }],
      ],
      { encrypt: true },
    );

    // Three distinct keys should run concurrently while 'dup' serializes v:1 before v:2
    expect(maxEncryptInFlight).toBe(3);
    expect(await mem.read('dup', { encrypt: true })).toEqual({ v: 2 });

    // Inject a corrupted entry to verify entries() skips it while preserving store key order
    const expectedOrder = await mem.keys();
    mem.getInternalMap().set('bad', 'not-encrypted');

    decryptInFlight = 0;
    maxDecryptInFlight = 0;
    const entries = await mem.entries<{ v: number }>({ encrypt: true });
    expect(entries.map(([k]) => k)).toEqual(expectedOrder);
    expect(Object.fromEntries(entries)).toEqual({
      dup: { v: 2 },
      k2: { v: 20 },
      k3: { v: 30 },
    });
    expect(maxDecryptInFlight).toBe(4);

    // Verify deleteMany() dispatches deletes concurrently
    let deleteInFlight = 0;
    let maxDeleteInFlight = 0;
    const origDelete = mem.delete.bind(mem);
    vi.spyOn(mem, 'delete').mockImplementation(async (key, opts) => {
      deleteInFlight++;
      maxDeleteInFlight = Math.max(maxDeleteInFlight, deleteInFlight);
      await new Promise((resolve) => setTimeout(resolve, 10));
      deleteInFlight--;
      return origDelete(key, opts);
    });

    await mem.deleteMany(['dup', 'k2', 'k3']);
    expect(maxDeleteInFlight).toBe(3);
    expect(await mem.keys()).toEqual(['bad']);
  });

  it('should support atomic update() for plain JSON and serialized async crypto/serializer paths', async () => {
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
    const mem = new InMemoryStorageTransport('mem-secret', undefined, { crypto: asyncCrypto });
    const listener = vi.fn();
    const unsub = mem.onChange<number>('hits', listener);

    const plainResults = await Promise.all(
      Array.from({ length: 10 }, () => mem.update<number>('hits', (n = 0) => n + 1)),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(plainResults).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(listener).toHaveBeenLastCalledWith(10);

    const encResults = await Promise.all(
      Array.from({ length: 8 }, () =>
        mem.update<number>('enc-hits', (n = 0) => n + 1, { encrypt: true }),
      ),
    );
    expect(encResults).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(await mem.read<number>('enc-hits', { encrypt: true })).toBe(8);

    await expect(
      mem.update<number>(
        'enc-hits',
        () => {
          throw new Error('mem boom');
        },
        { encrypt: true },
      ),
    ).rejects.toThrow('mem boom');
    expect(await mem.update<number>('enc-hits', (n = 0) => n + 1, { encrypt: true })).toBe(9);

    unsub();
  });
});
