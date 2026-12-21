import { PLATFORM_ID, effect, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterAll, bench, describe } from 'vitest';
import { storageResource } from './storage-resource';
import type { StorageTransport } from '../services/storage-transport';
import { STORAGE_TRANSPORT } from '../tokens/storage.tokens';

const STORAGE_LATENCY_MS = 5;
const LOADS_PER_ITERATION = 5;

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const store = new Map<string, unknown>();
const asyncTransport: StorageTransport = {
  async read<T>(key: string): Promise<T | undefined> {
    await delay(STORAGE_LATENCY_MS);
    return store.get(key) as T | undefined;
  },
  async write<T>(key: string, data: T): Promise<void> {
    await delay(STORAGE_LATENCY_MS);
    store.set(key, data);
  },
  async delete(key: string): Promise<void> {
    await delay(STORAGE_LATENCY_MS);
    store.delete(key);
  },
};

TestBed.configureTestingModule({
  providers: [
    { provide: STORAGE_TRANSPORT, useValue: asyncTransport },
    { provide: PLATFORM_ID, useValue: 'browser' },
  ],
});

const requestId = signal(0);
let pendingResolve: (() => void) | undefined;
let expectedValue: string | undefined;

const res = TestBed.runInInjectionContext(() => {
  const resourceRef = storageResource<string, number>({
    params: () => requestId(),
    key: (id) => `bench-net-first-${id}`,
    strategy: 'network-first',
    loader: async ({ request }) => `remote-payload-${request}`,
  });

  effect(() => {
    const val = resourceRef.value();
    if (expectedValue !== undefined && val === expectedValue && pendingResolve) {
      const resolve = pendingResolve;
      pendingResolve = undefined;
      expectedValue = undefined;
      resolve();
    }
  });

  return resourceRef;
});

let seq = 0;

async function runSingleLoad(): Promise<void> {
  const id = ++seq;
  const target = `remote-payload-${id}`;
  const done = new Promise<void>((resolve) => {
    expectedValue = target;
    pendingResolve = resolve;
  });
  requestId.set(id);
  TestBed.tick();
  await done;
}

describe('storageResource network-first benchmarks', () => {
  afterAll(() => {
    TestBed.resetTestingModule();
  });

  bench(
    `network-first: ${LOADS_PER_ITERATION} sequential loads (${STORAGE_LATENCY_MS}ms async transport)`,
    async () => {
      for (let i = 0; i < LOADS_PER_ITERATION; i++) {
        await runSingleLoad();
      }
      // Ensure resource value is read
      if (!res.value()) {
        throw new Error('Expected resolved value');
      }
    },
    { iterations: 10, warmupIterations: 2 },
  );
});
