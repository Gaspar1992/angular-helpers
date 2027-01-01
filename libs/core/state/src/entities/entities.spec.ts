import { computed, effect, PLATFORM_ID, type Signal, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import {
  addEntities,
  addEntity,
  entityConfig,
  type EntityId,
  type EntityMap,
  type EntityState,
  initialEntityState,
  type NamedEntityState,
  patchState,
  removeAllEntities,
  removeEntities,
  removeEntity,
  selectEntities,
  selectEntityById,
  selectEntityCount,
  setAllEntities,
  setEntity,
  signalState,
  type SortComparer,
  type StateStorageAdapter,
  updateEntities,
  updateEntity,
  upsertEntities,
  upsertEntity,
  withStorageSync,
} from '../index';

interface Task {
  id: string;
  title: string;
  done: boolean;
  note?: string;
}

interface Product {
  sku: string;
  name: string;
  price: number;
  tag?: string;
}

function createMemoryStorage(initial: Record<string, string> = {}): {
  adapter: StateStorageAdapter;
  store: Map<string, string>;
  getItem: ReturnType<typeof vi.fn>;
  setItem: ReturnType<typeof vi.fn>;
  removeItem: ReturnType<typeof vi.fn>;
} {
  const store = new Map<string, string>(Object.entries(initial));
  const getItem = vi.fn((key: string) => store.get(key) ?? null);
  const setItem = vi.fn((key: string, value: string) => {
    store.set(key, value);
  });
  const removeItem = vi.fn((key: string) => {
    store.delete(key);
  });

  return {
    adapter: { getItem, setItem, removeItem },
    store,
    getItem,
    setItem,
    removeItem,
  };
}

describe('entity state and updaters', () => {
  describe('initialEntityState & DeepSignal typing', () => {
    it('initializes empty default and named entity states with leaf-signal typing', () => {
      const state = signalState({
        ...initialEntityState<Task>(),
        loading: false,
        selectedId: null as string | null,
      });

      expect(state.entityMap()).toEqual({});
      expect(state.ids()).toEqual([]);
      expect(state.loading()).toBe(false);

      expectTypeOf(state.entityMap).toEqualTypeOf<Signal<EntityMap<Task>>>();
      expectTypeOf(state.ids).toEqualTypeOf<Signal<EntityId[]>>();
      expectTypeOf(state.loading).toEqualTypeOf<Signal<boolean>>();

      const productsConfig = entityConfig({
        collection: 'products',
        selectId: (product: Product) => product.sku,
      });

      const multiState = signalState({
        ...initialEntityState<Task, 'tasks'>({ collection: 'tasks' }),
        ...initialEntityState(productsConfig),
        activeTab: 'tasks' as 'tasks' | 'products',
      });

      expect(multiState.tasksEntityMap()).toEqual({});
      expect(multiState.tasksIds()).toEqual([]);
      expect(multiState.productsEntityMap()).toEqual({});
      expect(multiState.productsIds()).toEqual([]);

      expectTypeOf(multiState.tasksEntityMap).toEqualTypeOf<Signal<EntityMap<Task>>>();
      expectTypeOf(multiState.tasksIds).toEqualTypeOf<Signal<EntityId[]>>();
      expectTypeOf(multiState.productsEntityMap).toEqualTypeOf<Signal<EntityMap<Product>>>();
      expectTypeOf(multiState.productsIds).toEqualTypeOf<Signal<EntityId[]>>();
    });
  });

  describe('addEntity & addEntities', () => {
    it('adds new entities in order and ignores duplicate IDs as no-ops', () => {
      const state = signalState<EntityState<Task>>(initialEntityState<Task>());
      const t1: Task = { id: '1', title: 'Write spec', done: false };
      const t2: Task = { id: '2', title: 'Implement', done: false };

      patchState(state, addEntity(t1));
      expect(state.ids()).toEqual(['1']);
      expect(state.entityMap()).toEqual({ '1': t1 });

      // Adding an existing ID is a no-op with reference stability
      const beforeDuplicate = state();
      patchState(state, addEntity({ id: '1', title: 'Duplicate', done: true }));
      expect(state()).toBe(beforeDuplicate);

      // Batch add skips existing IDs and duplicates within the same batch
      patchState(
        state,
        addEntities([
          { id: '1', title: 'Skip existing', done: true },
          t2,
          { id: '2', title: 'Skip batch dup', done: true },
        ]),
      );
      expect(state.ids()).toEqual(['1', '2']);
      expect(state.entityMap()['2']).toBe(t2);

      // Empty batch or all-existing batch is a no-op
      const beforeNoop = state();
      patchState(state, addEntities([]));
      expect(state()).toBe(beforeNoop);
      patchState(state, addEntities([t1, t2]));
      expect(state()).toBe(beforeNoop);
    });
  });

  describe('setEntity & setAllEntities', () => {
    it('inserts new entities, replaces existing ones while preserving ids reference, and skips identical references', () => {
      const state = signalState<EntityState<Task>>(initialEntityState<Task>());
      const t1: Task = { id: '1', title: 'Initial', done: false, note: 'keep?' };

      patchState(state, setEntity(t1));
      expect(state.ids()).toEqual(['1']);
      expect(state.entityMap()['1']).toBe(t1);

      // Same reference is a no-op
      const beforeSame = state();
      patchState(state, setEntity(t1));
      expect(state()).toBe(beforeSame);

      // Replacing existing entity replaces the entire record and keeps ids array reference
      const idsBeforeReplace = state.ids();
      const replaced: Task = { id: '1', title: 'Replaced', done: true };
      patchState(state, setEntity(replaced));
      expect(state.entityMap()['1']).toBe(replaced);
      expect(state.entityMap()['1'].note).toBeUndefined();
      expect(state.ids()).toBe(idsBeforeReplace);
    });

    it('replaces entire collection with setAllEntities, deduplicates IDs, and skips identical collections', () => {
      const state = signalState<EntityState<Task>>(initialEntityState<Task>());

      // Setting empty on an already empty collection is a no-op
      const emptyBefore = state();
      patchState(state, setAllEntities([]));
      expect(state()).toBe(emptyBefore);

      const t1: Task = { id: '1', title: 'First', done: false };
      const t2: Task = { id: '2', title: 'Second', done: false };
      const t1Override: Task = { id: '1', title: 'First v2', done: true };

      patchState(state, setAllEntities([t1, t2, t1Override]));
      expect(state.ids()).toEqual(['1', '2']);
      expect(state.entityMap()['1']).toBe(t1Override);
      expect(state.entityMap()['2']).toBe(t2);

      // Setting identical refs in identical order is a no-op
      const beforeSame = state();
      patchState(state, setAllEntities([t1Override, t2]));
      expect(state()).toBe(beforeSame);

      // Reordering triggers an update
      patchState(state, setAllEntities([t2, t1Override]));
      expect(state.ids()).toEqual(['2', '1']);
    });
  });

  describe('updateEntity & updateEntities', () => {
    it('updates single entities by partial object or updater function with no-op stability', () => {
      const state = signalState<EntityState<Task>>(initialEntityState<Task>());
      patchState(
        state,
        addEntities([
          { id: '1', title: 'Task A', done: false },
          { id: '2', title: 'Task B', done: false },
        ]),
      );

      // Missing ID is a no-op
      const beforeMissing = state();
      patchState(state, updateEntity({ id: '999', changes: { done: true } }));
      expect(state()).toBe(beforeMissing);

      // Unchanged values are a no-op
      patchState(state, updateEntity({ id: '1', changes: { done: false } }));
      expect(state()).toBe(beforeMissing);

      // Partial update preserves ids reference
      const idsBefore = state.ids();
      patchState(state, updateEntity({ id: '1', changes: { done: true } }));
      expect(state.entityMap()['1']).toEqual({ id: '1', title: 'Task A', done: true });
      expect(state.ids()).toBe(idsBefore);

      // Functional updater receives current entity
      patchState(
        state,
        updateEntity({ id: '2', changes: (task) => ({ title: `${task.title}!` }) }),
      );
      expect(state.entityMap()['2'].title).toBe('Task B!');

      // Updating an entity's own ID migrates both entityMap and ids cleanly
      patchState(state, updateEntity({ id: '2', changes: { id: '2b' } }));
      expect(state.ids()).toEqual(['1', '2b']);
      expect(state.entityMap()['2']).toBeUndefined();
      expect(state.entityMap()['2b']).toEqual({ id: '2b', title: 'Task B!', done: false });
    });

    it('updates multiple entities by ids, predicate, or per-entity array with no-op stability', () => {
      const state = signalState<EntityState<Task>>(initialEntityState<Task>());
      patchState(
        state,
        addEntities([
          { id: '1', title: 'One', done: false },
          { id: '2', title: 'Two', done: false },
          { id: '3', title: 'Three', done: true },
        ]),
      );

      // By IDs
      const idsBefore = state.ids();
      patchState(state, updateEntities({ ids: ['1', '2', 'missing'], changes: { done: true } }));
      expect(state.entityMap()['1'].done).toBe(true);
      expect(state.entityMap()['2'].done).toBe(true);
      expect(state.ids()).toBe(idsBefore);

      // No-op when all matched entities already have those values
      const beforeNoop = state();
      patchState(state, updateEntities({ ids: ['1', '2'], changes: { done: true } }));
      expect(state()).toBe(beforeNoop);

      // By predicate
      patchState(
        state,
        updateEntities({
          predicate: (task) => task.done,
          changes: (task) => ({ title: task.title.toUpperCase() }),
        }),
      );
      expect(selectEntities(state)().map((t) => t.title)).toEqual(['ONE', 'TWO', 'THREE']);

      // By per-entity update array
      patchState(
        state,
        updateEntities([
          { id: '1', changes: { done: false } },
          { id: '3', changes: { title: 'Three!' } },
        ]),
      );
      expect(state.entityMap()['1'].done).toBe(false);
      expect(state.entityMap()['3'].title).toBe('Three!');
    });

    it('renames entity IDs in batch updateEntities for both default id and custom selectId', () => {
      // Default id property
      const taskState = signalState<EntityState<Task>>(initialEntityState<Task>());
      patchState(
        taskState,
        addEntities([
          { id: '1', title: 'One', done: false },
          { id: '2', title: 'Two', done: false },
          { id: '3', title: 'Three', done: true },
        ]),
      );

      patchState(
        taskState,
        updateEntities([
          { id: '1', changes: { id: '1b', title: 'One renamed' } },
          { id: '1b', changes: { done: true } },
          { id: '3', changes: { id: '3b' } },
        ]),
      );

      expect(taskState.ids()).toEqual(['1b', '2', '3b']);
      expect(taskState.entityMap()['1']).toBeUndefined();
      expect(taskState.entityMap()['3']).toBeUndefined();
      expect(taskState.entityMap()['1b']).toEqual({ id: '1b', title: 'One renamed', done: true });
      expect(taskState.entityMap()['2']).toEqual({ id: '2', title: 'Two', done: false });
      expect(taskState.entityMap()['3b']).toEqual({ id: '3b', title: 'Three', done: true });

      // Custom selectId
      const skuConfig = entityConfig({ selectId: (product: Product) => product.sku });
      const productState = signalState(initialEntityState(skuConfig));
      patchState(
        productState,
        addEntities(
          [
            { sku: 'SKU-1', name: 'Keyboard', price: 99 },
            { sku: 'SKU-2', name: 'Mouse', price: 49 },
            { sku: 'SKU-3', name: 'Monitor', price: 299 },
          ],
          skuConfig,
        ),
      );

      patchState(
        productState,
        updateEntities(
          {
            predicate: (product) => product.price < 100,
            changes: (product) => ({ sku: `${product.sku}-SALE`, price: product.price - 10 }),
          },
          skuConfig,
        ),
      );

      expect(productState.ids()).toEqual(['SKU-1-SALE', 'SKU-2-SALE', 'SKU-3']);
      expect(productState.entityMap()['SKU-1']).toBeUndefined();
      expect(productState.entityMap()['SKU-2']).toBeUndefined();
      expect(productState.entityMap()['SKU-1-SALE']).toEqual({
        sku: 'SKU-1-SALE',
        name: 'Keyboard',
        price: 89,
      });
      expect(productState.entityMap()['SKU-2-SALE']).toEqual({
        sku: 'SKU-2-SALE',
        name: 'Mouse',
        price: 39,
      });
      expect(productState.entityMap()['SKU-3']).toEqual({
        sku: 'SKU-3',
        name: 'Monitor',
        price: 299,
      });
    });
  });

  describe('upsertEntity & upsertEntities', () => {
    it('inserts missing records, merges existing records, and skips unchanged upserts', () => {
      const state = signalState<EntityState<Task>>(initialEntityState<Task>());
      const t1: Task = { id: '1', title: 'Initial', done: false, note: 'preserved' };

      patchState(state, upsertEntity(t1));
      expect(state.ids()).toEqual(['1']);
      expect(state.entityMap()['1']).toBe(t1);

      // Identical values are a no-op
      const beforeNoop = state();
      patchState(state, upsertEntity({ id: '1', title: 'Initial', done: false }));
      expect(state()).toBe(beforeNoop);

      // Merging existing record preserves unspecified optional fields and ids reference
      const idsBefore = state.ids();
      patchState(state, upsertEntity({ id: '1', title: 'Updated', done: true }));
      expect(state.entityMap()['1']).toEqual({
        id: '1',
        title: 'Updated',
        done: true,
        note: 'preserved',
      });
      expect(state.ids()).toBe(idsBefore);

      // Batch upsert inserts new and merges existing in one atomic step
      patchState(
        state,
        upsertEntities([
          { id: '1', title: 'Batch Updated', done: true },
          { id: '2', title: 'New Task', done: false },
        ]),
      );
      expect(state.ids()).toEqual(['1', '2']);
      expect(state.entityMap()['1']).toEqual({
        id: '1',
        title: 'Batch Updated',
        done: true,
        note: 'preserved',
      });
      expect(state.entityMap()['2']).toEqual({ id: '2', title: 'New Task', done: false });

      // Empty or unchanged batch is a no-op
      const beforeBatchNoop = state();
      patchState(state, upsertEntities([]));
      expect(state()).toBe(beforeBatchNoop);
      patchState(state, upsertEntities([{ id: '2', title: 'New Task', done: false }]));
      expect(state()).toBe(beforeBatchNoop);
    });
  });

  describe('removeEntity, removeEntities & removeAllEntities', () => {
    it('removes entities by ID, ID list, predicate, or all with no-op stability', () => {
      const state = signalState<EntityState<Task>>(initialEntityState<Task>());

      // Removing from empty collection is a no-op
      const emptyBefore = state();
      patchState(state, removeEntity('1'));
      expect(state()).toBe(emptyBefore);
      patchState(state, removeEntities(['1', '2']));
      expect(state()).toBe(emptyBefore);
      patchState(state, removeAllEntities());
      expect(state()).toBe(emptyBefore);

      patchState(
        state,
        addEntities([
          { id: '1', title: 'A', done: true },
          { id: '2', title: 'B', done: false },
          { id: '3', title: 'C', done: true },
          { id: '4', title: 'D', done: false },
        ]),
      );

      // Remove single
      patchState(state, removeEntity('2'));
      expect(state.ids()).toEqual(['1', '3', '4']);
      expect(state.entityMap()['2']).toBeUndefined();

      // Remove by predicate
      patchState(
        state,
        removeEntities((task) => task.done),
      );
      expect(state.ids()).toEqual(['4']);

      // Non-matching predicate is a no-op
      const beforePredicateNoop = state();
      patchState(
        state,
        removeEntities((task) => task.done),
      );
      expect(state()).toBe(beforePredicateNoop);

      // Remove all
      patchState(state, removeAllEntities());
      expect(state.ids()).toEqual([]);
      expect(state.entityMap()).toEqual({});

      // Second removeAllEntities is a no-op
      const afterClear = state();
      patchState(state, removeAllEntities());
      expect(state()).toBe(afterClear);
    });
  });

  describe('custom selectId & named collections', () => {
    it('supports custom selectId without an id property', () => {
      const skuConfig = entityConfig({ selectId: (product: Product) => product.sku });
      const state = signalState(initialEntityState(skuConfig));

      const products = selectEntities(state, skuConfig);
      const count = selectEntityCount(state, skuConfig);
      const selected = selectEntityById(state, 'SKU-2', skuConfig);

      patchState(
        state,
        addEntities(
          [
            { sku: 'SKU-1', name: 'Keyboard', price: 99 },
            { sku: 'SKU-2', name: 'Mouse', price: 49 },
          ],
          skuConfig,
        ),
      );

      expect(count()).toBe(2);
      expect(products().map((p) => p.sku)).toEqual(['SKU-1', 'SKU-2']);
      expect(selected()).toEqual({ sku: 'SKU-2', name: 'Mouse', price: 49 });

      patchState(
        state,
        updateEntity({ id: 'SKU-2', changes: { price: 39 } }, skuConfig),
        upsertEntity({ sku: 'SKU-3', name: 'Monitor', price: 299 }, skuConfig),
      );
      expect(selected()?.price).toBe(39);
      expect(count()).toBe(3);

      patchState(state, removeEntity('SKU-1', skuConfig));
      expect(state.ids()).toEqual(['SKU-2', 'SKU-3']);
    });

    it('isolates multiple named collections in a single signalState', () => {
      const tasksConfig = entityConfig({ collection: 'tasks' });
      const productsConfig = entityConfig({
        collection: 'products',
        selectId: (product: Product) => product.sku,
      });

      interface WorkspaceState
        extends NamedEntityState<Task, 'tasks'>, NamedEntityState<Product, 'products'> {
        loading: boolean;
      }

      const state = signalState<WorkspaceState>({
        ...initialEntityState<Task, 'tasks'>(tasksConfig),
        ...initialEntityState(productsConfig),
        loading: true,
      });

      const tasks = selectEntities(state, tasksConfig);
      const taskCount = selectEntityCount(state, tasksConfig);
      const products = selectEntities(state, productsConfig);
      const productBySku = selectEntityById(state, 'SKU-1', productsConfig);

      patchState(
        state,
        addEntity({ id: 't1', title: 'Ship', done: false }, tasksConfig),
        addEntity({ sku: 'SKU-1', name: 'Dock', price: 120 }, productsConfig),
        { loading: false },
      );

      expect(state.loading()).toBe(false);
      expect(taskCount()).toBe(1);
      expect(tasks()).toEqual([{ id: 't1', title: 'Ship', done: false }]);
      expect(products()).toEqual([{ sku: 'SKU-1', name: 'Dock', price: 120 }]);
      expect(productBySku()?.name).toBe('Dock');

      // Clearing products does not affect tasks
      patchState(state, removeAllEntities(productsConfig));
      expect(products()).toEqual([]);
      expect(tasks()).toHaveLength(1);
    });
  });

  describe('derived signal helpers & atomic patchState emissions', () => {
    it('emits once for atomic multi-updater patchState and tracks fine-grained dependencies', () => {
      TestBed.configureTestingModule({});

      const state = signalState({
        ...initialEntityState<Task>(),
        loading: true,
        selectedId: null as string | null,
      });

      const entities = selectEntities(state);
      const count = selectEntityCount(state);
      const selectedTask = selectEntityById(state, state.selectedId);

      let entitiesRuns = 0;
      let countRuns = 0;
      const trackedEntities = computed(() => {
        entitiesRuns++;
        return entities();
      });
      const trackedCount = computed(() => {
        countRuns++;
        return count();
      });

      expect(trackedEntities()).toEqual([]);
      expect(trackedCount()).toBe(0);
      expect(selectedTask()).toBeUndefined();
      expect(entitiesRuns).toBe(1);
      expect(countRuns).toBe(1);

      const emissions: string[] = [];
      TestBed.runInInjectionContext(() => {
        effect(() => {
          emissions.push(`${count()}:${state.loading()}:${selectedTask()?.title ?? 'none'}`);
        });
      });

      TestBed.tick();
      expect(emissions).toEqual(['0:true:none']);

      // Atomic upsert + UI flag + selectedId in a single signal emission
      patchState(state, upsertEntity({ id: 't1', title: 'Review PR', done: false }), {
        loading: false,
        selectedId: 't1',
      });

      TestBed.tick();
      expect(emissions).toEqual(['0:true:none', '1:false:Review PR']);
      expect(trackedEntities()).toHaveLength(1);
      expect(trackedCount()).toBe(1);
      expect(entitiesRuns).toBe(2);
      expect(countRuns).toBe(2);

      // Updating unrelated loading flag does not recompute entity selectors
      patchState(state, { loading: true });
      expect(trackedEntities()).toHaveLength(1);
      expect(trackedCount()).toBe(1);
      expect(entitiesRuns).toBe(2);
      expect(countRuns).toBe(2);

      // In-place entity update recomputes entities but NOT count
      patchState(state, updateEntity({ id: 't1', changes: { done: true } }));
      expect(trackedEntities()[0].done).toBe(true);
      expect(trackedCount()).toBe(1);
      expect(entitiesRuns).toBe(3);
      expect(countRuns).toBe(2);
    });

    it('works with plain Signal<EntityState<T>> and safely handles prototype keys', () => {
      const plain = signal<EntityState<Task>>({
        entityMap: { '1': { id: '1', title: 'Plain', done: false } },
        ids: ['1'],
      });

      expect(selectEntities(plain)()).toEqual([{ id: '1', title: 'Plain', done: false }]);
      expect(selectEntityCount(plain)()).toBe(1);
      expect(selectEntityById(plain, '1')()?.title).toBe('Plain');
      expect(selectEntityById(plain, 'toString')()).toBeUndefined();
      expect(selectEntityById(plain, null)()).toBeUndefined();
    });
  });

  describe('withStorageSync integration', () => {
    it('hydrates and persists normalized entity state without custom serializers', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
      });

      const persisted: EntityState<Task> & { selectedId: string | null } = {
        entityMap: {
          '1': { id: '1', title: 'Hydrated task', done: true },
        },
        ids: ['1'],
        selectedId: '1',
      };

      const mem = createMemoryStorage({
        'app:tasks': JSON.stringify(persisted),
      });

      TestBed.runInInjectionContext(() => {
        const state = signalState({
          ...initialEntityState<Task>(),
          selectedId: null as string | null,
        });

        withStorageSync(state, {
          key: 'app:tasks',
          storage: mem.adapter,
        });

        const tasks = selectEntities(state);
        const selected = selectEntityById(state, state.selectedId);

        // Hydrated cleanly from plain JSON
        expect(tasks()).toEqual([{ id: '1', title: 'Hydrated task', done: true }]);
        expect(selected()?.title).toBe('Hydrated task');

        TestBed.tick();
        expect(mem.setItem).not.toHaveBeenCalled();

        // Entity updater triggers clean JSON persistence
        patchState(state, addEntity({ id: '2', title: 'Persisted task', done: false }), {
          selectedId: '2',
        });
        TestBed.tick();

        expect(mem.setItem).toHaveBeenCalledTimes(1);
        const rawSaved = mem.store.get('app:tasks');
        expect(rawSaved).toBeDefined();
        expect(JSON.parse(rawSaved ?? '{}')).toEqual({
          entityMap: {
            '1': { id: '1', title: 'Hydrated task', done: true },
            '2': { id: '2', title: 'Persisted task', done: false },
          },
          ids: ['1', '2'],
          selectedId: '2',
        });
      });
    });
  });

  describe('mixed string and number entity ID key normalization', () => {
    interface MixedIdItem {
      id: EntityId;
      title: string;
      done: boolean;
    }

    it('keeps ids, entityMap, selectEntityCount, and selectEntities synchronized for removeEntity and removeEntities', () => {
      const state = signalState<EntityState<MixedIdItem>>(initialEntityState<MixedIdItem>());
      const entities = selectEntities(state);
      const count = selectEntityCount(state);

      patchState(
        state,
        addEntities([
          { id: 1, title: 'One', done: false },
          { id: 2, title: 'Two', done: false },
          { id: 3, title: 'Three', done: false },
        ]),
      );

      // Remove a numeric entity using a string ID
      patchState(state, removeEntity('1'));
      expect(state.ids()).toEqual([2, 3]);
      expect(state.entityMap()[1]).toBeUndefined();
      expect(count()).toBe(2);
      expect(entities().map((item) => item.id)).toEqual([2, 3]);

      // Remove multiple numeric entities using mixed string and number IDs
      patchState(state, removeEntities(['2', 3, 'missing']));
      expect(state.ids()).toEqual([]);
      expect(state.entityMap()).toEqual({});
      expect(count()).toBe(0);
      expect(entities()).toEqual([]);
    });

    it('preserves ids reference and avoids recomputing selectEntityCount on in-place updateEntity with string lookup ID', () => {
      const state = signalState<EntityState<MixedIdItem>>(initialEntityState<MixedIdItem>());
      const entities = selectEntities(state);
      const count = selectEntityCount(state);

      let countRuns = 0;
      const trackedCount = computed(() => {
        countRuns++;
        return count();
      });

      patchState(
        state,
        addEntities([
          { id: 1, title: 'One', done: false },
          { id: 2, title: 'Two', done: false },
        ]),
      );

      expect(trackedCount()).toBe(2);
      expect(countRuns).toBe(1);

      const idsBefore = state.ids();
      patchState(state, updateEntity({ id: '1', changes: { title: 'One updated' } }));

      expect(state.ids()).toBe(idsBefore);
      expect(state.ids()).toEqual([1, 2]);
      expect(state.entityMap()[1]).toEqual({ id: 1, title: 'One updated', done: false });
      expect(trackedCount()).toBe(2);
      expect(countRuns).toBe(1);
      expect(entities()).toEqual([
        { id: 1, title: 'One updated', done: false },
        { id: 2, title: 'Two', done: false },
      ]);
    });

    it('updates ids and deduplicates cross-type ID collisions in updateEntity', () => {
      const state = signalState<EntityState<MixedIdItem>>(initialEntityState<MixedIdItem>());
      const entities = selectEntities(state);
      const count = selectEntityCount(state);

      patchState(
        state,
        addEntities([
          { id: 1, title: 'One', done: false },
          { id: 2, title: 'Two', done: false },
        ]),
      );

      // Rename numeric entity looked up by string ID to a new numeric ID
      patchState(state, updateEntity({ id: '1', changes: { id: 10 } }));
      expect(state.ids()).toEqual([10, 2]);
      expect(state.entityMap()[1]).toBeUndefined();
      expect(state.entityMap()[10]).toEqual({ id: 10, title: 'One', done: false });
      expect(count()).toBe(2);
      expect(entities().map((item) => item.id)).toEqual([10, 2]);

      // Rename entity 10 to '2' when numeric entity 2 already exists: deduplicates ids
      patchState(state, updateEntity({ id: 10, changes: { id: '2', title: 'Merged' } }));
      expect(state.ids()).toEqual(['2']);
      expect(state.entityMap()[10]).toBeUndefined();
      expect(state.entityMap()['2']).toEqual({ id: '2', title: 'Merged', done: false });
      expect(count()).toBe(1);
      expect(entities()).toEqual([{ id: '2', title: 'Merged', done: false }]);
    });

    it('normalizes mixed-type lookups, renames, collisions, and ids stability in updateEntities', () => {
      const state = signalState<EntityState<MixedIdItem>>(initialEntityState<MixedIdItem>());
      const entities = selectEntities(state);
      const count = selectEntityCount(state);

      patchState(
        state,
        addEntities([
          { id: 1, title: 'One', done: false },
          { id: 2, title: 'Two', done: false },
          { id: 3, title: 'Three', done: false },
        ]),
      );

      // In-place batch update by string IDs preserves ids reference
      const idsBefore = state.ids();
      patchState(state, updateEntities({ ids: ['1', '2'], changes: { done: true } }));
      expect(state.ids()).toBe(idsBefore);
      expect(state.entityMap()[1].done).toBe(true);
      expect(state.entityMap()[2].done).toBe(true);
      expect(count()).toBe(3);

      // Per-entity batch array with string lookup IDs, rename, and cross-type collision
      patchState(
        state,
        updateEntities([
          { id: '1', changes: { id: '2', title: 'One->Two' } },
          { id: '3', changes: { id: 30, title: 'Three->Thirty' } },
        ]),
      );
      expect(state.ids()).toEqual(['2', 30]);
      expect(state.entityMap()[1]).toBeUndefined();
      expect(state.entityMap()[3]).toBeUndefined();
      expect(state.entityMap()['2']).toEqual({ id: '2', title: 'One->Two', done: true });
      expect(state.entityMap()[30]).toEqual({ id: 30, title: 'Three->Thirty', done: false });
      expect(count()).toBe(2);
      expect(entities()).toEqual([
        { id: '2', title: 'One->Two', done: true },
        { id: 30, title: 'Three->Thirty', done: false },
      ]);
    });

    it('handles signed zero (-0 / 0) and Object.prototype keys safely', () => {
      const state = signalState<EntityState<MixedIdItem>>(initialEntityState<MixedIdItem>());
      const entities = selectEntities(state);
      const count = selectEntityCount(state);

      patchState(
        state,
        addEntities([
          { id: 0, title: 'Zero', done: false },
          { id: 1, title: 'One', done: false },
        ]),
      );

      // Prototype key lookup is a safe no-op when not an own property
      const beforeProto = state();
      patchState(state, removeEntity('toString'));
      expect(state()).toBe(beforeProto);
      patchState(state, removeEntities(['toString', 'constructor']));
      expect(state()).toBe(beforeProto);
      patchState(state, updateEntity({ id: 'toString', changes: { done: true } }));
      expect(state()).toBe(beforeProto);

      // Updating entity 0 via -0 preserves ids reference
      const idsBefore = state.ids();
      patchState(state, updateEntity({ id: -0, changes: { title: 'Zero updated' } }));
      expect(state.ids()).toBe(idsBefore);
      expect(state.entityMap()[0].title).toBe('Zero updated');
      expect(count()).toBe(2);

      // Removing entity 0 via -0 removes both entityMap entry and ids entry
      patchState(state, removeEntity(-0));
      expect(state.ids()).toEqual([1]);
      expect(state.entityMap()[0]).toBeUndefined();
      expect(count()).toBe(1);
      expect(entities()).toEqual([{ id: 1, title: 'One', done: false }]);

      // Own property named 'toString' can be added, updated, and removed cleanly
      patchState(state, addEntity({ id: 'toString', title: 'Proto key', done: false }));
      patchState(state, updateEntity({ id: 'toString', changes: { done: true } }));
      expect(state.entityMap()['toString']).toEqual({
        id: 'toString',
        title: 'Proto key',
        done: true,
      });
      patchState(state, removeEntity('toString'));
      expect(state.ids()).toEqual([1]);
      expect(count()).toBe(1);
    });
  });

  describe('sortComparer', () => {
    const byTitle: SortComparer<Task> = (a, b) => a.title.localeCompare(b.title);

    it('keeps ids sorted across addEntity, addEntities, setEntity, and setAllEntities', () => {
      const sortedConfig = entityConfig({ sortComparer: byTitle });
      const state = signalState(initialEntityState(sortedConfig));
      const tasks = selectEntities(state, sortedConfig);

      expectTypeOf(state.entityMap).toEqualTypeOf<Signal<EntityMap<Task>>>();
      expectTypeOf(tasks).toEqualTypeOf<Signal<Task[]>>();

      const originalIds = state.ids();
      patchState(state, addEntity({ id: '1', title: 'Zebra', done: false }, sortedConfig));
      patchState(state, addEntity({ id: '2', title: 'Alpha', done: false }, sortedConfig));
      expect(originalIds).toEqual([]);
      expect(state.ids()).toEqual(['2', '1']);
      expect(tasks().map((t) => t.title)).toEqual(['Alpha', 'Zebra']);

      // addEntities inserts in sorted order
      patchState(
        state,
        addEntities(
          [
            { id: '3', title: 'Mango', done: false },
            { id: '4', title: 'Banana', done: false },
          ],
          sortedConfig,
        ),
      );
      expect(state.ids()).toEqual(['2', '4', '3', '1']);
      expect(tasks().map((t) => t.title)).toEqual(['Alpha', 'Banana', 'Mango', 'Zebra']);

      // setEntity inserting a new item maintains sort order
      patchState(state, setEntity({ id: '5', title: 'Cherry', done: false }, sortedConfig));
      expect(state.ids()).toEqual(['2', '4', '5', '3', '1']);

      // setEntity replacing an existing item without changing sort order preserves ids reference
      const idsBeforeNonSortSet = state.ids();
      patchState(state, setEntity({ id: '5', title: 'Cherry', done: true }, sortedConfig));
      expect(state.ids()).toBe(idsBeforeNonSortSet);
      expect(state.entityMap()['5'].done).toBe(true);

      // setEntity replacing an existing item and changing its sorted field re-sorts ids
      patchState(state, setEntity({ id: '1', title: 'Aardvark', done: false }, sortedConfig));
      expect(state.ids()).toEqual(['1', '2', '4', '5', '3']);
      expect(tasks().map((t) => t.title)).toEqual([
        'Aardvark',
        'Alpha',
        'Banana',
        'Cherry',
        'Mango',
      ]);

      // setAllEntities sorts the full replacement batch
      patchState(
        state,
        setAllEntities(
          [
            { id: 'b', title: 'Beta', done: false },
            { id: 'a', title: 'Alpha', done: false },
            { id: 'c', title: 'Gamma', done: false },
          ],
          sortedConfig,
        ),
      );
      expect(state.ids()).toEqual(['a', 'b', 'c']);

      // setAllEntities with identical sorted ID order preserves ids reference
      const idsBeforeSetAll = state.ids();
      patchState(
        state,
        setAllEntities(
          [
            { id: 'c', title: 'Gamma', done: true },
            { id: 'a', title: 'Alpha', done: true },
            { id: 'b', title: 'Beta', done: true },
          ],
          sortedConfig,
        ),
      );
      expect(state.ids()).toBe(idsBeforeSetAll);
      expect(state.entityMap()['a'].done).toBe(true);
    });

    it('re-sorts on updateEntity, updateEntities, upsertEntity, and upsertEntities while preserving ids reference when order is unchanged', () => {
      const tasksConfig = entityConfig({
        collection: 'tasks',
        sortComparer: byTitle,
      });

      const state = signalState({
        ...initialEntityState(tasksConfig),
      });
      const tasks = selectEntities(state, tasksConfig);

      expectTypeOf(state.tasksEntityMap).toEqualTypeOf<Signal<EntityMap<Task>>>();
      expectTypeOf(state.tasksIds).toEqualTypeOf<Signal<EntityId[]>>();

      patchState(
        state,
        addEntities(
          [
            { id: '1', title: 'Delta', done: false },
            { id: '2', title: 'Bravo', done: false },
            { id: '3', title: 'Charlie', done: false },
          ],
          tasksConfig,
        ),
      );
      expect(state.tasksIds()).toEqual(['2', '3', '1']);

      // updateEntity on a non-sort field preserves tasksIds reference
      const idsBeforeUpdate = state.tasksIds();
      patchState(state, updateEntity({ id: '2', changes: { done: true } }, tasksConfig));
      expect(state.tasksIds()).toBe(idsBeforeUpdate);
      expect(state.tasksEntityMap()['2'].done).toBe(true);

      // updateEntity changing the sorted field re-sorts tasksIds
      patchState(state, updateEntity({ id: '1', changes: { title: 'Alpha' } }, tasksConfig));
      expect(state.tasksIds()).toEqual(['1', '2', '3']);
      expect(tasks().map((t) => t.title)).toEqual(['Alpha', 'Bravo', 'Charlie']);

      // updateEntities on non-sort field preserves tasksIds reference
      const idsBeforeBatchUpdate = state.tasksIds();
      patchState(state, updateEntities({ ids: ['1', '3'], changes: { done: true } }, tasksConfig));
      expect(state.tasksIds()).toBe(idsBeforeBatchUpdate);

      // updateEntities changing sorted field re-sorts tasksIds
      patchState(
        state,
        updateEntities(
          [
            { id: '1', changes: { title: 'Zulu' } },
            { id: '3', changes: { title: 'Aaron' } },
          ],
          tasksConfig,
        ),
      );
      expect(state.tasksIds()).toEqual(['3', '2', '1']);

      // upsertEntity on existing entity without changing sort order preserves tasksIds reference
      const idsBeforeUpsert = state.tasksIds();
      patchState(state, upsertEntity({ id: '2', title: 'Bravo', done: false }, tasksConfig));
      expect(state.tasksIds()).toBe(idsBeforeUpsert);

      // upsertEntity inserting new entity maintains sort order
      patchState(state, upsertEntity({ id: '4', title: 'Echo', done: false }, tasksConfig));
      expect(state.tasksIds()).toEqual(['3', '2', '4', '1']);

      // upsertEntities mixing insert and sort-changing update maintains sort order
      patchState(
        state,
        upsertEntities(
          [
            { id: '5', title: 'Foxtrot', done: false },
            { id: '1', title: 'Aardvark', done: false },
          ],
          tasksConfig,
        ),
      );
      expect(state.tasksIds()).toEqual(['1', '3', '2', '4', '5']);
      expect(tasks().map((t) => t.title)).toEqual([
        'Aardvark',
        'Aaron',
        'Bravo',
        'Echo',
        'Foxtrot',
      ]);

      // removeEntity / removeEntities preserve remaining sorted order without re-sorting
      patchState(state, removeEntity('2', tasksConfig));
      expect(state.tasksIds()).toEqual(['1', '3', '4', '5']);

      patchState(state, removeEntities(['1', '5'], tasksConfig));
      expect(state.tasksIds()).toEqual(['3', '4']);

      patchState(state, removeAllEntities(tasksConfig));
      expect(state.tasksIds()).toEqual([]);
    });

    it('supports combining collection, custom selectId, and sortComparer', () => {
      const productsConfig = entityConfig({
        collection: 'products',
        selectId: (product: Product) => product.sku,
        sortComparer: (a, b) => a.price - b.price,
      });

      const state = signalState({
        ...initialEntityState(productsConfig),
      });
      const products = selectEntities(state, productsConfig);

      patchState(
        state,
        addEntities(
          [
            { sku: 'p-exp', name: 'Pro', price: 99 },
            { sku: 'p-free', name: 'Free', price: 0 },
            { sku: 'p-std', name: 'Standard', price: 29 },
          ],
          productsConfig,
        ),
      );

      expect(state.productsIds()).toEqual(['p-free', 'p-std', 'p-exp']);
      expect(products().map((p) => p.sku)).toEqual(['p-free', 'p-std', 'p-exp']);

      patchState(state, updateEntity({ id: 'p-exp', changes: { price: 15 } }, productsConfig));
      expect(state.productsIds()).toEqual(['p-free', 'p-exp', 'p-std']);
    });

    it('invokes sortComparer at most twice and preserves ids reference on non-sort single-entity updates', () => {
      let comparisons = 0;
      const countedByTitle: SortComparer<Task> = (a, b) => {
        comparisons++;
        return a.title.localeCompare(b.title, 'en', { numeric: true });
      };
      const sortedConfig = entityConfig({ sortComparer: countedByTitle });
      const state = signalState(initialEntityState(sortedConfig));

      // Single-element collection requires 0 comparisons on non-sort update
      patchState(state, addEntity({ id: 'solo', title: 'Item 001', done: false }, sortedConfig));
      const soloIdsBefore = state.ids();
      comparisons = 0;
      patchState(state, updateEntity({ id: 'solo', changes: { done: true } }, sortedConfig));
      expect(comparisons).toBe(0);
      expect(state.ids()).toBe(soloIdsBefore);

      // Populate 100 sorted entities
      const initialTasks: Task[] = Array.from({ length: 100 }, (_, i) => ({
        id: `t-${i}`,
        title: `Item ${String(i * 2).padStart(4, '0')}`,
        done: false,
      }));
      patchState(state, setAllEntities(initialTasks, sortedConfig));

      // Middle updateEntity (non-sort)
      const idsBeforeMid = state.ids();
      comparisons = 0;
      patchState(state, updateEntity({ id: 't-50', changes: { done: true } }, sortedConfig));
      expect(comparisons).toBeLessThanOrEqual(2);
      expect(state.ids()).toBe(idsBeforeMid);

      // Index 0 updateEntity (non-sort) — only right neighbor checked
      comparisons = 0;
      patchState(state, updateEntity({ id: 't-0', changes: { done: true } }, sortedConfig));
      expect(comparisons).toBeLessThanOrEqual(1);
      expect(state.ids()).toBe(idsBeforeMid);

      // Index N - 1 updateEntity (non-sort) — only left neighbor checked
      comparisons = 0;
      patchState(state, updateEntity({ id: 't-99', changes: { done: true } }, sortedConfig));
      expect(comparisons).toBeLessThanOrEqual(1);
      expect(state.ids()).toBe(idsBeforeMid);

      // setEntity on existing item (non-sort)
      comparisons = 0;
      patchState(state, setEntity({ id: 't-25', title: 'Item 0050', done: true }, sortedConfig));
      expect(comparisons).toBeLessThanOrEqual(2);
      expect(state.ids()).toBe(idsBeforeMid);

      // upsertEntity on existing item (non-sort)
      comparisons = 0;
      patchState(state, upsertEntity({ id: 't-75', title: 'Item 0150', done: true }, sortedConfig));
      expect(comparisons).toBeLessThanOrEqual(2);
      expect(state.ids()).toBe(idsBeforeMid);
    });

    it('inserts new entities in O(log N) comparisons matching Array.prototype.sort order', () => {
      const numericComparer: SortComparer<Product> = (a, b) => a.price - b.price;
      let comparisons = 0;
      const countedComparer: SortComparer<Product> = (a, b) => {
        comparisons++;
        return numericComparer(a, b);
      };
      const productsConfig = entityConfig({
        selectId: (product: Product) => product.sku,
        sortComparer: countedComparer,
      });
      const state = signalState(initialEntityState(productsConfig));

      const initialProducts: Product[] = Array.from({ length: 100 }, (_, i) => ({
        sku: `p-${i}`,
        name: `Product ${i}`,
        price: (i + 1) * 10,
      }));
      patchState(state, setAllEntities(initialProducts, productsConfig));

      const assertSortedMatchesFullSort = () => {
        const map = state.entityMap();
        const expected = [...state.ids()].sort((a, b) => numericComparer(map[a], map[b]));
        expect(state.ids()).toEqual(expected);
      };

      // addEntity into middle
      let sizeBefore = state.ids().length;
      comparisons = 0;
      patchState(state, addEntity({ sku: 'p-mid', name: 'Mid', price: 505 }, productsConfig));
      expect(comparisons).toBeLessThanOrEqual(Math.ceil(Math.log2(sizeBefore + 1)) + 1);
      assertSortedMatchesFullSort();

      // setEntity inserting at index 0
      sizeBefore = state.ids().length;
      comparisons = 0;
      patchState(state, setEntity({ sku: 'p-first', name: 'First', price: 1 }, productsConfig));
      expect(comparisons).toBeLessThanOrEqual(Math.ceil(Math.log2(sizeBefore + 1)) + 1);
      expect(state.ids()[0]).toBe('p-first');
      assertSortedMatchesFullSort();

      // upsertEntity inserting at index N
      sizeBefore = state.ids().length;
      comparisons = 0;
      patchState(
        state,
        upsertEntity({ sku: 'p-last', name: 'Last', price: 99999 }, productsConfig),
      );
      expect(comparisons).toBeLessThanOrEqual(Math.ceil(Math.log2(sizeBefore + 1)) + 1);
      expect(state.ids()[state.ids().length - 1]).toBe('p-last');
      assertSortedMatchesFullSort();
    });

    it('repositions entities accurately on sort-key changes including index 0 and N - 1 boundaries', () => {
      const numericComparer: SortComparer<Product> = (a, b) => a.price - b.price;
      let comparisons = 0;
      const countedComparer: SortComparer<Product> = (a, b) => {
        comparisons++;
        return numericComparer(a, b);
      };
      const productsConfig = entityConfig({
        selectId: (product: Product) => product.sku,
        sortComparer: countedComparer,
      });
      const state = signalState(initialEntityState(productsConfig));

      const initialProducts: Product[] = Array.from({ length: 100 }, (_, i) => ({
        sku: `p-${i}`,
        name: `Product ${i}`,
        price: (i + 1) * 10,
      }));
      patchState(state, setAllEntities(initialProducts, productsConfig));

      const maxMoveComparisons = Math.ceil(Math.log2(101)) + 2;

      // Move last element to index 0 via updateEntity
      comparisons = 0;
      patchState(state, updateEntity({ id: 'p-99', changes: { price: 1 } }, productsConfig));
      expect(comparisons).toBeLessThanOrEqual(maxMoveComparisons);
      expect(state.ids()[0]).toBe('p-99');

      // Move index 0 element to index N - 1 via setEntity
      comparisons = 0;
      patchState(
        state,
        setEntity({ sku: 'p-99', name: 'Product 99', price: 50000 }, productsConfig),
      );
      expect(comparisons).toBeLessThanOrEqual(maxMoveComparisons);
      expect(state.ids()[state.ids().length - 1]).toBe('p-99');

      // Move element left into middle via upsertEntity
      comparisons = 0;
      patchState(
        state,
        upsertEntity({ sku: 'p-99', name: 'Product 99', price: 255 }, productsConfig),
      );
      expect(comparisons).toBeLessThanOrEqual(maxMoveComparisons);
      expect(state.ids().indexOf('p-99')).toBe(25);

      // Move element right into middle via updateEntity
      comparisons = 0;
      patchState(state, updateEntity({ id: 'p-99', changes: { price: 755 } }, productsConfig));
      expect(comparisons).toBeLessThanOrEqual(maxMoveComparisons);
      expect(state.ids().indexOf('p-99')).toBe(75);

      const map = state.entityMap();
      const expected = [...state.ids()].sort((a, b) => numericComparer(map[a], map[b]));
      expect(state.ids()).toEqual(expected);
    });

    it('preserves tie-breaking stability on equal-key inserts, non-sort updates, and moves', () => {
      let comparisons = 0;
      const byPrice: SortComparer<Product> = (a, b) => {
        comparisons++;
        return a.price - b.price;
      };
      const productsConfig = entityConfig({
        selectId: (product: Product) => product.sku,
        sortComparer: byPrice,
      });
      const state = signalState(initialEntityState(productsConfig));

      patchState(
        state,
        setAllEntities(
          [
            { sku: 'a', name: 'A', price: 10 },
            { sku: 'b1', name: 'B1', price: 20 },
            { sku: 'b2', name: 'B2', price: 20 },
            { sku: 'c', name: 'C', price: 30 },
          ],
          productsConfig,
        ),
      );

      // Newly inserted equal-key items land after existing equal-key items
      patchState(state, addEntity({ sku: 'b3', name: 'B3', price: 20 }, productsConfig));
      expect(state.ids()).toEqual(['a', 'b1', 'b2', 'b3', 'c']);

      patchState(state, setEntity({ sku: 'b4', name: 'B4', price: 20 }, productsConfig));
      expect(state.ids()).toEqual(['a', 'b1', 'b2', 'b3', 'b4', 'c']);

      patchState(state, upsertEntity({ sku: 'b5', name: 'B5', price: 20 }, productsConfig));
      expect(state.ids()).toEqual(['a', 'b1', 'b2', 'b3', 'b4', 'b5', 'c']);

      // Non-sort update on equal-key item does not move it and preserves ids reference
      const idsBefore = state.ids();
      comparisons = 0;
      patchState(
        state,
        updateEntity({ id: 'b2', changes: { name: 'B2-updated' } }, productsConfig),
      );
      expect(comparisons).toBeLessThanOrEqual(2);
      expect(state.ids()).toBe(idsBefore);

      // Moving an item from right into an equal-key group places it after existing equal keys (matching Array.prototype.sort)
      patchState(state, addEntity({ sku: 'd', name: 'D', price: 40 }, productsConfig));
      patchState(state, updateEntity({ id: 'd', changes: { price: 20 } }, productsConfig));
      expect(state.ids()).toEqual(['a', 'b1', 'b2', 'b3', 'b4', 'b5', 'd', 'c']);

      // Moving an item from left into an equal-key group places it before existing equal keys (matching Array.prototype.sort)
      patchState(state, addEntity({ sku: 'z', name: 'Z', price: 1 }, productsConfig));
      patchState(state, updateEntity({ id: 'z', changes: { price: 20 } }, productsConfig));
      expect(state.ids()).toEqual(['a', 'z', 'b1', 'b2', 'b3', 'b4', 'b5', 'd', 'c']);
    });

    it('handles ID renames, mixed-type ID lookups, and collisions in sorted updateEntity', () => {
      interface MixedTask {
        id: EntityId;
        title: string;
        done: boolean;
      }

      let comparisons = 0;
      const byMixedTitle: SortComparer<MixedTask> = (a, b) => {
        comparisons++;
        return a.title.localeCompare(b.title);
      };
      const sortedConfig = entityConfig({ sortComparer: byMixedTitle });
      const state = signalState<EntityState<MixedTask>>(initialEntityState(sortedConfig));

      patchState(
        state,
        setAllEntities(
          [
            { id: 1, title: 'Alpha', done: false },
            { id: 2, title: 'Bravo', done: false },
            { id: 3, title: 'Charlie', done: false },
            { id: 4, title: 'Delta', done: false },
          ],
          sortedConfig,
        ),
      );

      // Mixed-type string lookup without ID or sort-key change preserves ids reference
      const idsBefore = state.ids();
      comparisons = 0;
      patchState(state, updateEntity({ id: '2', changes: { done: true } }, sortedConfig));
      expect(comparisons).toBeLessThanOrEqual(2);
      expect(state.ids()).toBe(idsBefore);

      // ID rename without sort-key change keeps sorted position with <= 2 comparisons
      comparisons = 0;
      patchState(state, updateEntity({ id: 2, changes: { id: 'two' } }, sortedConfig));
      expect(comparisons).toBeLessThanOrEqual(2);
      expect(state.ids()).toEqual([1, 'two', 3, 4]);
      expect(state.entityMap()[2]).toBeUndefined();
      expect(state.entityMap()['two'].title).toBe('Bravo');

      // ID rename with sort-key change moves to index 0
      patchState(
        state,
        updateEntity({ id: 4, changes: { id: 40, title: 'Aardvark' } }, sortedConfig),
      );
      expect(state.ids()).toEqual([40, 1, 'two', 3]);

      // ID rename colliding with existing ID deduplicates and repositions
      patchState(
        state,
        updateEntity({ id: 40, changes: { id: '1', title: 'Zulu' } }, sortedConfig),
      );
      expect(state.ids()).toEqual(['two', 3, '1']);
      expect(state.entityMap()[40]).toBeUndefined();
      expect(state.entityMap()['1'].title).toBe('Zulu');
    });
  });
});
