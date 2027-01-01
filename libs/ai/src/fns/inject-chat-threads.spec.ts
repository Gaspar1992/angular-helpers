import { Component, PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { createMockAiProvider, createMockAiSession } from '@angular-helpers/ai/testing';
import type { AiChatMessage, AiChatPersistenceAdapter } from '../models/ai.types';
import { provideAi, withChatPersistence, withFallbackProvider } from '../providers/ai.providers';
import { injectAiAgent } from './inject-ai-agent';
import { injectChat } from './inject-chat';
import { injectChatThreads } from './inject-chat-threads';

function createInMemoryPersistenceAdapter(
  initial: Record<string, readonly AiChatMessage[]> = {},
): AiChatPersistenceAdapter & { store: Map<string, readonly AiChatMessage[]> } {
  const store = new Map<string, readonly AiChatMessage[]>(Object.entries(initial));
  return {
    store,
    load: vi.fn(async (threadId: string) => store.get(threadId) ?? null),
    save: vi.fn(async (threadId: string, messages: readonly AiChatMessage[]) => {
      store.set(threadId, [...messages]);
    }),
    delete: vi.fn(async (threadId: string) => {
      store.delete(threadId);
    }),
    listThreads: vi.fn(async () => Array.from(store.keys())),
  };
}

describe('injectChatThreads', () => {
  it('throws when called outside an injection context', () => {
    expect(() => injectChatThreads()).toThrow();
  });

  it('loads persisted threads and reacts to saves, setMessages(), clears, and deletes from injectChat() and injectAiAgent()', async () => {
    const adapter = createInMemoryPersistenceAdapter({
      'existing-thread': [
        { id: 'm0', role: 'user', content: 'Initial', createdAt: new Date('2026-07-01T00:00:00Z') },
      ],
    });
    const session = createMockAiSession({
      promptStreaming: vi.fn().mockImplementation(async function* () {
        yield 'Assistant reply';
      }),
      promptToolTurn: vi.fn().mockResolvedValue({ text: 'Agent reply' }),
    });
    const provider = createMockAiProvider({ session });

    TestBed.configureTestingModule({
      providers: [
        provideAi(
          withFallbackProvider(() => provider),
          withChatPersistence(adapter),
        ),
      ],
    });

    const activeThread = signal<string | null>('chat-thread');
    const threadsHandle = TestBed.runInInjectionContext(() => injectChatThreads());
    const chat = TestBed.runInInjectionContext(() => injectChat({ threadId: activeThread }));
    const agent = TestBed.runInInjectionContext(() => injectAiAgent({ threadId: 'agent-thread' }));

    await vi.waitFor(() => {
      expect(threadsHandle.threads()).toEqual(['existing-thread']);
      expect(threadsHandle.isLoading()).toBe(false);
    });

    // Sending a message via injectChat() persists and updates threads() automatically
    await chat.sendMessage('Hello chat');
    await vi.waitFor(() => {
      expect(threadsHandle.threads()).toEqual(['existing-thread', 'chat-thread']);
    });

    // Programmatic setMessages() via injectAiAgent() persists and updates threads() automatically
    agent.setMessages([
      { id: 'a1', role: 'user', content: 'Imported agent turn', createdAt: new Date() },
    ]);
    await vi.waitFor(() => {
      expect(threadsHandle.threads()).toEqual(['existing-thread', 'chat-thread', 'agent-thread']);
    });

    // Clearing a thread via injectChat().clear() removes it and updates threads() automatically
    chat.clear();
    await vi.waitFor(() => {
      expect(threadsHandle.threads()).toEqual(['existing-thread', 'agent-thread']);
    });

    // Deleting a thread via injectChatThreads().deleteThread() removes it and refreshes threads()
    await threadsHandle.deleteThread('existing-thread');
    expect(threadsHandle.threads()).toEqual(['agent-thread']);
    expect(threadsHandle.isLoading()).toBe(false);
    expect(threadsHandle.error()).toBeNull();
  });

  it('degrades to no-op behavior under SSR when PLATFORM_ID is server', async () => {
    const adapter = createInMemoryPersistenceAdapter({
      'ssr-thread': [{ id: '1', role: 'user', content: 'Hi', createdAt: new Date() }],
    });

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        provideAi(withChatPersistence(adapter)),
      ],
    });

    const threadsHandle = TestBed.runInInjectionContext(() => injectChatThreads());
    expect(threadsHandle.threads()).toEqual([]);
    expect(threadsHandle.isLoading()).toBe(false);
    expect(await threadsHandle.refresh()).toEqual([]);
    await threadsHandle.deleteThread('ssr-thread');

    expect(adapter.listThreads).not.toHaveBeenCalled();
    expect(adapter.delete).not.toHaveBeenCalled();
  });

  it('surfaces list and delete failures non-fatally through error signal and onError hook', async () => {
    const listErr = new Error('IndexedDB unavailable');
    const deleteErr = new Error('Delete failed');
    const onError = vi.fn();

    const adapter: AiChatPersistenceAdapter = {
      load: vi.fn().mockResolvedValue(null),
      save: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockRejectedValue(deleteErr),
      listThreads: vi.fn().mockRejectedValue(listErr),
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withChatPersistence(adapter))],
    });

    const threadsHandle = TestBed.runInInjectionContext(() => injectChatThreads({ onError }));

    await vi.waitFor(() => {
      expect(threadsHandle.error()).toBe(listErr);
      expect(threadsHandle.isLoading()).toBe(false);
    });
    expect(onError).toHaveBeenCalledWith(listErr);

    threadsHandle.clearError();
    expect(threadsHandle.error()).toBeNull();

    await threadsHandle.deleteThread('t-1');
    expect(threadsHandle.error()).toBe(deleteErr);
    expect(onError).toHaveBeenCalledWith(deleteErr);
  });

  it('unsubscribes from persistence notifications when the host component is destroyed', async () => {
    const adapter = createInMemoryPersistenceAdapter();

    @Component({
      template: '',
    })
    class HostComponent {
      readonly threads = injectChatThreads();
    }

    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [provideAi(withChatPersistence(adapter))],
    });

    const fixture = TestBed.createComponent(HostComponent);
    await vi.waitFor(() => {
      expect(adapter.listThreads).toHaveBeenCalledTimes(1);
    });

    fixture.destroy();

    const chat = TestBed.runInInjectionContext(() => injectChat({ threadId: 'after-destroy' }));
    chat.setMessages([{ id: '1', role: 'user', content: 'After destroy', createdAt: new Date() }]);
    await Promise.resolve();
    await Promise.resolve();

    expect(adapter.listThreads).toHaveBeenCalledTimes(1);
  });
});
