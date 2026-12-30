import { type Signal, computed, signal } from '@angular/core';
import type { AiChatMessage, AiPromptMessage, AiSession } from '../models/ai.types';

export interface AiContextMetrics {
  readonly contextUsage: Signal<number | null>;
  readonly contextWindow: Signal<number | null>;
  readonly contextUtilization: Signal<number | null>;
  syncContextMetrics(session: AiSession | null): void;
}

export function toPromptMessages(
  chatMessages: readonly AiChatMessage[],
): readonly AiPromptMessage[] {
  return chatMessages.map(({ role, content }) => ({
    role: role === 'tool' ? 'user' : role,
    content,
  }));
}

export function resolveInitialPrompts(
  priorMessages: readonly AiChatMessage[],
  hasCleared: boolean,
): readonly AiPromptMessage[] | undefined {
  if (priorMessages.length > 0) {
    return toPromptMessages(priorMessages);
  }
  return hasCleared ? [] : undefined;
}

export function createFallbackIdGenerator(prefix: string): () => string {
  let counter = 0;

  return (): string => {
    if (typeof globalThis.crypto?.randomUUID === 'function') {
      return globalThis.crypto.randomUUID();
    }
    counter += 1;
    return `${prefix}${counter}`;
  };
}

export function createContextMetrics(): AiContextMetrics {
  const contextUsage = signal<number | null>(null);
  const contextWindow = signal<number | null>(null);
  const contextUtilization = computed<number | null>(() => {
    const usage = contextUsage();
    const windowSize = contextWindow();
    if (usage === null || windowSize === null || windowSize <= 0) {
      return null;
    }
    return Math.min(1, Math.max(0, usage / windowSize));
  });

  function syncContextMetrics(session: AiSession | null): void {
    if (!session) {
      contextUsage.set(null);
      contextWindow.set(null);
      return;
    }
    contextUsage.set(typeof session.contextUsage === 'number' ? session.contextUsage : null);
    contextWindow.set(typeof session.contextWindow === 'number' ? session.contextWindow : null);
  }

  return {
    contextUsage: contextUsage.asReadonly(),
    contextWindow: contextWindow.asReadonly(),
    contextUtilization,
    syncContextMetrics,
  };
}
