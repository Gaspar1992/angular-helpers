import { computed, type Signal, untracked } from '@angular/core';

type Primitive = string | number | boolean | bigint | symbol | null | undefined;

type BuiltInObject =
  | Date
  | RegExp
  | ((...args: never[]) => unknown)
  | Error
  | Map<unknown, unknown>
  | Set<unknown>
  | WeakMap<object, unknown>
  | WeakSet<object>
  | Promise<unknown>
  | ArrayBuffer
  | DataView
  | Int8Array
  | Uint8Array
  | Uint8ClampedArray
  | Int16Array
  | Uint16Array
  | Int32Array
  | Uint32Array
  | Float32Array
  | Float64Array
  | BigInt64Array
  | BigUint64Array
  | readonly unknown[];

/**
 * Evaluates to `true` when `T` is a plain object type with known keys
 * (excluding primitives, built-in objects, arrays, functions, and index-signature dictionaries).
 */
export type IsPlainRecord<T> = [T] extends [Primitive | BuiltInObject]
  ? false
  : [T] extends [object]
    ? string extends keyof T
      ? false
      : number extends keyof T
        ? false
        : symbol extends keyof T
          ? false
          : true
    : false;

/**
 * A readonly `Signal<T>` that also exposes nested readonly `Signal` / `DeepSignal`
 * properties for every known field of a plain object graph.
 */
export type DeepSignal<T> = Signal<T> &
  (IsPlainRecord<T> extends true
    ? {
        readonly [K in keyof T]-?: IsPlainRecord<T[K]> extends true
          ? DeepSignal<T[K]>
          : Signal<T[K]>;
      }
    : unknown);

const RESERVED_PROTOCOL_KEYS = new Set<string>([
  'then',
  'toString',
  'valueOf',
  'constructor',
  'call',
  'apply',
  'bind',
  'toJSON',
]);

/**
 * Runtime check for plain object records (excluding `null`, arrays, and class/built-in instances).
 */
export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Wraps a readonly `Signal<T>` in a `Proxy` that lazily creates and caches
 * nested `computed()` signals for plain object properties.
 */
export function toDeepSignal<T>(source: Signal<T>): DeepSignal<T> {
  const childSignals = new Map<PropertyKey, unknown>();

  const getOrCreateChildSignal = (
    target: Signal<T>,
    prop: string,
    currentValue: Record<string, unknown>,
  ): unknown => {
    const cached = childSignals.get(prop);
    if (cached !== undefined) {
      return cached;
    }

    const childSignal = computed(() => {
      const parent = target();
      return isPlainRecord(parent) ? parent[prop] : undefined;
    });
    const child = isPlainRecord(currentValue[prop]) ? toDeepSignal(childSignal) : childSignal;
    childSignals.set(prop, child);
    return child;
  };

  return new Proxy(source, {
    get(target, prop) {
      if (typeof prop === 'symbol') {
        return Reflect.get(target, prop, target);
      }

      const cached = childSignals.get(prop);
      if (cached !== undefined) {
        return cached;
      }

      const currentValue = untracked(target);
      if (isPlainRecord(currentValue)) {
        const hasOwn = Object.prototype.hasOwnProperty.call(currentValue, prop);
        if (hasOwn || !RESERVED_PROTOCOL_KEYS.has(prop)) {
          return getOrCreateChildSignal(target, prop, currentValue);
        }
      }

      return Reflect.get(target, prop, target);
    },

    has(target, prop) {
      if (typeof prop === 'string') {
        const currentValue = untracked(target);
        if (
          isPlainRecord(currentValue) &&
          Object.prototype.hasOwnProperty.call(currentValue, prop)
        ) {
          return true;
        }
      }
      return Reflect.has(target, prop);
    },

    ownKeys(target) {
      const keys = new Set<string | symbol>();
      const currentValue = untracked(target);
      if (isPlainRecord(currentValue)) {
        for (const key of Object.keys(currentValue)) {
          keys.add(key);
        }
      }
      for (const key of Reflect.ownKeys(target)) {
        const desc = Reflect.getOwnPropertyDescriptor(target, key);
        if (desc && !desc.configurable) {
          keys.add(key);
        }
      }
      return Array.from(keys);
    },

    getOwnPropertyDescriptor(target, prop) {
      const targetDesc = Reflect.getOwnPropertyDescriptor(target, prop);
      if (targetDesc && !targetDesc.configurable) {
        return targetDesc;
      }

      if (typeof prop === 'string') {
        const currentValue = untracked(target);
        if (
          isPlainRecord(currentValue) &&
          Object.prototype.hasOwnProperty.call(currentValue, prop)
        ) {
          return {
            enumerable: true,
            configurable: true,
            value: getOrCreateChildSignal(target, prop, currentValue),
          };
        }
      }

      if (targetDesc) {
        return {
          ...targetDesc,
          enumerable: false,
        };
      }

      return undefined;
    },
  }) as DeepSignal<T>;
}
