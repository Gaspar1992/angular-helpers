import { bench, describe } from 'vitest';
import {
  createStorageWorkerHandler,
  type StorageWorkerScope,
  type StorageWorkerTransportLike,
} from './create-storage-worker-handler';
import type { WorkerStorageRequest } from './interfaces/worker-storage.types';

const memory = new Map<string, unknown>();

const mockTransport: StorageWorkerTransportLike = {
  async read<T>(key: string): Promise<T | undefined> {
    return memory.get(key) as T | undefined;
  },
  async write<T>(key: string, data: T): Promise<void> {
    memory.set(key, data);
  },
  async delete(key: string): Promise<void> {
    memory.delete(key);
  },
};

const scope: StorageWorkerScope = {
  onmessage: null,
  postMessage: () => {},
};

const handler = createStorageWorkerHandler({
  transport: mockTransport,
  scope,
});

const smallPojo = { id: 1, theme: 'dark', flags: [true, false, true] };
const binaryPayload = { meta: { name: 'chunk' }, buffer: new ArrayBuffer(1024) };

describe('storage worker RPC handler benchmarks', () => {
  bench('createStorageWorkerHandler: write small POJO', async () => {
    await handler.handleMessage({
      data: { type: 'write', requestId: 'w-1', key: 'pojo', payload: smallPojo },
    } as MessageEvent<WorkerStorageRequest>);
  });

  bench('createStorageWorkerHandler: read small POJO', async () => {
    await handler.handleMessage({
      data: { type: 'read', requestId: 'r-1', key: 'pojo' },
    } as MessageEvent<WorkerStorageRequest>);
  });

  bench('createStorageWorkerHandler: write payload with 1KB ArrayBuffer (transferables)', async () => {
    await handler.handleMessage({
      data: { type: 'write', requestId: 'w-2', key: 'bin', payload: binaryPayload },
    } as MessageEvent<WorkerStorageRequest>);
  });

  bench('createStorageWorkerHandler: read payload with 1KB ArrayBuffer (transferables)', async () => {
    await handler.handleMessage({
      data: { type: 'read', requestId: 'r-2', key: 'bin' },
    } as MessageEvent<WorkerStorageRequest>);
  });
});
