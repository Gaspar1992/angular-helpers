/**
 * Unique identifier type for normalized entities.
 */
export type EntityId = string | number;

/**
 * Dictionary mapping entity IDs to entity records.
 * Uses an index signature so `DeepSignal` treats `entityMap` as a leaf `Signal`.
 */
export type EntityMap<Entity> = Record<EntityId, Entity>;

/**
 * Normalized entity collection state with a lookup map and ordered IDs array.
 */
export interface EntityState<Entity> {
  entityMap: EntityMap<Entity>;
  ids: EntityId[];
}

/**
 * Normalized entity collection state scoped to a named collection prefix,
 * allowing multiple collections to coexist in a single `SignalState` without key collisions.
 */
export type NamedEntityState<Entity, Collection extends string> = {
  [K in `${Collection}EntityMap`]: EntityMap<Entity>;
} & {
  [K in `${Collection}Ids`]: EntityId[];
};

/**
 * Default entity shape carrying an `id` property.
 */
export interface EntityWithId {
  id: EntityId;
}

/**
 * Custom ID selector function extracting a unique `EntityId` from an entity.
 */
export type SelectEntityId<Entity> = (entity: Entity) => EntityId;

/**
 * Comparator function defining the sort order of entities in `ids`.
 * Follows the standard `Array.prototype.sort` contract (negative if `a < b`,
 * `0` if equal, positive if `a > b`).
 */
export type SortComparer<Entity> = (a: Entity, b: Entity) => number;

/**
 * Predicate function used to match entities in bulk update or remove operations.
 */
export type EntityPredicate<Entity> = (entity: Entity) => boolean;

/**
 * Partial entity patch object or pure updater function deriving a partial patch from the current entity.
 */
export type EntityChanges<Entity> = Partial<Entity> | ((entity: Entity) => Partial<Entity>);

/**
 * Single-entity update descriptor targeting a specific `id`.
 */
export interface EntityUpdate<Entity> {
  readonly id: EntityId;
  readonly changes: EntityChanges<Entity>;
}

/**
 * Bulk update descriptor targeting a list of entity IDs.
 */
export interface EntityIdsUpdate<Entity> {
  readonly ids: readonly EntityId[];
  readonly changes: EntityChanges<Entity>;
}

/**
 * Bulk update descriptor targeting all entities matching a predicate.
 */
export interface EntityPredicateUpdate<Entity> {
  readonly predicate: EntityPredicate<Entity>;
  readonly changes: EntityChanges<Entity>;
}

/**
 * Supported inputs for `updateEntities`:
 * - `{ ids, changes }` to apply the same changes to multiple IDs
 * - `{ predicate, changes }` to apply changes to matching entities
 * - `ReadonlyArray<EntityUpdate<Entity>>` to apply per-entity changes in one batch
 */
export type EntityBatchUpdate<Entity> =
  | EntityIdsUpdate<Entity>
  | EntityPredicateUpdate<Entity>
  | ReadonlyArray<EntityUpdate<Entity>>;

/**
 * Configuration specifying a custom `selectId` function.
 */
export interface EntityIdConfig<Entity> {
  readonly selectId: SelectEntityId<Entity>;
}

/**
 * Configuration specifying a named collection prefix.
 */
export interface NamedCollectionConfig<Collection extends string> {
  readonly collection: Collection;
}

/**
 * Reusable entity configuration supporting optional `selectId`, `collection` prefix,
 * and `sortComparer`.
 */
export interface EntityConfig<Entity = unknown, Collection extends string = string> {
  readonly selectId?: SelectEntityId<Entity>;
  readonly collection?: Collection;
  readonly sortComparer?: SortComparer<Entity>;
}

/**
 * Static or reactive source for an entity ID lookup in `selectEntityById`.
 */
export type EntityIdSource = EntityId | null | undefined | (() => EntityId | null | undefined);

/**
 * Defines a reusable, strongly typed entity configuration with optional custom `selectId`,
 * named `collection` prefix, and/or `sortComparer`.
 *
 * @example
 * ```ts
 * const productsConfig = entityConfig({
 *   collection: 'products',
 *   selectId: (product: Product) => product.sku,
 *   sortComparer: (a, b) => a.name.localeCompare(b.name),
 * });
 * ```
 */
export function entityConfig<Entity, Collection extends string>(config: {
  readonly collection: Collection;
  readonly selectId: SelectEntityId<Entity>;
  readonly sortComparer: SortComparer<Entity>;
}): {
  readonly collection: Collection;
  readonly selectId: SelectEntityId<Entity>;
  readonly sortComparer: SortComparer<Entity>;
};
export function entityConfig<Entity, Collection extends string>(config: {
  readonly collection: Collection;
  readonly selectId: SelectEntityId<Entity>;
}): { readonly collection: Collection; readonly selectId: SelectEntityId<Entity> };
export function entityConfig<Entity, Collection extends string>(config: {
  readonly collection: Collection;
  readonly sortComparer: SortComparer<Entity>;
}): { readonly collection: Collection; readonly sortComparer: SortComparer<Entity> };
export function entityConfig<Entity>(config: {
  readonly selectId: SelectEntityId<Entity>;
  readonly sortComparer: SortComparer<Entity>;
}): { readonly selectId: SelectEntityId<Entity>; readonly sortComparer: SortComparer<Entity> };
export function entityConfig<Collection extends string>(config: {
  readonly collection: Collection;
}): { readonly collection: Collection };
export function entityConfig<Entity>(config: { readonly selectId: SelectEntityId<Entity> }): {
  readonly selectId: SelectEntityId<Entity>;
};
export function entityConfig<Entity>(config: { readonly sortComparer: SortComparer<Entity> }): {
  readonly sortComparer: SortComparer<Entity>;
};
export function entityConfig<Entity, Collection extends string>(
  config: EntityConfig<Entity, Collection>,
): EntityConfig<Entity, Collection> {
  return config;
}

/**
 * Creates an empty normalized entity state (`{ entityMap: {}, ids: [] }`)
 * or its named-collection equivalent (`{ [collection]EntityMap: {}, [collection]Ids: [] }`).
 *
 * @example
 * ```ts
 * const state = signalState({
 *   ...initialEntityState<Task>(),
 *   loading: false,
 * });
 * ```
 */
export function initialEntityState<Entity>(): EntityState<Entity>;
export function initialEntityState<Entity, Collection extends string>(config: {
  readonly collection: Collection;
  readonly selectId: SelectEntityId<Entity>;
  readonly sortComparer?: SortComparer<Entity>;
}): NamedEntityState<Entity, Collection>;
export function initialEntityState<Entity, Collection extends string>(config: {
  readonly collection: Collection;
  readonly sortComparer: SortComparer<Entity>;
  readonly selectId?: undefined;
}): NamedEntityState<Entity, Collection>;
export function initialEntityState<Entity, Collection extends string>(
  config: NamedCollectionConfig<Collection>,
): NamedEntityState<Entity, Collection>;
export function initialEntityState<Entity>(config: {
  readonly selectId: SelectEntityId<Entity>;
  readonly sortComparer?: SortComparer<Entity>;
  readonly collection?: undefined;
}): EntityState<Entity>;
export function initialEntityState<Entity>(config: {
  readonly sortComparer: SortComparer<Entity>;
  readonly selectId?: undefined;
  readonly collection?: undefined;
}): EntityState<Entity>;
export function initialEntityState<Entity, Collection extends string>(
  config?: EntityConfig<Entity, Collection>,
): EntityState<Entity> | NamedEntityState<Entity, Collection> {
  const { entityMapKey, idsKey } = getEntityStateKeys(config);
  return {
    [entityMapKey]: {},
    [idsKey]: [],
  } as EntityState<Entity> | NamedEntityState<Entity, Collection>;
}

/**
 * @internal Resolves the dictionary and ID-list keys for default or named collections.
 */
export function getEntityStateKeys(config?: { readonly collection?: string }): {
  readonly entityMapKey: string;
  readonly idsKey: string;
} {
  const collection = config?.collection;
  return {
    entityMapKey: collection ? `${collection}EntityMap` : 'entityMap',
    idsKey: collection ? `${collection}Ids` : 'ids',
  };
}

/**
 * @internal Extracts the `selectId` function, defaulting to `(entity) => entity.id`.
 */
export function resolveSelectId<Entity>(config?: {
  readonly selectId?: SelectEntityId<Entity>;
}): SelectEntityId<Entity> {
  return config?.selectId ?? ((entity: Entity) => (entity as EntityWithId).id);
}

/**
 * @internal Safe own-property check preventing `Object.prototype` key collisions.
 */
export function hasOwn(target: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(target, key);
}

/**
 * @internal Returns `true` if `changes` introduces at least one property not `Object.is`-equal to `current`.
 */
export function hasEntityChanges<Entity extends object>(
  current: Entity,
  changes: Partial<Entity>,
): boolean {
  const currentRecord = current as Record<string, unknown>;
  for (const [key, value] of Object.entries(changes)) {
    if (!hasOwn(currentRecord, key) || !Object.is(currentRecord[key], value)) {
      return true;
    }
  }
  return false;
}
