const hasOwn = Object.prototype.hasOwnProperty;

interface ScanState {
  first: Transferable | null;
  transfer: Set<Transferable> | null;
  visited: WeakSet<object> | null;
  root: object;
}

function recordTransferable(state: ScanState, item: Transferable): void {
  if (state.first === null) {
    state.first = item;
    return;
  }
  if (state.transfer === null) {
    if (state.first === item) return;
    state.transfer = new Set<Transferable>();
    state.transfer.add(state.first);
  }
  state.transfer.add(item);
}

function scanNode(
  val: unknown,
  depth: number,
  maxDepth: number,
  state: ScanState,
  parent: object,
): void {
  if (val === null || val === undefined || typeof val !== 'object') {
    return;
  }

  const proto = Object.getPrototypeOf(val);
  if (proto !== Object.prototype && proto !== Array.prototype && proto !== null) {
    if (isTransferable(val)) {
      recordTransferable(state, val);
      return;
    }

    if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView(val)) {
      const buffer = (val as ArrayBufferView).buffer;
      if (buffer && isTransferable(buffer)) {
        recordTransferable(state, buffer);
      }
      return;
    }
  }

  if (depth >= maxDepth) {
    return;
  }

  const obj = val as object;
  if (depth === 1) {
    if (obj === state.root) {
      return;
    }
    if (state.visited !== null) {
      if (state.visited.has(obj)) {
        return;
      }
      state.visited.add(obj);
    }
  } else if (depth >= 2) {
    if (state.visited === null) {
      state.visited = new WeakSet<object>();
      state.visited.add(state.root);
      state.visited.add(parent);
    }
    if (state.visited.has(obj)) {
      return;
    }
    state.visited.add(obj);
  }

  const nextDepth = depth + 1;
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) {
      const item = val[i];
      if (item !== null && item !== undefined && typeof item === 'object') {
        scanNode(item, nextDepth, maxDepth, state, obj);
      }
    }
  } else {
    const record = val as Record<string, unknown>;
    for (const key in record) {
      if (!hasOwn.call(record, key)) continue;
      try {
        const prop = record[key];
        if (prop !== null && prop !== undefined && typeof prop === 'object') {
          scanNode(prop, nextDepth, maxDepth, state, obj);
        }
      } catch {
        // Guard against getter property crashes
      }
    }
  }
}

/**
 * Returns true if `value` is a `Transferable` instance that can be moved
 * zero-copy via `postMessage`. Framework-agnostic, environment-safe: each
 * global is guarded with `typeof` so the check works inside Web Workers,
 * Node, and SSR contexts where some globals are absent.
 */
export function isTransferable(value: unknown): value is Transferable {
  if (value === null || value === undefined || typeof value !== 'object') return false;

  const proto = Object.getPrototypeOf(value);
  if (proto === Object.prototype || proto === Array.prototype || proto === null) {
    return false;
  }

  // ArrayBuffer is the common case; check first.
  if (typeof ArrayBuffer !== 'undefined' && value instanceof ArrayBuffer) return true;
  // Typed-array views carry an underlying buffer but are NOT Transferable —
  // only the buffer is. Callers must pass `.buffer` explicitly if needed.
  if (typeof MessagePort !== 'undefined' && value instanceof MessagePort) return true;
  if (typeof ImageBitmap !== 'undefined' && value instanceof ImageBitmap) return true;
  if (typeof OffscreenCanvas !== 'undefined' && value instanceof OffscreenCanvas) return true;
  if (typeof ReadableStream !== 'undefined' && value instanceof ReadableStream) return true;
  if (typeof WritableStream !== 'undefined' && value instanceof WritableStream) return true;
  if (typeof TransformStream !== 'undefined' && value instanceof TransformStream) return true;

  return false;
}

/**
 * Scans a payload up to `maxDepth` levels deep and collects every unique
 * `Transferable` instance (including the underlying `ArrayBuffer` of typed-array views)
 * for zero-copy `postMessage` transfer.
 *
 * Uses a `WeakSet` to guard against circular references and ignores getter errors.
 */
export function detectTransferables(payload: unknown, maxDepth = Infinity): Transferable[] {
  if (payload === null || payload === undefined || typeof payload !== 'object') {
    return [];
  }

  const proto = Object.getPrototypeOf(payload);
  if (proto !== Object.prototype && proto !== Array.prototype && proto !== null) {
    if (isTransferable(payload)) {
      return [payload];
    }

    if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView(payload)) {
      const buffer = (payload as ArrayBufferView).buffer;
      return buffer && isTransferable(buffer) ? [buffer] : [];
    }
  }

  if (maxDepth <= 0) {
    return [];
  }

  const root = payload as object;
  const state: ScanState = {
    first: null,
    transfer: null,
    visited: null,
    root,
  };

  if (Array.isArray(payload)) {
    for (let i = 0; i < payload.length; i++) {
      const item = payload[i];
      if (item !== null && item !== undefined && typeof item === 'object') {
        scanNode(item, 1, maxDepth, state, root);
      }
    }
  } else {
    const record = payload as Record<string, unknown>;
    for (const key in record) {
      if (!hasOwn.call(record, key)) continue;
      try {
        const prop = record[key];
        if (prop !== null && prop !== undefined && typeof prop === 'object') {
          scanNode(prop, 1, maxDepth, state, root);
        }
      } catch {
        // Guard against getter property crashes
      }
    }
  }

  if (state.transfer !== null) {
    return Array.from(state.transfer);
  }
  return state.first !== null ? [state.first] : [];
}
