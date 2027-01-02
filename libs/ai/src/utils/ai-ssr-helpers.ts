import { isPlatformBrowser } from '@angular/common';
import {
  PLATFORM_ID,
  PendingTasks,
  type StateKey,
  TransferState,
  inject,
  makeStateKey,
  untracked,
} from '@angular/core';
import { AI_SSR_SUPPORT, AI_SSR_TIMEOUT_MS } from '../providers/ai.providers';

/**
 * Default timeout (in milliseconds) for server-side AI/RAG tasks registered with `PendingTasks`.
 *
 * @internal
 */
export const DEFAULT_AI_SSR_TIMEOUT_MS = 10_000;

/**
 * Per-call SSR configuration options accepted by `injectAiSsrContext`.
 *
 * @internal
 */
export interface AiSsrContextOptions {
  readonly ssr?: boolean;
  readonly ssrTimeoutMs?: number;
}

/**
 * Resolved Angular SSR DI context for `@angular-helpers/ai` primitives.
 *
 * @internal
 */
export interface AiSsrContext {
  readonly isBrowser: boolean;
  readonly transferState: TransferState | null;
  readonly pendingTasks: PendingTasks | null;
  readonly ssrEnabled: boolean;
  readonly effectiveSsrTimeoutMs: number;
}

/**
 * Execution parameters for `runAiSsrTask`.
 *
 * @internal
 */
export interface RunAiSsrTaskOptions {
  readonly pendingTasks: PendingTasks | null;
  readonly timeoutMs: number;
  readonly abortController: AbortController;
  readonly work: () => Promise<void>;
  readonly onTimeout?: () => void;
}

/**
 * Computes a deterministic 32-bit FNV-1a hash formatted as an 8-character lowercase hex string.
 *
 * @internal
 */
export function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Returns `true` when `value` consists exclusively of finite JSON primitives, plain objects
 * (or null-prototype objects), and arrays with no circular references.
 *
 * @internal
 */
export function isPlainJsonSerializable(value: unknown, seen = new Set<object>()): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return true;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value);
  }
  if (typeof value !== 'object') {
    return false;
  }
  if (seen.has(value)) {
    return false;
  }

  if (Array.isArray(value)) {
    seen.add(value);
    for (const item of value) {
      if (!isPlainJsonSerializable(item, seen)) {
        seen.delete(value);
        return false;
      }
    }
    seen.delete(value);
    return true;
  }

  const proto = Object.getPrototypeOf(value) as unknown;
  if (proto !== Object.prototype && proto !== null) {
    return false;
  }

  seen.add(value);
  for (const propValue of Object.values(value)) {
    if (propValue !== undefined && !isPlainJsonSerializable(propValue, seen)) {
      seen.delete(value);
      return false;
    }
  }
  seen.delete(value);
  return true;
}

/**
 * Builds a deterministic Angular `TransferState` `StateKey<T>` from an explicit key or a
 * hashed canonical key derived from `prefix` and `parts`.
 *
 * @internal
 */
export function resolveTransferStateKey<T>(
  prefix: string,
  parts: readonly string[],
  explicitKey?: string,
): StateKey<T> {
  if (explicitKey !== undefined && explicitKey.length > 0) {
    return makeStateKey<T>(explicitKey);
  }
  return makeStateKey<T>(`${prefix}${fnv1aHex(parts.join('\u001f'))}`);
}

/**
 * Resolves the Angular platform, optional `TransferState`/`PendingTasks`, and effective SSR
 * enablement and timeout settings within an active injection context.
 *
 * @internal
 */
export function injectAiSsrContext(options: AiSsrContextOptions = {}): AiSsrContext {
  const platformId = inject(PLATFORM_ID);
  const isBrowser = isPlatformBrowser(platformId);
  const globalSsrSupport = inject(AI_SSR_SUPPORT, { optional: true }) ?? false;
  const globalSsrTimeoutMs = inject(AI_SSR_TIMEOUT_MS, { optional: true });
  const transferState = inject(TransferState, { optional: true });
  const pendingTasks = inject(PendingTasks, { optional: true });
  const ssrEnabled = options.ssr ?? globalSsrSupport;
  const effectiveSsrTimeoutMs =
    options.ssrTimeoutMs ?? globalSsrTimeoutMs ?? DEFAULT_AI_SSR_TIMEOUT_MS;

  return {
    isBrowser,
    transferState,
    pendingTasks,
    ssrEnabled,
    effectiveSsrTimeoutMs,
  };
}

/**
 * Reads a `TransferState` entry once, removes it immediately when present, and optionally
 * validates its shape with `guard`.
 *
 * @internal
 */
export function readTransferStateOnce<T>(
  transferState: TransferState | null | undefined,
  key: StateKey<T>,
  guard?: (value: unknown) => value is T,
): T | null {
  if (!transferState || !transferState.hasKey(key)) {
    return null;
  }
  const transferred = transferState.get(key, null);
  transferState.remove(key);
  if (guard) {
    return guard(transferred) ? transferred : null;
  }
  return transferred;
}

/**
 * Runs an untracked async SSR task inside `PendingTasks.run()` (when available), racing it
 * against `timeoutMs` and always clearing the timeout timer on settlement.
 *
 * @internal
 */
export function runAiSsrTask(options: RunAiSsrTaskOptions): void {
  const { pendingTasks, timeoutMs, abortController, work, onTimeout } = options;

  const execute = async (): Promise<void> => {
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    const timeoutPromise =
      timeoutMs > 0
        ? new Promise<'timeout'>((resolve) => {
            timeoutId = setTimeout(() => {
              abortController.abort();
              onTimeout?.();
              resolve('timeout');
            }, timeoutMs);
          })
        : null;

    const workPromise = untracked(work).catch(() => undefined);

    try {
      if (timeoutPromise) {
        await Promise.race([workPromise, timeoutPromise]);
      } else {
        await workPromise;
      }
    } finally {
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
      }
    }
  };

  if (pendingTasks) {
    pendingTasks.run(execute);
  } else {
    void execute();
  }
}
