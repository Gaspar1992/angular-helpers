import { type EnvironmentProviders, makeEnvironmentProviders } from '@angular/core';
import {
  AI_CHAT_PERSISTENCE,
  type AiChatMessage,
  type AiChatPersistenceAdapter,
} from '@angular-helpers/ai';
import type {
  MockChatPersistenceAdapter,
  MockChatPersistenceAdapterOptions,
  MockChatPersistenceCall,
  MockChatPersistenceSaveCall,
} from './ai-testing.types';

function cloneMessages(messages: readonly AiChatMessage[]): AiChatMessage[] {
  return messages.map((message) => ({ ...message }));
}

function normalizeError(err: unknown): unknown {
  if (
    err instanceof Error ||
    (typeof DOMException !== 'undefined' && err instanceof DOMException)
  ) {
    return err;
  }
  return new Error(String(err));
}

function isChatPersistenceAdapter(value: unknown): value is AiChatPersistenceAdapter {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { load?: unknown }).load === 'function' &&
    typeof (value as { save?: unknown }).save === 'function'
  );
}

/**
 * Creates a test-runner-agnostic in-memory `AiChatPersistenceAdapter` with zero
 * Vitest, Jest, or Jasmine coupling. Records `load`, `save`, `delete`, and `listThreads`
 * calls and supports deterministic thread seeding and error injection.
 */
export function createMockChatPersistenceAdapter(
  options: MockChatPersistenceAdapterOptions = {},
): MockChatPersistenceAdapter {
  const store = new Map<string, AiChatMessage[]>();
  const calls: MockChatPersistenceCall[] = [];
  const loadCalls: string[] = [];
  const saveCalls: MockChatPersistenceSaveCall[] = [];
  const deleteCalls: string[] = [];

  let loadError: unknown = options.loadError;
  let saveError: unknown = options.saveError;
  let deleteError: unknown = options.deleteError;

  if (options.initialThreads) {
    for (const [threadId, messages] of Object.entries(options.initialThreads)) {
      store.set(threadId, cloneMessages(messages));
    }
  }

  return {
    get calls(): readonly MockChatPersistenceCall[] {
      return calls;
    },
    get loadCalls(): readonly string[] {
      return loadCalls;
    },
    get saveCalls(): readonly MockChatPersistenceSaveCall[] {
      return saveCalls;
    },
    get deleteCalls(): readonly string[] {
      return deleteCalls;
    },
    getThread(threadId: string): readonly AiChatMessage[] | null {
      const stored = store.get(threadId);
      return stored ? cloneMessages(stored) : null;
    },
    snapshot(): Record<string, readonly AiChatMessage[]> {
      const result: Record<string, readonly AiChatMessage[]> = {};
      for (const [threadId, messages] of store.entries()) {
        result[threadId] = cloneMessages(messages);
      }
      return result;
    },
    setThread(threadId: string, messages: readonly AiChatMessage[]): void {
      store.set(threadId, cloneMessages(messages));
    },
    clear(resetCalls = false): void {
      store.clear();
      if (resetCalls) {
        calls.length = 0;
        loadCalls.length = 0;
        saveCalls.length = 0;
        deleteCalls.length = 0;
      }
    },
    setLoadError(error: unknown): void {
      loadError = error;
    },
    setSaveError(error: unknown): void {
      saveError = error;
    },
    setDeleteError(error: unknown): void {
      deleteError = error;
    },
    async load(threadId: string): Promise<readonly AiChatMessage[] | null> {
      calls.push({ method: 'load', threadId });
      loadCalls.push(threadId);
      if (loadError !== undefined && loadError !== null) {
        throw normalizeError(loadError);
      }
      const stored = store.get(threadId);
      return stored ? cloneMessages(stored) : null;
    },
    async save(threadId: string, messages: readonly AiChatMessage[]): Promise<void> {
      const snapshot = cloneMessages(messages);
      calls.push({ method: 'save', threadId, messages: snapshot });
      saveCalls.push({ threadId, messages: snapshot });
      if (saveError !== undefined && saveError !== null) {
        throw normalizeError(saveError);
      }
      store.set(threadId, cloneMessages(snapshot));
    },
    async delete(threadId: string): Promise<void> {
      calls.push({ method: 'delete', threadId });
      deleteCalls.push(threadId);
      if (deleteError !== undefined && deleteError !== null) {
        throw normalizeError(deleteError);
      }
      store.delete(threadId);
    },
    async listThreads(): Promise<readonly string[]> {
      calls.push({ method: 'listThreads' });
      return [...store.keys()];
    },
  };
}

/**
 * Registers an in-memory `AiChatPersistenceAdapter` for `AI_CHAT_PERSISTENCE` in `TestBed`.
 *
 * Accepts either a pre-created `AiChatPersistenceAdapter` / `MockChatPersistenceAdapter`
 * instance or `MockChatPersistenceAdapterOptions` to create one automatically.
 */
export function provideAiChatPersistenceTesting(
  config: AiChatPersistenceAdapter | MockChatPersistenceAdapterOptions = {},
): EnvironmentProviders {
  const adapter = isChatPersistenceAdapter(config)
    ? config
    : createMockChatPersistenceAdapter(config);

  return makeEnvironmentProviders([
    {
      provide: AI_CHAT_PERSISTENCE,
      useValue: adapter,
    },
  ]);
}
