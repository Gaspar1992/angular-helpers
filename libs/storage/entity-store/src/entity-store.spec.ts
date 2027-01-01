import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  computed,
  createEnvironmentInjector,
  EnvironmentInjector,
  PLATFORM_ID,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EntityStore, injectEntityStore } from './entity-store';
import {
  DefaultStorageTransport,
  STORAGE_LOGGER,
  STORAGE_TRANSPORT,
  type StorageSerializer,
} from '@angular-helpers/storage';
import { InMemoryStorageTransport, WebStorageTransport } from '@angular-helpers/storage/transports';
import type { StorageTransport } from '@angular-helpers/storage/worker';

interface User {
  id: string;
  name: string;
  age: number;
}

describe('EntityStore', () => {
  it('should support basic read and write operations', () => {
    const store = new EntityStore<string, User>({ idKey: 'id' });

    store.setOne({ id: '1', name: 'Alice', age: 25 });

    expect(store.size()).toBe(1);
    expect(store.ids()).toEqual(['1']);
    expect(store.list()).toEqual([{ id: '1', name: 'Alice', age: 25 }]);
  });

  it('should support custom function as idKey resolver', () => {
    interface CustomItem {
      uuid: number;
      label: string;
    }

    const store = new EntityStore<number, CustomItem>({
      idKey: (item) => item.uuid,
    });

    store.setOne({ uuid: 42, label: 'Answer' });
    expect(store.ids()).toEqual([42]);
    expect(store.entities().get(42)).toEqual({ uuid: 42, label: 'Answer' });
  });

  it('should freeze the entity when writing (Write-Once, Freeze-Once)', () => {
    const store = new EntityStore<string, User>({ idKey: 'id' });
    const user: User = { id: '1', name: 'Alice', age: 25 };

    store.setOne(user);

    const storedUser = store.entities().get('1');
    expect(storedUser).toBeDefined();
    expect(Object.isFrozen(storedUser)).toBe(true);

    // Attempting to mutate a property of the frozen object should throw in strict mode
    expect(() => {
      (storedUser as any).age = 26;
    }).toThrow();
  });

  it('should support reactive deletes and clears', () => {
    const store = new EntityStore<string, User>({ idKey: 'id' });

    store.setMany([
      { id: '1', name: 'Alice', age: 25 },
      { id: '2', name: 'Bob', age: 30 },
    ]);

    expect(store.size()).toBe(2);

    store.deleteOne('1');
    expect(store.size()).toBe(1);
    expect(store.entities().has('1')).toBe(false);
    expect(store.entities().has('2')).toBe(true);

    store.clear();
    expect(store.size()).toBe(0);
    expect(store.list()).toEqual([]);
  });

  it('should early return when deleting non-existent id', () => {
    const store = new EntityStore<string, User>({ idKey: 'id' });
    store.setOne({ id: '1', name: 'Alice', age: 25 });

    store.deleteOne('non-existent');
    expect(store.size()).toBe(1);
  });

  it('should clean up internal signals when entities are deleted to prevent memory leaks', () => {
    const store = new EntityStore<string, User>({ idKey: 'id' });
    const signalsMap = (store as any)._entitySignals as Map<string, any>;

    store.setOne({ id: '1', name: 'Alice', age: 25 });
    store.entitySignal('1');
    expect(signalsMap.size).toBe(1);

    store.deleteOne('1');
    expect(signalsMap.size).toBe(0);

    store.setMany([
      { id: '1', name: 'Alice', age: 25 },
      { id: '2', name: 'Bob', age: 30 },
    ]);
    store.entitySignal('1');
    store.entitySignal('2');
    expect(signalsMap.size).toBe(2);

    store.clear();
    expect(signalsMap.size).toBe(0);
  });

  it('should support function-based updates (update) and ignore non-existent ids', () => {
    const store = new EntityStore<string, User>({ idKey: 'id' });
    store.setOne({ id: '1', name: 'Alice', age: 25 });

    store.update('1', (user) => ({ ...user, age: user.age + 1 }));
    expect(store.entities().get('1')?.age).toBe(26);
    expect(Object.isFrozen(store.entities().get('1'))).toBe(true);

    // Non-existent id update
    store.update('999', (user) => ({ ...user, age: 99 }));
    expect(store.entities().has('999')).toBe(false);
  });

  it('should support partial patches (patch) and ignore non-existent ids', () => {
    const store = new EntityStore<string, User>({ idKey: 'id' });
    store.setOne({ id: '1', name: 'Alice', age: 25 });

    store.patch('1', { age: 30 });
    expect(store.entities().get('1')).toEqual({ id: '1', name: 'Alice', age: 30 });

    // Non-existent id patch
    store.patch('999', { age: 50 });
    expect(store.entities().has('999')).toBe(false);
  });

  it('should update pre-existing granular signal when entity is added later', () => {
    const store = new EntityStore<string, User>({ idKey: 'id' });
    const sig = store.entitySignal('1');

    expect(sig()).toBeUndefined();

    store.setOne({ id: '1', name: 'Alice', age: 25 });
    expect(sig()).toEqual({ id: '1', name: 'Alice', age: 25 });
  });

  it('should ensure surgical granular reactivity via entitySignal', () => {
    const store = new EntityStore<string, User>({ idKey: 'id' });

    store.setMany([
      { id: 'A', name: 'Alice', age: 25 },
      { id: 'B', name: 'Bob', age: 30 },
    ]);

    const sigB = store.entitySignal('B');
    let evaluations = 0;

    // Create a computed that only depends on B's granular signal
    const computedB = computed(() => {
      evaluations++;
      return sigB();
    });

    // 1. Initial read of computed (subscribes)
    expect(computedB()).toEqual({ id: 'B', name: 'Bob', age: 30 });
    expect(evaluations).toBe(1);

    // 2. Modify entity A
    store.setOne({ id: 'A', name: 'Alice Mutated', age: 26 });

    // 3. Read again - computedB should NOT have re-evaluated because B didn't change!
    expect(computedB()).toEqual({ id: 'B', name: 'Bob', age: 30 });
    expect(evaluations).toBe(1); // Still 1!

    // 4. Modify entity B
    store.setOne({ id: 'B', name: 'Bob Mutated', age: 31 });

    // 5. Read again - now it should have run again
    expect(computedB()).toEqual({ id: 'B', name: 'Bob Mutated', age: 31 });
    expect(evaluations).toBe(2); // Updated!
  });

  it('should trigger zero recomputations on unrelated writes after deleteOne and clear', () => {
    const store = new EntityStore<string, User>({ idKey: 'id' });
    store.setMany([
      { id: 'u1', name: 'Alice', age: 25 },
      { id: 'u2', name: 'Bob', age: 30 },
    ]);

    const sigU1 = store.entitySignal('u1');
    let evaluations = 0;
    const derivedU1 = computed(() => {
      evaluations++;
      return sigU1();
    });

    expect(derivedU1()).toEqual({ id: 'u1', name: 'Alice', age: 25 });
    expect(evaluations).toBe(1);

    // Delete u1 -> transitions to undefined
    store.deleteOne('u1');
    expect(derivedU1()).toBeUndefined();
    expect(evaluations).toBe(2);

    // Unrelated writes after deleteOne must NOT trigger recomputation
    store.setOne({ id: 'u3', name: 'Charlie', age: 35 });
    store.patch('u2', { age: 31 });
    expect(derivedU1()).toBeUndefined();
    expect(evaluations).toBe(2);

    // Re-adding u1 promotes detached WeakRef signal and updates reactively
    store.setOne({ id: 'u1', name: 'Alice Returns', age: 26 });
    expect(derivedU1()).toEqual({ id: 'u1', name: 'Alice Returns', age: 26 });
    expect(Object.isFrozen(derivedU1())).toBe(true);
    expect(evaluations).toBe(3);

    // Clear store -> transitions to undefined
    store.clear();
    expect(derivedU1()).toBeUndefined();
    expect(evaluations).toBe(4);

    // Unrelated writes after clear must NOT trigger recomputation
    store.setOne({ id: 'u4', name: 'Dana', age: 40 });
    store.patch('u4', { age: 41 });
    expect(derivedU1()).toBeUndefined();
    expect(evaluations).toBe(4);

    // Re-adding u1 via setMany after clear updates reactively
    store.setMany([{ id: 'u1', name: 'Alice Again', age: 27 }]);
    expect(derivedU1()).toEqual({ id: 'u1', name: 'Alice Again', age: 27 });
    expect(evaluations).toBe(5);
  });

  it('should preserve point-in-time snapshot immutability for retained entities() references', () => {
    const store = new EntityStore<string, User>({ idKey: 'id' });
    store.setMany([
      { id: '1', name: 'Alice', age: 25 },
      { id: '2', name: 'Bob', age: 30 },
    ]);

    const snapshot = store.entities();
    expect(snapshot.size).toBe(2);
    expect(snapshot.get('1')).toEqual({ id: '1', name: 'Alice', age: 25 });
    expect(snapshot.get('2')).toEqual({ id: '2', name: 'Bob', age: 30 });

    // Mutate store via setOne, patch, and deleteOne
    store.setOne({ id: '3', name: 'Charlie', age: 35 });
    store.patch('1', { age: 99 });
    store.deleteOne('2');

    // Previously retained snapshot must remain completely unchanged
    expect(snapshot.size).toBe(2);
    expect(snapshot.get('1')).toEqual({ id: '1', name: 'Alice', age: 25 });
    expect(snapshot.get('2')).toEqual({ id: '2', name: 'Bob', age: 30 });
    expect(snapshot.has('3')).toBe(false);

    // Current entities() reflects the latest state and preserves insertion order
    const latest = store.entities();
    expect(latest.size).toBe(2);
    expect(latest.get('1')).toEqual({ id: '1', name: 'Alice', age: 99 });
    expect(latest.has('2')).toBe(false);
    expect(latest.get('3')).toEqual({ id: '3', name: 'Charlie', age: 35 });
    expect(store.ids()).toEqual(['1', '3']);
    expect(store.list()).toEqual([
      { id: '1', name: 'Alice', age: 99 },
      { id: '3', name: 'Charlie', age: 35 },
    ]);
  });

  describe('Persistence & Schema Drift', () => {
    let mockTransport: StorageTransport;

    beforeEach(() => {
      mockTransport = {
        read: vi.fn().mockResolvedValue([]),
        write: vi.fn().mockResolvedValue(undefined),
        delete: vi.fn().mockResolvedValue(undefined),
      };
    });

    it('should restore persisted entities on init and debounce write persistence on modifications', async () => {
      const persistedUsers: User[] = [
        { id: '1', name: 'Alice', age: 25 },
        { id: '2', name: 'Bob', age: 30 },
      ];
      mockTransport.read = vi.fn().mockResolvedValue(persistedUsers);

      await TestBed.runInInjectionContext(async () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
          providers: [{ provide: STORAGE_TRANSPORT, useValue: mockTransport }],
        });

        const store = TestBed.runInInjectionContext(
          () =>
            new EntityStore<string, User>({
              idKey: 'id',
              persistKey: 'users_store',
              storageOptions: { storageType: 'local', serializer: 'json' },
            }),
        );

        // Wait for restore promise microtask
        await new Promise((resolve) => setTimeout(resolve, 10));

        expect(store.size()).toBe(2);
        expect(store.list()).toEqual(persistedUsers);

        // Perform multiple writes
        store.setOne({ id: '3', name: 'Charlie', age: 35 });
        store.patch('1', { age: 26 });

        // Wait for microtask debounced write
        await new Promise((resolve) => setTimeout(resolve, 10));

        expect(mockTransport.write).toHaveBeenCalledWith(
          'users_store',
          expect.arrayContaining([
            expect.objectContaining({ id: '1', age: 26 }),
            expect.objectContaining({ id: '2', age: 30 }),
            expect.objectContaining({ id: '3', age: 35 }),
          ]),
          expect.any(Object),
        );
      });
    });

    it('should filter out invalid items on schema drift during restore and trigger auto-repair', async () => {
      const mixedData = [
        { id: '1', name: 'Valid User', age: 20 },
        { id: '2', corrupted: true }, // Invalid
      ];
      mockTransport.read = vi.fn().mockResolvedValue(mixedData);

      await TestBed.runInInjectionContext(async () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
          providers: [{ provide: STORAGE_TRANSPORT, useValue: mockTransport }],
        });
        const consoleWarnSpy = vi
          .spyOn(TestBed.inject(STORAGE_LOGGER), 'warn')
          .mockImplementation(() => {});

        const store = TestBed.runInInjectionContext(
          () =>
            new EntityStore<string, User>({
              idKey: 'id',
              persistKey: 'users_store_drift',
              storageOptions: {
                storageType: 'local',
                serializer: 'json',
                validator: (item: any): item is User =>
                  typeof item?.id === 'string' && typeof item?.name === 'string',
              },
            }),
        );

        await new Promise((resolve) => setTimeout(resolve, 20));

        expect(consoleWarnSpy).toHaveBeenCalledWith(
          expect.stringContaining(
            '[EntityStore] Schema drift detected for item in store: users_store_drift',
          ),
        );
        expect(store.size()).toBe(1);
        expect(store.list()).toEqual([{ id: '1', name: 'Valid User', age: 20 }]);

        // Should have triggered auto-repair persistence with only the valid item
        expect(mockTransport.write).toHaveBeenCalledWith(
          'users_store_drift',
          [{ id: '1', name: 'Valid User', age: 20 }],
          expect.any(Object),
        );
        consoleWarnSpy.mockRestore();
      });
    });

    it('should handle persistence read error gracefully', async () => {
      mockTransport.read = vi.fn().mockRejectedValue(new Error('Storage disk unreadable'));

      await TestBed.runInInjectionContext(async () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
          providers: [{ provide: STORAGE_TRANSPORT, useValue: mockTransport }],
        });
        const consoleErrorSpy = vi
          .spyOn(TestBed.inject(STORAGE_LOGGER), 'error')
          .mockImplementation(() => {});

        const store = TestBed.runInInjectionContext(
          () =>
            new EntityStore<string, User>({
              idKey: 'id',
              persistKey: 'err_store',
            }),
        );

        await new Promise((resolve) => setTimeout(resolve, 10));
        expect(store.size()).toBe(0);
        expect(consoleErrorSpy).toHaveBeenCalledWith(
          expect.stringContaining('[EntityStore] Error loading persisted entities:'),
          expect.any(Error),
        );
        consoleErrorSpy.mockRestore();
      });
    });

    it('should handle persistence write error gracefully', async () => {
      mockTransport.write = vi.fn().mockRejectedValue(new Error('Storage disk write failed'));

      await TestBed.runInInjectionContext(async () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
          providers: [{ provide: STORAGE_TRANSPORT, useValue: mockTransport }],
        });
        const consoleErrorSpy = vi
          .spyOn(TestBed.inject(STORAGE_LOGGER), 'error')
          .mockImplementation(() => {});

        const store = TestBed.runInInjectionContext(
          () =>
            new EntityStore<string, User>({
              idKey: 'id',
              persistKey: 'write_err_store',
            }),
        );

        // Wait for initial restore to finish
        await new Promise((resolve) => setTimeout(resolve, 10));

        store.setOne({ id: '1', name: 'Test', age: 10 });
        await new Promise((resolve) => setTimeout(resolve, 10));

        expect(consoleErrorSpy).toHaveBeenCalledWith(
          expect.stringContaining('[EntityStore] Error saving persisted entities:'),
          expect.any(Error),
        );
        consoleErrorSpy.mockRestore();
      });
    });
  });
});

describe('injectEntityStore', () => {
  it('should throw an error when called outside of an injection context', () => {
    expect(() => injectEntityStore({ idKey: 'id' })).toThrow(/injectEntityStore/);
  });

  it('should instantiate EntityStore successfully inside injection context', () => {
    TestBed.runInInjectionContext(() => {
      const store = injectEntityStore<string, User>({ idKey: 'id' });
      expect(store).toBeInstanceOf(EntityStore);
    });
  });

  it('should support creating a store outside injection context via { injector } option', async () => {
    const mockTransport: StorageTransport = {
      read: vi.fn().mockResolvedValue([{ id: '1', name: 'Injected', age: 40 }]),
      write: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(undefined),
    };

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector(
      [{ provide: STORAGE_TRANSPORT, useValue: mockTransport }],
      parentInjector,
    );

    const store = injectEntityStore<string, User>(
      { idKey: 'id', persistKey: 'injector_store' },
      { injector: childInjector },
    );

    expect(store).toBeInstanceOf(EntityStore);
    expect(store.isLoading()).toBe(true);
    expect(store.isHydrated()).toBe(false);

    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(store.isLoading()).toBe(false);
    expect(store.isHydrated()).toBe(true);
    expect(store.get('1')).toEqual({ id: '1', name: 'Injected', age: 40 });

    // Destroying the provided injector should cancel pending microtask writes
    store.setOne({ id: '2', name: 'Pending', age: 20 });
    childInjector.destroy();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(mockTransport.write).not.toHaveBeenCalled();
  });
});

describe('EntityStore Hardening & Ergonomics', () => {
  const createDeferred = <T>() => {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };

  describe('Status & Error Signals', () => {
    it('should expose hydrated=true, loading=false, error=null for non-persisted store', () => {
      const store = new EntityStore<string, User>({ idKey: 'id' });
      expect(store.isHydrated()).toBe(true);
      expect(store.isLoading()).toBe(false);
      expect(store.error()).toBeNull();
    });

    it('should track isLoading and isHydrated during async hydration', async () => {
      const deferred = createDeferred<User[]>();
      const mockTransport: StorageTransport = {
        read: vi.fn().mockReturnValue(deferred.promise),
        write: vi.fn().mockResolvedValue(undefined),
        delete: vi.fn().mockResolvedValue(undefined),
      };

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: STORAGE_TRANSPORT, useValue: mockTransport }],
      });

      const store = TestBed.runInInjectionContext(
        () =>
          new EntityStore<string, User>({
            idKey: 'id',
            persistKey: 'status_store',
          }),
      );

      expect(store.isLoading()).toBe(true);
      expect(store.isHydrated()).toBe(false);
      expect(store.error()).toBeNull();

      deferred.resolve([{ id: '1', name: 'Alice', age: 25 }]);
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(store.isLoading()).toBe(false);
      expect(store.isHydrated()).toBe(true);
      expect(store.error()).toBeNull();
      expect(store.size()).toBe(1);
    });

    it('should expose read/write errors as Error instances and clear error on next success', async () => {
      const mockTransport: StorageTransport = {
        read: vi.fn().mockRejectedValue('disk-unreadable'),
        write: vi.fn().mockRejectedValueOnce('quota-exceeded').mockResolvedValueOnce(undefined),
        delete: vi.fn().mockResolvedValue(undefined),
      };

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: STORAGE_TRANSPORT, useValue: mockTransport }],
      });
      const errorSpy = vi
        .spyOn(TestBed.inject(STORAGE_LOGGER), 'error')
        .mockImplementation(() => {});

      const store = TestBed.runInInjectionContext(
        () =>
          new EntityStore<string, User>({
            idKey: 'id',
            persistKey: 'error_lifecycle_store',
          }),
      );

      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(store.isLoading()).toBe(false);
      expect(store.isHydrated()).toBe(true);
      expect(store.error()).toBeInstanceOf(Error);
      expect(store.error()?.message).toBe('disk-unreadable');

      // First write fails with non-Error rejection
      store.setOne({ id: '1', name: 'Alice', age: 25 });
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(store.error()).toBeInstanceOf(Error);
      expect(store.error()?.message).toBe('quota-exceeded');

      // Next write succeeds -> clears error
      store.patch('1', { age: 26 });
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(store.error()).toBeNull();
      errorSpy.mockRestore();
    });
  });

  describe('Hydration Race Protection', () => {
    it('should preserve setOne, patch, update, and deleteOne made during pending hydration and persist merged state', async () => {
      const deferred = createDeferred<User[]>();
      const mockTransport: StorageTransport = {
        read: vi.fn().mockReturnValue(deferred.promise),
        write: vi.fn().mockResolvedValue(undefined),
        delete: vi.fn().mockResolvedValue(undefined),
      };

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: STORAGE_TRANSPORT, useValue: mockTransport }],
      });

      const store = TestBed.runInInjectionContext(
        () =>
          new EntityStore<string, User>({
            idKey: 'id',
            persistKey: 'race_merge_store',
          }),
      );

      // Early mutations while hydration is still pending
      store.setOne({ id: '1', name: 'Alice Fresh', age: 29 });
      store.patch('1', { age: 30 });
      store.setMany([{ id: '4', name: 'Dana', age: 40 }]);
      store.update('4', (u) => ({ ...u, age: 41 }));
      store.deleteOne('2'); // Not yet in _rawMap, exists only in storage!

      expect(mockTransport.write).not.toHaveBeenCalled();

      // Hydrate with stale '1', deleted '2', and untouched '3'
      deferred.resolve([
        { id: '1', name: 'Alice Stale', age: 20 },
        { id: '2', name: 'Bob Deleted', age: 30 },
        { id: '3', name: 'Charlie Untouched', age: 35 },
      ]);
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(store.isHydrated()).toBe(true);
      expect(store.has('2')).toBe(false);
      expect(store.get('1')).toEqual({ id: '1', name: 'Alice Fresh', age: 30 });
      expect(store.get('3')).toEqual({ id: '3', name: 'Charlie Untouched', age: 35 });
      expect(store.get('4')).toEqual({ id: '4', name: 'Dana', age: 41 });
      expect(store.size()).toBe(3);

      // Merged state should have been flushed to storage once
      expect(mockTransport.write).toHaveBeenCalledTimes(1);
      expect(mockTransport.write).toHaveBeenCalledWith(
        'race_merge_store',
        expect.arrayContaining([
          { id: '1', name: 'Alice Fresh', age: 30 },
          { id: '3', name: 'Charlie Untouched', age: 35 },
          { id: '4', name: 'Dana', age: 41 },
        ]),
        { origin: expect.any(String) },
      );
    });

    it('should preserve clear() and subsequent writes made during pending hydration', async () => {
      const deferred = createDeferred<User[]>();
      const mockTransport: StorageTransport = {
        read: vi.fn().mockReturnValue(deferred.promise),
        write: vi.fn().mockResolvedValue(undefined),
        delete: vi.fn().mockResolvedValue(undefined),
      };

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: STORAGE_TRANSPORT, useValue: mockTransport }],
      });

      const store = TestBed.runInInjectionContext(
        () =>
          new EntityStore<string, User>({
            idKey: 'id',
            persistKey: 'race_clear_store',
          }),
      );

      store.clear();
      store.setOne({ id: '9', name: 'Fresh After Clear', age: 18 });

      deferred.resolve([
        { id: '1', name: 'Stale 1', age: 25 },
        { id: '2', name: 'Stale 2', age: 30 },
      ]);
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(store.list()).toEqual([{ id: '9', name: 'Fresh After Clear', age: 18 }]);
      expect(mockTransport.write).toHaveBeenCalledTimes(1);
      expect(mockTransport.write).toHaveBeenCalledWith(
        'race_clear_store',
        [{ id: '9', name: 'Fresh After Clear', age: 18 }],
        { origin: expect.any(String) },
      );
    });

    it('should preserve setAll() and deleteMany() made during pending hydration', async () => {
      const deferred = createDeferred<User[]>();
      const mockTransport: StorageTransport = {
        read: vi.fn().mockReturnValue(deferred.promise),
        write: vi.fn().mockResolvedValue(undefined),
        delete: vi.fn().mockResolvedValue(undefined),
      };

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: STORAGE_TRANSPORT, useValue: mockTransport }],
      });

      const store = TestBed.runInInjectionContext(
        () =>
          new EntityStore<string, User>({
            idKey: 'id',
            persistKey: 'race_setall_store',
          }),
      );

      store.setAll([
        { id: '10', name: 'Ten', age: 10 },
        { id: '11', name: 'Eleven', age: 11 },
      ]);
      store.deleteMany(['11']);

      deferred.resolve([{ id: '1', name: 'Old One', age: 1 }]);
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(store.list()).toEqual([{ id: '10', name: 'Ten', age: 10 }]);
      expect(mockTransport.write).toHaveBeenCalledTimes(1);
      expect(mockTransport.write).toHaveBeenCalledWith(
        'race_setall_store',
        [{ id: '10', name: 'Ten', age: 10 }],
        { origin: expect.any(String) },
      );
    });
  });

  describe('DestroyRef Teardown & SSR Fallback', () => {
    it('should cancel pending hydration state updates when owning injector is destroyed', async () => {
      const deferred = createDeferred<User[]>();
      const mockTransport: StorageTransport = {
        read: vi.fn().mockReturnValue(deferred.promise),
        write: vi.fn().mockResolvedValue(undefined),
        delete: vi.fn().mockResolvedValue(undefined),
      };

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({});
      const parentInjector = TestBed.inject(EnvironmentInjector);
      const childInjector = createEnvironmentInjector(
        [{ provide: STORAGE_TRANSPORT, useValue: mockTransport }],
        parentInjector,
      );

      const store = injectEntityStore<string, User>(
        { idKey: 'id', persistKey: 'teardown_hydrate_store' },
        { injector: childInjector },
      );

      expect(store.isLoading()).toBe(true);
      childInjector.destroy();

      deferred.resolve([{ id: '1', name: 'Late Arrival', age: 50 }]);
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(store.size()).toBe(0);
      expect(store.isHydrated()).toBe(false);
      expect(mockTransport.write).not.toHaveBeenCalled();
    });

    it('should ignore pending hydration rejection after owning injector is destroyed', async () => {
      const deferred = createDeferred<User[]>();
      const mockTransport: StorageTransport = {
        read: vi.fn().mockReturnValue(deferred.promise),
        write: vi.fn().mockResolvedValue(undefined),
        delete: vi.fn().mockResolvedValue(undefined),
      };

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({});
      const errorSpy = vi
        .spyOn(TestBed.inject(STORAGE_LOGGER), 'error')
        .mockImplementation(() => {});
      const parentInjector = TestBed.inject(EnvironmentInjector);
      const childInjector = createEnvironmentInjector(
        [{ provide: STORAGE_TRANSPORT, useValue: mockTransport }],
        parentInjector,
      );

      const store = injectEntityStore<string, User>(
        { idKey: 'id', persistKey: 'teardown_err_store' },
        { injector: childInjector },
      );

      childInjector.destroy();
      deferred.reject(new Error('late read failure'));
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(store.error()).toBeNull();
      expect(errorSpy).not.toHaveBeenCalled();
      errorSpy.mockRestore();
    });

    it('should resolve InMemoryStorageTransport on non-browser SSR platforms', async () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      const localStorageSpy = vi.spyOn(Storage.prototype, 'getItem');

      const store = TestBed.runInInjectionContext(
        () =>
          new EntityStore<string, User>({
            idKey: 'id',
            persistKey: 'ssr_store',
          }),
      );

      expect((store as any)._transport).toBeInstanceOf(InMemoryStorageTransport);

      await new Promise((resolve) => setTimeout(resolve, 10));
      store.setOne({ id: '1', name: 'SSR User', age: 22 });
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(store.isHydrated()).toBe(true);
      expect(store.get('1')).toEqual({ id: '1', name: 'SSR User', age: 22 });
      expect(localStorageSpy).not.toHaveBeenCalled();
      localStorageSpy.mockRestore();
    });
  });

  describe('Immutable ID Enforcement', () => {
    it('should reject ID mutations in update() and patch() without leaving orphaned keys', () => {
      const store = new EntityStore<string, User>({ idKey: 'id' });
      store.setOne({ id: '1', name: 'Alice', age: 25 });
      const sig1 = store.entitySignal('1');
      const signalsMap = (store as any)._entitySignals as Map<string, unknown>;

      expect(() => store.update('1', (user) => ({ ...user, id: '2', name: 'Mutated' }))).toThrow(
        /Cannot change entity ID during update/,
      );

      expect(() => store.patch('1', { id: '2', name: 'Mutated' })).toThrow(
        /Cannot change entity ID during patch/,
      );

      expect(store.size()).toBe(1);
      expect(store.has('1')).toBe(true);
      expect(store.has('2')).toBe(false);
      expect(sig1()).toEqual({ id: '1', name: 'Alice', age: 25 });
      expect(signalsMap.size).toBe(1);

      // Patching with the same ID is allowed
      store.patch('1', { id: '1', age: 26 });
      expect(store.get('1')).toEqual({ id: '1', name: 'Alice', age: 26 });
    });

    it('should reject ID mutations atomically in updateMany() and patchMany()', () => {
      const store = new EntityStore<string, User>({ idKey: 'id' });
      store.setMany([
        { id: '1', name: 'Alice', age: 25 },
        { id: '2', name: 'Bob', age: 30 },
      ]);

      expect(() =>
        store.updateMany([
          { id: '1', updater: (u) => ({ ...u, age: 99 }) },
          { id: '2', updater: (u) => ({ ...u, id: '999' }) },
        ]),
      ).toThrow(/Cannot change entity ID during updateMany/);

      // Entity '1' must remain unchanged because the batch failed atomically
      expect(store.get('1')?.age).toBe(25);
      expect(store.has('999')).toBe(false);

      expect(() =>
        store.patchMany([
          { id: '1', changes: { age: 88 } },
          { id: '2', changes: { id: '888' } },
        ]),
      ).toThrow(/Cannot change entity ID during patchMany/);

      expect(store.get('1')?.age).toBe(25);
      expect(store.has('888')).toBe(false);
    });
  });

  describe('NgRx-Inspired Collection Methods & Batch Atomicity', () => {
    it('should support has, get, isEmpty, and select (including type-guard narrowing)', () => {
      type Member = User & { role: 'admin' | 'guest' };
      type Admin = User & { role: 'admin' };

      const store = new EntityStore<string, Member>({ idKey: 'id' });
      const admins = store.select((m): m is Admin => m.role === 'admin');
      const adults = store.select((m) => m.age >= 18);

      expect(store.isEmpty()).toBe(true);
      expect(store.has('1')).toBe(false);
      expect(store.get('1')).toBeUndefined();
      expect(admins()).toEqual([]);
      expect(adults()).toEqual([]);

      store.setMany([
        { id: '1', name: 'Alice', age: 25, role: 'admin' },
        { id: '2', name: 'Bob', age: 16, role: 'guest' },
      ]);

      expect(store.isEmpty()).toBe(false);
      expect(store.has('1')).toBe(true);
      expect(store.get('2')?.name).toBe('Bob');
      expect(admins()).toEqual([{ id: '1', name: 'Alice', age: 25, role: 'admin' }]);
      expect(adults()).toEqual([{ id: '1', name: 'Alice', age: 25, role: 'admin' }]);

      store.clear();
      expect(store.isEmpty()).toBe(true);
      expect(admins()).toEqual([]);
    });

    it('should perform setAll, updateMany, patchMany, and deleteMany with a single reactive update and single persistence write', async () => {
      const mockTransport: StorageTransport = {
        read: vi.fn().mockResolvedValue([]),
        write: vi.fn().mockResolvedValue(undefined),
        delete: vi.fn().mockResolvedValue(undefined),
      };

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: STORAGE_TRANSPORT, useValue: mockTransport }],
      });

      const store = TestBed.runInInjectionContext(
        () =>
          new EntityStore<string, User>({
            idKey: 'id',
            persistKey: 'batch_store',
          }),
      );
      await new Promise((resolve) => setTimeout(resolve, 10));

      let listEvaluations = 0;
      const derivedList = computed(() => {
        listEvaluations++;
        return store.list();
      });
      expect(derivedList()).toEqual([]);
      expect(listEvaluations).toBe(1);

      // setAll replaces collection atomically
      const sig1 = store.entitySignal('1');
      const sig2 = store.entitySignal('2');
      store.setAll([
        { id: '1', name: 'Alice', age: 25 },
        { id: '2', name: 'Bob', age: 30 },
        { id: '3', name: 'Charlie', age: 35 },
      ]);
      expect(derivedList().length).toBe(3);
      expect(listEvaluations).toBe(2);
      expect(sig1()?.name).toBe('Alice');
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(mockTransport.write).toHaveBeenCalledTimes(1);

      // setAll detaches removed signals and retains kept signals
      store.setAll([
        { id: '1', name: 'Alice Updated', age: 26 },
        { id: '4', name: 'Dana', age: 40 },
      ]);
      expect(derivedList().length).toBe(2);
      expect(listEvaluations).toBe(3);
      expect(sig1()).toEqual({ id: '1', name: 'Alice Updated', age: 26 });
      expect(sig2()).toBeUndefined();
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(mockTransport.write).toHaveBeenCalledTimes(2);

      // updateMany (including chained updates on same id and missing id)
      store.updateMany([
        { id: '1', updater: (u) => ({ ...u, age: u.age + 1 }) },
        { id: '1', updater: (u) => ({ ...u, age: u.age + 1 }) },
        { id: '4', updater: (u) => ({ ...u, name: 'Dana Updated' }) },
        { id: '999', updater: (u) => ({ ...u, age: 0 }) },
      ]);
      expect(derivedList()).toEqual([
        { id: '1', name: 'Alice Updated', age: 28 },
        { id: '4', name: 'Dana Updated', age: 40 },
      ]);
      expect(listEvaluations).toBe(4);
      expect(Object.isFrozen(store.get('1'))).toBe(true);
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(mockTransport.write).toHaveBeenCalledTimes(3);

      // patchMany (including chained patches on same id and missing id)
      store.patchMany([
        { id: '1', changes: { name: 'Alice Patched' } },
        { id: '1', changes: { age: 29 } },
        { id: '4', changes: { age: 41 } },
        { id: '999', changes: { age: 1 } },
      ]);
      expect(derivedList()).toEqual([
        { id: '1', name: 'Alice Patched', age: 29 },
        { id: '4', name: 'Dana Updated', age: 41 },
      ]);
      expect(listEvaluations).toBe(5);
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(mockTransport.write).toHaveBeenCalledTimes(4);

      // deleteMany removes existing IDs and detaches signals in one update
      store.deleteMany(['1', '999', '4']);
      expect(derivedList()).toEqual([]);
      expect(listEvaluations).toBe(6);
      expect(sig1()).toBeUndefined();
      expect(store.isEmpty()).toBe(true);
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(mockTransport.write).toHaveBeenCalledTimes(5);

      // No-op calls should not bump version or schedule persistence
      store.setMany([]);
      store.updateMany([]);
      store.updateMany([{ id: 'missing', updater: (u) => u }]);
      store.patchMany([]);
      store.patchMany([{ id: 'missing', changes: { age: 1 } }]);
      store.deleteMany([]);
      store.deleteMany(['missing']);
      expect(derivedList()).toEqual([]);
      expect(listEvaluations).toBe(6);
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(mockTransport.write).toHaveBeenCalledTimes(5);
    });

    it('should bump version and trigger persistence when setAll([]) is called', async () => {
      const mockTransport: StorageTransport = {
        read: vi.fn().mockResolvedValue([]),
        write: vi.fn().mockResolvedValue(undefined),
        delete: vi.fn().mockResolvedValue(undefined),
      };

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: STORAGE_TRANSPORT, useValue: mockTransport }],
      });

      const store = TestBed.runInInjectionContext(
        () =>
          new EntityStore<string, User>({
            idKey: 'id',
            persistKey: 'set_all_empty_store',
          }),
      );
      await new Promise((resolve) => setTimeout(resolve, 10));

      let listEvaluations = 0;
      const derivedList = computed(() => {
        listEvaluations++;
        return store.list();
      });
      expect(derivedList()).toEqual([]);
      expect(listEvaluations).toBe(1);

      store.setAll([]);
      expect(derivedList()).toEqual([]);
      expect(listEvaluations).toBe(2);
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(mockTransport.write).toHaveBeenCalledTimes(1);
      expect(mockTransport.write).toHaveBeenCalledWith('set_all_empty_store', [], {
        origin: expect.any(String),
      });
    });
  });

  describe('Storage Option Parity & Lazy Transport', () => {
    it('should not inject STORAGE_TRANSPORT or resolve DefaultStorageTransport when persistKey is omitted', () => {
      const transportFactory = vi.fn();
      const defaultTransportFactory = vi.fn();

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          { provide: STORAGE_TRANSPORT, useFactory: transportFactory },
          { provide: DefaultStorageTransport, useFactory: defaultTransportFactory },
        ],
      });

      const store = TestBed.runInInjectionContext(
        () => new EntityStore<string, User>({ idKey: 'id' }),
      );

      expect(transportFactory).not.toHaveBeenCalled();
      expect(defaultTransportFactory).not.toHaveBeenCalled();
      expect((store as any)._transport).toBeUndefined();

      store.setOne({ id: '1', name: 'InMemory', age: 21 });
      expect(store.get('1')).toEqual({ id: '1', name: 'InMemory', age: 21 });
    });

    it('should apply prefix on read, write, and onChange while stripping prefix from transport options', async () => {
      const unsubscribe = vi.fn();
      const mockTransport: StorageTransport = {
        read: vi.fn().mockResolvedValue([{ id: '1', name: 'Prefixed', age: 28 }]),
        write: vi.fn().mockResolvedValue(undefined),
        delete: vi.fn().mockResolvedValue(undefined),
        onChange: vi.fn().mockReturnValue(unsubscribe),
      };

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: STORAGE_TRANSPORT, useValue: mockTransport }],
      });

      const store = TestBed.runInInjectionContext(
        () =>
          new EntityStore<string, User>({
            idKey: 'id',
            persistKey: 'users',
            storageOptions: {
              storageType: 'local',
              prefix: 'featureA',
            },
          }),
      );

      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(mockTransport.read).toHaveBeenCalledWith('featureA:users', {
        storageType: 'local',
        prefix: 'featureA',
      });
      expect(mockTransport.onChange).toHaveBeenCalledWith('featureA:users', expect.any(Function), {
        storageType: 'local',
        prefix: 'featureA',
        origin: expect.any(String),
      });
      expect(store.get('1')).toEqual({ id: '1', name: 'Prefixed', age: 28 });

      store.setOne({ id: '2', name: 'Second', age: 31 });
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(mockTransport.write).toHaveBeenCalledWith(
        'featureA:users',
        [
          { id: '1', name: 'Prefixed', age: 28 },
          { id: '2', name: 'Second', age: 31 },
        ],
        { storageType: 'local', prefix: 'featureA', origin: expect.any(String) },
      );

      // Verify prefix is forwarded in transport options for scoped transport operations
      const readOpts = (mockTransport.read as ReturnType<typeof vi.fn>).mock.calls[0][1];
      const onChangeOpts = (mockTransport.onChange as ReturnType<typeof vi.fn>).mock.calls[0][2];
      const writeOpts = (mockTransport.write as ReturnType<typeof vi.fn>).mock.calls[0][2];
      expect(readOpts).toHaveProperty('prefix', 'featureA');
      expect(onChangeOpts).toHaveProperty('prefix', 'featureA');
      expect(writeOpts).toHaveProperty('prefix', 'featureA');
    });

    it('should isolate two stores sharing the same persistKey under different prefixes', async () => {
      const backingMap = new Map<string, unknown>();
      const mockTransport: StorageTransport = {
        read: vi.fn(async <T>(key: string) => backingMap.get(key) as T | undefined),
        write: vi.fn(async (key: string, data: unknown) => {
          backingMap.set(key, data);
        }),
        delete: vi.fn(async (key: string) => {
          backingMap.delete(key);
        }),
      };

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: STORAGE_TRANSPORT, useValue: mockTransport }],
      });

      const storeA = TestBed.runInInjectionContext(
        () =>
          new EntityStore<string, User>({
            idKey: 'id',
            persistKey: 'items',
            storageOptions: { prefix: 'alpha' },
          }),
      );
      const storeB = TestBed.runInInjectionContext(
        () =>
          new EntityStore<string, User>({
            idKey: 'id',
            persistKey: 'items',
            storageOptions: { prefix: 'beta' },
          }),
      );

      await new Promise((resolve) => setTimeout(resolve, 10));

      storeA.setOne({ id: '1', name: 'Alpha User', age: 20 });
      storeB.setOne({ id: '1', name: 'Beta User', age: 40 });
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(backingMap.get('alpha:items')).toEqual([{ id: '1', name: 'Alpha User', age: 20 }]);
      expect(backingMap.get('beta:items')).toEqual([{ id: '1', name: 'Beta User', age: 40 }]);
    });

    it('should enable crossTabSync by default for local storage in browser, reconcile remote changes without echo writes, filter invalid items, and clear on undefined', async () => {
      let onChangeCallback: ((value: unknown) => void) | undefined;
      const unsubscribe = vi.fn();
      const mockTransport: StorageTransport = {
        read: vi.fn().mockResolvedValue([{ id: '1', name: 'Alice', age: 25 }]),
        write: vi.fn().mockResolvedValue(undefined),
        delete: vi.fn().mockResolvedValue(undefined),
        onChange: vi.fn((_key, cb) => {
          onChangeCallback = cb;
          return unsubscribe;
        }),
      };

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: STORAGE_TRANSPORT, useValue: mockTransport }],
      });
      const warnSpy = vi.spyOn(TestBed.inject(STORAGE_LOGGER), 'warn').mockImplementation(() => {});

      const store = TestBed.runInInjectionContext(
        () =>
          new EntityStore<string, User>({
            idKey: 'id',
            persistKey: 'sync_users',
            storageOptions: {
              validator: (data: unknown): data is User =>
                typeof data === 'object' &&
                data !== null &&
                typeof (data as User).id === 'string' &&
                typeof (data as User).name === 'string',
            },
          }),
      );

      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(mockTransport.onChange).toHaveBeenCalledTimes(1);
      expect(onChangeCallback).toBeDefined();

      const sig1 = store.entitySignal('1');
      const sig2 = store.entitySignal('2');
      expect(sig1()).toEqual({ id: '1', name: 'Alice', age: 25 });
      expect(sig2()).toBeUndefined();

      // Remote tab updates '1', adds '2', and includes an invalid item
      onChangeCallback!([
        { id: '1', name: 'Alice Remote', age: 26 },
        { id: '2', name: 'Bob Remote', age: 30 },
        { id: '3', corrupted: true },
      ]);

      expect(store.size()).toBe(2);
      expect(store.list()).toEqual([
        { id: '1', name: 'Alice Remote', age: 26 },
        { id: '2', name: 'Bob Remote', age: 30 },
      ]);
      expect(store.entities().get('1')).toEqual({ id: '1', name: 'Alice Remote', age: 26 });
      expect(store.entities().get('2')).toEqual({ id: '2', name: 'Bob Remote', age: 30 });
      expect(Object.isFrozen(store.get('1'))).toBe(true);
      expect(sig1()).toEqual({ id: '1', name: 'Alice Remote', age: 26 });
      expect(sig2()).toEqual({ id: '2', name: 'Bob Remote', age: 30 });
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining(
          '[EntityStore] Schema drift detected for item in store: sync_users',
        ),
      );

      // Must NOT trigger echo writes back to storage
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(mockTransport.write).not.toHaveBeenCalled();

      // Remote tab removes entity '1'
      onChangeCallback!([{ id: '2', name: 'Bob Remote', age: 30 }]);
      expect(store.size()).toBe(1);
      expect(sig1()).toBeUndefined();
      expect(sig2()).toEqual({ id: '2', name: 'Bob Remote', age: 30 });

      // Remote tab removes the key (undefined) -> clears collection without echo write
      onChangeCallback!(undefined);
      expect(store.size()).toBe(0);
      expect(store.list()).toEqual([]);
      expect(sig2()).toBeUndefined();

      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(mockTransport.write).not.toHaveBeenCalled();
      warnSpy.mockRestore();
    });

    it('should honor crossTabSync: false, enable onChange for session storage by default, and disable on non-browser SSR', () => {
      const mockTransport: StorageTransport = {
        read: vi.fn().mockResolvedValue([]),
        write: vi.fn().mockResolvedValue(undefined),
        delete: vi.fn().mockResolvedValue(undefined),
        onChange: vi.fn().mockReturnValue(vi.fn()),
      };

      // 1. Explicit crossTabSync: false
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: STORAGE_TRANSPORT, useValue: mockTransport }],
      });
      TestBed.runInInjectionContext(
        () =>
          new EntityStore<string, User>({
            idKey: 'id',
            persistKey: 'no_sync',
            storageOptions: { storageType: 'local', crossTabSync: false },
          }),
      );
      expect(mockTransport.onChange).not.toHaveBeenCalled();

      // 2. Session storage defaults to enabled for same-tab synchronization
      TestBed.runInInjectionContext(
        () =>
          new EntityStore<string, User>({
            idKey: 'id',
            persistKey: 'session_sync',
            storageOptions: { storageType: 'session' },
          }),
      );
      expect(mockTransport.onChange).toHaveBeenCalledTimes(1);

      // 3. SSR disables crossTabSync
      (mockTransport.onChange as ReturnType<typeof vi.fn>).mockClear();
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          { provide: STORAGE_TRANSPORT, useValue: mockTransport },
        ],
      });
      TestBed.runInInjectionContext(
        () =>
          new EntityStore<string, User>({
            idKey: 'id',
            persistKey: 'ssr_no_sync',
            storageOptions: { storageType: 'local' },
          }),
      );
      expect(mockTransport.onChange).not.toHaveBeenCalled();
    });

    it('should safely reconcile onChange arriving during active hydration without losing local mutations', async () => {
      const deferred = createDeferred<User[]>();
      let onChangeCallback: ((value: unknown) => void) | undefined;
      const mockTransport: StorageTransport = {
        read: vi.fn().mockReturnValue(deferred.promise),
        write: vi.fn().mockResolvedValue(undefined),
        delete: vi.fn().mockResolvedValue(undefined),
        onChange: vi.fn((_key, cb) => {
          onChangeCallback = cb;
          return vi.fn();
        }),
      };

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: STORAGE_TRANSPORT, useValue: mockTransport }],
      });

      const store = TestBed.runInInjectionContext(
        () =>
          new EntityStore<string, User>({
            idKey: 'id',
            persistKey: 'restore_sync_store',
          }),
      );

      // Local uncommitted mutations while restoring
      store.setOne({ id: '1', name: 'Local Alice', age: 29 });
      store.deleteOne('2');

      // Remote cross-tab update arrives before initial read settles
      onChangeCallback!([
        { id: '1', name: 'Remote Alice', age: 25 },
        { id: '2', name: 'Remote Bob', age: 30 },
        { id: '3', name: 'Remote Charlie', age: 35 },
      ]);

      // Local mutations win for '1' and '2', while remote '3' is incorporated
      expect(store.get('1')).toEqual({ id: '1', name: 'Local Alice', age: 29 });
      expect(store.has('2')).toBe(false);
      expect(store.get('3')).toEqual({ id: '3', name: 'Remote Charlie', age: 35 });

      // Stale read resolves later — must not clobber fresher remote or local state
      deferred.resolve([
        { id: '1', name: 'Stale Alice', age: 20 },
        { id: '2', name: 'Stale Bob', age: 20 },
        { id: '3', name: 'Stale Charlie', age: 20 },
        { id: '4', name: 'Stale Dana', age: 20 },
      ]);
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(store.get('1')).toEqual({ id: '1', name: 'Local Alice', age: 29 });
      expect(store.has('2')).toBe(false);
      expect(store.get('3')).toEqual({ id: '3', name: 'Remote Charlie', age: 35 });
      expect(store.has('4')).toBe(false);
      // Local mutations still flush once hydration completes
      expect(mockTransport.write).toHaveBeenCalledTimes(1);
    });

    it('should handle non-array and throwing cross-tab payloads gracefully', async () => {
      let onChangeCallback: ((value: unknown) => void) | undefined;
      const mockTransport: StorageTransport = {
        read: vi.fn().mockResolvedValue([]),
        write: vi.fn().mockResolvedValue(undefined),
        delete: vi.fn().mockResolvedValue(undefined),
        onChange: vi.fn((_key, cb) => {
          onChangeCallback = cb;
          return vi.fn();
        }),
      };

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: STORAGE_TRANSPORT, useValue: mockTransport }],
      });
      const warnSpy = vi.spyOn(TestBed.inject(STORAGE_LOGGER), 'warn').mockImplementation(() => {});

      const store = TestBed.runInInjectionContext(
        () =>
          new EntityStore<string, User>({
            idKey: 'id',
            persistKey: 'bad_payload_store',
            storageOptions: {
              serializer: {
                write: (v) => JSON.stringify(v),
                read: (raw) => {
                  if (raw === 'CORRUPT') throw new Error('decode boom');
                  return JSON.parse(raw);
                },
              },
            },
          }),
      );

      await new Promise((resolve) => setTimeout(resolve, 10));
      store.setOne({ id: '1', name: 'Keep Me', age: 25 });
      await new Promise((resolve) => setTimeout(resolve, 10));
      (mockTransport.write as ReturnType<typeof vi.fn>).mockClear();

      // Throwing serializer.read
      onChangeCallback!('CORRUPT');
      expect(store.error()?.message).toBe('decode boom');
      expect(store.get('1')).toEqual({ id: '1', name: 'Keep Me', age: 25 });
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('[EntityStore] Failed to decode cross-tab payload'),
      );

      // Non-array JSON payload
      onChangeCallback!(JSON.stringify({ notAnArray: true }));
      expect(store.get('1')).toEqual({ id: '1', name: 'Keep Me', age: 25 });
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('[EntityStore] Invalid cross-tab payload'),
      );

      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(mockTransport.write).not.toHaveBeenCalled();
      warnSpy.mockRestore();
    });

    it('should encode on write and decode on read and cross-tab onChange with inline StorageSerializer', async () => {
      interface EventEntity {
        id: string;
        title: string;
        occurredAt: Date;
      }

      const dateSerializer: StorageSerializer<EventEntity[]> = {
        write: (items) =>
          JSON.stringify(
            items.map((item) => ({
              ...item,
              occurredAt: item.occurredAt.toISOString(),
            })),
          ),
        read: (raw) =>
          (JSON.parse(raw) as Array<{ id: string; title: string; occurredAt: string }>).map(
            (item) => ({
              ...item,
              occurredAt: new Date(item.occurredAt),
            }),
          ),
      };

      const initialEncoded = dateSerializer.write([
        { id: 'e1', title: 'Launch', occurredAt: new Date('2026-01-15T10:00:00.000Z') },
      ]);
      let onChangeCallback: ((value: unknown) => void) | undefined;
      const mockTransport: StorageTransport = {
        read: vi.fn().mockResolvedValue(initialEncoded),
        write: vi.fn().mockResolvedValue(undefined),
        delete: vi.fn().mockResolvedValue(undefined),
        onChange: vi.fn((_key, cb) => {
          onChangeCallback = cb;
          return vi.fn();
        }),
      };

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: STORAGE_TRANSPORT, useValue: mockTransport }],
      });

      const store = TestBed.runInInjectionContext(
        () =>
          new EntityStore<string, EventEntity>({
            idKey: 'id',
            persistKey: 'events',
            storageOptions: {
              storageType: 'local',
              serializer: dateSerializer,
            },
          }),
      );

      await new Promise((resolve) => setTimeout(resolve, 10));

      // Transport options must receive serializer: 'json', never the inline functions
      expect(mockTransport.read).toHaveBeenCalledWith('events', {
        storageType: 'local',
        serializer: 'json',
      });
      expect(store.get('e1')?.occurredAt).toBeInstanceOf(Date);
      expect(store.get('e1')?.occurredAt.toISOString()).toBe('2026-01-15T10:00:00.000Z');

      // Writing encodes via inline serializer.write
      store.setOne({
        id: 'e2',
        title: 'Release',
        occurredAt: new Date('2026-02-20T12:30:00.000Z'),
      });
      await new Promise((resolve) => setTimeout(resolve, 10));

      const expectedWritePayload = dateSerializer.write([
        { id: 'e1', title: 'Launch', occurredAt: new Date('2026-01-15T10:00:00.000Z') },
        { id: 'e2', title: 'Release', occurredAt: new Date('2026-02-20T12:30:00.000Z') },
      ]);
      expect(mockTransport.write).toHaveBeenCalledWith('events', expectedWritePayload, {
        storageType: 'local',
        serializer: 'json',
        origin: expect.any(String),
      });

      // Cross-tab onChange decodes via inline serializer.read
      const remoteEncoded = dateSerializer.write([
        { id: 'e3', title: 'Remote Event', occurredAt: new Date('2026-03-01T08:00:00.000Z') },
      ]);
      onChangeCallback!(remoteEncoded);

      expect(store.size()).toBe(1);
      expect(store.get('e3')?.occurredAt).toBeInstanceOf(Date);
      expect(store.get('e3')?.occurredAt.toISOString()).toBe('2026-03-01T08:00:00.000Z');
    });

    it('should unsubscribe onChange and cancel pending writes on DestroyRef teardown and explicit destroy()', async () => {
      // 1. DestroyRef teardown
      let diOnChange: ((value: unknown) => void) | undefined;
      const diUnsubscribe = vi.fn();
      const diTransport: StorageTransport = {
        read: vi.fn().mockResolvedValue([]),
        write: vi.fn().mockResolvedValue(undefined),
        delete: vi.fn().mockResolvedValue(undefined),
        onChange: vi.fn((_key, cb) => {
          diOnChange = cb;
          return diUnsubscribe;
        }),
      };

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({});
      const parentInjector = TestBed.inject(EnvironmentInjector);
      const childInjector = createEnvironmentInjector(
        [{ provide: STORAGE_TRANSPORT, useValue: diTransport }],
        parentInjector,
      );

      const diStore = injectEntityStore<string, User>(
        { idKey: 'id', persistKey: 'di_teardown' },
        { injector: childInjector },
      );
      await new Promise((resolve) => setTimeout(resolve, 10));

      diStore.setOne({ id: '1', name: 'Pending', age: 20 });
      childInjector.destroy();

      expect(diUnsubscribe).toHaveBeenCalledTimes(1);

      // Late onChange event after teardown must be ignored
      diOnChange!([{ id: '2', name: 'Ghost', age: 99 }]);
      expect(diStore.has('2')).toBe(false);

      // Pending write must have been cancelled
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(diTransport.write).not.toHaveBeenCalled();

      // 2. Explicit store.destroy() outside DI (or manual teardown)
      let manualOnChange: ((value: unknown) => void) | undefined;
      const manualUnsubscribe = vi.fn();
      const manualTransport: StorageTransport = {
        read: vi.fn().mockResolvedValue([]),
        write: vi.fn().mockResolvedValue(undefined),
        delete: vi.fn().mockResolvedValue(undefined),
        onChange: vi.fn((_key, cb) => {
          manualOnChange = cb;
          return manualUnsubscribe;
        }),
      };

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: STORAGE_TRANSPORT, useValue: manualTransport }],
      });

      const manualStore = TestBed.runInInjectionContext(
        () =>
          new EntityStore<string, User>({
            idKey: 'id',
            persistKey: 'manual_teardown',
          }),
      );
      await new Promise((resolve) => setTimeout(resolve, 10));

      manualStore.setOne({ id: '1', name: 'Pending Manual', age: 25 });
      manualStore.destroy();
      manualStore.destroy(); // Idempotent

      expect(manualUnsubscribe).toHaveBeenCalledTimes(1);

      manualOnChange!([{ id: '3', name: 'Ghost Manual', age: 88 }]);
      expect(manualStore.has('3')).toBe(false);

      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(manualTransport.write).not.toHaveBeenCalled();
    });
  });

  describe('Compile-time Type Safety', () => {
    it('should enforce idKey assignability to Id and typed storageOptions.validator', () => {
      interface Other {
        code: number;
      }

      // Valid usages including prefix, crossTabSync, validator, and inline serializer
      const validStore = new EntityStore<string, User>({
        idKey: 'id',
        storageOptions: {
          prefix: 'app',
          crossTabSync: true,
          serializer: {
            read: (raw: string) => JSON.parse(raw) as User[],
            write: (users: User[]) => JSON.stringify(users),
          },
          validator: (data: unknown): data is User =>
            typeof data === 'object' && data !== null && 'id' in data,
        },
      });
      expect(validStore).toBeInstanceOf(EntityStore);

      // Invalid idKey: User['age'] is number, not string
      const invalidIdKey = () =>
        new EntityStore<string, User>({
          // @ts-expect-error age is number and not assignable to Id (string)
          idKey: 'age',
        });

      // Invalid idKey: User['id'] is string, not number
      const invalidNumericIdKey = () =>
        new EntityStore<number, User>({
          // @ts-expect-error id is string and not assignable to Id (number)
          idKey: 'id',
        });

      // Invalid validator: guards Other instead of User
      const invalidValidator = () =>
        new EntityStore<string, User>({
          idKey: 'id',
          storageOptions: {
            // @ts-expect-error validator must narrow to User, not Other
            validator: (data: unknown): data is Other =>
              typeof data === 'object' && data !== null && 'code' in data,
          },
        });

      // Scalar-only options must be rejected on EntityStoreStorageOptions
      const invalidMergeDefaults = () =>
        new EntityStore<string, User>({
          idKey: 'id',
          storageOptions: {
            // @ts-expect-error mergeDefaults is not valid on EntityStoreStorageOptions
            mergeDefaults: true,
          },
        });

      const invalidRemoveOnNull = () =>
        new EntityStore<string, User>({
          idKey: 'id',
          storageOptions: {
            // @ts-expect-error removeOnNull is not valid on EntityStoreStorageOptions
            removeOnNull: true,
          },
        });

      const invalidInjector = () =>
        new EntityStore<string, User>({
          idKey: 'id',
          storageOptions: {
            // @ts-expect-error injector is not valid on EntityStoreStorageOptions
            injector: undefined,
          },
        });

      expect(typeof invalidIdKey).toBe('function');
      expect(typeof invalidNumericIdKey).toBe('function');
      expect(typeof invalidValidator).toBe('function');
      expect(typeof invalidMergeDefaults).toBe('function');
      expect(typeof invalidRemoveOnNull).toBe('function');
      expect(typeof invalidInjector).toBe('function');

      // EntityStoreStorageOptions inherits ttl, version, and typed migrate for Entity[]
      const versionedStore = new EntityStore<string, User>({
        idKey: 'id',
        storageOptions: {
          ttl: 60_000,
          version: 2,
          migrate: (raw, _v) => raw as User[],
        },
      });
      expect(versionedStore).toBeInstanceOf(EntityStore);
    });
  });

  describe('TTL envelope and version migrations', () => {
    it('should migrate legacy un-enveloped v0 array to v2 and persist upgraded envelope', async () => {
      const storeMap = new Map<string, unknown>([
        ['users_mig', [{ id: '1', fullName: 'Alice', age: 30 }]],
      ]);
      const mockTransport: StorageTransport = {
        read: vi.fn(async (k: string) => storeMap.get(k) as any),
        write: vi.fn(async (k: string, val: unknown) => {
          storeMap.set(k, val);
        }),
        delete: vi.fn(async (k: string) => {
          storeMap.delete(k);
        }),
      };

      TestBed.configureTestingModule({
        providers: [{ provide: STORAGE_TRANSPORT, useValue: mockTransport }],
      });

      const store = TestBed.runInInjectionContext(
        () =>
          new EntityStore<string, User>({
            idKey: 'id',
            persistKey: 'users_mig',
            storageOptions: {
              version: 2,
              migrate: (raw, fromVersion) => {
                expect(fromVersion).toBe(0);
                return (raw as Array<{ id: string; fullName: string; age: number }>).map((u) => ({
                  id: u.id,
                  name: u.fullName,
                  age: u.age,
                }));
              },
              validator: (item): item is User =>
                typeof item === 'object' &&
                item !== null &&
                typeof (item as User).name === 'string',
            },
          }),
      );

      await vi.waitFor(() => {
        expect(store.isHydrated()).toBe(true);
      });

      expect(store.error()).toBeNull();
      expect(store.list()).toEqual([{ id: '1', name: 'Alice', age: 30 }]);

      await vi.waitFor(() => {
        expect(mockTransport.write).toHaveBeenCalledWith(
          'users_mig',
          expect.objectContaining({
            __ah_storage_envelope__: 1,
            v: 2,
            data: [{ id: '1', name: 'Alice', age: 30 }],
          }),
          expect.any(Object),
        );
      });
    });

    it('should delete expired TTL entries on restore and cross-tab onChange with error() remaining null', async () => {
      let now = 100_000;
      const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => now);
      let onChangeCallback: ((val: unknown) => void) | undefined;

      const mockTransport: StorageTransport = {
        read: vi.fn().mockResolvedValue({
          __ah_storage_envelope__: 1,
          v: 1,
          data: [{ id: '1', name: 'Stale', age: 20 }],
          expiresAt: 90_000,
        }),
        write: vi.fn().mockResolvedValue(undefined),
        delete: vi.fn().mockResolvedValue(undefined),
        onChange: vi.fn().mockImplementation((_k, cb) => {
          onChangeCallback = cb;
          return vi.fn();
        }),
      };

      TestBed.configureTestingModule({
        providers: [{ provide: STORAGE_TRANSPORT, useValue: mockTransport }],
      });

      try {
        const store = TestBed.runInInjectionContext(
          () =>
            new EntityStore<string, User>({
              idKey: 'id',
              persistKey: 'users_ttl',
              storageOptions: { ttl: 5_000, version: 1, crossTabSync: true },
            }),
        );

        await vi.waitFor(() => {
          expect(store.isHydrated()).toBe(true);
        });

        expect(store.list()).toEqual([]);
        expect(store.error()).toBeNull();
        expect(mockTransport.delete).toHaveBeenCalledWith('users_ttl', expect.any(Object));

        // Populate via valid cross-tab envelope
        onChangeCallback?.({
          __ah_storage_envelope__: 1,
          v: 1,
          data: [{ id: '2', name: 'Fresh', age: 25 }],
          expiresAt: 105_000,
        });
        expect(store.list()).toEqual([{ id: '2', name: 'Fresh', age: 25 }]);
        expect(store.error()).toBeNull();

        // Expired cross-tab envelope clears store and deletes key without error
        now = 110_000;
        onChangeCallback?.({
          __ah_storage_envelope__: 1,
          v: 1,
          data: [{ id: '2', name: 'Fresh', age: 25 }],
          expiresAt: 105_000,
        });
        expect(store.list()).toEqual([]);
        expect(store.error()).toBeNull();
        expect(mockTransport.delete).toHaveBeenCalledTimes(2);
      } finally {
        nowSpy.mockRestore();
      }
    });

    it('should report structured error and remain empty when EntityStore migration fails or produces invalid entities', async () => {
      const mockTransport: StorageTransport = {
        read: vi.fn().mockResolvedValue([{ id: '1', legacy: true }]),
        write: vi.fn().mockResolvedValue(undefined),
        delete: vi.fn().mockResolvedValue(undefined),
      };

      TestBed.configureTestingModule({
        providers: [{ provide: STORAGE_TRANSPORT, useValue: mockTransport }],
      });

      const store = TestBed.runInInjectionContext(
        () =>
          new EntityStore<string, User>({
            idKey: 'id',
            persistKey: 'users_mig_fail',
            storageOptions: {
              version: 2,
              migrate: () => [{ id: '1', name: 123 as unknown as string, age: 10 }],
              validator: (item): item is User =>
                typeof item === 'object' &&
                item !== null &&
                typeof (item as User).name === 'string',
            },
          }),
      );

      await vi.waitFor(() => {
        expect(store.isHydrated()).toBe(true);
      });

      expect(store.list()).toEqual([]);
      expect(store.error()?.name).toBe('StorageMigrationError');
      expect(mockTransport.write).not.toHaveBeenCalled();
    });
  });

  describe('Self-Write Echo Suppression (Origin Tokens)', () => {
    it('should evaluate only 1 entitySignal, bump _version once, freeze once, and perform 0 JSON.parse calls on local patch of 1,000 persisted entities', async () => {
      localStorage.removeItem('echo_regression_1000');
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: STORAGE_TRANSPORT, useFactory: () => new WebStorageTransport() }],
      });

      const store = TestBed.runInInjectionContext(
        () =>
          new EntityStore<string, User>({
            idKey: 'id',
            persistKey: 'echo_regression_1000',
            storageOptions: { storageType: 'local' },
          }),
      );

      await vi.waitFor(() => {
        expect(store.isHydrated()).toBe(true);
      });

      const initialUsers: User[] = Array.from({ length: 1_000 }, (_, i) => ({
        id: `u-${i}`,
        name: `User ${i}`,
        age: 20 + (i % 50),
      }));
      store.setMany(initialUsers);
      await new Promise((resolve) => setTimeout(resolve, 10));

      let totalEvaluations = 0;
      const derivedSignals = initialUsers.map((u) => {
        const sig = store.entitySignal(u.id);
        const derived = computed(() => {
          totalEvaluations++;
          return sig();
        });
        derived();
        return derived;
      });

      const unrelatedRefBefore = store.entitySignal('u-10')();
      const versionBefore = (store as any)._version() as number;
      totalEvaluations = 0;

      const parseSpy = vi.spyOn(JSON, 'parse');
      const freezeSpy = vi.spyOn(Object, 'freeze');

      store.patch('u-500', { age: 99 });
      await new Promise((resolve) => setTimeout(resolve, 10));

      for (const derived of derivedSignals) {
        derived();
      }

      expect(totalEvaluations).toBe(1);
      expect((store as any)._version() - versionBefore).toBe(1);
      expect(freezeSpy).toHaveBeenCalledTimes(1);
      expect(parseSpy).not.toHaveBeenCalled();
      expect(Object.is(store.entitySignal('u-10')(), unrelatedRefBefore)).toBe(true);
      expect(store.entitySignal('u-500')()?.age).toBe(99);

      parseSpy.mockRestore();
      freezeSpy.mockRestore();
      store.destroy();
      localStorage.removeItem('echo_regression_1000');
    });

    it('should synchronize two same-tab persisted EntityStore instances sharing a persistKey without self-echo', async () => {
      localStorage.removeItem('shared_same_tab_key');
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: STORAGE_TRANSPORT, useFactory: () => new WebStorageTransport() }],
      });

      const storeA = TestBed.runInInjectionContext(
        () =>
          new EntityStore<string, User>({
            idKey: 'id',
            persistKey: 'shared_same_tab_key',
            storageOptions: { storageType: 'local' },
          }),
      );
      const storeB = TestBed.runInInjectionContext(
        () =>
          new EntityStore<string, User>({
            idKey: 'id',
            persistKey: 'shared_same_tab_key',
            storageOptions: { storageType: 'local' },
          }),
      );

      await vi.waitFor(() => {
        expect(storeA.isHydrated()).toBe(true);
        expect(storeB.isHydrated()).toBe(true);
      });

      storeA.setOne({ id: '1', name: 'Alice', age: 25 });
      await vi.waitFor(() => {
        expect(storeB.get('1')).toEqual({ id: '1', name: 'Alice', age: 25 });
      });

      const refA1 = storeA.entitySignal('1')();
      const versionABefore = (storeA as any)._version() as number;

      storeA.setOne({ id: '2', name: 'Bob', age: 30 });
      await vi.waitFor(() => {
        expect(storeB.get('2')).toEqual({ id: '2', name: 'Bob', age: 30 });
      });

      // storeA skipped its own echo (only 1 version bump and entity '1' reference unchanged)
      expect((storeA as any)._version() - versionABefore).toBe(1);
      expect(Object.is(storeA.entitySignal('1')(), refA1)).toBe(true);

      storeA.destroy();
      storeB.destroy();
      localStorage.removeItem('shared_same_tab_key');
    });

    it('should still reconcile remote cross-tab StorageEvent updates into a persisted EntityStore', async () => {
      localStorage.removeItem('cross_tab_origin_key');
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: STORAGE_TRANSPORT, useFactory: () => new WebStorageTransport() }],
      });

      const store = TestBed.runInInjectionContext(
        () =>
          new EntityStore<string, User>({
            idKey: 'id',
            persistKey: 'cross_tab_origin_key',
            storageOptions: { storageType: 'local' },
          }),
      );

      await vi.waitFor(() => {
        expect(store.isHydrated()).toBe(true);
      });

      store.setOne({ id: '1', name: 'Local', age: 20 });
      await new Promise((resolve) => setTimeout(resolve, 10));

      window.dispatchEvent(
        new StorageEvent('storage', {
          key: 'cross_tab_origin_key',
          newValue: JSON.stringify([
            { id: '1', name: 'Local', age: 20 },
            { id: '2', name: 'From Tab B', age: 40 },
          ]),
          storageArea: window.localStorage,
        }),
      );

      await vi.waitFor(() => {
        expect(store.get('2')).toEqual({ id: '2', name: 'From Tab B', age: 40 });
      });

      store.destroy();
      localStorage.removeItem('cross_tab_origin_key');
    });
  });
});
