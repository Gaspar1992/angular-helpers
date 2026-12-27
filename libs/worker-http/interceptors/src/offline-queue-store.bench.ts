import { bench, describe, vi } from 'vitest';
import { composeInterceptors } from './compose-interceptors';
import { InMemoryQueueStore, type OfflineQueueStore } from './offline-queue-store';
import { offlineSyncQueueInterceptor } from './offline-sync-queue';
import { OFFLINE_SYNC_DEFAULTS } from './offline-sync-queue.constants';
import type {
  SerializableRequest,
  SerializableResponse,
  WorkerInterceptorFn,
} from './worker-interceptor.types';

const sampleRequest: SerializableRequest = {
  method: 'POST',
  url: '/api/items',
  headers: { 'content-type': ['application/json'] },
  params: {},
  body: { id: 1, title: 'Benchmark payload' },
  responseType: 'json',
  withCredentials: false,
  context: {},
};

const okResponse: SerializableResponse = {
  status: 200,
  statusText: 'OK',
  headers: {},
  body: { ok: true },
  url: '/api/items',
};

const passThroughNext = async (): Promise<SerializableResponse> => okResponse;
const passThroughInterceptor: WorkerInterceptorFn = async (req, next) => next(req);

const singlePipeline = composeInterceptors(passThroughInterceptor);
const fiveStepPipeline = composeInterceptors(
  passThroughInterceptor,
  passThroughInterceptor,
  passThroughInterceptor,
  passThroughInterceptor,
  passThroughInterceptor,
);

const steadyStateStore = new InMemoryQueueStore();
const steadyStateInterceptor = offlineSyncQueueInterceptor({ store: steadyStateStore });

const statusRequest: SerializableRequest = {
  ...sampleRequest,
  method: 'GET',
  url: OFFLINE_SYNC_DEFAULTS.URL_STATUS,
};

const populatedStore = new InMemoryQueueStore();
for (let i = 0; i < 1000; i++) {
  void populatedStore.enqueue({ ...sampleRequest, url: `/api/items/${i}` });
}
const statusWithCountInterceptor = offlineSyncQueueInterceptor({ store: populatedStore });
const legacyStoreWithoutCount: OfflineQueueStore = {
  enqueue: (req) => populatedStore.enqueue(req),
  getAll: () => populatedStore.getAll(),
  dequeue: (id) => populatedStore.dequeue(id),
};
const statusWithoutCountInterceptor = offlineSyncQueueInterceptor({
  store: legacyStoreWithoutCount,
});

describe('worker-http interceptors & offline queue benchmarks', () => {
  bench('composeInterceptors: 1 interceptor pass-through', async () => {
    await singlePipeline(sampleRequest, passThroughNext);
  });

  bench('composeInterceptors: 5 interceptors pass-through', async () => {
    await fiveStepPipeline(sampleRequest, passThroughNext);
  });

  bench('InMemoryQueueStore: enqueue + getAll + dequeue cycle', async () => {
    const store = new InMemoryQueueStore();
    const id = await store.enqueue(sampleRequest);
    await store.getAll();
    await store.dequeue(id);
  });

  bench('offlineSyncQueueInterceptor: online pass-through (empty queue)', async () => {
    const store = new InMemoryQueueStore();
    const interceptor = offlineSyncQueueInterceptor({ store });
    await interceptor(sampleRequest, passThroughNext);
  });

  bench(
    'offlineSyncQueueInterceptor: steady-state online pass-through (empty queue)',
    async () => {
      await steadyStateInterceptor(sampleRequest, passThroughNext);
    },
    {
      async setup() {
        await steadyStateInterceptor(sampleRequest, passThroughNext);
      },
    },
  );

  bench(
    'offlineSyncQueueInterceptor: offline mutation enqueue',
    async () => {
      const store = new InMemoryQueueStore();
      const interceptor = offlineSyncQueueInterceptor({ store });
      await interceptor(sampleRequest, passThroughNext);
    },
    {
      setup() {
        vi.stubGlobal('navigator', { onLine: false });
      },
      teardown() {
        vi.unstubAllGlobals();
      },
    },
  );

  bench('InMemoryQueueStore: count() with 1,000 queued items', async () => {
    await populatedStore.count();
  });

  bench('InMemoryQueueStore: getAll() with 1,000 queued items', async () => {
    await populatedStore.getAll();
  });

  bench('offlineSyncQueueInterceptor: URL_STATUS with count() (1,000 queued items)', async () => {
    await statusWithCountInterceptor(statusRequest, passThroughNext);
  });

  bench('offlineSyncQueueInterceptor: URL_STATUS fallback getAll() (1,000 queued items)', async () => {
    await statusWithoutCountInterceptor(statusRequest, passThroughNext);
  });
});
