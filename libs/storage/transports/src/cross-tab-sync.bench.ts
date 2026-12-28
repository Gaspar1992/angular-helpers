import { TestBed } from '@angular/core/testing';
import { afterAll, bench, describe } from 'vitest';
import { provideStorage, withCacheApi, withWebStorage, withWorker } from '@angular-helpers/storage';
import { STORAGE_TRANSPORT } from './storage.tokens';

const SUBSCRIPTIONS_TOTAL = 100;
const SUBSCRIBERS_FOR_KEY = 10;

// ~49,291-byte JSON payload matching the cross-tab sync benchmark profile
const LARGE_PAYLOAD = {
  items: Array.from({ length: 500 }, (_, i) => ({
    id: i,
    title: `Item number ${i} with descriptive metadata payload`,
    tags: ['alpha', 'beta', 'gamma'],
    active: i % 2 === 0,
  })),
};
const LARGE_PAYLOAD_JSON = JSON.stringify(LARGE_PAYLOAD);

class BenchBroadcastChannel {
  static channels = new Map<string, Set<BenchBroadcastChannel>>();
  private listeners = new Set<(event: MessageEvent) => void>();
  public onmessage: ((event: MessageEvent) => void) | null = null;

  constructor(public readonly name: string) {
    let group = BenchBroadcastChannel.channels.get(name);
    if (!group) {
      group = new Set();
      BenchBroadcastChannel.channels.set(name, group);
    }
    group.add(this);
  }

  addEventListener(_type: string, listener: (event: MessageEvent) => void): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: string, listener: (event: MessageEvent) => void): void {
    this.listeners.delete(listener);
  }

  postMessage(data: unknown): void {
    const group = BenchBroadcastChannel.channels.get(this.name);
    if (!group) return;
    for (const peer of group) {
      if (peer === this) continue;
      const event = { data } as MessageEvent;
      peer.onmessage?.(event);
      for (const listener of peer.listeners) {
        listener(event);
      }
    }
  }

  close(): void {
    this.listeners.clear();
    this.onmessage = null;
    BenchBroadcastChannel.channels.get(this.name)?.delete(this);
  }

  static reset(): void {
    for (const group of BenchBroadcastChannel.channels.values()) {
      for (const channel of group) {
        channel.listeners.clear();
        channel.onmessage = null;
      }
    }
    BenchBroadcastChannel.channels.clear();
  }
}

const originalBroadcastChannel = globalThis.BroadcastChannel;
globalThis.BroadcastChannel = BenchBroadcastChannel as unknown as typeof BroadcastChannel;

describe('cross-tab sync benchmarks (N=100, K=10, ~49KB payload)', () => {
  afterAll(() => {
    BenchBroadcastChannel.reset();
    globalThis.BroadcastChannel = originalBroadcastChannel;
    TestBed.resetTestingModule();
  });

  bench(
    'localStorage cross-tab write delivery (N=100 subscriptions, K=10 on target key)',
    async () => {
      BenchBroadcastChannel.reset();
      TestBed.resetTestingModule();
      localStorage.setItem('hot-key', LARGE_PAYLOAD_JSON);

      TestBed.configureTestingModule({
        providers: [provideStorage(withWebStorage())],
      });

      const transport = TestBed.inject(STORAGE_TRANSPORT);
      const unsubs: (() => void)[] = [];
      let delivered = 0;

      for (let i = 0; i < SUBSCRIPTIONS_TOTAL; i++) {
        const key = i < SUBSCRIBERS_FOR_KEY ? 'hot-key' : `cold-key-${i}`;
        const unsub = transport.onChange?.(key, () => {
          delivered++;
        });
        if (unsub) unsubs.push(unsub);
      }

      // Simulate Tab A writing to localStorage (fires StorageEvent + BroadcastChannel if enabled)
      const senderChannel = new BenchBroadcastChannel('ah_storage_sync');
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'hot-key', newValue: LARGE_PAYLOAD_JSON }),
      );
      senderChannel.postMessage({ type: 'write', key: 'hot-key' });
      await new Promise((resolve) => setTimeout(resolve, 0));

      if (delivered < SUBSCRIBERS_FOR_KEY) {
        throw new Error(`Expected at least ${SUBSCRIBERS_FOR_KEY} deliveries, got ${delivered}`);
      }

      senderChannel.close();
      unsubs.forEach((u) => u());
    },
    { iterations: 20, warmupIterations: 3 },
  );

  bench(
    'withWorker() cross-tab write delivery (N=100 subscriptions, K=10 on target key)',
    async () => {
      BenchBroadcastChannel.reset();
      TestBed.resetTestingModule();

      const mockWorker = {
        postMessage: (msg: { requestId: string; type: string }) => {
          if (msg.type === 'read') {
            mockWorker.onmessage?.({
              data: { type: 'response', requestId: msg.requestId, payload: LARGE_PAYLOAD },
            } as MessageEvent);
          } else {
            mockWorker.onmessage?.({
              data: { type: 'response', requestId: msg.requestId },
            } as MessageEvent);
          }
        },
        onmessage: null as ((event: MessageEvent) => void) | null,
        onerror: null as ((event: ErrorEvent) => void) | null,
        terminate: () => {},
      };

      TestBed.configureTestingModule({
        providers: [provideStorage(withWorker(() => mockWorker as unknown as Worker))],
      });

      const transport = TestBed.inject(STORAGE_TRANSPORT);
      const unsubs: (() => void)[] = [];
      let delivered = 0;

      for (let i = 0; i < SUBSCRIPTIONS_TOTAL; i++) {
        const key = i < SUBSCRIBERS_FOR_KEY ? 'hot-key' : `cold-key-${i}`;
        const unsub = transport.onChange?.(
          key,
          () => {
            delivered++;
          },
          { storageType: 'indexeddb' },
        );
        if (unsub) unsubs.push(unsub);
      }

      const senderChannel = new BenchBroadcastChannel('ah_storage_sync');
      mockWorker.onmessage?.({
        data: { type: 'change', key: 'hot-key', payload: LARGE_PAYLOAD },
      } as MessageEvent);
      senderChannel.postMessage({ type: 'write', key: 'hot-key' });
      await new Promise((resolve) => setTimeout(resolve, 0));

      if (delivered < SUBSCRIBERS_FOR_KEY) {
        throw new Error(`Expected at least ${SUBSCRIBERS_FOR_KEY} deliveries, got ${delivered}`);
      }

      senderChannel.close();
      unsubs.forEach((u) => u());
    },
    { iterations: 20, warmupIterations: 3 },
  );

  bench(
    'cacheapi main-thread cross-tab write delivery (N=100 subscriptions, K=10 on target key)',
    async () => {
      BenchBroadcastChannel.reset();
      TestBed.resetTestingModule();

      const cacheStore = new Map<string, Response>();
      const mockCache = {
        match: async (url: string) => cacheStore.get(url)?.clone(),
        put: async (url: string, res: Response) => {
          cacheStore.set(url, res.clone());
        },
        delete: async (url: string) => cacheStore.delete(url),
      };
      const prevCaches = globalThis.caches;
      (globalThis as unknown as { caches: unknown }).caches = {
        open: async () => mockCache,
      };

      try {
        TestBed.configureTestingModule({
          providers: [provideStorage(withCacheApi())],
        });

        const transport = TestBed.inject(STORAGE_TRANSPORT);
        await transport.write('hot-key', LARGE_PAYLOAD, { storageType: 'cacheapi' });

        const unsubs: (() => void)[] = [];
        let delivered = 0;

        for (let i = 0; i < SUBSCRIPTIONS_TOTAL; i++) {
          const key = i < SUBSCRIBERS_FOR_KEY ? 'hot-key' : `cold-key-${i}`;
          const unsub = (
            transport as {
              onChange?: (
                k: string,
                cb: (v: unknown) => void,
                opts?: { storageType: 'cacheapi' },
              ) => () => void;
            }
          ).onChange?.(
            key,
            () => {
              delivered++;
            },
            { storageType: 'cacheapi' },
          );
          if (unsub) unsubs.push(unsub);
        }

        const senderChannel = new BenchBroadcastChannel('ah_storage_sync');
        senderChannel.postMessage({ type: 'write', key: 'hot-key' });
        await new Promise((resolve) => setTimeout(resolve, 0));

        if (delivered < SUBSCRIBERS_FOR_KEY) {
          throw new Error(`Expected at least ${SUBSCRIBERS_FOR_KEY} deliveries, got ${delivered}`);
        }

        senderChannel.close();
        unsubs.forEach((u) => u());
      } finally {
        (globalThis as unknown as { caches: unknown }).caches = prevCaches;
      }
    },
    { iterations: 20, warmupIterations: 3 },
  );
});
