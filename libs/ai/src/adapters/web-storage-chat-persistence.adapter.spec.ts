import { describe, expect, it, vi } from 'vitest';
import type { AiChatMessage } from '../models/ai.types';
import { createWebStorageChatPersistenceAdapter } from './web-storage-chat-persistence.adapter';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length(): number {
      return store.size;
    },
    clear(): void {
      store.clear();
    },
    getItem(key: string): string | null {
      return store.get(key) ?? null;
    },
    key(index: number): string | null {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string): void {
      store.delete(key);
    },
    setItem(key: string, value: string): void {
      store.set(key, value);
    },
  };
}

describe('createWebStorageChatPersistenceAdapter', () => {
  it('saves, loads, lists, and deletes threads with intact Date timestamps', async () => {
    const storage = createMemoryStorage();
    const adapter = createWebStorageChatPersistenceAdapter({
      storage,
      keyPrefix: 'app:chat:',
    });

    const createdAt = new Date('2026-07-01T09:00:00.000Z');
    const threadMessages: readonly AiChatMessage[] = [
      { id: '1', role: 'user', content: 'Hello', createdAt },
      { id: '2', role: 'assistant', content: 'Hi there!', createdAt },
    ];

    expect(await adapter.load('thread-a')).toBeNull();

    await adapter.save('thread-a', threadMessages);
    await adapter.save('thread-b', [{ id: '3', role: 'user', content: 'Second', createdAt }]);
    storage.setItem('unrelated-key', 'ignored');

    const loaded = await adapter.load('thread-a');
    expect(loaded).toHaveLength(2);
    expect(loaded?.[0].createdAt).toBeInstanceOf(Date);
    expect(loaded?.[0].createdAt.toISOString()).toBe('2026-07-01T09:00:00.000Z');

    expect(await adapter.listThreads?.()).toEqual(['thread-a', 'thread-b']);

    await adapter.delete?.('thread-a');
    expect(await adapter.load('thread-a')).toBeNull();
    expect(await adapter.listThreads?.()).toEqual(['thread-b']);
  });

  it('degrades to no-op behavior on SSR when platformId is server', async () => {
    const storage = createMemoryStorage();
    const getItemSpy = vi.spyOn(storage, 'getItem');
    const setItemSpy = vi.spyOn(storage, 'setItem');
    const removeItemSpy = vi.spyOn(storage, 'removeItem');

    const adapter = createWebStorageChatPersistenceAdapter({
      storage,
      platformId: 'server' as unknown as object,
    });

    await adapter.save('ssr-thread', [
      { id: '1', role: 'user', content: 'Server', createdAt: new Date() },
    ]);
    expect(await adapter.load('ssr-thread')).toBeNull();
    await adapter.delete?.('ssr-thread');
    expect(await adapter.listThreads?.()).toEqual([]);

    expect(getItemSpy).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(removeItemSpy).not.toHaveBeenCalled();
  });

  it('propagates storage quota errors on save so callers can handle them non-fatally', async () => {
    const storage = createMemoryStorage();
    const quotaError = new DOMException('Quota exceeded', 'QuotaExceededError');
    vi.spyOn(storage, 'setItem').mockImplementation(() => {
      throw quotaError;
    });

    const adapter = createWebStorageChatPersistenceAdapter({ storage });

    await expect(
      adapter.save('thread-1', [{ id: '1', role: 'user', content: 'Big', createdAt: new Date() }]),
    ).rejects.toThrow(quotaError);
  });
});
