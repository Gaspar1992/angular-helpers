import type { PartialStateUpdater } from '../patch-state';
import {
  type EntityBatchUpdate,
  type EntityConfig,
  type EntityId,
  type EntityIdConfig,
  type EntityMap,
  type EntityPredicate,
  type EntityState,
  type EntityUpdate,
  type EntityWithId,
  getEntityStateKeys,
  hasEntityChanges,
  hasOwn,
  type NamedCollectionConfig,
  type NamedEntityState,
  resolveSelectId,
  type SelectEntityId,
  type SortComparer,
} from './entity-models';

type RawEntityState<Entity> = Record<string, EntityMap<Entity> | EntityId[]>;

interface EntityMutationDraft<Entity> {
  readonly sourceMap: EntityMap<Entity>;
  readonly sourceIds: EntityId[];
  nextEntityMap: EntityMap<Entity> | null;
  nextIds: EntityId[] | null;
}

function createMutationDraft<Entity>(
  sourceMap: EntityMap<Entity>,
  sourceIds: EntityId[],
): EntityMutationDraft<Entity> {
  return {
    sourceMap,
    sourceIds,
    nextEntityMap: null,
    nextIds: null,
  };
}

function areIdsEqual(a: readonly EntityId[], b: readonly EntityId[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    if (!Object.is(a[i], b[i])) {
      return false;
    }
  }
  return true;
}

function sortIds<Entity>(
  ids: readonly EntityId[],
  entityMap: EntityMap<Entity>,
  sortComparer: SortComparer<Entity>,
): EntityId[] {
  return [...ids].sort((a, b) => sortComparer(entityMap[a], entityMap[b]));
}

function findIdIndex(ids: readonly EntityId[], id: EntityId): number {
  const directIndex = ids.indexOf(id);
  if (directIndex !== -1) {
    return directIndex;
  }
  const key = toEntityKey(id);
  for (let i = 0; i < ids.length; i++) {
    if (toEntityKey(ids[i]) === key) {
      return i;
    }
  }
  return -1;
}

function insertIdSorted<Entity>(
  ids: readonly EntityId[],
  id: EntityId,
  entity: Entity,
  entityMap: EntityMap<Entity>,
  sortComparer: SortComparer<Entity>,
): EntityId[] {
  let low = 0;
  let high = ids.length;

  while (low < high) {
    const mid = (low + high) >>> 1;
    if (sortComparer(entityMap[ids[mid]], entity) <= 0) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }

  const nextIds = ids.slice();
  nextIds.push(id);
  for (let i = ids.length; i > low; i--) {
    nextIds[i] = nextIds[i - 1];
  }
  nextIds[low] = id;
  return nextIds;
}

function moveIdInArray(
  ids: EntityId[],
  fromIndex: number,
  toIndex: number,
  mutateInPlace: boolean,
): EntityId[] {
  const nextIds = mutateInPlace ? ids : ids.slice();
  const movedId = nextIds[fromIndex];
  if (toIndex < fromIndex) {
    for (let i = fromIndex; i > toIndex; i--) {
      nextIds[i] = nextIds[i - 1];
    }
  } else {
    for (let i = fromIndex; i < toIndex; i++) {
      nextIds[i] = nextIds[i + 1];
    }
  }
  nextIds[toIndex] = movedId;
  return nextIds;
}

function repositionIdSorted<Entity>(
  ids: EntityId[],
  id: EntityId,
  entityMap: EntityMap<Entity>,
  sortComparer: SortComparer<Entity>,
  mutateInPlace = false,
): EntityId[] {
  const length = ids.length;
  if (length <= 1) {
    return ids;
  }

  const currentIndex = findIdIndex(ids, id);
  if (currentIndex === -1) {
    return ids;
  }

  const updatedEntity = entityMap[ids[currentIndex]];

  if (currentIndex > 0 && sortComparer(entityMap[ids[currentIndex - 1]], updatedEntity) > 0) {
    let low = 0;
    let high = currentIndex - 1;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (sortComparer(entityMap[ids[mid]], updatedEntity) <= 0) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }
    return moveIdInArray(ids, currentIndex, low, mutateInPlace);
  }

  if (
    currentIndex < length - 1 &&
    sortComparer(updatedEntity, entityMap[ids[currentIndex + 1]]) > 0
  ) {
    let low = currentIndex + 2;
    let high = length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (sortComparer(entityMap[ids[mid]], updatedEntity) < 0) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }
    return moveIdInArray(ids, currentIndex, low - 1, mutateInPlace);
  }

  return ids;
}

function toEntityPatch<Entity>(
  draft: EntityMutationDraft<Entity>,
  entityMapKey: string,
  idsKey: string,
  sortComparer?: SortComparer<Entity>,
): RawEntityState<Entity> {
  if (!draft.nextEntityMap) {
    return {};
  }

  let nextIds = draft.nextIds;
  if (sortComparer) {
    const sortedIds = sortIds(nextIds ?? draft.sourceIds, draft.nextEntityMap, sortComparer);
    nextIds = areIdsEqual(draft.sourceIds, sortedIds) ? null : sortedIds;
  }

  if (nextIds) {
    return {
      [entityMapKey]: draft.nextEntityMap,
      [idsKey]: nextIds,
    };
  }

  return {
    [entityMapKey]: draft.nextEntityMap,
  };
}

function applyEntityUpdate<Entity extends object>(
  draft: EntityMutationDraft<Entity>,
  id: EntityId,
  changesInput: EntityUpdate<Entity>['changes'],
  customSelectId?: SelectEntityId<Entity>,
): void {
  const currentMap = draft.nextEntityMap ?? draft.sourceMap;
  if (!hasOwn(currentMap, id)) {
    return;
  }

  const current = currentMap[id];
  const changes = typeof changesInput === 'function' ? changesInput(current) : changesInput;
  if (!changes || !hasEntityChanges(current, changes)) {
    return;
  }

  const updated = { ...current, ...changes };
  const nextId = resolveUpdatedId(updated, id, customSelectId);

  if (!draft.nextEntityMap) {
    draft.nextEntityMap = { ...draft.sourceMap };
  }

  if (Object.is(nextId, id)) {
    draft.nextEntityMap[id] = updated;
  } else {
    if (toEntityKey(nextId) !== toEntityKey(id)) {
      delete draft.nextEntityMap[id];
    }
    draft.nextEntityMap[nextId] = updated;
    draft.nextIds = replaceIdInList(draft.nextIds ?? draft.sourceIds, id, nextId);
  }
}

function applyEntityUpsert<Entity extends object>(
  draft: EntityMutationDraft<Entity>,
  entity: Entity,
  selectId: SelectEntityId<Entity>,
): void {
  const id = selectId(entity);
  const currentMap = draft.nextEntityMap ?? draft.sourceMap;

  if (hasOwn(currentMap, id)) {
    const existing = currentMap[id];
    if (Object.is(existing, entity) || !hasEntityChanges(existing, entity)) {
      return;
    }
    if (!draft.nextEntityMap) {
      draft.nextEntityMap = { ...draft.sourceMap };
    }
    draft.nextEntityMap[id] = { ...existing, ...entity };
  } else {
    if (!draft.nextEntityMap) {
      draft.nextEntityMap = { ...draft.sourceMap };
    }
    if (!draft.nextIds) {
      draft.nextIds = [...draft.sourceIds];
    }
    draft.nextEntityMap[id] = entity;
    draft.nextIds.push(id);
  }
}

function readEntitySlice<Entity>(
  state: object,
  entityMapKey: string,
  idsKey: string,
): { readonly entityMap: EntityMap<Entity>; readonly ids: EntityId[] } {
  const raw = state as RawEntityState<Entity>;
  return {
    entityMap: raw[entityMapKey] as EntityMap<Entity>,
    ids: raw[idsKey] as EntityId[],
  };
}

function resolveUpdatedId<Entity>(
  updated: Entity,
  previousId: EntityId,
  selectId?: SelectEntityId<Entity>,
): EntityId {
  if (selectId) {
    return selectId(updated);
  }
  if (typeof updated === 'object' && updated !== null && hasOwn(updated, 'id')) {
    const id = (updated as Record<string, unknown>)['id'];
    if (typeof id === 'string' || typeof id === 'number') {
      return id;
    }
  }
  return previousId;
}

function isEntityUpdateArray<Entity>(
  update: EntityBatchUpdate<Entity>,
): update is ReadonlyArray<EntityUpdate<Entity>> {
  return Array.isArray(update);
}

function toEntityKey(id: EntityId): string {
  return String(id);
}

function replaceIdInList(ids: EntityId[], previousId: EntityId, nextId: EntityId): EntityId[] {
  const previousKey = toEntityKey(previousId);
  const nextKey = toEntityKey(nextId);
  const nextIds: EntityId[] = [];
  let insertedNextId = false;
  let changed = false;

  for (const existingId of ids) {
    const existingKey = toEntityKey(existingId);
    if (existingKey === previousKey || existingKey === nextKey) {
      if (!insertedNextId) {
        nextIds.push(nextId);
        insertedNextId = true;
        if (!Object.is(existingId, nextId)) {
          changed = true;
        }
      } else {
        changed = true;
      }
      continue;
    }
    nextIds.push(existingId);
  }

  return changed ? nextIds : ids;
}

/**
 * Adds a single entity if its ID does not already exist in the collection.
 * Returns a no-op patch when the ID is already present.
 *
 * When `sortComparer` is provided, inserts incrementally in O(log N) comparisons
 * assuming `ids` is already sorted by the active `sortComparer`. Callers switching
 * comparators should re-sort the collection with `setAllEntities`.
 */
export function addEntity<Entity extends EntityWithId>(
  entity: Entity,
  config?: {
    readonly sortComparer?: SortComparer<Entity>;
    readonly collection?: undefined;
    readonly selectId?: undefined;
  },
): PartialStateUpdater<EntityState<Entity>>;
export function addEntity<Entity extends EntityWithId, Collection extends string>(
  entity: Entity,
  config: NamedCollectionConfig<Collection> & {
    readonly selectId?: undefined;
    readonly sortComparer?: SortComparer<Entity>;
  },
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function addEntity<Entity>(
  entity: Entity,
  config: EntityIdConfig<Entity> & {
    readonly collection?: undefined;
    readonly sortComparer?: SortComparer<Entity>;
  },
): PartialStateUpdater<EntityState<Entity>>;
export function addEntity<Entity, Collection extends string>(
  entity: Entity,
  config: NamedCollectionConfig<Collection> &
    EntityIdConfig<Entity> & { readonly sortComparer?: SortComparer<Entity> },
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function addEntity<Entity, Collection extends string>(
  entity: Entity,
  config?: EntityConfig<Entity, Collection>,
):
  | PartialStateUpdater<EntityState<Entity>>
  | PartialStateUpdater<NamedEntityState<Entity, Collection>> {
  const { entityMapKey, idsKey } = getEntityStateKeys(config);
  const selectId = resolveSelectId(config);
  const sortComparer = config?.sortComparer;

  return (state: object) => {
    const { entityMap, ids } = readEntitySlice<Entity>(state, entityMapKey, idsKey);
    const id = selectId(entity);

    if (hasOwn(entityMap, id)) {
      return {};
    }

    const nextEntityMap: EntityMap<Entity> = { ...entityMap, [id]: entity };
    const nextIds = sortComparer
      ? insertIdSorted(ids, id, entity, nextEntityMap, sortComparer)
      : [...ids, id];

    return {
      [entityMapKey]: nextEntityMap,
      [idsKey]: nextIds,
    };
  };
}

/**
 * Adds multiple entities in order, skipping any IDs that already exist in the collection
 * or appeared earlier in the same batch. Returns a no-op patch when nothing is added.
 */
export function addEntities<Entity extends EntityWithId>(
  entities: readonly Entity[],
  config?: {
    readonly sortComparer?: SortComparer<Entity>;
    readonly collection?: undefined;
    readonly selectId?: undefined;
  },
): PartialStateUpdater<EntityState<Entity>>;
export function addEntities<Entity extends EntityWithId, Collection extends string>(
  entities: readonly Entity[],
  config: NamedCollectionConfig<Collection> & {
    readonly selectId?: undefined;
    readonly sortComparer?: SortComparer<Entity>;
  },
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function addEntities<Entity>(
  entities: readonly Entity[],
  config: EntityIdConfig<Entity> & {
    readonly collection?: undefined;
    readonly sortComparer?: SortComparer<Entity>;
  },
): PartialStateUpdater<EntityState<Entity>>;
export function addEntities<Entity, Collection extends string>(
  entities: readonly Entity[],
  config: NamedCollectionConfig<Collection> &
    EntityIdConfig<Entity> & { readonly sortComparer?: SortComparer<Entity> },
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function addEntities<Entity, Collection extends string>(
  entities: readonly Entity[],
  config?: EntityConfig<Entity, Collection>,
):
  | PartialStateUpdater<EntityState<Entity>>
  | PartialStateUpdater<NamedEntityState<Entity, Collection>> {
  const { entityMapKey, idsKey } = getEntityStateKeys(config);
  const selectId = resolveSelectId(config);
  const sortComparer = config?.sortComparer;

  return (state: object) => {
    if (entities.length === 0) {
      return {};
    }

    const { entityMap, ids } = readEntitySlice<Entity>(state, entityMapKey, idsKey);
    let nextEntityMap: EntityMap<Entity> | null = null;
    let nextIds: EntityId[] | null = null;

    for (const entity of entities) {
      const id = selectId(entity);
      const currentMap = nextEntityMap ?? entityMap;
      if (hasOwn(currentMap, id)) {
        continue;
      }

      if (!nextEntityMap || !nextIds) {
        nextEntityMap = { ...entityMap };
        nextIds = [...ids];
      }

      nextEntityMap[id] = entity;
      nextIds.push(id);
    }

    if (!nextEntityMap || !nextIds) {
      return {};
    }

    if (sortComparer) {
      const finalEntityMap = nextEntityMap;
      nextIds.sort((a, b) => sortComparer(finalEntityMap[a], finalEntityMap[b]));
    }

    return {
      [entityMapKey]: nextEntityMap,
      [idsKey]: nextIds,
    };
  };
}

/**
 * Inserts a new entity or replaces an existing entity with the same ID.
 * Preserves the `ids` array reference when replacing an existing entity (unless
 * `sortComparer` changes its order) and returns a no-op patch when the existing
 * reference is `Object.is`-equal.
 *
 * When `sortComparer` is provided, inserts and repositions incrementally assuming
 * `ids` is already sorted by the active `sortComparer`. Callers switching
 * comparators should re-sort the collection with `setAllEntities`.
 */
export function setEntity<Entity extends EntityWithId>(
  entity: Entity,
  config?: {
    readonly sortComparer?: SortComparer<Entity>;
    readonly collection?: undefined;
    readonly selectId?: undefined;
  },
): PartialStateUpdater<EntityState<Entity>>;
export function setEntity<Entity extends EntityWithId, Collection extends string>(
  entity: Entity,
  config: NamedCollectionConfig<Collection> & {
    readonly selectId?: undefined;
    readonly sortComparer?: SortComparer<Entity>;
  },
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function setEntity<Entity>(
  entity: Entity,
  config: EntityIdConfig<Entity> & {
    readonly collection?: undefined;
    readonly sortComparer?: SortComparer<Entity>;
  },
): PartialStateUpdater<EntityState<Entity>>;
export function setEntity<Entity, Collection extends string>(
  entity: Entity,
  config: NamedCollectionConfig<Collection> &
    EntityIdConfig<Entity> & { readonly sortComparer?: SortComparer<Entity> },
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function setEntity<Entity, Collection extends string>(
  entity: Entity,
  config?: EntityConfig<Entity, Collection>,
):
  | PartialStateUpdater<EntityState<Entity>>
  | PartialStateUpdater<NamedEntityState<Entity, Collection>> {
  const { entityMapKey, idsKey } = getEntityStateKeys(config);
  const selectId = resolveSelectId(config);
  const sortComparer = config?.sortComparer;

  return (state: object) => {
    const { entityMap, ids } = readEntitySlice<Entity>(state, entityMapKey, idsKey);
    const id = selectId(entity);

    if (hasOwn(entityMap, id)) {
      if (Object.is(entityMap[id], entity)) {
        return {};
      }
      const nextEntityMap: EntityMap<Entity> = { ...entityMap, [id]: entity };
      if (sortComparer) {
        const nextIds = repositionIdSorted(ids, id, nextEntityMap, sortComparer);
        if (nextIds !== ids) {
          return {
            [entityMapKey]: nextEntityMap,
            [idsKey]: nextIds,
          };
        }
      }
      return {
        [entityMapKey]: nextEntityMap,
      };
    }

    const nextEntityMap: EntityMap<Entity> = { ...entityMap, [id]: entity };
    const nextIds = sortComparer
      ? insertIdSorted(ids, id, entity, nextEntityMap, sortComparer)
      : [...ids, id];

    return {
      [entityMapKey]: nextEntityMap,
      [idsKey]: nextIds,
    };
  };
}

/**
 * Replaces the entire entity collection with the provided entities.
 * Returns a no-op patch when the resulting IDs and entity references match the current state.
 */
export function setAllEntities<Entity extends EntityWithId>(
  entities: readonly Entity[],
  config?: {
    readonly sortComparer?: SortComparer<Entity>;
    readonly collection?: undefined;
    readonly selectId?: undefined;
  },
): PartialStateUpdater<EntityState<Entity>>;
export function setAllEntities<Entity extends EntityWithId, Collection extends string>(
  entities: readonly Entity[],
  config: NamedCollectionConfig<Collection> & {
    readonly selectId?: undefined;
    readonly sortComparer?: SortComparer<Entity>;
  },
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function setAllEntities<Entity>(
  entities: readonly Entity[],
  config: EntityIdConfig<Entity> & {
    readonly collection?: undefined;
    readonly sortComparer?: SortComparer<Entity>;
  },
): PartialStateUpdater<EntityState<Entity>>;
export function setAllEntities<Entity, Collection extends string>(
  entities: readonly Entity[],
  config: NamedCollectionConfig<Collection> &
    EntityIdConfig<Entity> & { readonly sortComparer?: SortComparer<Entity> },
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function setAllEntities<Entity, Collection extends string>(
  entities: readonly Entity[],
  config?: EntityConfig<Entity, Collection>,
):
  | PartialStateUpdater<EntityState<Entity>>
  | PartialStateUpdater<NamedEntityState<Entity, Collection>> {
  const { entityMapKey, idsKey } = getEntityStateKeys(config);
  const selectId = resolveSelectId(config);
  const sortComparer = config?.sortComparer;

  return (state: object) => {
    const { entityMap, ids } = readEntitySlice<Entity>(state, entityMapKey, idsKey);
    const nextEntityMap: EntityMap<Entity> = {};
    const nextIds: EntityId[] = [];

    for (const entity of entities) {
      const id = selectId(entity);
      if (!hasOwn(nextEntityMap, id)) {
        nextIds.push(id);
      }
      nextEntityMap[id] = entity;
    }

    if (sortComparer) {
      nextIds.sort((a, b) => sortComparer(nextEntityMap[a], nextEntityMap[b]));
    }

    if (areIdsEqual(ids, nextIds)) {
      let identical = true;
      for (let i = 0; i < nextIds.length; i++) {
        const nextId = nextIds[i];
        if (!Object.is(entityMap[nextId], nextEntityMap[nextId])) {
          identical = false;
          break;
        }
      }
      if (identical) {
        return {};
      }
      if (sortComparer) {
        return {
          [entityMapKey]: nextEntityMap,
        };
      }
    }

    return {
      [entityMapKey]: nextEntityMap,
      [idsKey]: nextIds,
    };
  };
}

/**
 * Partially updates a single existing entity by ID using a partial object or updater function.
 * Returns a no-op patch when the ID is missing or no property value changes.
 * Preserves the `ids` array reference unless the entity's ID or sorted order changes.
 *
 * When `sortComparer` is provided, checks immediate neighbors and repositions incrementally
 * assuming `ids` is already sorted by the active `sortComparer`. Callers switching
 * comparators should re-sort the collection with `setAllEntities`.
 */
export function updateEntity<Entity extends object>(
  update: EntityUpdate<Entity>,
  config?: {
    readonly selectId?: SelectEntityId<Entity>;
    readonly sortComparer?: SortComparer<Entity>;
    readonly collection?: undefined;
  },
): PartialStateUpdater<EntityState<Entity>>;
export function updateEntity<Entity extends object, Collection extends string>(
  update: EntityUpdate<Entity>,
  config: NamedCollectionConfig<Collection> & {
    readonly selectId?: SelectEntityId<Entity>;
    readonly sortComparer?: SortComparer<Entity>;
  },
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function updateEntity<Entity extends object, Collection extends string>(
  update: EntityUpdate<Entity>,
  config?: EntityConfig<Entity, Collection>,
):
  | PartialStateUpdater<EntityState<Entity>>
  | PartialStateUpdater<NamedEntityState<Entity, Collection>> {
  const { entityMapKey, idsKey } = getEntityStateKeys(config);
  const customSelectId = config?.selectId;
  const sortComparer = config?.sortComparer;

  return (state: object) => {
    const { entityMap, ids } = readEntitySlice<Entity>(state, entityMapKey, idsKey);
    const id = update.id;
    if (!hasOwn(entityMap, id)) {
      return {};
    }

    const current = entityMap[id];
    const changes = typeof update.changes === 'function' ? update.changes(current) : update.changes;
    if (!changes || !hasEntityChanges(current, changes)) {
      return {};
    }

    const updated = { ...current, ...changes };
    const nextId = resolveUpdatedId(updated, id, customSelectId);
    const nextEntityMap: EntityMap<Entity> = { ...entityMap };
    let nextIds = ids;

    if (Object.is(nextId, id)) {
      nextEntityMap[id] = updated;
    } else {
      if (toEntityKey(nextId) !== toEntityKey(id)) {
        delete nextEntityMap[id];
      }
      nextEntityMap[nextId] = updated;
      nextIds = replaceIdInList(ids, id, nextId);
    }

    if (sortComparer) {
      nextIds = repositionIdSorted(nextIds, nextId, nextEntityMap, sortComparer, nextIds !== ids);
    }

    if (nextIds !== ids) {
      return {
        [entityMapKey]: nextEntityMap,
        [idsKey]: nextIds,
      };
    }

    return {
      [entityMapKey]: nextEntityMap,
    };
  };
}

/**
 * Partially updates multiple existing entities matched by ID list, predicate, or an array of
 * per-entity update descriptors. Returns a no-op patch when nothing changes.
 */
export function updateEntities<Entity extends object>(
  update: EntityBatchUpdate<Entity>,
  config?: {
    readonly selectId?: SelectEntityId<Entity>;
    readonly sortComparer?: SortComparer<Entity>;
    readonly collection?: undefined;
  },
): PartialStateUpdater<EntityState<Entity>>;
export function updateEntities<Entity extends object, Collection extends string>(
  update: EntityBatchUpdate<Entity>,
  config: NamedCollectionConfig<Collection> & {
    readonly selectId?: SelectEntityId<Entity>;
    readonly sortComparer?: SortComparer<Entity>;
  },
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function updateEntities<Entity extends object, Collection extends string>(
  update: EntityBatchUpdate<Entity>,
  config?: EntityConfig<Entity, Collection>,
):
  | PartialStateUpdater<EntityState<Entity>>
  | PartialStateUpdater<NamedEntityState<Entity, Collection>> {
  const { entityMapKey, idsKey } = getEntityStateKeys(config);
  const customSelectId = config?.selectId;
  const sortComparer = config?.sortComparer;

  return (state: object) => {
    const { entityMap, ids } = readEntitySlice<Entity>(state, entityMapKey, idsKey);
    const draft = createMutationDraft(entityMap, ids);

    if (isEntityUpdateArray(update)) {
      for (const item of update) {
        applyEntityUpdate(draft, item.id, item.changes, customSelectId);
      }
    } else if ('ids' in update) {
      for (const id of update.ids) {
        applyEntityUpdate(draft, id, update.changes, customSelectId);
      }
    } else {
      for (const id of ids) {
        if (!hasOwn(entityMap, id)) {
          continue;
        }
        if (update.predicate(entityMap[id])) {
          applyEntityUpdate(draft, id, update.changes, customSelectId);
        }
      }
    }

    return toEntityPatch(draft, entityMapKey, idsKey, sortComparer);
  };
}

/**
 * Inserts an entity if its ID does not exist, or shallow-merges it into the existing entity.
 * Preserves unspecified properties on existing records, preserves `ids` reference on updates
 * when order does not change, and returns a no-op patch when an existing entity already matches
 * all incoming fields.
 *
 * When `sortComparer` is provided, inserts and repositions incrementally assuming
 * `ids` is already sorted by the active `sortComparer`. Callers switching
 * comparators should re-sort the collection with `setAllEntities`.
 */
export function upsertEntity<Entity extends EntityWithId>(
  entity: Entity,
  config?: {
    readonly sortComparer?: SortComparer<Entity>;
    readonly collection?: undefined;
    readonly selectId?: undefined;
  },
): PartialStateUpdater<EntityState<Entity>>;
export function upsertEntity<Entity extends EntityWithId, Collection extends string>(
  entity: Entity,
  config: NamedCollectionConfig<Collection> & {
    readonly selectId?: undefined;
    readonly sortComparer?: SortComparer<Entity>;
  },
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function upsertEntity<Entity extends object>(
  entity: Entity,
  config: EntityIdConfig<Entity> & {
    readonly collection?: undefined;
    readonly sortComparer?: SortComparer<Entity>;
  },
): PartialStateUpdater<EntityState<Entity>>;
export function upsertEntity<Entity extends object, Collection extends string>(
  entity: Entity,
  config: NamedCollectionConfig<Collection> &
    EntityIdConfig<Entity> & { readonly sortComparer?: SortComparer<Entity> },
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function upsertEntity<Entity extends object, Collection extends string>(
  entity: Entity,
  config?: EntityConfig<Entity, Collection>,
):
  | PartialStateUpdater<EntityState<Entity>>
  | PartialStateUpdater<NamedEntityState<Entity, Collection>> {
  const { entityMapKey, idsKey } = getEntityStateKeys(config);
  const selectId = resolveSelectId(config);
  const sortComparer = config?.sortComparer;

  return (state: object) => {
    const { entityMap, ids } = readEntitySlice<Entity>(state, entityMapKey, idsKey);
    const id = selectId(entity);

    if (hasOwn(entityMap, id)) {
      const existing = entityMap[id];
      if (Object.is(existing, entity) || !hasEntityChanges(existing, entity)) {
        return {};
      }
      const nextEntityMap: EntityMap<Entity> = {
        ...entityMap,
        [id]: { ...existing, ...entity },
      };
      if (sortComparer) {
        const nextIds = repositionIdSorted(ids, id, nextEntityMap, sortComparer);
        if (nextIds !== ids) {
          return {
            [entityMapKey]: nextEntityMap,
            [idsKey]: nextIds,
          };
        }
      }
      return {
        [entityMapKey]: nextEntityMap,
      };
    }

    const nextEntityMap: EntityMap<Entity> = { ...entityMap, [id]: entity };
    const nextIds = sortComparer
      ? insertIdSorted(ids, id, entity, nextEntityMap, sortComparer)
      : [...ids, id];

    return {
      [entityMapKey]: nextEntityMap,
      [idsKey]: nextIds,
    };
  };
}

/**
 * Inserts or shallow-merges multiple entities in order.
 * Returns a no-op patch when `entities` is empty or no record is inserted or modified.
 */
export function upsertEntities<Entity extends EntityWithId>(
  entities: readonly Entity[],
  config?: {
    readonly sortComparer?: SortComparer<Entity>;
    readonly collection?: undefined;
    readonly selectId?: undefined;
  },
): PartialStateUpdater<EntityState<Entity>>;
export function upsertEntities<Entity extends EntityWithId, Collection extends string>(
  entities: readonly Entity[],
  config: NamedCollectionConfig<Collection> & {
    readonly selectId?: undefined;
    readonly sortComparer?: SortComparer<Entity>;
  },
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function upsertEntities<Entity extends object>(
  entities: readonly Entity[],
  config: EntityIdConfig<Entity> & {
    readonly collection?: undefined;
    readonly sortComparer?: SortComparer<Entity>;
  },
): PartialStateUpdater<EntityState<Entity>>;
export function upsertEntities<Entity extends object, Collection extends string>(
  entities: readonly Entity[],
  config: NamedCollectionConfig<Collection> &
    EntityIdConfig<Entity> & { readonly sortComparer?: SortComparer<Entity> },
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function upsertEntities<Entity extends object, Collection extends string>(
  entities: readonly Entity[],
  config?: EntityConfig<Entity, Collection>,
):
  | PartialStateUpdater<EntityState<Entity>>
  | PartialStateUpdater<NamedEntityState<Entity, Collection>> {
  const { entityMapKey, idsKey } = getEntityStateKeys(config);
  const selectId = resolveSelectId(config);
  const sortComparer = config?.sortComparer;

  return (state: object) => {
    if (entities.length === 0) {
      return {};
    }

    const { entityMap, ids } = readEntitySlice<Entity>(state, entityMapKey, idsKey);
    const draft = createMutationDraft(entityMap, ids);

    for (const entity of entities) {
      applyEntityUpsert(draft, entity, selectId);
    }

    return toEntityPatch(draft, entityMapKey, idsKey, sortComparer);
  };
}

/**
 * Removes a single entity by ID.
 * Returns a no-op patch when the ID does not exist in the collection.
 */
export function removeEntity<Entity = unknown>(
  id: EntityId,
  config?: {
    readonly selectId?: SelectEntityId<Entity>;
    readonly sortComparer?: SortComparer<Entity>;
    readonly collection?: undefined;
  },
): PartialStateUpdater<EntityState<Entity>>;
export function removeEntity<Entity = unknown, Collection extends string = string>(
  id: EntityId,
  config: NamedCollectionConfig<Collection> & {
    readonly selectId?: SelectEntityId<Entity>;
    readonly sortComparer?: SortComparer<Entity>;
  },
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function removeEntity<Entity, Collection extends string>(
  id: EntityId,
  config?: EntityConfig<Entity, Collection>,
):
  | PartialStateUpdater<EntityState<Entity>>
  | PartialStateUpdater<NamedEntityState<Entity, Collection>> {
  const { entityMapKey, idsKey } = getEntityStateKeys(config);

  return (state: object) => {
    const { entityMap, ids } = readEntitySlice<Entity>(state, entityMapKey, idsKey);
    if (!hasOwn(entityMap, id)) {
      return {};
    }

    const keyToRemove = toEntityKey(id);
    const nextEntityMap: EntityMap<Entity> = { ...entityMap };
    delete nextEntityMap[keyToRemove];

    return {
      [entityMapKey]: nextEntityMap,
      [idsKey]: ids.filter((existingId) => toEntityKey(existingId) !== keyToRemove),
    };
  };
}

/**
 * Removes multiple entities by an array of IDs or a predicate function.
 * Returns a no-op patch when no entities match.
 */
export function removeEntities<Entity = unknown>(
  ids: readonly EntityId[],
  config?: {
    readonly selectId?: SelectEntityId<Entity>;
    readonly sortComparer?: SortComparer<Entity>;
    readonly collection?: undefined;
  },
): PartialStateUpdater<EntityState<Entity>>;
export function removeEntities<Entity = unknown, Collection extends string = string>(
  ids: readonly EntityId[],
  config: NamedCollectionConfig<Collection> & {
    readonly selectId?: SelectEntityId<Entity>;
    readonly sortComparer?: SortComparer<Entity>;
  },
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function removeEntities<Entity>(
  predicate: EntityPredicate<Entity>,
  config?: {
    readonly selectId?: SelectEntityId<Entity>;
    readonly sortComparer?: SortComparer<Entity>;
    readonly collection?: undefined;
  },
): PartialStateUpdater<EntityState<Entity>>;
export function removeEntities<Entity, Collection extends string>(
  predicate: EntityPredicate<Entity>,
  config: NamedCollectionConfig<Collection> & {
    readonly selectId?: SelectEntityId<Entity>;
    readonly sortComparer?: SortComparer<Entity>;
  },
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function removeEntities<Entity, Collection extends string>(
  idsOrPredicate: readonly EntityId[] | EntityPredicate<Entity>,
  config?: EntityConfig<Entity, Collection>,
):
  | PartialStateUpdater<EntityState<Entity>>
  | PartialStateUpdater<NamedEntityState<Entity, Collection>> {
  const { entityMapKey, idsKey } = getEntityStateKeys(config);

  return (state: object) => {
    const { entityMap, ids } = readEntitySlice<Entity>(state, entityMapKey, idsKey);
    const keysToRemove = new Set<string>();

    if (typeof idsOrPredicate === 'function') {
      for (const id of ids) {
        if (hasOwn(entityMap, id) && idsOrPredicate(entityMap[id])) {
          keysToRemove.add(toEntityKey(id));
        }
      }
    } else {
      for (const id of idsOrPredicate) {
        if (hasOwn(entityMap, id)) {
          keysToRemove.add(toEntityKey(id));
        }
      }
    }

    if (keysToRemove.size === 0) {
      return {};
    }

    const nextEntityMap: EntityMap<Entity> = { ...entityMap };
    for (const key of keysToRemove) {
      delete nextEntityMap[key];
    }

    return {
      [entityMapKey]: nextEntityMap,
      [idsKey]: ids.filter((existingId) => !keysToRemove.has(toEntityKey(existingId))),
    };
  };
}

/**
 * Removes all entities from the collection.
 * Returns a no-op patch when the collection is already empty.
 */
export function removeAllEntities<Entity = unknown>(config?: {
  readonly selectId?: SelectEntityId<Entity>;
  readonly sortComparer?: SortComparer<Entity>;
  readonly collection?: undefined;
}): PartialStateUpdater<EntityState<Entity>>;
export function removeAllEntities<Entity = unknown, Collection extends string = string>(
  config: NamedCollectionConfig<Collection> & {
    readonly selectId?: SelectEntityId<Entity>;
    readonly sortComparer?: SortComparer<Entity>;
  },
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function removeAllEntities<Entity, Collection extends string>(
  config?: EntityConfig<Entity, Collection>,
):
  | PartialStateUpdater<EntityState<Entity>>
  | PartialStateUpdater<NamedEntityState<Entity, Collection>> {
  const { entityMapKey, idsKey } = getEntityStateKeys(config);

  return (state: object) => {
    const { entityMap, ids } = readEntitySlice<Entity>(state, entityMapKey, idsKey);
    if (ids.length === 0 && Object.keys(entityMap).length === 0) {
      return {};
    }

    return {
      [entityMapKey]: {},
      [idsKey]: [],
    };
  };
}
