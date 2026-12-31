import { inject, Injector, runInInjectionContext, type Signal } from '@angular/core';
import { assertInjector } from '@angular-helpers/core';
import type { StorageSignal, StorageSignalOptions } from '../interfaces/storage.types';
import type { StorageTransport } from '../services/storage-transport';
import { resolveStorageTransport } from '../utils/resolve-transport';
import {
  assertValidNamespacePrefix,
  createStorageNamespace,
  type StorageNamespace,
  type StorageNamespaceOptions,
} from './create-storage-namespace';
import { injectStorageSignal } from './inject-storage-signal';
import {
  storageResource,
  type StorageResourceOptions,
  type StorageResourceRef,
} from './storage-resource';

/**
 * Angular DI-bound `StorageNamespace` handle exposing reactive `signal()` and `resource()`
 * helpers pre-configured with the namespace's `prefix` and default options.
 */
export interface InjectedStorageNamespace extends StorageNamespace {
  /**
   * Creates a `StorageSignal<T>` scoped to this namespace without double-prefixing the key.
   */
  signal<T>(
    key: string | Signal<string>,
    defaultValue: T,
    options?: StorageNamespaceOptions<T>,
  ): StorageSignal<T>;

  /**
   * Creates a `StorageResourceRef<T>` scoped to this namespace without double-prefixing the key.
   */
  resource<T, R = void>(options: StorageResourceOptions<T, R>): StorageResourceRef<T>;

  /**
   * Creates a nested DI-bound sub-namespace with prefix `${this.prefix}:${childPrefix}`.
   */
  scope(childPrefix: string, options?: StorageNamespaceOptions): InjectedStorageNamespace;
}

function createBoundInjectedNamespace(
  transport: StorageTransport,
  injector: Injector,
  prefix: string,
  defaultOptions?: StorageNamespaceOptions,
): InjectedStorageNamespace {
  const normalizedPrefix = assertValidNamespacePrefix(prefix);
  const { injector: _ignoredInjector, ...baseDefaults } = defaultOptions ?? {};
  const base = createStorageNamespace(transport, normalizedPrefix, baseDefaults);

  return {
    ...base,
    signal<T>(
      key: string | Signal<string>,
      defaultValue: T,
      options?: StorageNamespaceOptions<T>,
    ): StorageSignal<T> {
      const mergedOptions: StorageSignalOptions<T> = {
        ...(baseDefaults as StorageSignalOptions<T>),
        ...options,
        prefix: normalizedPrefix,
        injector: options?.injector ?? injector,
      };
      return injectStorageSignal<T>(key, defaultValue, mergedOptions);
    },
    resource<T, R = void>(options: StorageResourceOptions<T, R>): StorageResourceRef<T> {
      const mergedStorageOptions: Partial<StorageSignalOptions<T>> = {
        ...(baseDefaults as Partial<StorageSignalOptions<T>>),
        ...options.storageOptions,
        prefix: normalizedPrefix,
      };
      const resolvedResourceOptions: StorageResourceOptions<T, R> = {
        ...options,
        storageType: options.storageType ?? baseDefaults.storageType,
        transport: options.transport ?? transport,
        storageOptions: mergedStorageOptions,
      };
      return runInInjectionContext(injector, () => storageResource<T, R>(resolvedResourceOptions));
    },
    scope(childPrefix: string, options?: StorageNamespaceOptions): InjectedStorageNamespace {
      const normalizedChild = assertValidNamespacePrefix(childPrefix);
      const { injector: childInjector, ...childRest } = options ?? {};
      return createBoundInjectedNamespace(
        transport,
        childInjector ?? injector,
        `${normalizedPrefix}:${normalizedChild}`,
        {
          ...baseDefaults,
          ...childRest,
        },
      );
    },
  };
}

/**
 * Injects an isolated `InjectedStorageNamespace` handle bound to the active Angular
 * `StorageTransport` resolved via `resolveStorageTransport()`.
 */
export function injectStorageNamespace(
  prefix: string,
  defaultOptions?: StorageNamespaceOptions,
): InjectedStorageNamespace {
  const normalizedPrefix = assertValidNamespacePrefix(prefix);
  return assertInjector(injectStorageNamespace, defaultOptions?.injector, () => {
    const injector = inject(Injector);
    const transport = resolveStorageTransport();
    return createBoundInjectedNamespace(transport, injector, normalizedPrefix, defaultOptions);
  });
}
