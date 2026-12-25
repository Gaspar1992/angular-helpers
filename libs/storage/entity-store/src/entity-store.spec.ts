import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  computed,
  createEnvironmentInjector,
  EnvironmentInjector,
  PLATFORM_ID,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EntityStore, injectEntityStore } from './entity-store';
import { STORAGE_LOGGER, STORAGE_TRANSPORT } from '@angular-helpers/storage';
import { InMemoryStorageTransport } from '@angular-helpers/storage/transports';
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
        undefined,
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
        undefined,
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
        undefined,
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
      expect(mockTransport.write).toHaveBeenCalledWith('set_all_empty_store', [], undefined);
    });
  });

  describe('Compile-time Type Safety', () => {
    it('should enforce idKey assignability to Id and typed storageOptions.validator', () => {
      interface Other {
        code: number;
      }

      // Valid usages
      const validStore = new EntityStore<string, User>({
        idKey: 'id',
        storageOptions: {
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

      expect(typeof invalidIdKey).toBe('function');
      expect(typeof invalidNumericIdKey).toBe('function');
      expect(typeof invalidValidator).toBe('function');
    });
  });
});
