import { PLATFORM_ID, PendingTasks, TransferState, makeStateKey } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AI_SSR_SUPPORT, AI_SSR_TIMEOUT_MS } from '../providers/ai.providers';
import {
  DEFAULT_AI_SSR_TIMEOUT_MS,
  fnv1aHex,
  injectAiSsrContext,
  isPlainJsonSerializable,
  readTransferStateOnce,
  resolveTransferStateKey,
  runAiSsrTask,
} from './ai-ssr-helpers';

describe('ai-ssr-helpers', () => {
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  describe('fnv1aHex', () => {
    it('produces deterministic 8-character lowercase hex hashes', () => {
      expect(fnv1aHex('')).toBe('811c9dc5');
      expect(fnv1aHex('hello')).toBe('4f9f2cab');
      expect(fnv1aHex('hello')).toBe(fnv1aHex('hello'));
      expect(fnv1aHex('hello')).not.toBe(fnv1aHex('world'));
      expect(fnv1aHex('angular-ssr')).toMatch(/^[0-9a-f]{8}$/);
    });
  });

  describe('isPlainJsonSerializable', () => {
    it('accepts JSON primitives, arrays, plain objects, null-prototype objects, and undefined properties', () => {
      expect(isPlainJsonSerializable(null)).toBe(true);
      expect(isPlainJsonSerializable('text')).toBe(true);
      expect(isPlainJsonSerializable(true)).toBe(true);
      expect(isPlainJsonSerializable(false)).toBe(true);
      expect(isPlainJsonSerializable(0)).toBe(true);
      expect(isPlainJsonSerializable(42.5)).toBe(true);
      expect(isPlainJsonSerializable([1, 'two', null, { nested: true }])).toBe(true);
      expect(isPlainJsonSerializable({ a: 1, b: undefined, c: ['x'] })).toBe(true);

      const nullProto = Object.create(null) as Record<string, unknown>;
      nullProto['key'] = 'value';
      expect(isPlainJsonSerializable(nullProto)).toBe(true);
    });

    it('rejects non-finite numbers, functions, symbols, bigints, circular references, and non-plain objects', () => {
      expect(isPlainJsonSerializable(Number.NaN)).toBe(false);
      expect(isPlainJsonSerializable(Number.POSITIVE_INFINITY)).toBe(false);
      expect(isPlainJsonSerializable(Number.NEGATIVE_INFINITY)).toBe(false);
      expect(isPlainJsonSerializable(undefined)).toBe(false);
      expect(isPlainJsonSerializable(() => 'fn')).toBe(false);
      expect(isPlainJsonSerializable(Symbol('s'))).toBe(false);
      expect(isPlainJsonSerializable(1n)).toBe(false);
      expect(isPlainJsonSerializable(new Date())).toBe(false);
      expect(isPlainJsonSerializable(new Map())).toBe(false);
      expect(isPlainJsonSerializable(new Set())).toBe(false);

      class CustomBox {
        readonly value = 1;
      }
      expect(isPlainJsonSerializable(new CustomBox())).toBe(false);
      expect(isPlainJsonSerializable({ box: new CustomBox() })).toBe(false);
      expect(isPlainJsonSerializable([new Date()])).toBe(false);

      const circularObj: Record<string, unknown> = { name: 'self' };
      circularObj['self'] = circularObj;
      expect(isPlainJsonSerializable(circularObj)).toBe(false);

      const circularArr: unknown[] = [];
      circularArr.push(circularArr);
      expect(isPlainJsonSerializable(circularArr)).toBe(false);
    });
  });

  describe('resolveTransferStateKey', () => {
    it('uses the explicit key when non-empty and falls back to prefixed hash otherwise', () => {
      const explicit = resolveTransferStateKey(
        '@angular-helpers/ai:resource:',
        ['a', 'b'],
        'my-key',
      );
      expect(String(explicit)).toBe('my-key');

      const emptyExplicit = resolveTransferStateKey(
        '@angular-helpers/ai:resource:',
        ['a', 'b'],
        '',
      );
      const hashed = resolveTransferStateKey('@angular-helpers/ai:resource:', ['a', 'b']);
      expect(String(emptyExplicit)).toBe(String(hashed));
      expect(String(hashed)).toBe(`@angular-helpers/ai:resource:${fnv1aHex('a\u001fb')}`);
    });
  });

  describe('injectAiSsrContext', () => {
    it('resolves browser/server platform, defaults, global DI tokens, and per-call overrides', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      const defaultCtx = TestBed.runInInjectionContext(() => injectAiSsrContext());
      expect(defaultCtx.isBrowser).toBe(false);
      expect(defaultCtx.ssrEnabled).toBe(false);
      expect(defaultCtx.effectiveSsrTimeoutMs).toBe(DEFAULT_AI_SSR_TIMEOUT_MS);
      expect(defaultCtx.transferState).toBeInstanceOf(TransferState);
      expect(defaultCtx.pendingTasks).toBeInstanceOf(PendingTasks);

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'browser' },
          { provide: AI_SSR_SUPPORT, useValue: true },
          { provide: AI_SSR_TIMEOUT_MS, useValue: 3_500 },
        ],
      });

      const globalCtx = TestBed.runInInjectionContext(() => injectAiSsrContext());
      expect(globalCtx.isBrowser).toBe(true);
      expect(globalCtx.ssrEnabled).toBe(true);
      expect(globalCtx.effectiveSsrTimeoutMs).toBe(3_500);

      const overrideCtx = TestBed.runInInjectionContext(() =>
        injectAiSsrContext({ ssr: false, ssrTimeoutMs: 750 }),
      );
      expect(overrideCtx.ssrEnabled).toBe(false);
      expect(overrideCtx.effectiveSsrTimeoutMs).toBe(750);
    });
  });

  describe('readTransferStateOnce', () => {
    it('reads and removes a valid payload once, and still removes invalid payloads', () => {
      TestBed.configureTestingModule({});
      const transferState = TestBed.inject(TransferState);
      const key = makeStateKey<{ readonly ok: boolean }>('test-key');
      const isValid = (v: unknown): v is { readonly ok: boolean } =>
        typeof v === 'object' && v !== null && (v as { ok?: unknown }).ok === true;

      expect(readTransferStateOnce(null, key, isValid)).toBeNull();
      expect(readTransferStateOnce(transferState, key, isValid)).toBeNull();

      transferState.set(key, { ok: true });
      expect(readTransferStateOnce(transferState, key, isValid)).toEqual({ ok: true });
      expect(transferState.hasKey(key)).toBe(false);
      expect(readTransferStateOnce(transferState, key, isValid)).toBeNull();

      // Invalid payload is still removed on read-once
      transferState.set(key, { ok: false });
      expect(readTransferStateOnce(transferState, key, isValid)).toBeNull();
      expect(transferState.hasKey(key)).toBe(false);
    });
  });

  describe('runAiSsrTask', () => {
    it('runs inside PendingTasks.run() and clears timeout timer on normal resolution', async () => {
      vi.useFakeTimers();
      const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
      const tasks: Promise<unknown>[] = [];
      const pendingTasks = {
        run: vi.fn((fn: () => Promise<unknown>) => {
          tasks.push(fn());
        }),
      } as unknown as PendingTasks;

      const abortController = new AbortController();
      const onTimeout = vi.fn();
      let completed = false;

      runAiSsrTask({
        pendingTasks,
        timeoutMs: 5_000,
        abortController,
        onTimeout,
        work: async () => {
          await Promise.resolve();
          completed = true;
        },
      });

      expect(pendingTasks.run).toHaveBeenCalledTimes(1);
      await Promise.all(tasks);

      expect(completed).toBe(true);
      expect(abortController.signal.aborted).toBe(false);
      expect(onTimeout).not.toHaveBeenCalled();
      expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('aborts, invokes onTimeout, and cleans up timer when timeout elapses first', async () => {
      vi.useFakeTimers();
      const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
      const tasks: Promise<unknown>[] = [];
      const pendingTasks = {
        run: vi.fn((fn: () => Promise<unknown>) => {
          tasks.push(fn());
        }),
      } as unknown as PendingTasks;

      const abortController = new AbortController();
      const onTimeout = vi.fn();

      runAiSsrTask({
        pendingTasks,
        timeoutMs: 250,
        abortController,
        onTimeout,
        work: () => new Promise<void>(() => undefined),
      });

      await vi.advanceTimersByTimeAsync(250);
      await Promise.all(tasks);

      expect(abortController.signal.aborted).toBe(true);
      expect(onTimeout).toHaveBeenCalledTimes(1);
      expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('runs without PendingTasks, skips timer when timeoutMs <= 0, and swallows work rejections', async () => {
      vi.useFakeTimers();
      const abortController = new AbortController();
      let ran = false;

      runAiSsrTask({
        pendingTasks: null,
        timeoutMs: 0,
        abortController,
        work: async () => {
          ran = true;
          throw new Error('SSR transient failure');
        },
      });

      expect(vi.getTimerCount()).toBe(0);
      await Promise.resolve();
      await Promise.resolve();
      expect(ran).toBe(true);
      expect(abortController.signal.aborted).toBe(false);
    });
  });
});
