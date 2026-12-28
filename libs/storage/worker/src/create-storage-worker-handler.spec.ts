import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  attachStorageWorker,
  createStorageWorkerHandler,
  type StorageWorkerScope,
  type StorageWorkerTransportLike,
} from './create-storage-worker-handler';
import type { WorkerStorageRequest } from './interfaces/worker-storage.types';

describe('createStorageWorkerHandler', () => {
  let posted: Array<{ message: unknown; transfer?: Transferable[] }>;
  let scope: StorageWorkerScope;
  let originalBroadcastChannel: typeof BroadcastChannel | undefined;

  beforeEach(() => {
    posted = [];
    scope = {
      onmessage: null,
      postMessage: (message, transfer) => {
        posted.push({ message, transfer });
      },
    };
    originalBroadcastChannel = globalThis.BroadcastChannel;
  });

  afterEach(() => {
    if (originalBroadcastChannel) {
      vi.stubGlobal('BroadcastChannel', originalBroadcastChannel);
    } else {
      vi.unstubAllGlobals();
    }
    vi.restoreAllMocks();
  });

  it('handles init, read (with transferables), write, and delete with BroadcastChannel sync', async () => {
    const channelInstances: Array<{
      onmessage: ((e: MessageEvent<{ key: string; payload: unknown }>) => void) | null;
      postMessage: ReturnType<typeof vi.fn>;
      close: ReturnType<typeof vi.fn>;
    }> = [];

    class MockBroadcastChannel {
      onmessage: ((e: MessageEvent<{ key: string; payload: unknown }>) => void) | null = null;
      postMessage = vi.fn();
      close = vi.fn();
      constructor(public name: string) {
        channelInstances.push(this);
      }
    }

    vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);

    const buffer = new ArrayBuffer(8);
    const transport: StorageWorkerTransportLike = {
      setPassphrase: vi.fn(),
      read: vi.fn().mockResolvedValue({ data: buffer }),
      write: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(undefined),
    };

    const handler = attachStorageWorker({
      transport,
      scope,
      resolveOptions: (opts) => ({ ...opts, dbName: 'custom-db' }),
    });

    expect(scope.onmessage).toBe(handler.handleMessage);

    await handler.handleMessage({
      data: { type: 'init', requestId: 'r-init', payload: { passphrase: 'secret' } },
    } as MessageEvent<WorkerStorageRequest>);

    expect(transport.setPassphrase).toHaveBeenCalledWith('secret');
    expect(posted[0]?.message).toEqual({ type: 'response', requestId: 'r-init' });

    await handler.handleMessage({
      data: { type: 'read', requestId: 'r-read', key: 'k1' },
    } as MessageEvent<WorkerStorageRequest>);

    expect(transport.read).toHaveBeenCalledWith('k1', { dbName: 'custom-db' });
    expect(posted[1]?.message).toEqual({
      type: 'response',
      requestId: 'r-read',
      payload: { data: buffer },
    });
    expect(posted[1]?.transfer).toContain(buffer);

    await handler.handleMessage({
      data: { type: 'write', requestId: 'r-write', key: 'k1', payload: 'val' },
    } as MessageEvent<WorkerStorageRequest>);

    expect(transport.write).toHaveBeenCalledWith('k1', 'val', { dbName: 'custom-db' });
    expect(channelInstances[0]?.postMessage).toHaveBeenCalledWith({ key: 'k1', payload: 'val' });

    await handler.handleMessage({
      data: { type: 'write', requestId: 'r-write-null', key: 'k-null', payload: null },
    } as MessageEvent<WorkerStorageRequest>);

    expect(transport.write).toHaveBeenCalledWith('k-null', null, { dbName: 'custom-db' });
    expect(channelInstances[0]?.postMessage).toHaveBeenCalledWith({
      key: 'k-null',
      payload: null,
    });

    await handler.handleMessage({
      data: { type: 'delete', requestId: 'r-del', key: 'k1' },
    } as MessageEvent<WorkerStorageRequest>);

    expect(transport.delete).toHaveBeenCalledWith('k1', { dbName: 'custom-db' });
    expect(channelInstances[0]?.postMessage).toHaveBeenCalledWith({
      key: 'k1',
      payload: undefined,
    });

    const incomingBuf = new ArrayBuffer(4);
    channelInstances[0]?.onmessage?.({
      data: { key: 'ext', payload: incomingBuf },
    } as MessageEvent<{ key: string; payload: unknown }>);

    expect(posted[posted.length - 1]).toEqual({
      message: { type: 'change', key: 'ext', payload: incomingBuf },
      transfer: [incomingBuf],
    });

    handler.dispose();
    expect(channelInstances[0]?.close).toHaveBeenCalledTimes(1);
    expect(scope.onmessage).toBeNull();
  });

  it('falls back to a Null Object sync channel when BroadcastChannel is unavailable', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);

    const transport: StorageWorkerTransportLike = {
      read: vi.fn(),
      write: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn(),
    };

    const handler = createStorageWorkerHandler({ transport, scope });

    await expect(
      handler.handleMessage({
        data: { type: 'write', requestId: 'r-1', key: 'k1', payload: 'ok' },
      } as MessageEvent<WorkerStorageRequest>),
    ).resolves.toBeUndefined();

    expect(posted).toContainEqual({
      message: { type: 'response', requestId: 'r-1' },
      transfer: undefined,
    });

    handler.dispose();
  });

  it('posts error messages for unknown actions and non-Error throws', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);

    const transport: StorageWorkerTransportLike = {
      read: vi.fn().mockRejectedValue('string failure'),
      write: vi.fn(),
      delete: vi.fn(),
    };

    const handler = createStorageWorkerHandler({ transport, scope });

    await handler.handleMessage({
      data: { type: 'bogus' as WorkerStorageRequest['type'], requestId: 'r-unknown' },
    } as MessageEvent<WorkerStorageRequest>);

    expect(posted[0]?.message).toEqual({
      type: 'error',
      requestId: 'r-unknown',
      error: '[StorageWorker] Unknown worker action: bogus',
    });

    await handler.handleMessage({
      data: { type: 'read', requestId: 'r-str', key: 'k1' },
    } as MessageEvent<WorkerStorageRequest>);

    expect(posted[1]?.message).toEqual({
      type: 'error',
      requestId: 'r-str',
      error: 'string failure',
    });
  });

  it('fails fast when encrypt is true without a passphrase (no hardcoded default passphrase)', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);

    const mockDB = {
      objectStoreNames: { contains: vi.fn().mockReturnValue(true) },
      transaction: vi.fn().mockReturnValue({
        objectStore: vi.fn().mockReturnValue({
          get: vi.fn(() => {
            const req: { result: string; onsuccess: (() => void) | null } = {
              result: 'encrypted-blob',
              onsuccess: null,
            };
            setTimeout(() => req.onsuccess?.(), 0);
            return req;
          }),
        }),
      }),
      close: vi.fn(),
    };

    vi.stubGlobal('indexedDB', {
      open: vi.fn(() => {
        const req: { result: typeof mockDB; onsuccess: (() => void) | null } = {
          result: mockDB,
          onsuccess: null,
        };
        setTimeout(() => req.onsuccess?.(), 0);
        return req;
      }),
    });

    const handler = createStorageWorkerHandler({ scope });

    await handler.handleMessage({
      data: {
        type: 'write',
        requestId: 'r-enc-write',
        key: 'secret-key',
        payload: { token: 'abc' },
        options: { encrypt: true },
      },
    } as MessageEvent<WorkerStorageRequest>);

    expect(posted[0]?.message).toEqual({
      type: 'error',
      requestId: 'r-enc-write',
      error: 'Encryption passphrase not provided',
    });

    await handler.handleMessage({
      data: {
        type: 'read',
        requestId: 'r-enc-read',
        key: 'secret-key',
        options: { encrypt: true },
      },
    } as MessageEvent<WorkerStorageRequest>);

    expect(posted[1]?.message).toEqual({
      type: 'response',
      requestId: 'r-enc-read',
      payload: undefined,
    });
  });
});
