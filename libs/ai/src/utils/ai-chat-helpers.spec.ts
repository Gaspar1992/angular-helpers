import { signal } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AiChatMessage, AiSession } from '../models/ai.types';
import {
  createContextMetrics,
  createFallbackIdGenerator,
  createStreamingMessageUpdater,
  createStreamingTextUpdater,
  invokeLifecycleCallback,
  mergeUniqueCitations,
  replaceMessageById,
  resolveInitialPrompts,
  toPromptMessages,
} from './ai-chat-helpers';

function makeMessage(role: AiChatMessage['role'], content: string, id = '1'): AiChatMessage {
  return {
    id,
    role,
    content,
    createdAt: new Date(0),
  };
}

function makeSessionMetrics(contextUsage?: number, contextWindow?: number): AiSession {
  return {
    contextUsage,
    contextWindow,
    prompt: vi.fn(),
    promptStreaming: vi.fn(),
    promptStructured: vi.fn(),
    destroy: vi.fn(),
  };
}

describe('ai-chat-helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('toPromptMessages', () => {
    it('maps tool messages to user role while preserving other roles and content', () => {
      const messages: readonly AiChatMessage[] = [
        makeMessage('system', 'You are helpful', '1'),
        makeMessage('user', 'Check stock', '2'),
        makeMessage('assistant', 'Checking...', '3'),
        makeMessage('tool', '{"stock":17}', '4'),
      ];

      expect(toPromptMessages(messages)).toEqual([
        { role: 'system', content: 'You are helpful' },
        { role: 'user', content: 'Check stock' },
        { role: 'assistant', content: 'Checking...' },
        { role: 'user', content: '{"stock":17}' },
      ]);
    });

    it('preserves multimodal image and audio parts and falls back to plain content for empty parts', () => {
      const imageBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const audioBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46]);
      const imageParts = [
        { type: 'text' as const, value: 'Describe this screenshot' },
        { type: 'image' as const, value: imageBytes },
      ];
      const audioParts = [{ type: 'audio' as const, value: audioBytes }];
      const messages: readonly AiChatMessage[] = [
        {
          id: 'u-1',
          role: 'user',
          content: 'Describe this screenshot',
          parts: imageParts,
          createdAt: new Date(0),
        },
        makeMessage('assistant', 'Nice photo', 'a-1'),
        {
          id: 'u-2',
          role: 'user',
          content: '',
          parts: audioParts,
          createdAt: new Date(0),
        },
        {
          id: 'u-3',
          role: 'user',
          content: 'Empty parts fallback',
          parts: [],
          createdAt: new Date(0),
        },
      ];

      const result = toPromptMessages(messages);
      expect(result).toEqual([
        { role: 'user', content: imageParts },
        { role: 'assistant', content: 'Nice photo' },
        { role: 'user', content: audioParts },
        { role: 'user', content: 'Empty parts fallback' },
      ]);
      // Ensure parts array is cloned, not shared by reference
      expect(result[0]?.content).not.toBe(imageParts);
    });
  });

  describe('invokeLifecycleCallback', () => {
    it('invokes sync and async callbacks and isolates thrown or rejected errors', async () => {
      const syncFn = vi.fn();
      await invokeLifecycleCallback(syncFn, 'hello');
      expect(syncFn).toHaveBeenCalledWith('hello');

      const asyncFn = vi.fn(async () => {
        await Promise.resolve();
      });
      await invokeLifecycleCallback(asyncFn, 42);
      expect(asyncFn).toHaveBeenCalledWith(42);

      await expect(
        invokeLifecycleCallback(() => {
          throw new Error('sync boom');
        }, 'x'),
      ).resolves.toBeUndefined();

      await expect(
        invokeLifecycleCallback(async () => {
          throw new Error('async boom');
        }, 'y'),
      ).resolves.toBeUndefined();

      await expect(invokeLifecycleCallback(undefined, 'z')).resolves.toBeUndefined();
    });
  });

  describe('resolveInitialPrompts', () => {
    it('returns mapped prompt messages when priorMessages is non-empty', () => {
      const messages = [makeMessage('user', 'Hi'), makeMessage('tool', 'Result', '2')];

      expect(resolveInitialPrompts(messages, false)).toEqual([
        { role: 'user', content: 'Hi' },
        { role: 'user', content: 'Result' },
      ]);
      expect(resolveInitialPrompts(messages, true)).toEqual([
        { role: 'user', content: 'Hi' },
        { role: 'user', content: 'Result' },
      ]);
    });

    it('returns undefined when priorMessages is empty and hasCleared is false', () => {
      expect(resolveInitialPrompts([], false)).toBeUndefined();
    });

    it('returns an empty array when priorMessages is empty and hasCleared is true', () => {
      expect(resolveInitialPrompts([], true)).toEqual([]);
    });
  });

  describe('createFallbackIdGenerator', () => {
    it('uses crypto.randomUUID when available', () => {
      const randomUuidSpy = vi
        .spyOn(globalThis.crypto, 'randomUUID')
        .mockReturnValue('00000000-0000-4000-8000-000000000001');

      const generateId = createFallbackIdGenerator('ai-msg-');
      expect(generateId()).toBe('00000000-0000-4000-8000-000000000001');
      expect(randomUuidSpy).toHaveBeenCalledTimes(1);
    });

    it('uses independent per-prefix counters when crypto.randomUUID is unavailable', () => {
      const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
      Object.defineProperty(globalThis, 'crypto', {
        value: undefined,
        configurable: true,
        writable: true,
      });

      try {
        const generateChatId = createFallbackIdGenerator('ai-msg-');
        const generateAgentId = createFallbackIdGenerator('ai-agent-');

        expect(generateChatId()).toBe('ai-msg-1');
        expect(generateChatId()).toBe('ai-msg-2');
        expect(generateAgentId()).toBe('ai-agent-1');
        expect(generateChatId()).toBe('ai-msg-3');
        expect(generateAgentId()).toBe('ai-agent-2');
      } finally {
        if (originalDescriptor) {
          Object.defineProperty(globalThis, 'crypto', originalDescriptor);
        }
      }
    });
  });

  describe('createContextMetrics', () => {
    it('starts with null metrics and syncs numeric values from a session', () => {
      const metrics = createContextMetrics();

      expect(metrics.contextUsage()).toBeNull();
      expect(metrics.contextWindow()).toBeNull();
      expect(metrics.contextUtilization()).toBeNull();

      metrics.syncContextMetrics(makeSessionMetrics(250, 1000));
      expect(metrics.contextUsage()).toBe(250);
      expect(metrics.contextWindow()).toBe(1000);
      expect(metrics.contextUtilization()).toBeCloseTo(0.25, 4);
    });

    it('clamps contextUtilization between 0 and 1 and returns null for non-positive windows', () => {
      const metrics = createContextMetrics();

      metrics.syncContextMetrics(makeSessionMetrics(1500, 1000));
      expect(metrics.contextUtilization()).toBe(1);

      metrics.syncContextMetrics(makeSessionMetrics(-10, 1000));
      expect(metrics.contextUtilization()).toBe(0);

      metrics.syncContextMetrics(makeSessionMetrics(100, 0));
      expect(metrics.contextUtilization()).toBeNull();

      metrics.syncContextMetrics(makeSessionMetrics(100, -50));
      expect(metrics.contextUtilization()).toBeNull();
    });

    it('resets metrics to null when synced with null or missing numeric fields', () => {
      const metrics = createContextMetrics();

      metrics.syncContextMetrics(makeSessionMetrics(200, 1000));
      expect(metrics.contextUtilization()).toBeCloseTo(0.2, 4);

      metrics.syncContextMetrics(makeSessionMetrics(undefined, undefined));
      expect(metrics.contextUsage()).toBeNull();
      expect(metrics.contextWindow()).toBeNull();
      expect(metrics.contextUtilization()).toBeNull();

      metrics.syncContextMetrics(makeSessionMetrics(200, 1000));
      metrics.syncContextMetrics(null);
      expect(metrics.contextUsage()).toBeNull();
      expect(metrics.contextWindow()).toBeNull();
      expect(metrics.contextUtilization()).toBeNull();
      expect(metrics.lastTurnUsage()).toBeNull();
      expect(metrics.cumulativeUsage()).toBeNull();
    });

    it('syncs lastTurnUsage and cumulativeUsage snapshots from a session and clears on null', () => {
      const metrics = createContextMetrics();

      expect(metrics.lastTurnUsage()).toBeNull();
      expect(metrics.cumulativeUsage()).toBeNull();

      const sessionWithTelemetry = {
        ...makeSessionMetrics(75, 1000),
        lastTurnUsage: {
          inputTokens: 50,
          outputTokens: 25,
          totalTokens: 75,
          durationMs: 120,
          timeToFirstTokenMs: 35,
        },
        cumulativeUsage: {
          inputTokens: 150,
          outputTokens: 80,
          totalTokens: 230,
          turnCount: 3,
        },
      };

      metrics.syncContextMetrics(sessionWithTelemetry);
      expect(metrics.lastTurnUsage()).toEqual({
        inputTokens: 50,
        outputTokens: 25,
        totalTokens: 75,
        durationMs: 120,
        timeToFirstTokenMs: 35,
      });
      expect(metrics.cumulativeUsage()).toEqual({
        inputTokens: 150,
        outputTokens: 80,
        totalTokens: 230,
        turnCount: 3,
      });

      metrics.syncContextMetrics(null);
      expect(metrics.lastTurnUsage()).toBeNull();
      expect(metrics.cumulativeUsage()).toBeNull();
    });

    it('restores lastTurnUsage and cumulativeUsage snapshots via restoreUsageMetrics()', () => {
      const metrics = createContextMetrics();

      metrics.restoreUsageMetrics({
        lastTurnUsage: { inputTokens: 12, outputTokens: 8, totalTokens: 20, durationMs: 45 },
        cumulativeUsage: { inputTokens: 12, outputTokens: 8, totalTokens: 20, turnCount: 1 },
      });

      expect(metrics.lastTurnUsage()).toEqual({
        inputTokens: 12,
        outputTokens: 8,
        totalTokens: 20,
        durationMs: 45,
      });
      expect(metrics.cumulativeUsage()).toEqual({
        inputTokens: 12,
        outputTokens: 8,
        totalTokens: 20,
        turnCount: 1,
      });
    });
  });

  describe('mergeUniqueCitations', () => {
    it('preserves distinct startIndex/endIndex spans sharing the same citation id while deduplicating exact spans', () => {
      const span1 = {
        id: 'grounding-0',
        title: 'Angular Signals',
        url: 'https://angular.dev/guide/signals',
        snippet: 'First supported sentence.',
        startIndex: 0,
        endIndex: 25,
      };
      const span2 = {
        id: 'grounding-0',
        title: 'Angular Signals',
        url: 'https://angular.dev/guide/signals',
        snippet: 'Second supported sentence.',
        startIndex: 30,
        endIndex: 56,
      };
      const noSpan = {
        id: 'grounding-1',
        title: 'Overview',
        url: 'https://angular.dev/overview',
      };

      const merged = mergeUniqueCitations([], [span1, { ...span1 }, span2, noSpan, { ...noSpan }]);
      expect(merged).toEqual([span1, span2, noSpan]);

      // Merging already-seen entries returns the same array reference
      expect(mergeUniqueCitations(merged, [{ ...span2 }, { ...noSpan }])).toBe(merged);
    });
  });

  describe('replaceMessageById', () => {
    it('replaces the tail message immutably without mutating the input array', () => {
      const m1 = makeMessage('user', 'Hi', '1');
      const m2 = makeMessage('assistant', 'Hel', '2');
      const original: readonly AiChatMessage[] = [m1, m2];
      const updated = makeMessage('assistant', 'Hello!', '2');

      const next = replaceMessageById(original, updated);

      expect(next).not.toBe(original);
      expect(next).toEqual([m1, updated]);
      expect(original[1]).toBe(m2);
    });

    it('falls back to a reverse scan when the target message moved away from the tail', () => {
      const m1 = makeMessage('user', 'Hi', '1');
      const m2 = makeMessage('assistant', 'Draft', '2');
      const m3 = makeMessage('tool', 'Tool output', '3');
      const original: readonly AiChatMessage[] = [m1, m2, m3];
      const updated = makeMessage('assistant', 'Final', '2');

      const next = replaceMessageById(original, updated);

      expect(next).not.toBe(original);
      expect(next).toEqual([m1, updated, m3]);
    });

    it('returns the original array reference when empty or when the id is missing', () => {
      const empty: readonly AiChatMessage[] = [];
      const updated = makeMessage('assistant', 'Missing', '99');
      expect(replaceMessageById(empty, updated)).toBe(empty);

      const list: readonly AiChatMessage[] = [makeMessage('user', 'Hi', '1')];
      expect(replaceMessageById(list, updated)).toBe(list);
    });
  });

  describe('createStreamingMessageUpdater', () => {
    it('appends the first chunk immediately and coalesces subsequent chunks per animation frame', () => {
      let scheduledCallback: FrameRequestCallback | null = null;
      const rafSpy = vi
        .spyOn(globalThis, 'requestAnimationFrame')
        .mockImplementation((cb: FrameRequestCallback) => {
          scheduledCallback = cb;
          return 42;
        });
      const cancelRafSpy = vi
        .spyOn(globalThis, 'cancelAnimationFrame')
        .mockImplementation(() => undefined);

      const messages = signal<readonly AiChatMessage[]>([makeMessage('user', 'Hi', 'u-1')]);
      const originalUpdate = messages.update.bind(messages);
      let writeCount = 0;
      messages.update = (updater) => {
        writeCount += 1;
        originalUpdate(updater);
      };

      const onFirstChunk = vi.fn();
      const onFlush = vi.fn();
      const updater = createStreamingMessageUpdater({
        messages,
        messageId: () => 'a-1',
        onFirstChunk,
        onFlush,
      });

      // First chunk appends synchronously
      updater.appendChunk('Hello');
      expect(onFirstChunk).toHaveBeenCalledTimes(1);
      expect(onFlush).toHaveBeenCalledTimes(1);
      expect(writeCount).toBe(1);
      expect(messages()[1]?.id).toBe('a-1');
      expect(messages()[1]?.content).toBe('Hello');

      // Rapid burst of chunks coalesces into a single scheduled rAF
      for (let i = 0; i < 50; i += 1) {
        updater.appendChunk(`-${i}`);
      }
      expect(rafSpy).toHaveBeenCalledTimes(1);
      expect(writeCount).toBe(1);
      expect(onFlush).toHaveBeenCalledTimes(1);

      // Animation frame fires once and flushes all buffered text
      expect(scheduledCallback).not.toBeNull();
      (scheduledCallback as unknown as FrameRequestCallback)(16);
      expect(writeCount).toBe(2);
      expect(onFlush).toHaveBeenCalledTimes(2);
      expect(messages()[1]?.content).toBe(
        `Hello${Array.from({ length: 50 }, (_, i) => `-${i}`).join('')}`,
      );
      expect(cancelRafSpy).not.toHaveBeenCalled();
    });

    it('cancels pending animation frames on flush() and cancel() and supports replaceMessage()', () => {
      const rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame').mockReturnValue(77);
      const cancelRafSpy = vi
        .spyOn(globalThis, 'cancelAnimationFrame')
        .mockImplementation(() => undefined);

      const messages = signal<readonly AiChatMessage[]>([]);
      const updater = createStreamingMessageUpdater({
        messages,
        messageId: 'a-1',
      });

      updater.appendChunk('Start');
      updater.appendChunk(' middle');
      expect(rafSpy).toHaveBeenCalledTimes(1);

      const flushed = updater.flush();
      expect(cancelRafSpy).toHaveBeenCalledWith(77);
      expect(flushed?.content).toBe('Start middle');
      expect(messages()[0]?.content).toBe('Start middle');

      updater.appendChunk(' dropped');
      updater.cancel();
      expect(cancelRafSpy).toHaveBeenCalledTimes(2);
      expect(messages()[0]?.content).toBe('Start middle');

      const replaced = updater.replaceMessage({
        ...(flushed as AiChatMessage),
        content: 'Replaced',
      });
      expect(replaced.content).toBe('Replaced');
      expect(messages()[0]?.content).toBe('Replaced');
    });

    it('falls back to setTimeout when requestAnimationFrame is unavailable and cancels cleanly', () => {
      vi.useFakeTimers();
      const originalRaf = globalThis.requestAnimationFrame;
      Object.defineProperty(globalThis, 'requestAnimationFrame', {
        value: undefined,
        configurable: true,
        writable: true,
      });

      try {
        const messages = signal<readonly AiChatMessage[]>([]);
        const updater = createStreamingMessageUpdater({
          messages,
          messageId: 'a-fallback',
        });

        updater.appendChunk('A');
        updater.appendChunk('B');
        updater.appendChunk('C');
        expect(messages()[0]?.content).toBe('A');

        vi.runAllTimers();
        expect(messages()[0]?.content).toBe('ABC');

        // Verify cancel clears any pending timeout
        updater.appendChunk('D');
        updater.cancel();
        vi.runAllTimers();
        expect(messages()[0]?.content).toBe('ABC');
      } finally {
        Object.defineProperty(globalThis, 'requestAnimationFrame', {
          value: originalRaf,
          configurable: true,
          writable: true,
        });
        vi.useRealTimers();
      }
    });
  });

  describe('createStreamingTextUpdater', () => {
    it('writes the first non-empty delta immediately and coalesces subsequent bursts per animation frame', () => {
      let scheduledCallback: FrameRequestCallback | null = null;
      const rafSpy = vi
        .spyOn(globalThis, 'requestAnimationFrame')
        .mockImplementation((cb: FrameRequestCallback) => {
          scheduledCallback = cb;
          return 101;
        });
      const cancelRafSpy = vi
        .spyOn(globalThis, 'cancelAnimationFrame')
        .mockImplementation(() => undefined);

      const target = signal<string>('');
      const originalSet = target.set.bind(target);
      let writeCount = 0;
      target.set = (value: string) => {
        writeCount += 1;
        originalSet(value);
      };

      const onFirstChunk = vi.fn();
      const onFlush = vi.fn();
      const updater = createStreamingTextUpdater({
        target,
        onFirstChunk,
        onFlush,
      });

      // Empty initial updates are ignored
      updater.appendDelta('');
      updater.setText('');
      expect(onFirstChunk).not.toHaveBeenCalled();
      expect(writeCount).toBe(0);
      expect(target()).toBe('');

      // First non-empty delta writes synchronously
      updater.appendDelta('Thinking');
      expect(onFirstChunk).toHaveBeenCalledTimes(1);
      expect(onFlush).toHaveBeenCalledTimes(1);
      expect(writeCount).toBe(1);
      expect(target()).toBe('Thinking');
      expect(updater.getText()).toBe('Thinking');

      // Rapid burst of 50 deltas coalesces into a single scheduled rAF
      for (let i = 0; i < 50; i += 1) {
        updater.appendDelta(`-${i}`);
      }
      const expectedFullText = `Thinking${Array.from({ length: 50 }, (_, i) => `-${i}`).join('')}`;
      expect(rafSpy).toHaveBeenCalledTimes(1);
      expect(writeCount).toBe(1);
      expect(onFlush).toHaveBeenCalledTimes(1);
      expect(target()).toBe('Thinking');
      expect(updater.getText()).toBe(expectedFullText);

      // Animation frame fires once and flushes all buffered text
      expect(scheduledCallback).not.toBeNull();
      (scheduledCallback as unknown as FrameRequestCallback)(16);
      expect(writeCount).toBe(2);
      expect(onFlush).toHaveBeenCalledTimes(2);
      expect(target()).toBe(expectedFullText);
      expect(cancelRafSpy).not.toHaveBeenCalled();
    });

    it('supports setText(), flush(), cancel(), and respects canWrite guards', () => {
      let scheduledCallback: FrameRequestCallback | null = null;
      const rafSpy = vi
        .spyOn(globalThis, 'requestAnimationFrame')
        .mockImplementation((cb: FrameRequestCallback) => {
          scheduledCallback = cb;
          return 202;
        });
      const cancelRafSpy = vi
        .spyOn(globalThis, 'cancelAnimationFrame')
        .mockImplementation(() => undefined);

      let allowWrite = true;
      const target = signal<string>('');
      const updater = createStreamingTextUpdater({
        target,
        canWrite: () => allowWrite,
      });

      updater.setText('Step 1');
      expect(target()).toBe('Step 1');

      updater.setText('Step 1 -> Step 2');
      expect(rafSpy).toHaveBeenCalledTimes(1);
      expect(target()).toBe('Step 1');

      const flushed = updater.flush();
      expect(cancelRafSpy).toHaveBeenCalledWith(202);
      expect(flushed).toBe('Step 1 -> Step 2');
      expect(target()).toBe('Step 1 -> Step 2');

      // Cancel drops pending scheduled write
      updater.appendDelta(' -> Step 3');
      updater.cancel();
      expect(cancelRafSpy).toHaveBeenCalledTimes(2);
      expect(target()).toBe('Step 1 -> Step 2');

      // When canWrite becomes false before a scheduled frame runs, flush does not write
      updater.appendDelta(' -> Step 4');
      allowWrite = false;
      (scheduledCallback as unknown as FrameRequestCallback)(32);
      expect(target()).toBe('Step 1 -> Step 2');

      // Further deltas while canWrite is false are ignored
      const textBeforeBlocked = updater.getText();
      updater.appendDelta(' -> blocked');
      expect(updater.getText()).toBe(textBeforeBlocked);
    });

    it('falls back to setTimeout when requestAnimationFrame is unavailable and cancels cleanly', () => {
      vi.useFakeTimers();
      const originalRaf = globalThis.requestAnimationFrame;
      Object.defineProperty(globalThis, 'requestAnimationFrame', {
        value: undefined,
        configurable: true,
        writable: true,
      });

      try {
        const target = signal<string>('');
        const updater = createStreamingTextUpdater({ target });

        updater.appendDelta('A');
        updater.appendDelta('B');
        updater.appendDelta('C');
        expect(target()).toBe('A');
        expect(updater.getText()).toBe('ABC');

        vi.runAllTimers();
        expect(target()).toBe('ABC');

        // Verify cancel clears any pending timeout
        updater.appendDelta('D');
        updater.cancel();
        vi.runAllTimers();
        expect(target()).toBe('ABC');
      } finally {
        Object.defineProperty(globalThis, 'requestAnimationFrame', {
          value: originalRaf,
          configurable: true,
          writable: true,
        });
        vi.useRealTimers();
      }
    });
  });
});
