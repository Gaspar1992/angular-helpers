import type { StorageSerializer } from '@angular-helpers/storage/worker';

/**
 * Built-in typed serializers matching VueUse `StorageSerializers`.
 *
 * Pass any entry to `options.serializer` in `injectStorageSignal`, `injectStorageResource`,
 * or `storageResource` to persist typed values without manual wrapper signals.
 */
export const StorageSerializers: {
  readonly boolean: StorageSerializer<boolean>;
  readonly object: StorageSerializer<any>;
  readonly number: StorageSerializer<number>;
  readonly any: StorageSerializer<any>;
  readonly string: StorageSerializer<string>;
  readonly map: StorageSerializer<Map<any, any>>;
  readonly set: StorageSerializer<Set<any>>;
  readonly date: StorageSerializer<Date>;
} = {
  boolean: {
    read: (v: string) => v === 'true',
    write: (v: boolean) => String(v),
  },
  object: {
    read: (v: string) => JSON.parse(v),
    write: (v: unknown) => JSON.stringify(v),
  },
  number: {
    read: (v: string) => Number.parseFloat(v),
    write: (v: number) => String(v),
  },
  any: {
    read: (v: string) => v,
    write: (v: unknown) => String(v),
  },
  string: {
    read: (v: string) => v,
    write: (v: string) => String(v),
  },
  map: {
    read: (v: string) => new Map(JSON.parse(v)),
    write: (v: Map<unknown, unknown>) => JSON.stringify(Array.from(v.entries())),
  },
  set: {
    read: (v: string) => new Set(JSON.parse(v)),
    write: (v: Set<unknown>) => JSON.stringify(Array.from(v)),
  },
  date: {
    read: (v: string) => new Date(v),
    write: (v: Date) => v.toISOString(),
  },
};
