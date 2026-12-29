import { isPlainRecord } from './deep-signal';

const UNSAFE_KEYS = new Set<string>(['__proto__', 'constructor', 'prototype']);

/**
 * Recursively merges plain-object properties from `persistedState` into `currentState`,
 * preserving nested default properties that are absent in the persisted payload.
 *
 * Designed to be passed directly as the `merge` option of `withStorageSync` or
 * `withAsyncStorageSync`.
 *
 * - Non-plain-object values (primitives, `null`, arrays, `Date`, `Map`, `Set`, etc.)
 *   from `persistedState` replace the corresponding property on `currentState`.
 * - `undefined` properties in `persistedState` do not overwrite defaults on `currentState`.
 * - Ignores prototype-polluting keys (`__proto__`, `constructor`, `prototype`).
 * - Returns `currentState` unchanged if `persistedState` is not a plain object.
 *
 * @example
 * ```ts
 * readonly sync = withStorageSync(this.state, {
 *   key: 'app:settings',
 *   merge: deepMergeState,
 * });
 * ```
 */
export function deepMergeState<T extends object>(persistedState: unknown, currentState: T): T {
  if (!isPlainRecord(persistedState)) {
    return currentState;
  }

  const result: Record<string, unknown> = { ...(currentState as Record<string, unknown>) };

  for (const [key, persistedValue] of Object.entries(persistedState)) {
    if (UNSAFE_KEYS.has(key) || persistedValue === undefined) {
      continue;
    }

    const currentValue = result[key];
    if (isPlainRecord(persistedValue) && isPlainRecord(currentValue)) {
      result[key] = deepMergeState(persistedValue, currentValue);
    } else {
      result[key] = persistedValue;
    }
  }

  return result as T;
}
