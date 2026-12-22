import type { InjectorOptions } from '@angular-helpers/core';
import type { StorageSignalOptions as WorkerStorageSignalOptions } from '@angular-helpers/storage/worker';

export interface StorageSignalOptions<T = any>
  extends WorkerStorageSignalOptions<T>, InjectorOptions {}
