import type { InjectorOptions } from '@angular-helpers/core';
import type {
  StorageSerializer,
  StorageSerializerOption,
  StorageSignalOptions as WorkerStorageSignalOptions,
} from '@angular-helpers/storage/worker';

export type { StorageSerializer, StorageSerializerOption };

export interface StorageSignalOptions<T = any>
  extends WorkerStorageSignalOptions<T>, InjectorOptions {}
