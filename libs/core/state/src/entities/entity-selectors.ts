import { computed, isSignal, type Signal } from '@angular/core';
import {
  type EntityConfig,
  type EntityId,
  type EntityIdSource,
  type EntityMap,
  type EntityState,
  getEntityStateKeys,
  hasOwn,
  type NamedCollectionConfig,
  type NamedEntityState,
  type SelectEntityId,
  type SortComparer,
} from './entity-models';

function readSliceSignal<Slice>(state: Signal<object>, key: string): () => Slice {
  const candidate = (state as unknown as Record<string, unknown>)[key];
  if (isSignal(candidate)) {
    return candidate as Signal<Slice>;
  }
  return () => (state() as Record<string, unknown>)[key] as Slice;
}

/**
 * Creates a memoized derived `Signal<Entity[]>` returning the ordered list of entities
 * from a `SignalState` or `Signal` containing an `EntityState` (or named collection).
 *
 * When passed a `SignalState`, reads the fine-grained `ids` and `entityMap` leaf signals
 * so unrelated state changes do not trigger recomputation.
 */
export function selectEntities<Entity>(
  state: Signal<EntityState<Entity>>,
  config?: {
    readonly selectId?: SelectEntityId<Entity>;
    readonly sortComparer?: SortComparer<Entity>;
    readonly collection?: undefined;
  },
): Signal<Entity[]>;
export function selectEntities<Entity, Collection extends string>(
  state: Signal<NamedEntityState<Entity, Collection>>,
  config: NamedCollectionConfig<Collection>,
): Signal<Entity[]>;
export function selectEntities<Entity, Collection extends string>(
  state: Signal<EntityState<Entity> | NamedEntityState<Entity, Collection>>,
  config?: EntityConfig<Entity, Collection>,
): Signal<Entity[]> {
  const { entityMapKey, idsKey } = getEntityStateKeys(config);
  const readIds = readSliceSignal<EntityId[]>(state, idsKey);
  const readEntityMap = readSliceSignal<EntityMap<Entity>>(state, entityMapKey);

  return computed(() => {
    const ids = readIds();
    const entityMap = readEntityMap();
    const list: Entity[] = [];

    for (const id of ids) {
      if (hasOwn(entityMap, id)) {
        list.push(entityMap[id]);
      }
    }

    return list;
  });
}

/**
 * Creates a memoized derived `Signal<number>` returning the total number of entities
 * in the collection. Only tracks the `ids` signal, so in-place entity updates do not
 * trigger recomputation.
 */
export function selectEntityCount<Entity = unknown>(
  state: Signal<EntityState<Entity>>,
  config?: {
    readonly selectId?: SelectEntityId<Entity>;
    readonly sortComparer?: SortComparer<Entity>;
    readonly collection?: undefined;
  },
): Signal<number>;
export function selectEntityCount<Entity, Collection extends string>(
  state: Signal<NamedEntityState<Entity, Collection>>,
  config: NamedCollectionConfig<Collection>,
): Signal<number>;
export function selectEntityCount<Entity, Collection extends string>(
  state: Signal<EntityState<Entity> | NamedEntityState<Entity, Collection>>,
  config?: EntityConfig<Entity, Collection>,
): Signal<number> {
  const { idsKey } = getEntityStateKeys(config);
  const readIds = readSliceSignal<EntityId[]>(state, idsKey);

  return computed(() => readIds().length);
}

/**
 * Creates a memoized derived `Signal<Entity | undefined>` looking up a single entity
 * by a static `EntityId` or reactive ID signal/getter (e.g. `state.selectedId`).
 */
export function selectEntityById<Entity>(
  state: Signal<EntityState<Entity>>,
  id: EntityIdSource,
  config?: {
    readonly selectId?: SelectEntityId<Entity>;
    readonly sortComparer?: SortComparer<Entity>;
    readonly collection?: undefined;
  },
): Signal<Entity | undefined>;
export function selectEntityById<Entity, Collection extends string>(
  state: Signal<NamedEntityState<Entity, Collection>>,
  id: EntityIdSource,
  config: NamedCollectionConfig<Collection>,
): Signal<Entity | undefined>;
export function selectEntityById<Entity, Collection extends string>(
  state: Signal<EntityState<Entity> | NamedEntityState<Entity, Collection>>,
  id: EntityIdSource,
  config?: EntityConfig<Entity, Collection>,
): Signal<Entity | undefined> {
  const { entityMapKey } = getEntityStateKeys(config);
  const readEntityMap = readSliceSignal<EntityMap<Entity>>(state, entityMapKey);

  return computed(() => {
    const resolvedId = typeof id === 'function' ? id() : id;
    if (resolvedId === null || resolvedId === undefined) {
      return undefined;
    }
    const entityMap = readEntityMap();
    return hasOwn(entityMap, resolvedId) ? entityMap[resolvedId] : undefined;
  });
}
