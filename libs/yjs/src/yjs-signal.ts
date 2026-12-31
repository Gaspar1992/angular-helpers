import {
  type EffectRef,
  type Signal,
  type WritableSignal,
  Injector,
  PLATFORM_ID,
  signal,
  DestroyRef,
  effect,
  inject,
  untracked,
  assertInInjectionContext,
} from '@angular/core';
import * as Y from 'yjs';

export type YjsBatchingMode = 'none' | 'microtask' | 'animationFrame' | number;
export type YjsSharedType = Y.Map<any> | Y.Array<any> | Y.Text;
export type YjsSignalReactiveInput<T> = T | Signal<T> | (() => T);

export type YjsTrackByFn<T = any> = (
  item: T extends readonly (infer U)[] ? U : any,
  index: number,
) => unknown;

export interface YjsSignalOptions<T = any> {
  /**
   * Optional key when synchronizing a single property of a Y.Map.
   */
  key?: string;

  /**
   * Optional initial value used if the Yjs type or key is not yet populated.
   */
  initialValue?: T;

  /**
   * Optional update batching strategy to consolidate rapid incoming remote events.
   * - 'none': Synchronous signal updates on every event (default).
   * - 'microtask': Consolidates multiple updates within the same JavaScript task via queueMicrotask.
   * - 'animationFrame': Batches updates to screen refresh rate via requestAnimationFrame.
   * - number: Debounces updates by specified milliseconds.
   */
  batching?: YjsBatchingMode;

  /**
   * Optional custom DestroyRef. If omitted and inside an injection context,
   * inject(DestroyRef) will be used to automatically unobserve on destroy.
   */
  destroyRef?: DestroyRef;

  /**
   * Optional Angular Injector used to register the reactive effect and cleanup
   * when `yType` is a Signal or getter function and `yjsSignal` is called outside
   * an injection context.
   */
  injector?: Injector;

  /**
   * Transaction origin label for local changes.
   */
  origin?: string | symbol;

  /**
   * Optional custom equality comparator for `Y.Array` element reconciliation.
   * When omitted, `reconcileArray` uses deep structural equality for JSON-compatible values.
   */
  equal?: (
    a: [NonNullable<T>] extends [readonly (infer U)[]] ? U : unknown,
    b: [NonNullable<T>] extends [readonly (infer U)[]] ? U : unknown,
  ) => boolean;

  /**
   * Optional identity key extractor for reconciling Y.Array items.
   * When provided, matched items are reconciled in place (preserving nested CRDT identity)
   * across insertions, deletions, and reordering.
   */
  trackBy?: YjsTrackByFn<T>;
}

const MAX_QUEUED_EVENTS = 64;
const PATCH_FAILED = Symbol('yjs-patch-failed');

type PathSegment = string | number;

interface CapturedMapEntry {
  key: string;
  action: 'add' | 'update' | 'delete';
  value?: unknown;
}

interface CapturedArrayDeltaOp {
  retain?: number;
  delete?: number;
  insert?: unknown[];
}

interface CapturedTextDeltaOp {
  retain?: number;
  delete?: number;
  insert?: string;
}

type CapturedPatch =
  | { kind: 'map'; path: PathSegment[]; entries: CapturedMapEntry[] }
  | { kind: 'array'; path: PathSegment[]; delta: CapturedArrayDeltaOp[] }
  | { kind: 'text'; path: PathSegment[]; delta: CapturedTextDeltaOp[] };

/**
 * Extracts a Snapshot JS value from a Yjs shared type.
 */
export function getSnapshot<T>(yType: Y.AbstractType<any> | Y.Doc): T {
  if (yType instanceof Y.Doc) {
    return yType.toJSON() as unknown as T;
  }
  return yType.toJSON() as T;
}

type ArrayItemComparator = (a: unknown, b: unknown) => boolean;

function isPlainObject(value: unknown): value is Record<string, any> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === null || proto === Object.prototype || Object.getPrototypeOf(proto) === null;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (Number.isNaN(a) && Number.isNaN(b)) {
    return true;
  }
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false;
    }
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) {
        return false;
      }
    }
    return true;
  }
  if (a instanceof Uint8Array || b instanceof Uint8Array) {
    if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array) || a.length !== b.length) {
      return false;
    }
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) {
        return false;
      }
    }
    return true;
  }
  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
  }
  if (!isPlainObject(a) || !isPlainObject(b)) {
    return false;
  }
  let countA = 0;
  for (const k in a) {
    if (Object.prototype.hasOwnProperty.call(a, k)) {
      countA++;
      if (!Object.prototype.hasOwnProperty.call(b, k) || !deepEqual(a[k], b[k])) {
        return false;
      }
    }
  }
  let countB = 0;
  for (const k in b) {
    if (Object.prototype.hasOwnProperty.call(b, k)) {
      countB++;
    }
  }
  return countA === countB;
}

function isItemEqual(existing: unknown, next: unknown): boolean {
  if (Object.is(existing, next)) {
    return true;
  }
  if (existing instanceof Y.Map && isPlainObject(next)) {
    let keyCount = 0;
    for (const k in next) {
      if (Object.prototype.hasOwnProperty.call(next, k)) {
        keyCount++;
        if (!existing.has(k) || !isItemEqual(existing.get(k), next[k])) {
          return false;
        }
      }
    }
    return keyCount === existing.size;
  }
  if (existing instanceof Y.Array && Array.isArray(next)) {
    if (existing.length !== next.length) {
      return false;
    }
    for (let i = 0; i < next.length; i++) {
      if (!isItemEqual(existing.get(i), next[i])) {
        return false;
      }
    }
    return true;
  }
  if (existing instanceof Y.Text && typeof next === 'string') {
    return existing.length === next.length && existing.toString() === next;
  }
  if (existing instanceof Y.AbstractType || next instanceof Y.AbstractType) {
    return false;
  }
  return deepEqual(existing, next);
}

function canReconcileInPlace(existing: unknown, next: unknown): boolean {
  return (
    (existing instanceof Y.Map && isPlainObject(next)) ||
    (existing instanceof Y.Array && Array.isArray(next)) ||
    (existing instanceof Y.Text && typeof next === 'string')
  );
}

function reconcileExistingCrdt(existing: unknown, next: unknown): boolean {
  if (existing instanceof Y.Map && isPlainObject(next)) {
    reconcileMap(existing, next);
    return true;
  }
  if (existing instanceof Y.Array && Array.isArray(next)) {
    reconcileArray(existing, next);
    return true;
  }
  if (existing instanceof Y.Text && typeof next === 'string') {
    reconcileText(existing, next);
    return true;
  }
  return false;
}

function createCrdtFromTemplate(template: unknown, value: unknown): unknown {
  if (template instanceof Y.Map && isPlainObject(value)) {
    const cloned = new Y.Map<any>();
    for (const [k, v] of Object.entries(value)) {
      const templateChild = template.get(k);
      cloned.set(k, createCrdtFromTemplate(templateChild, v));
    }
    return cloned;
  }
  if (template instanceof Y.Array && Array.isArray(value)) {
    const cloned = new Y.Array<any>();
    if (value.length > 0) {
      cloned.insert(0, value);
    }
    return cloned;
  }
  if (template instanceof Y.Text && typeof value === 'string') {
    const cloned = new Y.Text();
    if (value.length > 0) {
      cloned.insert(0, value);
    }
    return cloned;
  }
  return value;
}

function toTrackableItem(item: unknown): unknown {
  if (item instanceof Y.Map) {
    return new Proxy(Object.create(null), {
      get(_target, prop) {
        if (typeof prop !== 'string') {
          return undefined;
        }
        const val = item.get(prop);
        return val instanceof Y.AbstractType ? val.toJSON() : val;
      },
    });
  }
  return item instanceof Y.AbstractType ? item.toJSON() : item;
}

function computeLisIndices(sequence: number[]): Set<number> {
  const n = sequence.length;
  if (n === 0) {
    return new Set<number>();
  }

  const tails: number[] = [];
  const tailIndices: number[] = [];
  const prev = Array.from({ length: n }, () => -1);

  for (let i = 0; i < n; i++) {
    const val = sequence[i];
    if (val < 0) {
      continue;
    }
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tails[mid] < val) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    tails[lo] = val;
    tailIndices[lo] = i;
    if (lo > 0) {
      prev[i] = tailIndices[lo - 1];
    }
  }

  const keptOldIndices = new Set<number>();
  let k = tailIndices.length > 0 ? tailIndices[tailIndices.length - 1] : -1;
  while (k !== -1) {
    keptOldIndices.add(sequence[k]);
    k = prev[k];
  }
  return keptOldIndices;
}

function reconcileMap(
  yMap: Y.Map<any>,
  nextValue: Record<string, any>,
  equal?: ArrayItemComparator,
) {
  const nextKeys = new Set(Object.keys(nextValue || {}));
  for (const existingKey of Array.from(yMap.keys())) {
    if (!nextKeys.has(existingKey)) {
      yMap.delete(existingKey);
    }
  }

  if (nextValue && typeof nextValue === 'object') {
    for (const [k, v] of Object.entries(nextValue)) {
      const existingVal = yMap.get(k);

      // Recursive CRDT preservation
      if (existingVal instanceof Y.Map && isPlainObject(v)) {
        reconcileMap(existingVal, v, equal);
      } else if (existingVal instanceof Y.Array && Array.isArray(v)) {
        reconcileArray(existingVal, v, undefined, equal);
      } else if (existingVal instanceof Y.Text && typeof v === 'string') {
        reconcileText(existingVal, v);
      } else if (!deepEqual(existingVal, v)) {
        yMap.set(k, v);
      }
    }
  }
}

function computeSpliceBounds(
  currentLen: number,
  nextLen: number,
  isEqualAt: (oldIndex: number, newIndex: number) => boolean,
): { start: number; deleteCount: number; newEnd: number } {
  let start = 0;
  while (start < currentLen && start < nextLen && isEqualAt(start, start)) {
    start++;
  }

  let oldEnd = currentLen;
  let newEnd = nextLen;
  while (oldEnd > start && newEnd > start && isEqualAt(oldEnd - 1, newEnd - 1)) {
    oldEnd--;
    newEnd--;
  }

  return { start, deleteCount: oldEnd - start, newEnd };
}

function reconcileArrayWithTrackBy(
  yArray: Y.Array<any>,
  currentArray: any[],
  nextArray: any[],
  trackBy: (item: any, index: number) => unknown,
) {
  const oldIndexQueues = new Map<unknown, number[]>();
  for (let i = 0; i < currentArray.length; i++) {
    const itemKey = trackBy(toTrackableItem(currentArray[i]), i);
    if (itemKey !== undefined) {
      const queue = oldIndexQueues.get(itemKey);
      if (queue) {
        queue.push(i);
      } else {
        oldIndexQueues.set(itemKey, [i]);
      }
    }
  }

  // Match each nextArray item to an old index if it can stay in place (CRDT reconcilable or equal)
  const matchedOldIndex = Array.from({ length: nextArray.length }, () => -1);
  const templateOldIndex = Array.from({ length: nextArray.length }, () => -1);

  for (let j = 0; j < nextArray.length; j++) {
    const itemKey = trackBy(nextArray[j], j);
    if (itemKey === undefined) {
      continue;
    }
    const queue = oldIndexQueues.get(itemKey);
    if (queue && queue.length > 0) {
      const oldIdx = queue.shift()!;
      const existing = currentArray[oldIdx];
      templateOldIndex[j] = oldIdx;
      if (canReconcileInPlace(existing, nextArray[j]) || isItemEqual(existing, nextArray[j])) {
        matchedOldIndex[j] = oldIdx;
      }
    }
  }

  // Compute Longest Increasing Subsequence of matched old indices to maximize preserved CRDT identity
  const keptOldIndices = computeLisIndices(matchedOldIndex);

  // 1. Delete old items not in keptOldIndices (from right to left, coalescing contiguous ranges)
  let deleteRunEnd = -1;
  for (let i = currentArray.length - 1; i >= 0; i--) {
    if (!keptOldIndices.has(i)) {
      if (deleteRunEnd === -1) {
        deleteRunEnd = i + 1;
      }
    } else if (deleteRunEnd !== -1) {
      yArray.delete(i + 1, deleteRunEnd - (i + 1));
      deleteRunEnd = -1;
    }
  }
  if (deleteRunEnd !== -1) {
    yArray.delete(0, deleteRunEnd);
  }

  // 2. Reconcile kept CRDT items in place
  for (let j = 0; j < nextArray.length; j++) {
    const oldIdx = matchedOldIndex[j];
    if (oldIdx !== -1 && keptOldIndices.has(oldIdx)) {
      const existing = currentArray[oldIdx];
      if (canReconcileInPlace(existing, nextArray[j])) {
        reconcileExistingCrdt(existing, nextArray[j]);
      }
    }
  }

  // 3. Insert new or moved items at their target positions (from left to right, coalescing contiguous runs)
  let insertStart = -1;
  let insertBatch: unknown[] = [];

  const flushInsertBatch = () => {
    if (insertBatch.length > 0) {
      yArray.insert(insertStart, insertBatch);
      insertStart = -1;
      insertBatch = [];
    }
  };

  for (let j = 0; j < nextArray.length; j++) {
    const oldIdx = matchedOldIndex[j];
    if (oldIdx !== -1 && keptOldIndices.has(oldIdx)) {
      flushInsertBatch();
    } else {
      if (insertStart === -1) {
        insertStart = j;
      }
      const tmplIdx = templateOldIndex[j];
      const itemToInsert =
        tmplIdx !== -1 ? createCrdtFromTemplate(currentArray[tmplIdx], nextArray[j]) : nextArray[j];
      insertBatch.push(itemToInsert);
    }
  }
  flushInsertBatch();
}

function reconcileArray(
  yArray: Y.Array<any>,
  nextArray: any[],
  trackBy?: (item: any, index: number) => unknown,
  equal?: ArrayItemComparator,
) {
  const currentArray = yArray.toArray();
  if (currentArray.length === 0) {
    if (nextArray.length > 0) {
      yArray.insert(0, nextArray);
    }
    return;
  }
  if (nextArray.length === 0) {
    yArray.delete(0, yArray.length);
    return;
  }

  if (trackBy) {
    reconcileArrayWithTrackBy(yArray, currentArray, nextArray, trackBy);
    return;
  }

  const { start, deleteCount, newEnd } = computeSpliceBounds(
    currentArray.length,
    nextArray.length,
    (i, j) => {
      const currentItem = currentArray[i];
      const nextItem = nextArray[j];
      if (!equal) {
        return isItemEqual(currentItem, nextItem);
      }
      if (currentItem === nextItem) {
        return true;
      }
      const normalizedCurrent =
        currentItem instanceof Y.AbstractType ? currentItem.toJSON() : currentItem;
      const normalizedNext = nextItem instanceof Y.AbstractType ? nextItem.toJSON() : nextItem;
      return equal(normalizedCurrent, normalizedNext);
    },
  );
  const insertCount = newEnd - start;
  if (deleteCount === 0 && insertCount === 0) {
    return;
  }

  const commonLen = Math.min(deleteCount, insertCount);
  let replaceRunStart = -1;
  let replaceItems: unknown[] = [];

  const flushReplaceRun = () => {
    if (replaceItems.length > 0) {
      yArray.delete(replaceRunStart, replaceItems.length);
      yArray.insert(replaceRunStart, replaceItems);
      replaceRunStart = -1;
      replaceItems = [];
    }
  };

  for (let k = 0; k < commonLen; k++) {
    const idx = start + k;
    const existing = currentArray[idx];
    const next = nextArray[idx];
    if (isItemEqual(existing, next)) {
      flushReplaceRun();
    } else if (reconcileExistingCrdt(existing, next)) {
      flushReplaceRun();
    } else {
      if (replaceRunStart === -1) {
        replaceRunStart = idx;
      }
      replaceItems.push(next);
    }
  }
  flushReplaceRun();

  const tailPos = start + commonLen;
  if (deleteCount > commonLen) {
    yArray.delete(tailPos, deleteCount - commonLen);
  } else if (insertCount > commonLen) {
    yArray.insert(tailPos, nextArray.slice(tailPos, newEnd));
  }
}

function materializeYValue(value: unknown): unknown {
  return value instanceof Y.AbstractType ? value.toJSON() : value;
}

function isPathPrefix(prefix: PathSegment[], path: PathSegment[]): boolean {
  if (prefix.length > path.length) {
    return false;
  }
  for (let i = 0; i < prefix.length; i++) {
    if (prefix[i] !== path[i]) {
      return false;
    }
  }
  return true;
}

function captureEvents(events: Y.YEvent<any>[]): CapturedPatch[] | null {
  const captured: CapturedPatch[] = [];
  const arrayEventPaths: PathSegment[][] = [];

  for (const event of events) {
    if (event instanceof Y.YMapEvent) {
      const entries: CapturedMapEntry[] = [];
      for (const [k, change] of event.changes.keys) {
        if (change.action === 'delete') {
          entries.push({ key: k, action: 'delete' });
        } else {
          entries.push({
            key: k,
            action: change.action,
            value: materializeYValue(event.target.get(k)),
          });
        }
      }
      captured.push({ kind: 'map', path: event.path.slice(), entries });
    } else if (event instanceof Y.YArrayEvent) {
      const delta: CapturedArrayDeltaOp[] = [];
      for (const op of event.changes.delta) {
        if (op.retain !== undefined) {
          delta.push({ retain: op.retain });
        } else if (op.delete !== undefined) {
          delta.push({ delete: op.delete });
        } else if (op.insert !== undefined) {
          const items = Array.isArray(op.insert)
            ? op.insert.map(materializeYValue)
            : [materializeYValue(op.insert)];
          delta.push({ insert: items });
        }
      }
      const path = event.path.slice();
      arrayEventPaths.push(path);
      captured.push({ kind: 'array', path, delta });
    } else if (event instanceof Y.YTextEvent) {
      const delta: CapturedTextDeltaOp[] = [];
      for (const op of event.changes.delta) {
        if (op.retain !== undefined) {
          delta.push({ retain: op.retain });
        } else if (op.delete !== undefined) {
          delta.push({ delete: op.delete });
        } else if (op.insert !== undefined) {
          if (typeof op.insert !== 'string') {
            return null;
          }
          delta.push({ insert: op.insert });
        }
      }
      captured.push({ kind: 'text', path: event.path.slice(), delta });
    } else {
      return null;
    }
  }

  // Multi-event transactions with an array splice alongside any other event under that array
  // may have shifted indices relative to the pre-transaction snapshot; fall back safely.
  if (captured.length > 1 && arrayEventPaths.length > 0) {
    for (const arrPath of arrayEventPaths) {
      let overlapCount = 0;
      for (const patch of captured) {
        if (isPathPrefix(arrPath, patch.path)) {
          overlapCount++;
          if (overlapCount > 1) {
            return null;
          }
        }
      }
    }
  }

  return captured;
}

function applyLeafPatch(node: unknown, patch: CapturedPatch): unknown {
  if (patch.kind === 'map') {
    if (!isPlainObject(node)) {
      return PATCH_FAILED;
    }
    const next: Record<string, any> = { ...node };
    for (const entry of patch.entries) {
      if (entry.action === 'delete') {
        delete next[entry.key];
      } else {
        next[entry.key] = entry.value;
      }
    }
    return next;
  }

  if (patch.kind === 'array') {
    if (!Array.isArray(node)) {
      return PATCH_FAILED;
    }
    const next: unknown[] = [];
    let cursor = 0;
    for (const op of patch.delta) {
      if (op.retain !== undefined) {
        if (cursor + op.retain > node.length) {
          return PATCH_FAILED;
        }
        for (let i = 0; i < op.retain; i++) {
          next.push(node[cursor++]);
        }
      } else if (op.delete !== undefined) {
        if (cursor + op.delete > node.length) {
          return PATCH_FAILED;
        }
        cursor += op.delete;
      } else if (op.insert !== undefined) {
        for (const item of op.insert) {
          next.push(item);
        }
      }
    }
    while (cursor < node.length) {
      next.push(node[cursor++]);
    }
    return next;
  }

  // patch.kind === 'text'
  if (typeof node !== 'string') {
    return PATCH_FAILED;
  }
  let result = '';
  let cursor = 0;
  for (const op of patch.delta) {
    if (op.retain !== undefined) {
      if (cursor + op.retain > node.length) {
        return PATCH_FAILED;
      }
      result += node.slice(cursor, cursor + op.retain);
      cursor += op.retain;
    } else if (op.delete !== undefined) {
      if (cursor + op.delete > node.length) {
        return PATCH_FAILED;
      }
      cursor += op.delete;
    } else if (op.insert !== undefined) {
      result += op.insert;
    }
  }
  if (cursor < node.length) {
    result += node.slice(cursor);
  }
  return result;
}

function applyPatchAtPath(
  root: unknown,
  path: PathSegment[],
  depth: number,
  patch: CapturedPatch,
): unknown {
  if (depth === path.length) {
    return applyLeafPatch(root, patch);
  }

  const segment = path[depth];
  if (typeof segment === 'number') {
    if (!Array.isArray(root) || segment < 0 || segment >= root.length) {
      return PATCH_FAILED;
    }
    const updatedChild = applyPatchAtPath(root[segment], path, depth + 1, patch);
    if (updatedChild === PATCH_FAILED) {
      return PATCH_FAILED;
    }
    const next = root.slice();
    next[segment] = updatedChild;
    return next;
  }

  if (!isPlainObject(root) || !Object.prototype.hasOwnProperty.call(root, segment)) {
    return PATCH_FAILED;
  }
  const updatedChild = applyPatchAtPath(root[segment], path, depth + 1, patch);
  if (updatedChild === PATCH_FAILED) {
    return PATCH_FAILED;
  }
  return { ...root, [segment]: updatedChild };
}

function reconcileText(yText: Y.Text, nextText: string) {
  const currentText = yText.toString();
  if (currentText === nextText) {
    return;
  }
  if (currentText.length === 0) {
    if (nextText.length > 0) {
      yText.insert(0, nextText);
    }
    return;
  }
  if (nextText.length === 0) {
    yText.delete(0, yText.length);
    return;
  }

  const { start, deleteCount, newEnd } = computeSpliceBounds(
    currentText.length,
    nextText.length,
    (i, j) => currentText.charCodeAt(i) === nextText.charCodeAt(j),
  );
  const insertString = nextText.slice(start, newEnd);

  if (deleteCount > 0) {
    yText.delete(start, deleteCount);
  }
  if (insertString.length > 0) {
    yText.insert(start, insertString);
  }
}

function resolveSignalInput<T>(input: YjsSignalReactiveInput<T>): T {
  return typeof input === 'function' ? (input as () => T)() : input;
}

function createWritableSignalWrapper<T>(
  sig: WritableSignal<T>,
  setFn: (value: T) => void,
): WritableSignal<T> {
  const writable: WritableSignal<T> = Object.assign(() => sig(), {
    set: setFn,
    update: (fn: (current: T) => T) => {
      const nextValue = fn(sig());
      setFn(nextValue);
    },
    asReadonly: () => sig.asReadonly(),
  }) as WritableSignal<T>;

  // Preserve Angular's internal [SIGNAL] symbol so isSignal(writable) returns true
  for (const sym of Object.getOwnPropertySymbols(sig)) {
    Object.defineProperty(writable, sym, {
      value: (sig as unknown as Record<symbol, unknown>)[sym],
    });
  }

  return writable;
}

/**
 * Creates an Angular WritableSignal that synchronizes bidirectionally with a Yjs shared type
 * (Y.Map, Y.Array, Y.Text) or a single key of a Y.Map.
 *
 * Accepts a static shared type or a reactive Signal/getter for room switching.
 * Supports recursive nested CRDT types and configurable batching.
 *
 * @example
 * ```ts
 * const doc = new Y.Doc();
 * const yMap = doc.getMap('settings');
 *
 * // Single property synchronization
 * const title = yjsSignal<string>(yMap, { key: 'title', initialValue: 'Untitled' });
 *
 * // High-throughput stream with microtask batching
 * const metrics = yjsSignal(yArray, { batching: 'microtask' });
 * ```
 */
export function yjsSignal<T>(
  yType: YjsSignalReactiveInput<YjsSharedType | null | undefined>,
  options: YjsSignalOptions<T> = {},
): WritableSignal<T> {
  const isReactive = typeof yType === 'function';

  let activeInjector = options.injector;
  if (!activeInjector) {
    try {
      assertInInjectionContext(yjsSignal);
      activeInjector = inject(Injector);
    } catch {
      // Called outside injection context without explicit injector
    }
  }

  if (isReactive && !activeInjector) {
    throw new Error(
      'yjsSignal() with a reactive Signal or getter input must be called within an Angular injection context or with an explicit `options.injector`.',
    );
  }

  const platformId = activeInjector ? activeInjector.get(PLATFORM_ID, null) : null;
  const isBrowser = platformId !== null ? platformId === 'browser' : typeof window !== 'undefined';

  if (!isBrowser) {
    const inertSig = signal<T>(options.initialValue as T);
    return createWritableSignalWrapper(inertSig, (value: T) => {
      inertSig.set(value);
    });
  }

  const origin = options.origin ?? 'yjs-signal';
  const key = options.key;
  const batching = options.batching ?? 'none';
  const arrayEqual = options.equal as ArrayItemComparator | undefined;
  const trackBy = options.trackBy;
  const useDeep = key === undefined;

  const sig = signal<T>(options.initialValue as T);

  // Active target and batching scheduler state
  let currentType: YjsSharedType | null = null;
  let hasInitialized = false;
  let isBatchPending = false;
  let destroyed = false;
  let rafId: number | null = null;
  let debounceTimeoutId: ReturnType<typeof setTimeout> | null = null;
  let microtaskToken = 0;
  const pendingPatches: CapturedPatch[] = [];
  let needsFullSnapshot = false;

  const cancelPendingBatch = () => {
    microtaskToken++;
    isBatchPending = false;
    pendingPatches.length = 0;
    needsFullSnapshot = false;
    if (debounceTimeoutId !== null) {
      clearTimeout(debounceTimeoutId);
      debounceTimeoutId = null;
    }
    if (rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const readOrSeedValue = (target: YjsSharedType): T => {
    const doc = target.doc;
    if (key !== undefined && target instanceof Y.Map) {
      if (target.has(key)) {
        return target.get(key) as T;
      }
      if (options.initialValue !== undefined) {
        if (doc) {
          doc.transact(() => {
            target.set(key, options.initialValue);
          }, origin);
        } else {
          target.set(key, options.initialValue);
        }
        return options.initialValue;
      }
      return undefined as unknown as T;
    }

    const snapshot = getSnapshot<T>(target);
    const isEmpty =
      target instanceof Y.Map
        ? target.size === 0
        : target instanceof Y.Array
          ? target.length === 0
          : target instanceof Y.Text
            ? target.length === 0
            : false;

    if (isEmpty && options.initialValue !== undefined) {
      const seedValue = options.initialValue;
      if (doc) {
        doc.transact(() => {
          if (target instanceof Y.Map && seedValue && typeof seedValue === 'object') {
            for (const [k, v] of Object.entries(seedValue as Record<string, any>)) {
              target.set(k, v);
            }
          } else if (target instanceof Y.Array && Array.isArray(seedValue)) {
            target.insert(0, seedValue);
          } else if (target instanceof Y.Text && typeof seedValue === 'string') {
            target.insert(0, seedValue);
          }
        }, origin);
      }
      return seedValue;
    }

    return snapshot;
  };

  const applyRemoteUpdate = () => {
    if (destroyed || !currentType) return;
    const target = currentType;

    if (key !== undefined && target instanceof Y.Map) {
      const val = target.has(key) ? (target.get(key) as T) : (options.initialValue as T);
      sig.set(val);
      return;
    }

    if (needsFullSnapshot) {
      needsFullSnapshot = false;
      pendingPatches.length = 0;
      sig.set(getSnapshot<T>(target));
      return;
    }

    if (pendingPatches.length === 0) {
      return;
    }

    const patchesToApply = pendingPatches.splice(0, pendingPatches.length);
    let nextValue: unknown = sig();
    for (const patch of patchesToApply) {
      nextValue = applyPatchAtPath(nextValue, patch.path, 0, patch);
      if (nextValue === PATCH_FAILED) {
        sig.set(getSnapshot<T>(target));
        return;
      }
    }
    sig.set(nextValue as T);
  };

  const scheduleRemoteUpdate = () => {
    if (destroyed || !currentType) return;
    if (batching === 'none') {
      applyRemoteUpdate();
    } else if (batching === 'microtask') {
      if (!isBatchPending) {
        isBatchPending = true;
        const token = microtaskToken;
        queueMicrotask(() => {
          if (token !== microtaskToken) {
            return;
          }
          isBatchPending = false;
          applyRemoteUpdate();
        });
      }
    } else if (batching === 'animationFrame' && typeof requestAnimationFrame !== 'undefined') {
      if (!isBatchPending) {
        isBatchPending = true;
        rafId = requestAnimationFrame(() => {
          rafId = null;
          isBatchPending = false;
          applyRemoteUpdate();
        });
      }
    } else if (typeof batching === 'number' && batching > 0) {
      if (debounceTimeoutId !== null) {
        clearTimeout(debounceTimeoutId);
      }
      debounceTimeoutId = setTimeout(() => {
        debounceTimeoutId = null;
        applyRemoteUpdate();
      }, batching);
    } else {
      applyRemoteUpdate();
    }
  };

  const shallowObserver = (event: Y.YEvent<any>, transaction: Y.Transaction) => {
    if (destroyed || !currentType || transaction.origin === origin) {
      return;
    }

    if (key !== undefined && currentType instanceof Y.Map) {
      const mapEvent = event as Y.YMapEvent<any>;
      if (mapEvent.keysChanged?.has(key)) {
        scheduleRemoteUpdate();
      }
    } else {
      scheduleRemoteUpdate();
    }
  };

  const deepObserver = (events: Y.YEvent<any>[], transaction: Y.Transaction) => {
    if (destroyed || !currentType || transaction.origin === origin) {
      return;
    }

    if (!needsFullSnapshot) {
      if (pendingPatches.length + events.length > MAX_QUEUED_EVENTS) {
        needsFullSnapshot = true;
        pendingPatches.length = 0;
      } else {
        const captured = captureEvents(events);
        if (captured === null) {
          needsFullSnapshot = true;
          pendingPatches.length = 0;
        } else {
          for (const patch of captured) {
            pendingPatches.push(patch);
          }
        }
      }
    }

    scheduleRemoteUpdate();
  };

  const detachType = () => {
    cancelPendingBatch();
    if (currentType) {
      if (useDeep) {
        currentType.unobserveDeep(deepObserver);
      } else {
        currentType.unobserve(shallowObserver);
      }
      currentType = null;
    }
  };

  const reconcile = (nextType: YjsSharedType | null | undefined) => {
    if (destroyed) {
      return;
    }
    const normalized = nextType ?? null;
    if (hasInitialized && normalized === currentType) {
      return;
    }

    detachType();
    hasInitialized = true;

    if (!normalized) {
      sig.set(options.initialValue as T);
      return;
    }

    currentType = normalized;
    sig.set(readOrSeedValue(normalized));

    if (useDeep) {
      normalized.observeDeep(deepObserver);
    } else {
      normalized.observe(shallowObserver);
    }
  };

  reconcile(resolveSignalInput(yType));

  let effectRef: EffectRef | null = null;
  if (isReactive && activeInjector) {
    effectRef = effect(
      () => {
        const nextType = resolveSignalInput(yType);
        untracked(() => {
          reconcile(nextType);
        });
      },
      { injector: activeInjector },
    );
  }

  // Setup automatic cleanup when host component/service destroys
  let cleanupRef = options.destroyRef;
  if (!cleanupRef && activeInjector) {
    cleanupRef = activeInjector.get(DestroyRef, null) ?? undefined;
  }

  cleanupRef?.onDestroy(() => {
    destroyed = true;
    effectRef?.destroy();
    detachType();
  });

  return createWritableSignalWrapper(sig, (value: T) => {
    cancelPendingBatch();

    const target = currentType;
    if (!target) {
      sig.set(value);
      return;
    }

    const doc = target.doc;
    if (!doc) {
      if (key !== undefined && target instanceof Y.Map) {
        if (value === undefined) {
          target.delete(key);
        } else {
          target.set(key, value);
        }
      }
      sig.set(value);
      return;
    }

    doc.transact(() => {
      if (key !== undefined && target instanceof Y.Map) {
        if (value === undefined) {
          target.delete(key);
        } else if (target.get(key) !== value) {
          target.set(key, value);
        }
      } else if (target instanceof Y.Map) {
        reconcileMap(target, value as Record<string, any>, arrayEqual);
      } else if (target instanceof Y.Array) {
        reconcileArray(target, Array.isArray(value) ? value : [], trackBy, arrayEqual);
      } else if (target instanceof Y.Text) {
        reconcileText(target, typeof value === 'string' ? value : String(value ?? ''));
      }
    }, origin);

    sig.set(value);
  });
}
