/**
 * Deeply clones plain JSON-compatible values (primitives, arrays, plain objects)
 * while safely preserving `__proto__` own properties.
 */
export function cloneJsonValue<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }

  if (Array.isArray(value)) {
    const length = value.length;
    const clonedArray: unknown[] = [];
    for (let i = 0; i < length; i++) {
      clonedArray.push(cloneJsonValue(value[i]));
    }
    return clonedArray as T;
  }

  const source = value as Record<string, unknown>;
  const clonedObject: Record<string, unknown> = {};
  const keys = Object.keys(source);
  for (let i = 0; i < keys.length; i++) {
    const prop = keys[i];
    const clonedProp = cloneJsonValue(source[prop]);
    if (prop === '__proto__') {
      Object.defineProperty(clonedObject, prop, {
        value: clonedProp,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    } else {
      clonedObject[prop] = clonedProp;
    }
  }
  return clonedObject as T;
}

/**
 * Clones an object/array payload for an `onChange` listener so mutations in one
 * consumer cannot corrupt another consumer or the writer.
 * Falls back to returning the original value if `structuredClone` cannot clone it
 * (e.g., functions or transferred/detached buffers).
 */
export function cloneStorageValue<T>(value: T): T {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) {
    return value;
  }

  try {
    return structuredClone(value);
  } catch {
    return value;
  }
}
