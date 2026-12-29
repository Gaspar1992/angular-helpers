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
} from './entity-models';

type RawEntityState<Entity> = Record<string, EntityMap<Entity> | EntityId[]>;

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
 */
export function addEntity<Entity extends EntityWithId>(
  entity: Entity,
): PartialStateUpdater<EntityState<Entity>>;
export function addEntity<Entity extends EntityWithId, Collection extends string>(
  entity: Entity,
  config: NamedCollectionConfig<Collection> & { readonly selectId?: undefined },
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function addEntity<Entity>(
  entity: Entity,
  config: EntityIdConfig<Entity> & { readonly collection?: undefined },
): PartialStateUpdater<EntityState<Entity>>;
export function addEntity<Entity, Collection extends string>(
  entity: Entity,
  config: NamedCollectionConfig<Collection> & EntityIdConfig<Entity>,
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function addEntity<Entity, Collection extends string>(
  entity: Entity,
  config?: EntityConfig<Entity, Collection>,
):
  | PartialStateUpdater<EntityState<Entity>>
  | PartialStateUpdater<NamedEntityState<Entity, Collection>> {
  const { entityMapKey, idsKey } = getEntityStateKeys(config);
  const selectId = resolveSelectId(config);

  return (state: object) => {
    const { entityMap, ids } = readEntitySlice<Entity>(state, entityMapKey, idsKey);
    const id = selectId(entity);

    if (hasOwn(entityMap, id)) {
      return {};
    }

    return {
      [entityMapKey]: { ...entityMap, [id]: entity },
      [idsKey]: [...ids, id],
    };
  };
}

/**
 * Adds multiple entities in order, skipping any IDs that already exist in the collection
 * or appeared earlier in the same batch. Returns a no-op patch when nothing is added.
 */
export function addEntities<Entity extends EntityWithId>(
  entities: readonly Entity[],
): PartialStateUpdater<EntityState<Entity>>;
export function addEntities<Entity extends EntityWithId, Collection extends string>(
  entities: readonly Entity[],
  config: NamedCollectionConfig<Collection> & { readonly selectId?: undefined },
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function addEntities<Entity>(
  entities: readonly Entity[],
  config: EntityIdConfig<Entity> & { readonly collection?: undefined },
): PartialStateUpdater<EntityState<Entity>>;
export function addEntities<Entity, Collection extends string>(
  entities: readonly Entity[],
  config: NamedCollectionConfig<Collection> & EntityIdConfig<Entity>,
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function addEntities<Entity, Collection extends string>(
  entities: readonly Entity[],
  config?: EntityConfig<Entity, Collection>,
):
  | PartialStateUpdater<EntityState<Entity>>
  | PartialStateUpdater<NamedEntityState<Entity, Collection>> {
  const { entityMapKey, idsKey } = getEntityStateKeys(config);
  const selectId = resolveSelectId(config);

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

    return {
      [entityMapKey]: nextEntityMap,
      [idsKey]: nextIds,
    };
  };
}

/**
 * Inserts a new entity or replaces an existing entity with the same ID.
 * Preserves the `ids` array reference when replacing an existing entity and
 * returns a no-op patch when the existing reference is `Object.is`-equal.
 */
export function setEntity<Entity extends EntityWithId>(
  entity: Entity,
): PartialStateUpdater<EntityState<Entity>>;
export function setEntity<Entity extends EntityWithId, Collection extends string>(
  entity: Entity,
  config: NamedCollectionConfig<Collection> & { readonly selectId?: undefined },
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function setEntity<Entity>(
  entity: Entity,
  config: EntityIdConfig<Entity> & { readonly collection?: undefined },
): PartialStateUpdater<EntityState<Entity>>;
export function setEntity<Entity, Collection extends string>(
  entity: Entity,
  config: NamedCollectionConfig<Collection> & EntityIdConfig<Entity>,
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function setEntity<Entity, Collection extends string>(
  entity: Entity,
  config?: EntityConfig<Entity, Collection>,
):
  | PartialStateUpdater<EntityState<Entity>>
  | PartialStateUpdater<NamedEntityState<Entity, Collection>> {
  const { entityMapKey, idsKey } = getEntityStateKeys(config);
  const selectId = resolveSelectId(config);

  return (state: object) => {
    const { entityMap, ids } = readEntitySlice<Entity>(state, entityMapKey, idsKey);
    const id = selectId(entity);

    if (hasOwn(entityMap, id)) {
      if (Object.is(entityMap[id], entity)) {
        return {};
      }
      return {
        [entityMapKey]: { ...entityMap, [id]: entity },
      };
    }

    return {
      [entityMapKey]: { ...entityMap, [id]: entity },
      [idsKey]: [...ids, id],
    };
  };
}

/**
 * Replaces the entire entity collection with the provided entities.
 * Returns a no-op patch when the resulting IDs and entity references match the current state.
 */
export function setAllEntities<Entity extends EntityWithId>(
  entities: readonly Entity[],
): PartialStateUpdater<EntityState<Entity>>;
export function setAllEntities<Entity extends EntityWithId, Collection extends string>(
  entities: readonly Entity[],
  config: NamedCollectionConfig<Collection> & { readonly selectId?: undefined },
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function setAllEntities<Entity>(
  entities: readonly Entity[],
  config: EntityIdConfig<Entity> & { readonly collection?: undefined },
): PartialStateUpdater<EntityState<Entity>>;
export function setAllEntities<Entity, Collection extends string>(
  entities: readonly Entity[],
  config: NamedCollectionConfig<Collection> & EntityIdConfig<Entity>,
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function setAllEntities<Entity, Collection extends string>(
  entities: readonly Entity[],
  config?: EntityConfig<Entity, Collection>,
):
  | PartialStateUpdater<EntityState<Entity>>
  | PartialStateUpdater<NamedEntityState<Entity, Collection>> {
  const { entityMapKey, idsKey } = getEntityStateKeys(config);
  const selectId = resolveSelectId(config);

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

    if (ids.length === nextIds.length) {
      let identical = true;
      for (let i = 0; i < nextIds.length; i++) {
        const nextId = nextIds[i];
        if (!Object.is(ids[i], nextId) || !Object.is(entityMap[nextId], nextEntityMap[nextId])) {
          identical = false;
          break;
        }
      }
      if (identical) {
        return {};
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
 * Preserves the `ids` array reference unless the entity's ID itself changes.
 */
export function updateEntity<Entity extends object>(
  update: EntityUpdate<Entity>,
  config?: { readonly selectId?: SelectEntityId<Entity>; readonly collection?: undefined },
): PartialStateUpdater<EntityState<Entity>>;
export function updateEntity<Entity extends object, Collection extends string>(
  update: EntityUpdate<Entity>,
  config: NamedCollectionConfig<Collection> & { readonly selectId?: SelectEntityId<Entity> },
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function updateEntity<Entity extends object, Collection extends string>(
  update: EntityUpdate<Entity>,
  config?: EntityConfig<Entity, Collection>,
):
  | PartialStateUpdater<EntityState<Entity>>
  | PartialStateUpdater<NamedEntityState<Entity, Collection>> {
  const { entityMapKey, idsKey } = getEntityStateKeys(config);
  const customSelectId = config?.selectId;

  return (state: object) => {
    const { entityMap, ids } = readEntitySlice<Entity>(state, entityMapKey, idsKey);
    const { id } = update;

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

    if (Object.is(nextId, id)) {
      return {
        [entityMapKey]: { ...entityMap, [id]: updated },
      };
    }

    const nextEntityMap: EntityMap<Entity> = { ...entityMap };
    if (toEntityKey(nextId) !== toEntityKey(id)) {
      delete nextEntityMap[id];
    }
    nextEntityMap[nextId] = updated;

    const nextIds = replaceIdInList(ids, id, nextId);
    if (nextIds === ids) {
      return {
        [entityMapKey]: nextEntityMap,
      };
    }

    return {
      [entityMapKey]: nextEntityMap,
      [idsKey]: nextIds,
    };
  };
}

/**
 * Partially updates multiple existing entities matched by ID list, predicate, or an array of
 * per-entity update descriptors. Returns a no-op patch when nothing changes.
 */
export function updateEntities<Entity extends object>(
  update: EntityBatchUpdate<Entity>,
  config?: { readonly selectId?: SelectEntityId<Entity>; readonly collection?: undefined },
): PartialStateUpdater<EntityState<Entity>>;
export function updateEntities<Entity extends object, Collection extends string>(
  update: EntityBatchUpdate<Entity>,
  config: NamedCollectionConfig<Collection> & { readonly selectId?: SelectEntityId<Entity> },
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function updateEntities<Entity extends object, Collection extends string>(
  update: EntityBatchUpdate<Entity>,
  config?: EntityConfig<Entity, Collection>,
):
  | PartialStateUpdater<EntityState<Entity>>
  | PartialStateUpdater<NamedEntityState<Entity, Collection>> {
  const { entityMapKey, idsKey } = getEntityStateKeys(config);
  const customSelectId = config?.selectId;

  return (state: object) => {
    const { entityMap, ids } = readEntitySlice<Entity>(state, entityMapKey, idsKey);
    let nextEntityMap: EntityMap<Entity> | null = null;
    let nextIds: EntityId[] | null = null;

    const applyUpdate = (id: EntityId, changesInput: EntityUpdate<Entity>['changes']): void => {
      const currentMap = nextEntityMap ?? entityMap;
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

      if (!nextEntityMap) {
        nextEntityMap = { ...entityMap };
      }

      if (Object.is(nextId, id)) {
        nextEntityMap[id] = updated;
      } else {
        if (toEntityKey(nextId) !== toEntityKey(id)) {
          delete nextEntityMap[id];
        }
        nextEntityMap[nextId] = updated;
        const currentIds = nextIds ?? ids;
        const updatedIds = replaceIdInList(currentIds, id, nextId);
        if (updatedIds !== currentIds) {
          nextIds = updatedIds;
        }
      }
    };

    if (isEntityUpdateArray(update)) {
      for (const item of update) {
        applyUpdate(item.id, item.changes);
      }
    } else if ('ids' in update) {
      for (const id of update.ids) {
        applyUpdate(id, update.changes);
      }
    } else {
      for (const id of ids) {
        if (!hasOwn(entityMap, id)) {
          continue;
        }
        if (update.predicate(entityMap[id])) {
          applyUpdate(id, update.changes);
        }
      }
    }

    if (!nextEntityMap) {
      return {};
    }

    if (nextIds) {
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
 * Inserts an entity if its ID does not exist, or shallow-merges it into the existing entity.
 * Preserves unspecified properties on existing records, preserves `ids` reference on updates,
 * and returns a no-op patch when an existing entity already matches all incoming fields.
 */
export function upsertEntity<Entity extends EntityWithId>(
  entity: Entity,
): PartialStateUpdater<EntityState<Entity>>;
export function upsertEntity<Entity extends EntityWithId, Collection extends string>(
  entity: Entity,
  config: NamedCollectionConfig<Collection> & { readonly selectId?: undefined },
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function upsertEntity<Entity extends object>(
  entity: Entity,
  config: EntityIdConfig<Entity> & { readonly collection?: undefined },
): PartialStateUpdater<EntityState<Entity>>;
export function upsertEntity<Entity extends object, Collection extends string>(
  entity: Entity,
  config: NamedCollectionConfig<Collection> & EntityIdConfig<Entity>,
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function upsertEntity<Entity extends object, Collection extends string>(
  entity: Entity,
  config?: EntityConfig<Entity, Collection>,
):
  | PartialStateUpdater<EntityState<Entity>>
  | PartialStateUpdater<NamedEntityState<Entity, Collection>> {
  const { entityMapKey, idsKey } = getEntityStateKeys(config);
  const selectId = resolveSelectId(config);

  return (state: object) => {
    const { entityMap, ids } = readEntitySlice<Entity>(state, entityMapKey, idsKey);
    const id = selectId(entity);

    if (hasOwn(entityMap, id)) {
      const existing = entityMap[id];
      if (Object.is(existing, entity) || !hasEntityChanges(existing, entity)) {
        return {};
      }
      return {
        [entityMapKey]: { ...entityMap, [id]: { ...existing, ...entity } },
      };
    }

    return {
      [entityMapKey]: { ...entityMap, [id]: entity },
      [idsKey]: [...ids, id],
    };
  };
}

/**
 * Inserts or shallow-merges multiple entities in order.
 * Returns a no-op patch when `entities` is empty or no record is inserted or modified.
 */
export function upsertEntities<Entity extends EntityWithId>(
  entities: readonly Entity[],
): PartialStateUpdater<EntityState<Entity>>;
export function upsertEntities<Entity extends EntityWithId, Collection extends string>(
  entities: readonly Entity[],
  config: NamedCollectionConfig<Collection> & { readonly selectId?: undefined },
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function upsertEntities<Entity extends object>(
  entities: readonly Entity[],
  config: EntityIdConfig<Entity> & { readonly collection?: undefined },
): PartialStateUpdater<EntityState<Entity>>;
export function upsertEntities<Entity extends object, Collection extends string>(
  entities: readonly Entity[],
  config: NamedCollectionConfig<Collection> & EntityIdConfig<Entity>,
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function upsertEntities<Entity extends object, Collection extends string>(
  entities: readonly Entity[],
  config?: EntityConfig<Entity, Collection>,
):
  | PartialStateUpdater<EntityState<Entity>>
  | PartialStateUpdater<NamedEntityState<Entity, Collection>> {
  const { entityMapKey, idsKey } = getEntityStateKeys(config);
  const selectId = resolveSelectId(config);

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
        const existing = currentMap[id];
        if (Object.is(existing, entity) || !hasEntityChanges(existing, entity)) {
          continue;
        }
        if (!nextEntityMap) {
          nextEntityMap = { ...entityMap };
        }
        nextEntityMap[id] = { ...existing, ...entity };
      } else {
        if (!nextEntityMap) {
          nextEntityMap = { ...entityMap };
        }
        if (!nextIds) {
          nextIds = [...ids];
        }
        nextEntityMap[id] = entity;
        nextIds.push(id);
      }
    }

    if (!nextEntityMap) {
      return {};
    }

    if (nextIds) {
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
 * Removes a single entity by ID.
 * Returns a no-op patch when the ID does not exist in the collection.
 */
export function removeEntity<Entity = unknown>(
  id: EntityId,
  config?: { readonly selectId?: SelectEntityId<Entity>; readonly collection?: undefined },
): PartialStateUpdater<EntityState<Entity>>;
export function removeEntity<Entity = unknown, Collection extends string = string>(
  id: EntityId,
  config: NamedCollectionConfig<Collection> & { readonly selectId?: SelectEntityId<Entity> },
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
  config?: { readonly selectId?: SelectEntityId<Entity>; readonly collection?: undefined },
): PartialStateUpdater<EntityState<Entity>>;
export function removeEntities<Entity = unknown, Collection extends string = string>(
  ids: readonly EntityId[],
  config: NamedCollectionConfig<Collection> & { readonly selectId?: SelectEntityId<Entity> },
): PartialStateUpdater<NamedEntityState<Entity, Collection>>;
export function removeEntities<Entity>(
  predicate: EntityPredicate<Entity>,
  config?: { readonly selectId?: SelectEntityId<Entity>; readonly collection?: undefined },
): PartialStateUpdater<EntityState<Entity>>;
export function removeEntities<Entity, Collection extends string>(
  predicate: EntityPredicate<Entity>,
  config: NamedCollectionConfig<Collection> & { readonly selectId?: SelectEntityId<Entity> },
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
  readonly collection?: undefined;
}): PartialStateUpdater<EntityState<Entity>>;
export function removeAllEntities<Entity = unknown, Collection extends string = string>(
  config: NamedCollectionConfig<Collection> & { readonly selectId?: SelectEntityId<Entity> },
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
