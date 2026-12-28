import type { InjectorOptions } from '@angular-helpers/core';
import type {
  StorageMigrateFn,
  StorageSerializer,
  StorageSerializerOption,
  StorageSignalOptions as WorkerStorageSignalOptions,
} from '@angular-helpers/storage/worker';

export type { StorageMigrateFn, StorageSerializer, StorageSerializerOption };

export interface StorageSignalOptions<T = any>
  extends WorkerStorageSignalOptions<T>, InjectorOptions {}
