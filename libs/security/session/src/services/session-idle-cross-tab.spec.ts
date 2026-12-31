import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  DEFAULT_CROSS_TAB_CHANNEL_NAME,
  SessionIdleCrossTabCoordinator,
  type SessionIdleCrossTabMessage,
} from './session-idle-cross-tab';

class InMemoryBroadcastChannel {
  static channels = new Map<string, Set<InMemoryBroadcastChannel>>();
  static instances: InMemoryBroadcastChannel[] = [];

  readonly name: string;
  closed = false;
  closeCalls = 0;
  private readonly listeners = new Map<string, Set<EventListener>>();

  constructor(name: string) {
    this.name = name;
    InMemoryBroadcastChannel.instances.push(this);
    let peers = InMemoryBroadcastChannel.channels.get(name);
    if (!peers) {
      peers = new Set();
      InMemoryBroadcastChannel.channels.set(name, peers);
    }
    peers.add(this);
  }

  addEventListener(type: string, listener: EventListener): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: EventListener): void {
    this.listeners.get(type)?.delete(listener);
  }

  postMessage(data: unknown): void {
    if (this.closed) {
      throw new Error('Channel is closed');
    }
    const peers = InMemoryBroadcastChannel.channels.get(this.name);
    if (!peers) return;
    for (const peer of peers) {
      if (peer === this || peer.closed) continue;
      const event = new MessageEvent('message', { data });
      for (const listener of peer.listeners.get('message') ?? []) {
        listener(event);
      }
    }
  }

  close(): void {
    this.closed = true;
    this.closeCalls++;
    InMemoryBroadcastChannel.channels.get(this.name)?.delete(this);
  }

  static reset(): void {
    InMemoryBroadcastChannel.channels.clear();
    InMemoryBroadcastChannel.instances = [];
  }
}

describe('SessionIdleCrossTabCoordinator', () => {
  const originalBroadcastChannel = globalThis.BroadcastChannel;

  beforeEach(() => {
    InMemoryBroadcastChannel.reset();
    globalThis.BroadcastChannel = InMemoryBroadcastChannel as unknown as typeof BroadcastChannel;
  });

  afterEach(() => {
    globalThis.BroadcastChannel = originalBroadcastChannel;
    InMemoryBroadcastChannel.reset();
    vi.restoreAllMocks();
  });

  it('uses BroadcastChannel when available and delivers messages to sibling tabs', () => {
    const receivedA: SessionIdleCrossTabMessage[] = [];
    const receivedB: SessionIdleCrossTabMessage[] = [];

    const tabA = new SessionIdleCrossTabCoordinator('test-idle-channel', (msg) =>
      receivedA.push(msg),
    );
    const tabB = new SessionIdleCrossTabCoordinator('test-idle-channel', (msg) =>
      receivedB.push(msg),
    );

    expect(tabA.transport).toBe('broadcast-channel');
    expect(tabB.transport).toBe('broadcast-channel');
    expect(tabA.tabId).not.toBe(tabB.tabId);

    tabA.broadcast('activity', 12345);

    expect(receivedA).toHaveLength(0);
    expect(receivedB).toHaveLength(1);
    expect(receivedB[0]).toMatchObject({
      type: 'activity',
      tabId: tabA.tabId,
      timestamp: 12345,
    });

    tabA.destroy();
    tabB.destroy();
  });

  it('defaults channelName when given an empty string', () => {
    const tab = new SessionIdleCrossTabCoordinator('', () => undefined);
    expect(tab.channelName).toBe(DEFAULT_CROSS_TAB_CHANNEL_NAME);
    tab.destroy();
  });

  it('ignores self-originated and malformed BroadcastChannel messages', () => {
    const received: SessionIdleCrossTabMessage[] = [];
    const tab = new SessionIdleCrossTabCoordinator('validation-channel', (msg) =>
      received.push(msg),
    );
    const peerChannel = new InMemoryBroadcastChannel('validation-channel');

    // Self-originated tabId
    peerChannel.postMessage({ type: 'activity', tabId: tab.tabId, timestamp: 1000 });
    // Malformed payloads
    peerChannel.postMessage(null);
    peerChannel.postMessage('not-an-object');
    peerChannel.postMessage({ type: 'unknown', tabId: 'other', timestamp: 1000 });
    peerChannel.postMessage({ type: 'activity', tabId: '', timestamp: 1000 });
    peerChannel.postMessage({ type: 'activity', tabId: 'other', timestamp: Number.NaN });

    expect(received).toHaveLength(0);

    peerChannel.postMessage({ type: 'reset', tabId: 'other-tab', timestamp: 2000 });
    expect(received).toHaveLength(1);
    expect(received[0].type).toBe('reset');

    peerChannel.close();
    tab.destroy();
  });

  it('closes BroadcastChannel on destroy() and ignores subsequent broadcasts', () => {
    const received: SessionIdleCrossTabMessage[] = [];
    const tabA = new SessionIdleCrossTabCoordinator('cleanup-channel', () => undefined);
    const tabB = new SessionIdleCrossTabCoordinator('cleanup-channel', (msg) => received.push(msg));

    const channelA = InMemoryBroadcastChannel.instances[0];
    tabA.destroy();
    expect(channelA.closed).toBe(true);
    expect(channelA.closeCalls).toBe(1);

    // Subsequent broadcast is a no-op
    tabA.broadcast('activity', 5000);
    expect(received).toHaveLength(0);

    tabB.destroy();
  });

  it('falls back to localStorage and window storage events when BroadcastChannel is undefined', () => {
    globalThis.BroadcastChannel = undefined as unknown as typeof BroadcastChannel;

    const addListenerSpy = vi.spyOn(window, 'addEventListener');
    const removeListenerSpy = vi.spyOn(window, 'removeEventListener');
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, value) => {
      window.dispatchEvent(new StorageEvent('storage', { key, newValue: value }));
    });

    const receivedA: SessionIdleCrossTabMessage[] = [];
    const receivedB: SessionIdleCrossTabMessage[] = [];

    const tabA = new SessionIdleCrossTabCoordinator('fallback-channel', (msg) =>
      receivedA.push(msg),
    );
    const tabB = new SessionIdleCrossTabCoordinator('fallback-channel', (msg) =>
      receivedB.push(msg),
    );

    expect(tabA.transport).toBe('local-storage');
    expect(tabB.transport).toBe('local-storage');
    expect(addListenerSpy).toHaveBeenCalledWith('storage', expect.any(Function));

    tabA.broadcast('activity', 9999);

    expect(setItemSpy).toHaveBeenCalledWith('fallback-channel', expect.any(String));
    // Self-originated storage event is filtered out by tabId
    expect(receivedA).toHaveLength(0);
    expect(receivedB).toHaveLength(1);
    expect(receivedB[0]).toMatchObject({
      type: 'activity',
      tabId: tabA.tabId,
      timestamp: 9999,
    });

    // Unrelated keys and malformed JSON do not throw or deliver
    window.dispatchEvent(new StorageEvent('storage', { key: 'other-key', newValue: '{}' }));
    window.dispatchEvent(
      new StorageEvent('storage', { key: 'fallback-channel', newValue: '{invalid-json' }),
    );
    window.dispatchEvent(new StorageEvent('storage', { key: 'fallback-channel', newValue: null }));
    expect(receivedB).toHaveLength(1);

    tabA.destroy();
    tabB.destroy();
    expect(removeListenerSpy).toHaveBeenCalledWith('storage', expect.any(Function));
  });

  it('falls back to localStorage when BroadcastChannel constructor throws', () => {
    globalThis.BroadcastChannel = class {
      constructor() {
        throw new Error('BroadcastChannel blocked');
      }
    } as unknown as typeof BroadcastChannel;

    const tab = new SessionIdleCrossTabCoordinator('restricted-channel', () => undefined);
    expect(tab.transport).toBe('local-storage');
    tab.destroy();
  });

  it('does not throw when localStorage.setItem throws QuotaExceededError', () => {
    globalThis.BroadcastChannel = undefined as unknown as typeof BroadcastChannel;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });

    const tab = new SessionIdleCrossTabCoordinator('quota-channel', () => undefined);
    expect(() => tab.broadcast('activity', 1000)).not.toThrow();
    tab.destroy();
  });

  it('handles BroadcastChannel postMessage errors and idempotent destroy()', () => {
    const tab = new SessionIdleCrossTabCoordinator('error-channel', () => undefined);
    const channel = InMemoryBroadcastChannel.instances[0];
    vi.spyOn(channel, 'postMessage').mockImplementation(() => {
      throw new Error('Channel closed externally');
    });

    expect(() => tab.broadcast('reset', 1000)).not.toThrow();
    tab.destroy();
    // Second destroy() is a safe no-op
    tab.destroy();
    expect(channel.closeCalls).toBe(1);
  });

  it('falls back to timestamp-based tabId when crypto.randomUUID is unavailable', () => {
    const originalCrypto = globalThis.crypto;
    vi.stubGlobal('crypto', {});

    const tab = new SessionIdleCrossTabCoordinator('fallback-id-channel', () => undefined);
    expect(tab.tabId.length).toBeGreaterThan(0);
    tab.destroy();

    vi.stubGlobal('crypto', originalCrypto);
  });
});
