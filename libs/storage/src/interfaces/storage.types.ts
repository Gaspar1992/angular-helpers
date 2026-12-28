import type { Signal, WritableSignal } from '@angular/core';
import type {
  StorageMigrateFn,
  StorageSerializer,
  StorageSerializerOption,
  StorageSignalOptions,
} from './storage-options.types';
export type { StorageMigrateFn, StorageSerializer, StorageSerializerOption, StorageSignalOptions };

export interface StorageSignalState<T> {
  data: T;
  loading: boolean;
  error: Error | null;
}

/**
 * Reactive Signal that synchronizes its value with a storage medium (L2).
 * Exposes the data directly when reading the signal, but allows querying
 * loading and error states via sub-signals.
 */
export interface StorageSignal<T> extends WritableSignal<T> {
  readonly loading: Signal<boolean>;
  readonly error: Signal<Error | null>;
  remove(): Promise<void>;
  reset(): Promise<void>;
}

import type { ResourceRef } from '@angular/core';

export interface StorageResource<T> {
  resource: ResourceRef<T | undefined>;
  set: (value: T | undefined) => void;
  update: (updater: (current: T | undefined) => T | undefined) => void;
  remove: () => Promise<void>;
  reset: () => Promise<void>;
  readonly writeError: Signal<Error | null>;
}

export type EntityIdKey<Entity, Id> = {
  [K in keyof Entity]: Entity[K] extends Id ? K : never;
}[keyof Entity];

export interface EntityUpdate<Id, Entity> {
  id: Id;
  updater: (entity: Entity) => Entity;
}

export interface EntityPatch<Id, Entity> {
  id: Id;
  changes: Partial<Entity>;
}

export interface EntityStoreStorageOptions<Entity> extends Omit<
  StorageSignalOptions<Entity>,
  'serializer' | 'mergeDefaults' | 'removeOnNull' | 'injector' | 'migrate'
> {
  serializer?: 'json' | 'toon' | StorageSerializer<Entity[]>;
  migrate?: StorageMigrateFn<Entity[]>;
}

export interface EntityStoreOptions<Id, Entity> {
  idKey: EntityIdKey<Entity, Id> | ((entity: Entity) => Id);
  persistKey?: string;
  storageOptions?: EntityStoreStorageOptions<Entity>;
}
