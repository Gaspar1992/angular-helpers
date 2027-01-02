import type { StorageSignalOptions as WorkerStorageSignalOptions } from '@angular-helpers/storage/worker';
import type { StorageSignalOptions } from '../interfaces/storage.types';
import type { StorageTransport } from '../services/storage-transport';
import { applyStorageKeyPrefix } from '../utils/storage-codec';

export type StorageNamespaceOptions<T = unknown> = Omit<StorageSignalOptions<T>, 'prefix'>;

/**
 * Isolated, prefix-scoped storage handle wrapping a `StorageTransport`.
 * Every CRUD, batch, clear, enumeration, and change-listener operation is automatically
 * scoped to `${prefix}:`.
 */
export interface StorageNamespace extends StorageTransport {
  /**
   * The normalized non-empty namespace prefix bound to this handle.
   */
  readonly prefix: string;

  read<T = unknown>(key: string, options?: StorageNamespaceOptions<T>): Promise<T | undefined>;
  write<T = unknown>(key: string, data: T, options?: StorageNamespaceOptions<T>): Promise<void>;
  update<T = unknown>(
    key: string,
    updater: (current: T | undefined) => T,
    options?: StorageNamespaceOptions<T>,
  ): Promise<T>;
  delete(key: string, options?: StorageNamespaceOptions): Promise<void>;

  /**
   * Alias for `read()`.
   */
  get<T = unknown>(key: string, options?: StorageNamespaceOptions<T>): Promise<T | undefined>;

  /**
   * Alias for `write()`.
   */
  set<T = unknown>(key: string, data: T, options?: StorageNamespaceOptions<T>): Promise<void>;

  /**
   * Alias for `delete()`.
   */
  remove(key: string, options?: StorageNamespaceOptions): Promise<void>;

  readMany<T = unknown>(
    keys: readonly string[],
    options?: StorageNamespaceOptions<T>,
  ): Promise<Array<T | undefined>>;
  writeMany<T = unknown>(
    entries: ReadonlyArray<readonly [string, T]>,
    options?: StorageNamespaceOptions<T>,
  ): Promise<void>;
  deleteMany(keys: readonly string[], options?: StorageNamespaceOptions): Promise<void>;
  clear(options?: StorageNamespaceOptions): Promise<void>;
  keys(options?: StorageNamespaceOptions): Promise<string[]>;
  values<T = unknown>(options?: StorageNamespaceOptions<T>): Promise<T[]>;
  entries<T = unknown>(options?: StorageNamespaceOptions<T>): Promise<Array<[string, T]>>;
  onChange<T = unknown>(
    key: string,
    callback: (value: T | undefined) => void,
    options?: StorageNamespaceOptions<T>,
  ): () => void;

  /**
   * Creates a nested sub-namespace with prefix `${this.prefix}:${childPrefix}`.
   */
  scope(childPrefix: string, options?: StorageNamespaceOptions): StorageNamespace;
}

/**
 * Validates and normalizes a namespace prefix, rejecting empty or whitespace-only values
 * so a namespace handle can never silently degrade into an unscoped global store.
 */
export function assertValidNamespacePrefix(prefix: string): string {
  if (typeof prefix !== 'string' || prefix.trim().length === 0) {
    throw new Error(
      '[StorageNamespace] Namespace prefix must be a non-empty, non-whitespace string.',
    );
  }
  return prefix.trim();
}

function stripInjectorOption<T>(
  options?: StorageNamespaceOptions<T>,
): Omit<WorkerStorageSignalOptions<T>, 'prefix'> {
  if (!options) {
    return {};
  }
  const { injector: _injector, ...rest } = options;
  return rest;
}

async function runKeyedBatch<Item>(
  items: readonly Item[],
  getKey: (item: Item) => string,
  task: (item: Item) => Promise<void>,
): Promise<void> {
  if (items.length === 0) {
    return;
  }

  const grouped = new Map<string, Item[]>();
  for (const item of items) {
    const key = getKey(item);
    let bucket = grouped.get(key);
    if (!bucket) {
      bucket = [];
      grouped.set(key, bucket);
    }
    bucket.push(item);
  }

  await Promise.all(
    Array.from(grouped.values(), async (bucket) => {
      for (const item of bucket) {
        await task(item);
      }
    }),
  );
}

const fallbackUpdateQueues = new WeakMap<StorageTransport, Map<string, Promise<unknown>>>();

function runFallbackUpdateLock<T>(
  transport: StorageTransport,
  lockKey: string,
  task: () => Promise<T>,
): Promise<T> {
  let queues = fallbackUpdateQueues.get(transport);
  if (!queues) {
    queues = new Map<string, Promise<unknown>>();
    fallbackUpdateQueues.set(transport, queues);
  }

  const previous = queues.get(lockKey) ?? Promise.resolve();
  const resultPromise = previous.then(() => task());
  const settled = resultPromise.then(
    () => undefined,
    () => undefined,
  );
  queues.set(lockKey, settled);

  return resultPromise.finally(() => {
    if (queues.get(lockKey) === settled) {
      queues.delete(lockKey);
    }
  });
}

/**
 * Pure, tree-shakable factory creating a prefix-scoped `StorageNamespace` handle
 * around any `StorageTransport` without requiring an Angular injection context.
 */
export function createStorageNamespace(
  transport: StorageTransport,
  prefix: string,
  defaultOptions?: StorageNamespaceOptions,
): StorageNamespace {
  const normalizedPrefix = assertValidNamespacePrefix(prefix);
  const baseDefaults = stripInjectorOption(defaultOptions);

  const mergeOptions = <T>(
    options?: StorageNamespaceOptions<T>,
  ): WorkerStorageSignalOptions<T> => ({
    ...(baseDefaults as WorkerStorageSignalOptions<T>),
    ...stripInjectorOption(options),
    prefix: normalizedPrefix,
  });

  const read = <T = unknown>(
    key: string,
    options?: StorageNamespaceOptions<T>,
  ): Promise<T | undefined> =>
    transport.read<T>(applyStorageKeyPrefix(key, normalizedPrefix), mergeOptions(options));

  const write = <T = unknown>(
    key: string,
    data: T,
    options?: StorageNamespaceOptions<T>,
  ): Promise<void> =>
    transport.write<T>(applyStorageKeyPrefix(key, normalizedPrefix), data, mergeOptions(options));

  const update = <T = unknown>(
    key: string,
    updater: (current: T | undefined) => T,
    options?: StorageNamespaceOptions<T>,
  ): Promise<T> => {
    const prefixedKey = applyStorageKeyPrefix(key, normalizedPrefix);
    const merged = mergeOptions(options);
    if (transport.update) {
      return transport.update<T>(prefixedKey, updater, merged);
    }
    return runFallbackUpdateLock(transport, prefixedKey, async () => {
      const current = await transport.read<T>(prefixedKey, merged);
      const next = updater(current);
      await transport.write<T>(prefixedKey, next, merged);
      return next;
    });
  };

  const del = (key: string, options?: StorageNamespaceOptions): Promise<void> =>
    transport.delete(applyStorageKeyPrefix(key, normalizedPrefix), mergeOptions(options));

  const readMany = async <T = unknown>(
    keys: readonly string[],
    options?: StorageNamespaceOptions<T>,
  ): Promise<Array<T | undefined>> => {
    const merged = mergeOptions(options);
    const prefixedKeys = keys.map((key) => applyStorageKeyPrefix(key, normalizedPrefix));
    if (transport.readMany) {
      return transport.readMany<T>(prefixedKeys, merged);
    }
    return Promise.all(prefixedKeys.map((key) => transport.read<T>(key, merged)));
  };

  const writeMany = async <T = unknown>(
    entries: ReadonlyArray<readonly [string, T]>,
    options?: StorageNamespaceOptions<T>,
  ): Promise<void> => {
    const merged = mergeOptions(options);
    const prefixedEntries = entries.map(
      ([key, data]) => [applyStorageKeyPrefix(key, normalizedPrefix), data] as const,
    );
    if (transport.writeMany) {
      return transport.writeMany<T>(prefixedEntries, merged);
    }
    await runKeyedBatch(
      prefixedEntries,
      ([key]) => key,
      ([key, data]) => transport.write<T>(key, data, merged),
    );
  };

  const deleteMany = async (
    keys: readonly string[],
    options?: StorageNamespaceOptions,
  ): Promise<void> => {
    const merged = mergeOptions(options);
    const prefixedKeys = keys.map((key) => applyStorageKeyPrefix(key, normalizedPrefix));
    if (transport.deleteMany) {
      return transport.deleteMany(prefixedKeys, merged);
    }
    await Promise.all(prefixedKeys.map((key) => transport.delete(key, merged)));
  };

  const clear = (options?: StorageNamespaceOptions): Promise<void> => {
    if (!transport.clear) {
      throw new Error('[StorageNamespace] Configured transport does not support clear().');
    }
    return transport.clear(mergeOptions(options));
  };

  const keys = (options?: StorageNamespaceOptions): Promise<string[]> => {
    if (!transport.keys) {
      throw new Error('[StorageNamespace] Configured transport does not support keys().');
    }
    return transport.keys(mergeOptions(options));
  };

  const values = <T = unknown>(options?: StorageNamespaceOptions<T>): Promise<T[]> => {
    if (!transport.values) {
      throw new Error('[StorageNamespace] Configured transport does not support values().');
    }
    return transport.values<T>(mergeOptions(options));
  };

  const entries = <T = unknown>(
    options?: StorageNamespaceOptions<T>,
  ): Promise<Array<[string, T]>> => {
    if (!transport.entries) {
      throw new Error('[StorageNamespace] Configured transport does not support entries().');
    }
    return transport.entries<T>(mergeOptions(options));
  };

  const onChange = <T = unknown>(
    key: string,
    callback: (value: T | undefined) => void,
    options?: StorageNamespaceOptions<T>,
  ): (() => void) => {
    if (!transport.onChange) {
      return () => {};
    }
    return transport.onChange<T>(
      applyStorageKeyPrefix(key, normalizedPrefix),
      callback,
      mergeOptions(options),
    );
  };

  const scope = (childPrefix: string, options?: StorageNamespaceOptions): StorageNamespace => {
    const normalizedChild = assertValidNamespacePrefix(childPrefix);
    return createStorageNamespace(transport, `${normalizedPrefix}:${normalizedChild}`, {
      ...baseDefaults,
      ...stripInjectorOption(options),
    });
  };

  return {
    prefix: normalizedPrefix,
    read,
    write,
    update,
    delete: del,
    get: read,
    set: write,
    remove: del,
    readMany,
    writeMany,
    deleteMany,
    clear,
    keys,
    values,
    entries,
    onChange,
    scope,
  };
}
