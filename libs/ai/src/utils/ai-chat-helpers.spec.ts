import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AiChatMessage, AiSession } from '../models/ai.types';
import {
  createContextMetrics,
  createFallbackIdGenerator,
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
    });
  });
});
